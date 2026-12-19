"""Parsers for the two existing firmwares' serial output.

ESP32 (load cell + HX711), observed on the real device:
    Weight: 437.24 g
    ...plus a boot banner after every reset:
    rst:0x1 (POWERON_RESET),boot:0x17 (SPI_FAST_FLASH_BOOT)
    Smart IV Monitoring System
    Starting...
    Tare completed!
    Ready to measure weight.
    HX711 not detected!

Arduino UNO (laser + LDR on D7), observed on the real device:
    Smart IV Monitor Ready
    Drops: 29 | Rate: 89.3 drops/min | Status: FLOWING

Parsers are pure functions: they never raise on bad input, they return a
ParsedLine whose `kind` says what was recognised.
"""
from __future__ import annotations

import math
import re
from dataclasses import dataclass
from typing import Optional

FLOW_STATUSES = ("WAITING", "FLOWING", "FLOW STOPPED")

_WEIGHT_RE = re.compile(r"^\s*Weight:\s*(?P<v>[-+]?\d+(?:\.\d+)?)\s*g\s*$", re.IGNORECASE)
_DRIP_RE = re.compile(
    r"^\s*Drops:\s*(?P<drops>\d+)\s*\|\s*Rate:\s*(?P<rate>[-+]?\d+(?:\.\d+)?)\s*drops/min\s*\|\s*Status:\s*(?P<status>[A-Z ]+?)\s*$",
    re.IGNORECASE,
)

# Lines that only appear when the ESP32 (re)boots. Seeing any of them means the
# firmware ran setup() again, which includes scale.tare().
ESP32_BOOT_MARKERS = ("rst:", "ets ", "Smart IV Monitoring System", "Starting...", "Ready to measure weight")
ESP32_TARE_MARKER = "Tare completed"
ESP32_HX711_MISSING = "HX711 not detected"
UNO_BOOT_MARKER = "Smart IV Monitor Ready"


@dataclass(frozen=True)
class ParsedLine:
    kind: str  # 'weight' | 'drip' | 'boot' | 'tare' | 'hx711_missing' | 'ignored' | 'malformed'
    weight_g: Optional[float] = None
    drops: Optional[int] = None
    rate: Optional[float] = None
    status: Optional[str] = None
    raw: str = ""
    error: Optional[str] = None


def _clean(line) -> str:
    if isinstance(line, bytes):
        line = line.decode("utf-8", "replace")
    return line.replace("\x00", "").strip()


def parse_esp32_line(line) -> ParsedLine:
    text = _clean(line)
    if not text:
        return ParsedLine("ignored", raw=text)
    m = _WEIGHT_RE.match(text)
    if m:
        v = float(m.group("v"))
        if not math.isfinite(v):
            return ParsedLine("malformed", raw=text, error="non-finite weight")
        return ParsedLine("weight", weight_g=v, raw=text)
    if ESP32_HX711_MISSING in text:
        return ParsedLine("hx711_missing", raw=text)
    if ESP32_TARE_MARKER in text:
        return ParsedLine("tare", raw=text)
    if any(text.startswith(mk) or mk in text for mk in ESP32_BOOT_MARKERS):
        return ParsedLine("boot", raw=text)
    if text.lower().startswith("weight"):
        return ParsedLine("malformed", raw=text, error="unrecognised weight format")
    # Boot ROM noise (load:0x..., entry 0x..., mode:DIO ...) and anything else.
    return ParsedLine("ignored", raw=text)


def parse_uno_line(line) -> ParsedLine:
    text = _clean(line)
    if not text:
        return ParsedLine("ignored", raw=text)
    if UNO_BOOT_MARKER in text:
        return ParsedLine("boot", raw=text)
    m = _DRIP_RE.match(text)
    if m:
        status = " ".join(m.group("status").upper().split())
        if status not in FLOW_STATUSES:
            return ParsedLine("malformed", raw=text, error=f"unknown status {status!r}")
        rate = float(m.group("rate"))
        if not math.isfinite(rate) or rate < 0:
            return ParsedLine("malformed", raw=text, error="invalid rate")
        return ParsedLine("drip", drops=int(m.group("drops")), rate=rate, status=status, raw=text)
    if text.lower().startswith("drops"):
        return ParsedLine("malformed", raw=text, error="unrecognised drip format")
    return ParsedLine("ignored", raw=text)
