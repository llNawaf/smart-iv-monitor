"""Simulated devices for demo beds and for Bed 1 in simulation mode.

The simulator does not produce dashboard values directly. It emulates the two
firmwares and emits the same serial text lines they print, which then go through
the same parsers and BedMonitor logic as real hardware. So every simulated state
is detected by the real rules.
"""
from __future__ import annotations

import random
from typing import Optional

from .parsers import parse_esp32_line, parse_uno_line
from .state import BedMonitor

SCENARIOS = {
    "normal": "Normal flow",
    "low_fluid": "Low fluid",
    "flow_stopped": "Flow stopped",
    "resume": "Resume flow",
    "waiting": "Drip sensor restarted (waiting)",
    "weight_disconnected": "ESP32 disconnected",
    "drip_disconnected": "Arduino UNO disconnected",
    "stale": "Stale data (devices silent)",
    "invalid_calibration": "ESP32 restart (tare reset)",
    "reset": "Reset simulation",
}


class UnoFirmwareModel:
    """Re-implements the UNO firmware's counting rules (per the project description)."""

    MIN_INTERVAL_MS = 100
    STOP_TIMEOUT_S = 10.0

    def __init__(self):
        self.reset()

    def reset(self):
        self.drops = 0
        self.last_drop: Optional[float] = None
        self.prev_drop: Optional[float] = None
        self.rate = 0.0

    def drop(self, t: float):
        if self.last_drop is not None and (t - self.last_drop) * 1000 < self.MIN_INTERVAL_MS:
            return
        self.prev_drop, self.last_drop = self.last_drop, t
        self.drops += 1
        if self.prev_drop is not None:
            self.rate = 60.0 / (self.last_drop - self.prev_drop)

    def line(self, now: float) -> str:
        if self.last_drop is None:
            status, rate = "WAITING", 0.0
        elif now - self.last_drop >= self.STOP_TIMEOUT_S:
            status, rate = "FLOW STOPPED", 0.0
        else:
            status, rate = "FLOWING", self.rate
        return f"Drops: {self.drops} | Rate: {rate:.1f} drops/min | Status: {status}"


class SimulatedBed:
    """Drives one BedMonitor with emulated ESP32 + UNO output."""

    def __init__(self, monitor: BedMonitor, fluid: dict, scenario: str = "normal", start_pct: float = 0.68,
                 drops_per_min: float = 60.0, drop_factor: float = 20.0, seed: Optional[int] = None):
        self.m = monitor
        self.fluid = fluid
        self.rng = random.Random(seed)
        self.drop_factor = drop_factor  # gtt/mL of the giving set
        self.base_dpm = drops_per_min
        self.start_pct = start_pct
        self.speed = 1.0
        self.uno = UnoFirmwareModel()
        self.scenario = "normal"
        self._init_state()
        self._initial_scenario = scenario
        self.started = False

    def _init_state(self):
        self.volume_ml = self.fluid["initialVolumeMl"] * self.start_pct
        self.flowing = True
        self.weight_port = True
        self.drip_port = True
        self.weight_silent = False
        self.drip_silent = False
        self.tare_offset_g = 0.0  # set when the simulated ESP32 "restarts" with the bag hanging
        self.next_drop_at: Optional[float] = None
        self.next_weight_line = 0.0
        self.next_drip_line = 0.0
        self.last_t: Optional[float] = None

    # -- control -------------------------------------------------------------------------
    def set_scenario(self, name: str, now: float):
        if name not in SCENARIOS:
            raise ValueError(f"Unknown scenario: {name}")
        if name == "reset":
            self.uno.reset()
            self._init_state()
            self._emit_drip("Smart IV Monitor Ready", now)  # same path as a real UNO reset
            self.m.confirm_calibration(now)
            name = "normal"
        self.weight_port = name != "weight_disconnected"
        self.drip_port = name != "drip_disconnected"
        self.weight_silent = self.drip_silent = name == "stale"
        if name in ("normal", "resume", "low_fluid"):
            self.flowing = True
            if self.next_drop_at is None or self.next_drop_at < now:
                self.next_drop_at = now + 0.2
        if name == "low_fluid":
            self.volume_ml = min(self.volume_ml, self.fluid["initialVolumeMl"] * 0.14)
        if name == "flow_stopped":
            self.flowing = False
            if self.uno.last_drop is None:
                # The firmware only reports FLOW STOPPED after a first drop; give it drops
                # that ended more than its 10 s timeout ago, as if flow had just stopped.
                for k in range(5, 0, -1):
                    self.uno.drop(now - 10.5 - k)
        if name == "waiting":
            self.uno.reset()
            self.flowing = False
            self._emit_drip("Smart IV Monitor Ready", now)
        if name == "invalid_calibration":
            # The firmware tares at boot: whatever hangs on the hook becomes "zero".
            self.tare_offset_g = self._gross_weight()
            for line in ("rst:0x1 (POWERON_RESET),boot:0x17 (SPI_FAST_FLASH_BOOT)", "Smart IV Monitoring System",
                         "Starting...", "Tare completed!", "Ready to measure weight."):
                self._emit_weight(line, now)
        self.m.set_weight_port(self.weight_port, now, port="SIMULATED")
        self.m.set_drip_port(self.drip_port, now, port="SIMULATED")
        self.scenario = "normal" if name == "resume" else name

    # -- emulation -----------------------------------------------------------------------
    def _gross_weight(self) -> float:
        return self.fluid["emptyBagWeightG"] + self.volume_ml * self.fluid["fluidDensityGPerMl"]

    def _emit_weight(self, line: str, now: float):
        self.m.feed_weight(parse_esp32_line(line), now)

    def _emit_drip(self, line: str, now: float):
        self.m.feed_drip(parse_uno_line(line), now)

    def step(self, now: float):
        if not self.started:
            self.started = True
            self.m.confirm_calibration(now)
            self.set_scenario(self._initial_scenario, now)
            self.next_drop_at = now + 0.5
        dt = 0.0 if self.last_t is None else max(0.0, now - self.last_t)
        self.last_t = now

        # Drops (head pressure falls slightly as the bag empties)
        if self.flowing and self.volume_ml > 0 and self.next_drop_at is not None:
            while self.next_drop_at <= now:
                self.uno.drop(self.next_drop_at)
                self.volume_ml = max(0.0, self.volume_ml - (1.0 / self.drop_factor) * self.speed)
                level = self.volume_ml / self.fluid["initialVolumeMl"]
                dpm = self.base_dpm * (0.85 + 0.15 * level)
                self.next_drop_at += max(0.15, self.rng.gauss(60.0 / dpm, 0.03))
                if self.volume_ml <= 0:
                    break
        elif not self.flowing:
            self.next_drop_at = None

        if self.drip_port and not self.drip_silent and now >= self.next_drip_line:
            self.next_drip_line = now + 0.5
            self._emit_drip(self.uno.line(now), now)
        if self.weight_port and not self.weight_silent and now >= self.next_weight_line:
            self.next_weight_line = now + 1.0
            w = self._gross_weight() - self.tare_offset_g + self.rng.gauss(0, 0.25)
            self._emit_weight(f"Weight: {w:.2f} g", now)
