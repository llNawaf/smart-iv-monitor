"""Independent, self-reconnecting USB serial readers (one thread per device).

ESP32 auto-reset: on the ESP32 dev board, EN (reset) is pulled low only when RTS and
DTR are at *different* levels. Opening the port with both lines asserted and with
HUPCL cleared (so closing does not drop them) was verified on this hardware not to
reset the board. Opening with both lines de-asserted did reset it (which re-runs the
firmware's tare()). So readers always open with dtr=True, rts=True.

The Arduino UNO resets when its port opens, regardless; the backend treats that as a
counter restart and keeps the cumulative total.
"""
from __future__ import annotations

import logging
import os
import subprocess
import termios
import threading
import time
from typing import Callable, List, Optional

import serial
from serial.tools import list_ports

log = logging.getLogger("ivmon.serial")


def list_serial_devices() -> List[dict]:
    out = []
    for p in list_ports.comports():
        out.append({
            "device": p.device,
            "vidPid": f"{p.vid:04x}:{p.pid:04x}" if p.vid is not None else None,
            "manufacturer": p.manufacturer,
            "product": p.product,
            "serialNumber": p.serial_number,
        })
    return out


def port_holders(port: str) -> str:
    """Other processes holding a port open (for a helpful 'busy' message). Never kills anything.

    This process is excluded, so a port the backend itself holds is not reported as busy.
    """
    try:
        r = subprocess.run(["lsof", "-Fpc", port], capture_output=True, text=True, timeout=3)
        names, pid = [], None
        for line in r.stdout.splitlines():
            if line.startswith("p"):
                pid = line[1:]
            elif line.startswith("c") and pid != str(os.getpid()):
                names.append(f"{line[1:]} (pid {pid})")
        return ", ".join(names)
    except (OSError, subprocess.SubprocessError):
        return ""


def busy_message(port: str, holders: str) -> str:
    return (f"{port} is busy" + (f", held by {holders}" if holders else "") +
            ". Close the Arduino IDE Serial Monitor (click the magnifier icon / close its panel) or any other serial app. "
            "The backend reconnects automatically as soon as the port is free.")


def open_without_reset(port: str, baudrate: int) -> serial.Serial:
    s = serial.Serial()
    s.port = port
    s.baudrate = baudrate
    s.timeout = 0.5
    s.dtr = True
    s.rts = True
    try:
        s.exclusive = True  # TIOCEXCL: nobody else can join this port while the backend reads it
    except (ValueError, OSError):
        pass
    s.open()
    try:
        attrs = termios.tcgetattr(s.fd)
        attrs[2] &= ~termios.HUPCL  # keep DTR/RTS unchanged when the port closes
        termios.tcsetattr(s.fd, termios.TCSANOW, attrs)
    except (termios.error, AttributeError, TypeError):
        pass
    # Discard whatever queued up while nobody was reading (observed: ~36,000 old lines
    # from the ESP32). Those lines are not current measurements and must not be
    # timestamped as fresh.
    s.reset_input_buffer()
    return s


