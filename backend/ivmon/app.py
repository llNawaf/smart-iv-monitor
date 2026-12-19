"""Runtime (readers, simulators, ticker) and the local HTTP API."""
from __future__ import annotations

import logging
import os
import threading
import time
from contextlib import asynccontextmanager
from typing import Any, Dict, Optional

from fastapi import Body, FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware

from .config import Config, ConfigError
from .parsers import parse_esp32_line, parse_uno_line
from .serial_reader import SerialReader, list_serial_devices
from .simulator import SCENARIOS, SimulatedBed
from .state import BedMonitor, DripChannel, WeightChannel

log = logging.getLogger("ivmon")

API_VERSION = 1


class Runtime:
    """Owns every bed monitor. All monitor access goes through self.lock."""

    def __init__(self, config: Config, start_hardware: bool = True, clock=time.time):
        self.config = config
        self.clock = clock
        self.lock = threading.RLock()
        self.mode = config.get("mode")
        self.started_at = clock()
        self.monitors: Dict[int, BedMonitor] = {}
        self.sims: Dict[int, SimulatedBed] = {}
        self.readers: Dict[str, SerialReader] = {}
        self._stop = threading.Event()
        self._ticker: Optional[threading.Thread] = None
        self._start_hardware = start_hardware
        self._malformed_logged = 0
        self._build()

    def _new_monitor(self, bed_id: int, mode: str, verified: bool) -> BedMonitor:
        c = self.config
        fluid_getter = (lambda: c.fluid("1")) if (bed_id == 1 and mode == "LIVE") else (lambda: c.fluid("sim"))
        return BedMonitor(
            bed_id, mode,
            WeightChannel(c.get("esp32"), c.get("weight"), calibration_verified=verified),
            DripChannel(c.get("arduino")),
            fluid_getter,
            below_empty_tolerance_g=c.get("weight", "belowEmptyToleranceG"),
            history_seconds=int(c.get("historySeconds")),
        )

    def _build(self):
        c = self.config
        live = self.mode == "live"
        self.monitors[1] = self._new_monitor(1, "LIVE" if live else "SIMULATION",
                                             verified=bool(c.get("weight", "calibrationVerifiedAtStartup")) if live else True)
        if not live:
            self.sims[1] = SimulatedBed(self.monitors[1], c.fluid("sim"), scenario="normal", start_pct=0.72, seed=1)
        starts = {"flow_stopped": 0.46, "low_fluid": 0.14, "normal": 0.68}
        for bid_s, spec in (c.get("demoBeds") or {}).items():
            bid = int(bid_s)
            scenario = spec.get("scenario", "normal")
            self.monitors[bid] = self._new_monitor(bid, "SIMULATION", verified=True)
            self.sims[bid] = SimulatedBed(self.monitors[bid], c.fluid("sim"), scenario=scenario,
                                          start_pct=spec.get("startPercent", starts.get(scenario, 0.6)) ,
                                          drops_per_min=spec.get("dropsPerMin", 55 + 5 * bid), seed=bid)

    # -- lifecycle ------------------------------------------------------------------------
    def start(self):
        if self.mode == "live" and self._start_hardware:
            self._start_readers()
        self._ticker = threading.Thread(target=self._tick_loop, name="ticker", daemon=True)
        self._ticker.start()
        log.info("Backend running in %s mode. Beds: %s", self.mode.upper(),
                 ", ".join(f"{b}={m.data_mode}" for b, m in sorted(self.monitors.items())))

    def stop(self):
        self._stop.set()
        for r in self.readers.values():
            r.stop()
        for r in self.readers.values():
            r.join(timeout=3)
        if self._ticker:
            self._ticker.join(timeout=3)
        log.info("Backend stopped cleanly")

    def _start_readers(self):
        m = self.monitors[1]
        claimed = lambda me: (lambda: {r.current_port for n, r in self.readers.items() if n != me and r.current_port})  # noqa: E731

        foreign = {"esp32": 0, "arduino": 0}

        def esp_line(raw, now):
            if parse_uno_line(raw).kind == "drip":  # Arduino output on the ESP32 port: wrong device
                foreign["esp32"] += 1
                if foreign["esp32"] == 3:
                    with self.lock:
                        m.set_weight_port(False, now, self.readers["esp32"].current_port,
                                          "This port is sending Arduino UNO data, not ESP32 weight data. Check the ports in backend/config.json.")
                return
            foreign["esp32"] = 0
            p = parse_esp32_line(raw)
            with self.lock:
                m.feed_weight(p, now)
            self._log_line("ESP32", p)

        def uno_line(raw, now):
            if parse_esp32_line(raw).kind == "weight":  # ESP32 output on the UNO port: wrong device
                foreign["arduino"] += 1
                if foreign["arduino"] == 3:
                    with self.lock:
                        m.set_drip_port(False, now, self.readers["arduino"].current_port,
                                        "This port is sending ESP32 weight data, not Arduino UNO drip data. Check the ports in backend/config.json.")
                return
            foreign["arduino"] = 0
            p = parse_uno_line(raw)
            with self.lock:
                m.feed_drip(p, now)
            self._log_line("UNO", p)

        def esp_port(open_, port, err, now):
            with self.lock:
                m.set_weight_port(open_, now, port, err)

        def uno_port(open_, port, err, now):
            with self.lock:
                m.set_drip_port(open_, now, port, err)

        # Arduino first: its USB IDs are unambiguous, so "auto" can never hand the ESP32 port to it.
        self.readers["arduino"] = SerialReader("Arduino UNO", self.config.get("arduino"), self.config.get("reconnect"),
                                               uno_line, uno_port, claimed("arduino"))
        self.readers["esp32"] = SerialReader("ESP32", self.config.get("esp32"), self.config.get("reconnect"),
                                             esp_line, esp_port, claimed("esp32"))
        for r in self.readers.values():
            r.start()

    def _log_line(self, device: str, p):
        if p.kind == "malformed" and self._malformed_logged < 50:
            self._malformed_logged += 1
            log.warning("%s malformed line ignored: %r (%s)", device, p.raw[:80], p.error)
        elif p.kind in ("boot", "tare", "hx711_missing"):
            log.warning("%s: %s", device, p.raw)
        elif p.kind == "drip":
            log.debug("UNO: %s", p.raw)

    def _tick_loop(self):
        last_status: Dict[int, str] = {}
        while not self._stop.is_set():
            now = self.clock()
            with self.lock:
                for bid, sim in self.sims.items():
                    sim.step(now)
                for bid, mon in self.monitors.items():
                    s = mon.tick(now)
                    if last_status.get(bid) != s["primaryStatus"]:
                        last_status[bid] = s["primaryStatus"]
                        level = logging.INFO if mon.data_mode == "LIVE" else logging.DEBUG
                        log.log(level, "Bed %s (%s) status -> %s %s", bid, mon.data_mode, s["primaryStatus"],
                                [a["code"] for a in s["activeAlerts"]])
            self._stop.wait(0.25)

    # -- session / reconnect ----------------------------------------------------------------
    def reset_session(self) -> Dict[str, Any]:
        """Backend-owned new monitoring session for Bed 1. Hardware and settings are not touched."""
        now = self.clock()
        with self.lock:
            m = self.monitors[1]
            info = m.reset_session(now)
            log.info("Bed 1: new monitoring session #%s started (device status was %s)", info["sessionId"], info["deviceStatusAtReset"])
            return {**info, "bed": m.evaluate(now)}

    def reconnect_devices(self, force: bool = False, wait_seconds: float = 8.0) -> Dict[str, Any]:
        """Re-discover and re-open the USB devices. Healthy connections are left alone unless force=True,
        because re-opening the ESP32 port is the one operation that could (if the board resets) re-run tare()."""
        if self.mode != "live" or not self.readers:
            raise HTTPException(409, "No USB hardware in simulation mode.")
        m = self.monitors[1]
        chans = {"esp32": ("ESP32", m.weight), "arduino": ("Arduino UNO", m.drip)}
        t0 = self.clock()
        before, healthy = {}, {}
        with self.lock:
            for key, (_, ch) in chans.items():
                before[key] = ch.restart_count
                healthy[key] = ch.fresh(t0) and self.readers[key].current_port is not None and os.path.exists(self.readers[key].current_port)
        todo = [k for k in chans if force or not healthy[k]]
        for k in todo:
            self.readers[k].request_reconnect()
        deadline = time.time() + wait_seconds
        done = {k: k not in todo for k in chans}
        while time.time() < deadline and not all(done.values()):
            time.sleep(0.2)
            with self.lock:
                for k in todo:
                    ch = chans[k][1]
                    if ch.port_open and ch.last_line_at is not None and ch.last_line_at >= t0:
                        done[k] = True
        result = {}
        with self.lock:
            now = self.clock()
            for k, (label, ch) in chans.items():
                restarted = ch.restart_count > before[k]
                if k not in todo:
                    status, msg = "already_connected", f"{label} is already connected on {ch.port} and sending data. Nothing was reopened."
                elif done[k]:
                    status = "reconnected"
                    msg = f"{label} reconnected on {ch.port} and is sending data."
                    if restarted and k == "esp32":
                        msg += " The ESP32 restarted, so its weight calibration must be confirmed again."
                    if restarted and k == "arduino":
                        msg += " The UNO restarted (normal when its port opens); the session drop count is kept."
                else:
                    status = "failed"
                    msg = ch.port_error or f"{label} did not send data within {wait_seconds:.0f} s."
                result[k] = {"status": status, "ok": status != "failed", "port": ch.port if ch.port_open else None,
                             "restarted": restarted, "message": msg}
            bed = m.evaluate(now)
        ok = all(r["ok"] for r in result.values())
        log.info("Reconnect devices: %s", {k: v["status"] for k, v in result.items()})
        return {"ok": ok, "devices": result, "calibrationState": bed["calibrationState"], "bed": bed,
                "message": "Both devices are connected and sending data." if ok else
                           " ".join(r["message"] for r in result.values() if not r["ok"])}

    # -- API helpers ----------------------------------------------------------------------
    def snapshot(self) -> Dict[str, Any]:
        now = self.clock()
        with self.lock:
            beds = [self.monitors[b].evaluate(now) for b in sorted(self.monitors)]
            for b in beds:
                sim = self.sims.get(b["bedId"])
                b["simulation"] = {"scenario": sim.scenario, "speed": sim.speed} if sim else None
        return {
            "apiVersion": API_VERSION,
            "mode": self.mode.upper(),
            "serverTime": beds[0]["timestamp"] if beds else None,
            "beds": beds,
            "simulationScenarios": SCENARIOS,
            "clinicalDisclaimer": "Educational prototype. Not a certified medical device; thresholds and alerts are not clinically validated.",
        }

    def monitor(self, bed_id: int) -> BedMonitor:
        if bed_id not in self.monitors:
            raise HTTPException(404, f"Bed {bed_id} does not exist")
        return self.monitors[bed_id]


