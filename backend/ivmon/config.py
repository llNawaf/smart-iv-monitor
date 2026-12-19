"""Configuration: defaults, loading from backend/config.json, and validated updates.

Nothing here invents calibration data. Values that must be measured on the real
setup (empty supported bag weight, initial volume) default to None, which the
monitor reports as "not configured" instead of guessing.
"""
from __future__ import annotations

import copy
import json
import logging
import os
import threading
from pathlib import Path
from typing import Any, Dict, Optional

log = logging.getLogger("ivmon.config")

BACKEND_DIR = Path(__file__).resolve().parent.parent
DEFAULT_CONFIG_PATH = BACKEND_DIR / "config.json"

# Per-bed fluid settings. Shared by the live bed and the simulated beds.
FLUID_DEFAULTS: Dict[str, Any] = {
    "emptyBagWeightG": None,       # measured weight of the empty bag + anything not tared away; None = unknown
    "initialVolumeMl": None,       # volume when the infusion started; None = unknown
    "fluidDensityGPerMl": 1.0,     # water / saline approximation (assumption, configurable)
    "lowFluidThresholdPercent": 20.0,
    "fluidName": "Water (demo)",
}

DEFAULTS: Dict[str, Any] = {
    "mode": "live",  # 'live': Bed 1 reads the USB devices · 'simulation': Bed 1 is simulated
    "host": "127.0.0.1",
    "port": 8000,
    "corsOrigins": [
        "http://localhost:5173", "http://127.0.0.1:5173",
        "http://localhost:4173", "http://127.0.0.1:4173",
    ],
    "esp32": {
        "port": "auto",            # e.g. "/dev/cu.usbserial-0001" or "auto"
        "baudrate": 115200,
        # USB VID:PID pairs tried by "auto" (CP210x, CH340, CH9102, FTDI)
        "usbIds": ["10c4:ea60", "1a86:7523", "1a86:55d4", "0403:6001"],
        "staleAfterSeconds": 5.0,
        "frozenAfterSeconds": 30.0,  # identical weight value for this long = HX711 not updating
        "minSampleIntervalSeconds": 1.0,
    },
    "arduino": {
        "port": "auto",            # e.g. "/dev/cu.usbmodem1301" or "auto"
        "baudrate": 115200,
        "usbIds": ["2341:0043", "2341:0001", "2341:0243", "2a03:0043", "2341:0069", "2341:1002"],
        "staleAfterSeconds": 3.0,
        "firmwareStopTimeoutSeconds": 10.0,  # matches the UNO firmware; used only for display text
    },
    "reconnect": {"initialDelaySeconds": 1.0, "maxDelaySeconds": 10.0},
    "weight": {
        # The ESP32 firmware tares in setup(). The backend cannot know whether that
        # happened with an empty hook, so the weight starts unverified unless this is true.
        "calibrationVerifiedAtStartup": False,
        "negativeToleranceG": 15.0,   # readings below -this are a measurement problem, not "empty"
        "maxPlausibleG": 5500.0,      # 5 kg load cell + margin
        "belowEmptyToleranceG": 15.0, # fluid weight below -this = inconsistent configuration
    },
    "bed1": dict(FLUID_DEFAULTS),
    "demoBeds": {
        "2": {"scenario": "flow_stopped"},
        "3": {"scenario": "low_fluid"},
        "4": {"scenario": "normal"},
    },
    # Fluid settings used by every simulated bed (values for the simulation only).
    "simulationFluid": {
        "emptyBagWeightG": 32.0,
        "initialVolumeMl": 500.0,
        "fluidDensityGPerMl": 1.0,
        "lowFluidThresholdPercent": 20.0,
        "fluidName": "0.9% NaCl (simulated)",
    },
    "historySeconds": 1800,
}

EDITABLE_FLUID_KEYS = set(FLUID_DEFAULTS)


def _merge(base: Dict[str, Any], over: Dict[str, Any]) -> Dict[str, Any]:
    out = copy.deepcopy(base)
    for k, v in (over or {}).items():
        if isinstance(v, dict) and isinstance(out.get(k), dict):
            out[k] = _merge(out[k], v)
        else:
            out[k] = v
    return out


