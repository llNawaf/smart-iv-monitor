"""Central monitoring state model.

Two independent channels feed one bed:

  WeightChannel  <- ESP32 lines ("Weight: 437.24 g", boot banner, ...)
  DripChannel    <- Arduino UNO lines ("Drops: 29 | Rate: 89.3 drops/min | Status: FLOWING")

BedMonitor.evaluate(now) combines them into the API state: measurements, sensor
health, every active condition, and one primary status chosen by a fixed priority.

All methods take `now` (epoch seconds) explicitly, so the logic is deterministic
and testable without real time passing. Callers serialise access with a lock.
"""
from __future__ import annotations

import itertools
import statistics
from collections import deque
from datetime import datetime, timezone
from typing import Any, Callable, Deque, Dict, List, Optional, Tuple

from .parsers import ParsedLine

# ---------------------------------------------------------------------------------------
# Status vocabulary

NORMAL = "NORMAL"
LOW_FLUID = "LOW_FLUID"
FLOW_STOPPED = "FLOW_STOPPED"
WAITING = "WAITING"
DISCONNECTED = "DISCONNECTED"
CALIBRATION_REQUIRED = "CALIBRATION_REQUIRED"
INVALID_MEASUREMENT = "INVALID_MEASUREMENT"

# Highest first. FLOW_STOPPED outranks DISCONNECTED so a dead weight sensor can never
# hide a stop that the (fresh) drip sensor is reporting. A disconnected drip sensor can
# never produce FLOW_STOPPED, because that alert requires fresh drip data.
PRIORITY = [FLOW_STOPPED, DISCONNECTED, LOW_FLUID, INVALID_MEASUREMENT, CALIBRATION_REQUIRED, WAITING, NORMAL]

POSSIBLE_CAUSES = [
    {"code": "BAG_EMPTY", "text": "The IV bag may be empty."},
    {"code": "CLAMP_CLOSED", "text": "The flow clamp may be closed."},
    {"code": "TUBE_OBSTRUCTED", "text": "The tube may be kinked or obstructed."},
    {"code": "SENSOR_MISSED", "text": "The drip sensor may not be detecting drops correctly."},
]