def create_app(config: Optional[Config] = None, start_hardware: bool = True, runtime: Optional[Runtime] = None) -> FastAPI:
    config = config or (runtime.config if runtime else Config.load())
    rt = runtime or Runtime(config, start_hardware=start_hardware)

    @asynccontextmanager
    async def lifespan(_app):
        rt.start()
        try:
            yield
        finally:
            rt.stop()

    app = FastAPI(title="Smart IV Monitor backend", version="1.0", lifespan=lifespan)
    app.state.runtime = rt
    app.add_middleware(
        CORSMiddleware,
        allow_origins=config.get("corsOrigins"),
        allow_methods=["GET", "POST", "PATCH"],
        allow_headers=["Content-Type"],
    )

    @app.get("/api/health")
    def health():
        return {"ok": True, "mode": rt.mode.upper(), "uptimeSeconds": round(rt.clock() - rt.started_at, 1)}

    @app.get("/api/state")
    def state():
        return rt.snapshot()

    @app.get("/api/beds/{bed_id}")
    def bed(bed_id: int):
        m = rt.monitor(bed_id)
        with rt.lock:
            return m.evaluate(rt.clock())

    @app.get("/api/beds/{bed_id}/history")
    def history(bed_id: int, since: Optional[int] = None):
        m = rt.monitor(bed_id)
        with rt.lock:
            rows = list(m.history)
        if since is not None:
            rows = [r for r in rows if r["t"] > since]
        return {"bedId": bed_id, "dataMode": m.data_mode, "history": rows}

    @app.get("/api/events")
    def events(limit: int = 200):
        with rt.lock:
            rows = [e for m in rt.monitors.values() for e in m.events]
        rows.sort(key=lambda e: (e["t"], e["id"]), reverse=True)
        return {"events": rows[: max(1, min(limit, 1000))]}

    @app.post("/api/beds/{bed_id}/calibration")
    def calibration(bed_id: int, body: Dict[str, Any] = Body(...)):
        m = rt.monitor(bed_id)
        action = body.get("action")
        with rt.lock:
            if action == "confirm":
                m.confirm_calibration(rt.clock())
            elif action == "revoke":
                m.revoke_calibration(rt.clock())
            else:
                raise HTTPException(400, "action must be 'confirm' or 'revoke'")
            return m.evaluate(rt.clock())

    @app.post("/api/beds/{bed_id}/session/reset")
    def reset_session(bed_id: int):
        if bed_id != 1:
            raise HTTPException(409, "Only Bed 01 has a monitoring session to reset.")
        return rt.reset_session()

    @app.post("/api/session/reset")
    def reset_session_default():
        return rt.reset_session()

    @app.post("/api/devices/reconnect")
    def reconnect(body: Dict[str, Any] = Body(default={})):
        return rt.reconnect_devices(force=bool(body.get("force")))

    @app.patch("/api/beds/1/settings")
    def update_settings(body: Dict[str, Any] = Body(...)):
        if rt.monitors[1].data_mode != "LIVE":
            raise HTTPException(409, "Bed 1 is simulated in this mode; its fluid settings are fixed simulation values.")
        try:
            fluid = rt.config.update_bed1(body)
        except ConfigError as e:
            raise HTTPException(400, str(e)) from e
        with rt.lock:
            rt.monitors[1]._log(rt.clock(), "info", "SETTINGS", "Bed 1 fluid settings changed",
                                ", ".join(f"{k} = {v}" for k, v in body.items()))
        return {"fluid": fluid}

    @app.post("/api/beds/{bed_id}/simulation")
    def simulation(bed_id: int, body: Dict[str, Any] = Body(...)):
        m = rt.monitor(bed_id)
        if m.data_mode != "SIMULATION" or bed_id not in rt.sims:
            raise HTTPException(409, f"Bed {bed_id} shows live hardware data; simulation controls are disabled for it.")
        sim = rt.sims[bed_id]
        with rt.lock:
            try:
                if "scenario" in body:
                    sim.set_scenario(body["scenario"], rt.clock())
                if "speed" in body:
                    speed = float(body["speed"])
                    if not 0.1 <= speed <= 120:
                        raise ValueError("speed must be between 0.1 and 120")
                    sim.speed = speed
            except (ValueError, TypeError) as e:
                raise HTTPException(400, str(e)) from e
            return {"scenario": sim.scenario, "speed": sim.speed, "bed": m.evaluate(rt.clock())}

    @app.get("/api/devices")
    def devices():
        with rt.lock:
            ports = {k: r.current_port for k, r in rt.readers.items()}
        return {"mode": rt.mode.upper(), "serialPorts": list_serial_devices(), "readerPorts": ports}

    return app