class ConfigError(ValueError):
    pass


def validate_fluid(patch: Dict[str, Any]) -> Dict[str, Any]:
    """Validates a partial fluid-settings update. None clears a value (back to 'unknown')."""
    out: Dict[str, Any] = {}
    for k, v in patch.items():
        if k not in EDITABLE_FLUID_KEYS:
            raise ConfigError(f"Unknown setting: {k}")
        if k == "fluidName":
            if not isinstance(v, str) or not (0 < len(v.strip()) <= 40):
                raise ConfigError("fluidName must be 1–40 characters")
            out[k] = v.strip()
            continue
        if v is None:
            if k in ("fluidDensityGPerMl", "lowFluidThresholdPercent"):
                raise ConfigError(f"{k} is required")
            out[k] = None
            continue
        if isinstance(v, bool) or not isinstance(v, (int, float)):
            raise ConfigError(f"{k} must be a number")
        v = float(v)
        if k == "emptyBagWeightG" and not (0 <= v <= 2000):
            raise ConfigError("emptyBagWeightG must be between 0 and 2000 g")
        if k == "initialVolumeMl" and not (1 <= v <= 5000):
            raise ConfigError("initialVolumeMl must be between 1 and 5000 mL")
        if k == "fluidDensityGPerMl" and not (0.5 <= v <= 2.0):
            raise ConfigError("fluidDensityGPerMl must be between 0.5 and 2.0")
        if k == "lowFluidThresholdPercent" and not (1 <= v <= 90):
            raise ConfigError("lowFluidThresholdPercent must be between 1 and 90")
        out[k] = v
    return out


class Config:
    """Thread-safe config holder. Only the Bed 1 fluid settings are written back to disk."""

    def __init__(self, data: Dict[str, Any], path: Optional[Path] = None):
        self._data = data
        self.path = path
        self._lock = threading.Lock()

    @classmethod
    def load(cls, path: Optional[Path] = None, overrides: Optional[Dict[str, Any]] = None) -> "Config":
        path = Path(path or os.environ.get("IVMON_CONFIG", DEFAULT_CONFIG_PATH))
        file_data: Dict[str, Any] = {}
        if path.exists():
            try:
                file_data = json.loads(path.read_text())
            except (OSError, json.JSONDecodeError) as e:
                raise ConfigError(f"Could not read {path}: {e}") from e
            log.info("Loaded config from %s", path)
        else:
            log.info("No %s found, using defaults (copy config.example.json to customise)", path.name)
        data = _merge(DEFAULTS, file_data)
        data = _merge(data, overrides or {})
        data["bed1"] = _merge(FLUID_DEFAULTS, validate_fluid({k: v for k, v in data["bed1"].items() if k in EDITABLE_FLUID_KEYS}))
        if data["mode"] not in ("live", "simulation"):
            raise ConfigError("mode must be 'live' or 'simulation'")
        return cls(data, path)

    @classmethod
    def defaults(cls, **overrides) -> "Config":
        return cls(_merge(DEFAULTS, overrides), None)

    def get(self, *keys, default=None):
        with self._lock:
            node: Any = self._data
            for k in keys:
                if not isinstance(node, dict) or k not in node:
                    return default
                node = node[k]
            return copy.deepcopy(node)

    def fluid(self, bed_id: str) -> Dict[str, Any]:
        return self.get("bed1") if bed_id == "1" else self.get("simulationFluid")

    def update_bed1(self, patch: Dict[str, Any]) -> Dict[str, Any]:
        clean = validate_fluid(patch)
        with self._lock:
            self._data["bed1"].update(clean)
            result = copy.deepcopy(self._data["bed1"])
            self._save_locked()
        return result

    def _save_locked(self):
        if not self.path:
            return
        try:
            on_disk = json.loads(self.path.read_text()) if self.path.exists() else {}
        except (OSError, json.JSONDecodeError):
            on_disk = {}
        on_disk["bed1"] = self._data["bed1"]
        tmp = self.path.with_suffix(".json.tmp")
        tmp.write_text(json.dumps(on_disk, indent=2) + "\n")
        tmp.replace(self.path)
        log.info("Saved Bed 1 fluid settings to %s", self.path)