def iso(t: Optional[float]) -> Optional[str]:
    if t is None:
        return None
    return datetime.fromtimestamp(t, tz=timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def _round(v: Optional[float], n: int = 2) -> Optional[float]:
    return None if v is None else round(v, n)


# ---------------------------------------------------------------------------------------
# Weight channel (ESP32 + HX711)

class WeightChannel:
    VERIFIED = "VERIFIED"
    UNVERIFIED = "UNVERIFIED"
    TARE_RESET = "TARE_RESET"  # firmware re-ran tare() after a reset; zero point unknown

    def __init__(self, cfg: Dict[str, Any], weight_cfg: Dict[str, Any], calibration_verified: bool):
        self.stale_after = float(cfg["staleAfterSeconds"])
        self.frozen_after = float(cfg["frozenAfterSeconds"])
        self.min_sample_interval = float(cfg["minSampleIntervalSeconds"])
        self.neg_tol = float(weight_cfg["negativeToleranceG"])
        self.max_g = float(weight_cfg["maxPlausibleG"])

        self.port: Optional[str] = None
        self.port_open = False
        self.port_error: Optional[str] = None
        self.last_line_at: Optional[float] = None
        self.last_value: Optional[float] = None
        self.last_sample_at: Optional[float] = None
        self.last_change_at: Optional[float] = None
        self.samples: Deque[Tuple[float, float]] = deque(maxlen=10)

        self.calibration = self.VERIFIED if calibration_verified else self.UNVERIFIED
        self.calibration_changed_at: Optional[float] = None
        self.restart_count = 0
        self.last_restart_at: Optional[float] = None
        self.hx711_warning_at: Optional[float] = None
        self.lines = 0
        self.malformed = 0
        self.last_malformed: Optional[str] = None
        self.last_raw: Optional[str] = None

    # -- input -----------------------------------------------------------------------
    def set_port(self, open_: bool, now: float, port: Optional[str] = None, error: Optional[str] = None) -> List[str]:
        events = []
        if open_ and not self.port_open:
            events.append("port_open")
        if not open_ and self.port_open:
            events.append("port_closed")
        self.port_open = open_
        if port:
            self.port = port
        self.port_error = error
        return events

    def feed(self, p: ParsedLine, now: float) -> List[str]:
        """Returns event codes ('restart', 'tare', 'hx711_missing')."""
        events: List[str] = []
        if p.kind == "ignored":
            return events
        self.lines += 1
        self.last_line_at = now
        self.last_raw = p.raw[:120]
        if p.kind == "weight":
            v = p.weight_g
            if v != self.last_value:
                self.last_change_at = now
                if self.hx711_warning_at is not None and self.last_value is not None:
                    self.hx711_warning_at = None  # values are updating again: the HX711 is responding
            # The firmware repeats the latest value hundreds of times per second; keep one
            # sample per change, or one per interval when the value is steady.
            if v != self.last_value or self.last_sample_at is None or now - self.last_sample_at >= self.min_sample_interval:
                self.samples.append((now, v))
                self.last_sample_at = now
            self.last_value = v
        elif p.kind in ("boot", "tare"):
            if self.last_restart_at is None or now - self.last_restart_at > 5:
                self.restart_count += 1
                events.append("restart")
            self.last_restart_at = now
            # Readings from before the reset are on a different zero point.
            self.samples.clear()
            self.last_value = None
            self.last_change_at = None
            if self.calibration != self.TARE_RESET:
                self.calibration = self.TARE_RESET
                self.calibration_changed_at = now
                events.append("tare_reset")
        elif p.kind == "hx711_missing":
            self.hx711_warning_at = now
            events.append("hx711_missing")
        elif p.kind == "malformed":
            self.malformed += 1
            self.last_malformed = p.raw[:80]
        return events

    def confirm_calibration(self, now: float):
        self.calibration = self.VERIFIED
        self.calibration_changed_at = now

    def revoke_calibration(self, now: float):
        self.calibration = self.UNVERIFIED
        self.calibration_changed_at = now

    # -- derived -----------------------------------------------------------------------
    def fresh(self, now: float) -> bool:
        return self.port_open and self.last_line_at is not None and now - self.last_line_at <= self.stale_after

    def frozen(self, now: float) -> bool:
        return self.last_change_at is not None and now - self.last_change_at > self.frozen_after

    def latest(self) -> Optional[float]:
        return self.samples[-1][1] if self.samples else None

    def smoothed(self, now: float) -> Optional[float]:
        """Median of recent samples: removes single-sample spikes without lagging much."""
        recent = [v for t, v in self.samples if now - t <= 10]
        return statistics.median(recent[-5:]) if recent else None

    def health(self, now: float) -> Tuple[str, str]:
        """(code, human message). Code 'OK' means the weight can be used for calculations."""
        if not self.port_open:
            return "DISCONNECTED", self.port_error or "ESP32 serial port is not open."
        if self.last_line_at is None:
            return "NO_DATA", "No data received from the ESP32 yet."
        if not self.fresh(now):
            return "STALE", f"No data from the ESP32 for {now - self.last_line_at:.0f} s."
        v = self.latest()
        if v is None:
            return "NO_DATA", "ESP32 is sending data but no weight reading yet (it may have just restarted)."
        if self.frozen(now):
            return "FROZEN", f"Weight value has not changed for {now - self.last_change_at:.0f} s; the HX711 may not be updating."
        if v < -self.neg_tol:
            return "IMPLAUSIBLE", f"Weight {v:.1f} g is far below zero; the zero point (tare) or wiring is wrong."
        if v > self.max_g:
            return "IMPLAUSIBLE", f"Weight {v:.1f} g is above the load cell range."
        if self.calibration == self.TARE_RESET:
            return "TARE_RESET", "The ESP32 restarted and re-ran tare(). If the bag was hanging, its weight was zeroed out."
        if self.calibration == self.UNVERIFIED:
            return "CALIBRATION_UNVERIFIED", "Weight calibration has not been confirmed since the backend started."
        return "OK", "Weight sensor OK."


# ---------------------------------------------------------------------------------------
# Drip channel (Arduino UNO + laser + LDR)

class DripChannel:
    def __init__(self, cfg: Dict[str, Any]):
        self.stale_after = float(cfg["staleAfterSeconds"])
        self.fw_stop_timeout = float(cfg["firmwareStopTimeoutSeconds"])

        self.port: Optional[str] = None
        self.port_open = False
        self.port_error: Optional[str] = None
        self.last_line_at: Optional[float] = None

        self.status: Optional[str] = None          # exactly as the firmware reported it
        self.reported_rate: Optional[float] = None
        self.device_drops: Optional[int] = None    # counter as reported (resets with the UNO)
        self.drop_offset = 0                       # drops counted before earlier UNO resets
        self.resume_base: Optional[int] = None     # device count when flow last (re)started
        self.last_drop_at: Optional[float] = None
        self.stopped_since: Optional[float] = None
        self.stop_interrupted = False              # a stop episode was cut by a data gap
        self.rate_samples: Deque[Tuple[float, float]] = deque(maxlen=60)

        # Monitoring session (owned by the backend). The UNO's counter is never touched:
        # the session count is the cumulative count minus a software baseline.
        self.session_id = 1
        self.session_started_at: Optional[float] = None
        self.session_base = 0                      # cumulative drops at the moment of the last reset
        self.session_restarts = 0                  # UNO restarts seen inside this session
        self.raw_status: Optional[str] = None      # exactly what the firmware reported last
        # True only after an explicit session reset made while the UNO was reporting FLOW STOPPED:
        # the old stop belongs to the previous session, so this session waits for its first drop.
        self.awaiting_first_drop = False

        self.restart_count = 0
        self.last_restart_at: Optional[float] = None
        self.lines = 0
        self.malformed = 0
        self.last_malformed: Optional[str] = None
        self.last_raw: Optional[str] = None

    def set_port(self, open_: bool, now: float, port: Optional[str] = None, error: Optional[str] = None) -> List[str]:
        events = []
        if open_ and not self.port_open:
            events.append("port_open")
        if not open_ and self.port_open:
            events.append("port_closed")
        self.port_open = open_
        if port:
            self.port = port
        self.port_error = error
        return events

    def reset_session(self, now: float) -> Dict[str, Any]:
        """Starts a new monitoring session without touching the UNO or any setting.

        The cumulative drop total is kept; the session count restarts from 0 through a baseline.
        """
        was = self.raw_status
        self.session_base = self.cumulative_drops() or 0
        self.session_id += 1
        self.session_started_at = now
        self.session_restarts = 0
        self.last_drop_at = None
        self.stopped_since = None
        self.stop_interrupted = False
        self.rate_samples.clear()
        self.reported_rate = None
        self.resume_base = self.device_drops  # a rate is trusted only after 2 drops of the new session
        self.awaiting_first_drop = was == "FLOW STOPPED"
        if self.awaiting_first_drop:
            self.status = "WAITING"
        return {"sessionId": self.session_id, "deviceStatusAtReset": was, "awaitingFirstDrop": self.awaiting_first_drop}

    def _device_reset(self, now: float):
        if self.device_drops:
            self.drop_offset += self.device_drops
        self.device_drops = 0
        self.resume_base = 0
        self.status = None
        self.raw_status = None
        self.awaiting_first_drop = False
        self.reported_rate = None
        self.stopped_since = None
        self.rate_samples.clear()
        self.restart_count += 1
        self.session_restarts += 1
        self.last_restart_at = now

    def feed(self, p: ParsedLine, now: float) -> List[str]:
        events: List[str] = []
        if p.kind == "ignored":
            return events
        self.lines += 1
        self.last_line_at = now
        self.last_raw = p.raw[:120]
        if p.kind == "boot":
            self._device_reset(now)
            events.append("restart")
            return events
        if p.kind == "malformed":
            self.malformed += 1
            self.last_malformed = p.raw[:80]
            return events
        if p.kind != "drip":
            return events

        drops, status = p.drops, p.status
        self.raw_status = status
        if self.device_drops is not None and drops < self.device_drops:
            # Counter went backwards without a banner: the UNO restarted.
            self._device_reset(now)
            events.append("restart")
        if self.resume_base is None:
            self.resume_base = drops  # first line seen: rate is trusted only after 2 new drops

        prev_drops = self.device_drops
        if prev_drops is not None and drops > prev_drops:
            self.last_drop_at = now
        self.device_drops = drops

        if self.awaiting_first_drop:
            if status == "FLOWING" or (prev_drops is not None and drops > prev_drops):
                self.awaiting_first_drop = False  # the first drop of the new session arrived
            elif status == "FLOW STOPPED":
                status = "WAITING"  # still the previous session's stop; not counted in this session
        if status != "FLOWING":
            self.resume_base = drops
        # The firmware's rate is the interval between its last two drops. Only trust it once
        # both drops happened after flow (re)started, so a long stop is never read as a rate.
        if status == "FLOWING" and drops - self.resume_base >= 2:
            if prev_drops is None or drops > prev_drops or not self.rate_samples:
                self.rate_samples.append((now, p.rate))
        self.reported_rate = p.rate

        if status == "FLOW STOPPED":
            if self.stopped_since is None:
                self.stopped_since = now
                events.append("flow_stopped")
        else:
            if self.stopped_since is not None:
                events.append("flow_resumed" if status == "FLOWING" else "flow_stop_ended")
            self.stopped_since = None
            self.stop_interrupted = False
        if status != self.status:
            events.append(f"status:{status}")
        self.status = status
        return events

    def fresh(self, now: float) -> bool:
        return self.port_open and self.last_line_at is not None and now - self.last_line_at <= self.stale_after

    def interrupt_stop_episode(self):
        """Data gap: we can no longer claim the stop lasted continuously."""
        if self.stopped_since is not None:
            self.stopped_since = None
            self.stop_interrupted = True

    def rate_valid(self) -> bool:
        return (
            self.status == "FLOWING"
            and self.device_drops is not None
            and self.resume_base is not None
            and self.device_drops - self.resume_base >= 2
            and bool(self.rate_samples)
        )

    def average_rate(self, now: float, window: float = 30.0) -> Optional[float]:
        recent = [r for t, r in self.rate_samples if now - t <= window]
        return sum(recent) / len(recent) if recent else None

    def cumulative_drops(self) -> Optional[int]:
        return None if self.device_drops is None else self.drop_offset + self.device_drops

    def total_drops(self) -> Optional[int]:
        """Drops in the current session (never negative, survives UNO restarts)."""
        c = self.cumulative_drops()
        return None if c is None else max(0, c - self.session_base)

    def health(self, now: float) -> Tuple[str, str]:
        if not self.port_open:
            return "DISCONNECTED", self.port_error or "Arduino UNO serial port is not open."
        if self.last_line_at is None:
            return "NO_DATA", "No data received from the Arduino UNO yet."
        if not self.fresh(now):
            return "STALE", f"No data from the Arduino UNO for {now - self.last_line_at:.0f} s."
        if self.status is None:
            return "NO_DATA", "Arduino UNO restarted; waiting for its first status line."
        return "OK", "Drip sensor OK."


# ---------------------------------------------------------------------------------------
# Bed monitor

_event_ids = itertools.count(1)


class BedMonitor:
    def __init__(
        self,
        bed_id: int,
        data_mode: str,
        weight: WeightChannel,
        drip: DripChannel,
        fluid_settings: Callable[[], Dict[str, Any]],
        below_empty_tolerance_g: float = 15.0,
        history_seconds: int = 1800,
        startup_grace_seconds: float = 4.0,
    ):
        self.bed_id = bed_id
        self.data_mode = data_mode  # 'LIVE' | 'SIMULATION'
        self.weight = weight
        self.drip = drip
        self.fluid_settings = fluid_settings
        self.below_empty_tol = below_empty_tolerance_g
        self.condition_since: Dict[str, float] = {}
        self.events: Deque[Dict[str, Any]] = deque(maxlen=300)
        self.history: Deque[Dict[str, Any]] = deque(maxlen=history_seconds)
        self._last_history_t: Optional[float] = None
        # Conditions are evaluated from the first second, but raise/clear events are not
        # logged while serial ports are still opening, so the history starts clean.
        self.startup_grace = startup_grace_seconds
        self._first_eval_at: Optional[float] = None

    # -- input -----------------------------------------------------------------------
    def feed_weight(self, p: ParsedLine, now: float):
        for ev in self.weight.feed(p, now):
            if ev == "restart":
                self._log(now, "info", "ESP32_RESTART", "ESP32 restarted",
                          "The weight device restarted and ran tare() again. Weight calibration must be re-confirmed.")
            elif ev == "hx711_missing":
                self._log(now, "info", "HX711_WARNING", "ESP32 reported 'HX711 not detected'",
                          "Reported by the firmware at start-up. Weight readings are checked for updates.")

    def feed_drip(self, p: ParsedLine, now: float):
        for ev in self.drip.feed(p, now):
            if ev == "restart":
                self._log(now, "info", "UNO_RESTART", "Arduino UNO restarted",
                          f"Drop counter restarted from 0. Total kept: {self.drip.drop_offset} drops counted before the restart.")

    def set_weight_port(self, open_: bool, now: float, port=None, error=None):
        for ev in self.weight.set_port(open_, now, port, error):
            self._log(now, "info", "ESP32_PORT", "ESP32 connected" if ev == "port_open" else "ESP32 disconnected",
                      f"Serial port {self.weight.port or '?'}" + (f": {error}" if error else ""))

    def set_drip_port(self, open_: bool, now: float, port=None, error=None):
        for ev in self.drip.set_port(open_, now, port, error):
            self._log(now, "info", "UNO_PORT", "Arduino UNO connected" if ev == "port_open" else "Arduino UNO disconnected",
                      f"Serial port {self.drip.port or '?'}" + (f": {error}" if error else ""))

    def reset_session(self, now: float) -> Dict[str, Any]:
        """New monitoring session. Clears session counters, timers, history and the event log.

        Never touches: the weight channel (reading, calibration), fluid settings, serial
        connections, or the hardware. Conditions that are still true (low fluid, disconnected
        sensors, ...) are raised again in the new log on the next evaluation.
        """
        info = self.drip.reset_session(now)
        self.events.clear()
        self.history.clear()
        self._last_history_t = None
        self.condition_since.clear()
        if info["awaitingFirstDrop"]:
            detail = ("The drip sensor was reporting FLOW STOPPED. That stop belongs to the previous session; "
                      "the stopped-flow check applies again once the first drop of this session is detected.")
        else:
            detail = "Session drop count is 0. Weight, calibration, settings and device connections were not changed."
        self._log(now, "info", "SESSION_RESET", "New monitoring session started", detail)
        return info

    def confirm_calibration(self, now: float):
        self.weight.confirm_calibration(now)
        self._log(now, "info", "CALIBRATION_CONFIRMED", "Weight calibration confirmed",
                  "Operator confirmed the ESP32 was tared with no bag attached.")

    def revoke_calibration(self, now: float):
        self.weight.revoke_calibration(now)
        self._log(now, "info", "CALIBRATION_REVOKED", "Weight calibration marked unverified", "Set by the operator.")

    # -- evaluation --------------------------------------------------------------------
    def _volume(self, now: float, weight_ok: bool) -> Dict[str, Any]:
        fs = self.fluid_settings()
        empty, initial, density = fs.get("emptyBagWeightG"), fs.get("initialVolumeMl"), fs.get("fluidDensityGPerMl") or 1.0
        out = {"remainingFluidMl": None, "remainingPercentage": None, "volumeStatus": "UNAVAILABLE", "volumeMessage": None}
        if not weight_ok:
            out["volumeMessage"] = "Weight is not valid, so remaining fluid cannot be estimated."
            return out
        missing = [n for n, v in (("empty bag weight", empty), ("initial volume", initial)) if v is None]
        if missing:
            out["volumeStatus"] = "NOT_CONFIGURED"
            out["volumeMessage"] = f"Set the {' and '.join(missing)} to estimate remaining fluid."
            return out
        w = self.weight.smoothed(now)
        fluid_g = w - empty
        if fluid_g < -self.below_empty_tol:
            out["volumeStatus"] = "INVALID"
            out["volumeMessage"] = (f"Measured {w:.1f} g is below the configured empty bag weight ({empty:.1f} g). "
                                    "Check the empty-bag setting or the tare.")
            return out
        ml = max(0.0, fluid_g) / density
        out["remainingFluidMl"] = round(ml, 1)
        out["remainingPercentage"] = round(min(100.0, max(0.0, ml / initial * 100.0)), 1)
        out["volumeStatus"] = "OK"
        return out

    def evaluate(self, now: float) -> Dict[str, Any]:
        w, d = self.weight, self.drip
        fs = self.fluid_settings()
        w_code, w_msg = w.health(now)
        d_code, d_msg = d.health(now)
        d_fresh = d_code == "OK"
        if not d.fresh(now):
            d.interrupt_stop_episode()

        weight_ok = w_code == "OK"
        vol = self._volume(now, weight_ok)

        alerts: List[Dict[str, Any]] = []

        def add(code, status, severity, title, message, since=None):
            alerts.append({"code": code, "status": status, "severity": severity, "title": title,
                           "message": message, "since": since})

        # Flow ------------------------------------------------------------------------
        if d_fresh and d.status == "FLOW STOPPED":
            add("FLOW_STOPPED", FLOW_STOPPED, "critical", "Flow stopped",
                f"The drip sensor reports no drop for at least {d.fw_stop_timeout:.0f} s. Possible flow interruption.",
                d.stopped_since)
        if d_code in ("DISCONNECTED", "STALE") or (d_code == "NO_DATA" and not d.port_open):
            add("DRIP_SENSOR_DISCONNECTED", DISCONNECTED, "fault", "Drip sensor disconnected", d_msg)
        elif d_code == "NO_DATA":
            add("DRIP_SENSOR_NO_DATA", DISCONNECTED, "fault", "No drip data", d_msg)

        # Weight ----------------------------------------------------------------------
        if w_code in ("DISCONNECTED", "STALE") or (w_code == "NO_DATA" and not w.port_open):
            add("WEIGHT_SENSOR_DISCONNECTED", DISCONNECTED, "fault", "Weight sensor disconnected", w_msg)
        elif w_code == "NO_DATA":
            add("WEIGHT_SENSOR_NO_DATA", DISCONNECTED, "fault", "No weight data", w_msg)
        elif w_code in ("FROZEN", "IMPLAUSIBLE"):
            add("INVALID_MEASUREMENT", INVALID_MEASUREMENT, "fault", "Invalid weight measurement", w_msg)
        elif w_code in ("TARE_RESET", "CALIBRATION_UNVERIFIED"):
            add("CALIBRATION_REQUIRED", CALIBRATION_REQUIRED, "fault", "Weight calibration required", w_msg,
                w.calibration_changed_at)
        if vol["volumeStatus"] == "INVALID":
            add("INVALID_MEASUREMENT", INVALID_MEASUREMENT, "fault", "Invalid fluid estimate", vol["volumeMessage"])

        if vol["volumeStatus"] == "OK" and vol["remainingPercentage"] <= fs["lowFluidThresholdPercent"]:
            add("LOW_FLUID", LOW_FLUID, "warning", "Low fluid",
                f"About {vol['remainingFluidMl']:.0f} mL ({vol['remainingPercentage']:.0f}%) left, at or below the "
                f"{fs['lowFluidThresholdPercent']:.0f}% threshold.")
        if d_fresh and d.status == "WAITING":
            if d.awaiting_first_drop:
                add("WAITING", WAITING, "info", "New session: waiting for first drop",
                    "Session was reset while the drip sensor reported FLOW STOPPED. The 10 s stopped-flow check "
                    "starts again after the first drop of this session.")
            else:
                add("WAITING", WAITING, "info", "Waiting for the first drop",
                    "The drip sensor is ready and has not detected a drop yet.")
        if weight_ok and vol["volumeStatus"] == "NOT_CONFIGURED":
            add("VOLUME_NOT_CONFIGURED", None, "info", "Remaining fluid not configured", vol["volumeMessage"])

        # Condition start times (kept across evaluations) -----------------------------
        if self._first_eval_at is None:
            self._first_eval_at = now
        quiet = now - self._first_eval_at < self.startup_grace
        active_codes = {a["code"] for a in alerts}
        if not quiet:  # during the start-up grace nothing is recorded, so lasting conditions log once afterwards
            for code in list(self.condition_since):
                if code not in active_codes:
                    started = self.condition_since.pop(code)
                    if code != "VOLUME_NOT_CONFIGURED":
                        self._log(now, "cleared", code, f"{_TITLES.get(code, code)} cleared",
                                  f"Lasted {_fmt_dur(now - started)}.")
            for a in alerts:
                if a["code"] not in self.condition_since:
                    self.condition_since[a["code"]] = a["since"] or now
                    if a["code"] != "VOLUME_NOT_CONFIGURED":
                        self._log(now, "raised", a["code"], a["title"], a["message"], severity=a["severity"])
        for a in alerts:
            a["since"] = iso(a["since"] or self.condition_since.get(a["code"]) or now)

        statuses = {a["status"] for a in alerts if a["status"]}
        if statuses:
            primary = next(s for s in PRIORITY if s in statuses)
        elif d_fresh and d.status == "FLOWING" and weight_ok:
            primary = NORMAL
        else:  # every non-normal case raises an alert above; this is a safety net
            primary = WAITING
        rank = {s: i for i, s in enumerate(PRIORITY)}
        alerts.sort(key=lambda a: (rank.get(a["status"], len(PRIORITY)), a["code"]))

        # Drip numbers ----------------------------------------------------------------
        if not d_fresh or d.status is None or d.status == "WAITING":
            drip_rate = None
        elif d.status == "FLOW STOPPED":
            drip_rate = 0.0
        else:
            drip_rate = d.reported_rate if d.rate_valid() else None
        avg = d.average_rate(now) if d_fresh and d.status == "FLOWING" and d.rate_valid() else None

        stopped = "FLOW_STOPPED" in active_codes
        causes = None
        if stopped:
            causes = [dict(c) for c in POSSIBLE_CAUSES]
            if vol["volumeStatus"] == "OK" and vol["remainingPercentage"] > fs["lowFluidThresholdPercent"]:
                causes[0]["note"] = f"Less likely: the weight suggests about {vol['remainingFluidMl']:.0f} mL remain."
            elif vol["volumeStatus"] != "OK":
                causes[0]["note"] = "Cannot be checked: no valid fluid estimate."

        latest_w = w.latest()
        return {
            "bedId": self.bed_id,
            "dataMode": self.data_mode,
            "timestamp": iso(now),
            "primaryStatus": primary,
            "activeAlerts": alerts,
            # weight
            "weightGrams": _round(latest_w),
            "weightDataValid": weight_ok,
            "weightStatus": w_code,
            "weightMessage": w_msg,
            "weightSensorConnected": w.port_open,
            "weightDataFresh": w.fresh(now),
            "weightLastUpdated": iso(w.last_sample_at),
            "calibrationState": w.calibration,
            "calibrationChangedAt": iso(w.calibration_changed_at),
            **vol,
            "fluid": fs,
            # flow
            "flowStatus": d.status if d_fresh else None,
            "lastReportedFlowStatus": d.status,
            "monitoringStarted": d.status in ("FLOWING", "FLOW STOPPED"),
            "firstDropDetected": (d.total_drops() or 0) > 0,
            "totalDrops": d.total_drops(),          # drops in the current session
            "sessionDrops": d.total_drops(),
            "cumulativeDrops": d.cumulative_drops(),
            "sessionId": d.session_id,
            "sessionStartedAt": iso(d.session_started_at),
            "awaitingFirstDrop": d.awaiting_first_drop,
            "deviceFlowStatus": d.raw_status if d_fresh else None,
            "deviceDropCount": d.device_drops,
            "dripRate": _round(drip_rate, 1),
            "dripRateAverage": _round(avg, 1),
            "dripRateValid": drip_rate is not None,
            "stoppedSince": iso(d.stopped_since) if stopped else None,
            "stoppedDurationSeconds": (round(now - d.stopped_since, 1) if stopped and d.stopped_since else (None if not d_fresh else 0)),
            "stopTimerRestartedAfterGap": bool(stopped and d.stop_interrupted),
            "lastDropAt": iso(d.last_drop_at),
            "secondsSinceLastDrop": round(now - d.last_drop_at, 1) if d.last_drop_at else None,
            "firmwareStopTimeoutSeconds": d.fw_stop_timeout,
            "possibleCauses": causes,
            "dripSensorConnected": d.port_open,
            "dripDataFresh": d.fresh(now),
            "dripStatus": d_code,
            "dripMessage": d_msg,
            "dripLastUpdated": iso(d.last_line_at),
            "devices": {
                "esp32": {
                    "port": w.port, "portOpen": w.port_open, "error": w.port_error,
                    "lastLineAt": iso(w.last_line_at), "restarts": w.restart_count,
                    "lastRestartAt": iso(w.last_restart_at), "lines": w.lines, "malformedLines": w.malformed,
                    "lastMalformed": w.last_malformed, "lastRawLine": w.last_raw, "hx711WarningAt": iso(w.hx711_warning_at),
                },
                "arduino": {
                    "port": d.port, "portOpen": d.port_open, "error": d.port_error,
                    "lastLineAt": iso(d.last_line_at), "restarts": d.restart_count,
                    "lastRestartAt": iso(d.last_restart_at), "lines": d.lines, "malformedLines": d.malformed,
                    "lastMalformed": d.last_malformed, "lastRawLine": d.last_raw, "dropsBeforeRestarts": d.drop_offset,
                    "sessionRestarts": d.session_restarts,
                },
            },
        }

    def tick(self, now: float) -> Dict[str, Any]:
        """Evaluate and record one history sample (call about once per second)."""
        s = self.evaluate(now)
        if self._last_history_t is None or now - self._last_history_t >= 0.95:
            self._last_history_t = now
            self.history.append({
                "t": round(now * 1000),
                "weightG": s["weightGrams"] if s["weightDataFresh"] else None,
                "volumeMl": s["remainingFluidMl"],
                "percent": s["remainingPercentage"],
                "dripRate": s["dripRate"],
                "totalDrops": s["totalDrops"] if s["dripDataFresh"] else None,
                "flowStatus": s["flowStatus"],
                "primaryStatus": s["primaryStatus"],
            })
        return s

    def _log(self, now: float, kind: str, code: str, title: str, message: str, severity: str = None):
        if severity is None:
            severity = {"raised": "warning", "cleared": "ok"}.get(kind, "info")
        self.events.appendleft({
            "id": next(_event_ids), "t": round(now * 1000), "time": iso(now), "bedId": self.bed_id,
            "kind": kind, "code": code, "severity": severity, "title": title, "message": message,
            "dataMode": self.data_mode,
        })


_TITLES = {
    "FLOW_STOPPED": "Flow stopped", "LOW_FLUID": "Low fluid", "WAITING": "Waiting for first drop",
    "DRIP_SENSOR_DISCONNECTED": "Drip sensor disconnected", "DRIP_SENSOR_NO_DATA": "No drip data",
    "WEIGHT_SENSOR_DISCONNECTED": "Weight sensor disconnected", "WEIGHT_SENSOR_NO_DATA": "No weight data",
    "INVALID_MEASUREMENT": "Invalid measurement", "CALIBRATION_REQUIRED": "Calibration required",
}


def _fmt_dur(s: float) -> str:
    s = int(max(0, s))
    h, rem = divmod(s, 3600)
    m, sec = divmod(rem, 60)
    return f"{h}h {m:02d}m {sec:02d}s" if h else f"{m}m {sec:02d}s"