class SerialReader(threading.Thread):
    def __init__(
        self,
        name: str,
        cfg: dict,
        reconnect_cfg: dict,
        on_line: Callable[[bytes, float], None],
        on_port: Callable[[bool, Optional[str], Optional[str], float], None],
        claimed_by_others: Callable[[], set],
    ):
        super().__init__(name=f"reader-{name}", daemon=True)
        self.label = name
        self.cfg = cfg
        self.initial_delay = float(reconnect_cfg["initialDelaySeconds"])
        self.max_delay = float(reconnect_cfg["maxDelaySeconds"])
        self.on_line = on_line
        self.on_port = on_port
        self.claimed_by_others = claimed_by_others
        self.stop_event = threading.Event()
        self.wake = threading.Event()               # interrupts a back-off wait (reconnect / stop)
        self.reconnect_requested = threading.Event()
        self.silence_limit = float(cfg.get("silenceReopenSeconds", 20.0))
        self.generation = 0                         # incremented every time a port is opened
        self.current_port: Optional[str] = None
        self._ser: Optional[serial.Serial] = None
        self._last_error: Optional[str] = None

    # -- discovery -------------------------------------------------------------------
    def resolve_port(self) -> Optional[str]:
        configured = self.cfg.get("port", "auto")
        if configured and configured != "auto":
            return configured if os.path.exists(configured) else None
        wanted = {x.lower() for x in self.cfg.get("usbIds", [])}
        taken = self.claimed_by_others()
        matches = sorted(
            d["device"] for d in list_serial_devices()
            if d["vidPid"] in wanted and os.path.basename(d["device"]).startswith("cu.") and d["device"] not in taken
        )
        if len(matches) > 1:
            log.warning("%s: several matching ports %s; using %s (set the port in config.json to choose)",
                        self.label, matches, matches[0])
        return matches[0] if matches else None

    # -- thread ----------------------------------------------------------------------
    def stop(self):
        self.stop_event.set()
        self.wake.set()

    def request_reconnect(self):
        """Close the current port (if any), forget the back-off and look for the device again now."""
        self.reconnect_requested.set()
        self.wake.set()

    def _sleep(self, seconds: float):
        self.wake.wait(seconds)
        self.wake.clear()

    def _report(self, open_: bool, port: Optional[str], error: Optional[str]):
        if error and error != self._last_error:
            log.warning("%s: %s", self.label, error)
        self._last_error = error
        self.on_port(open_, port, error, time.time())

    def run(self):
        delay = self.initial_delay
        while not self.stop_event.is_set():
            self.reconnect_requested.clear()
            port = self.resolve_port()
            if not port:
                want = self.cfg.get("port") if self.cfg.get("port") not in (None, "auto") else f"USB IDs {', '.join(self.cfg.get('usbIds', []))}"
                self._report(False, None, f"{self.label} not found ({want}). Is the USB cable connected?")
                self._sleep(delay)
                delay = min(self.max_delay, delay * 1.5)
                continue
            holders = port_holders(port)
            if holders:  # never share a port: two readers would each get half of every line
                self._report(False, port, busy_message(port, holders))
                self._sleep(delay)
                delay = min(self.max_delay, delay * 1.5)
                continue
            try:
                self._ser = open_without_reset(port, int(self.cfg["baudrate"]))
            except (serial.SerialException, OSError) as e:
                msg = str(e)
                if "busy" in msg.lower() or getattr(e, "errno", None) == 16:
                    msg = busy_message(port, port_holders(port))
                self._report(False, port, msg)
                self._sleep(delay)
                delay = min(self.max_delay, delay * 1.5)
                continue

            self.current_port = port
            self.generation += 1
            delay = self.initial_delay
            log.info("%s: opened %s at %s baud", self.label, port, self.cfg["baudrate"])
            self._report(True, port, None)
            last_data = time.time()
            try:
                while not self.stop_event.is_set() and not self.reconnect_requested.is_set():
                    line = self._ser.readline()
                    now = time.time()
                    if line:
                        last_data = now
                        self.on_line(line, now)
                    elif not os.path.exists(port):
                        raise serial.SerialException(f"{port} disappeared (USB cable unplugged?)")
                    elif now - last_data > self.silence_limit:
                        raise serial.SerialException(f"no data for {self.silence_limit:.0f} s; reopening the port")
            except (serial.SerialException, OSError, TypeError) as e:
                self._report(False, port, f"Lost connection to {port}: {e}")
            finally:
                try:
                    self._ser.close()
                except Exception:  # noqa: BLE001 - best effort on an already broken port
                    pass
                self._ser = None
                self.current_port = None
            if self.reconnect_requested.is_set() and not self.stop_event.is_set():
                self._report(False, port, "Reconnecting…")
                continue
            if not self.stop_event.is_set():
                self._sleep(delay)
        self._report(False, self.current_port, "Backend stopped")
        log.info("%s: reader stopped", self.label)
