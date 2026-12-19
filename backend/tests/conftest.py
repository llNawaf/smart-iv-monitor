import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from ivmon.config import Config  # noqa: E402
from ivmon.parsers import parse_esp32_line, parse_uno_line  # noqa: E402
from ivmon.state import BedMonitor, DripChannel, WeightChannel  # noqa: E402

T0 = 1_700_000_000.0


class Bed:
    """Test harness: a live-style bed fed with raw serial text at explicit times."""

    def __init__(self, fluid=None, verified=True, ports_open=True):
        cfg = Config.defaults()
        self.fluid = {"emptyBagWeightG": 30.0, "initialVolumeMl": 500.0, "fluidDensityGPerMl": 1.0,
                      "lowFluidThresholdPercent": 20.0, "fluidName": "Water"}
        if fluid is not None:
            self.fluid.update(fluid)
        self.m = BedMonitor(1, "LIVE", WeightChannel(cfg.get("esp32"), cfg.get("weight"), verified),
                            DripChannel(cfg.get("arduino")), lambda: dict(self.fluid),
                            startup_grace_seconds=0)
        self.t = T0
        if ports_open:
            self.m.set_weight_port(True, self.t, "/dev/cu.test-esp32")
            self.m.set_drip_port(True, self.t, "/dev/cu.test-uno")

    def w(self, grams, dt=0.0):
        self.t += dt
        self.m.feed_weight(parse_esp32_line(f"Weight: {grams:.2f} g"), self.t)

    def esp(self, text, dt=0.0):
        self.t += dt
        self.m.feed_weight(parse_esp32_line(text), self.t)

    def d(self, drops, rate, status, dt=0.0):
        self.t += dt
        self.m.feed_drip(parse_uno_line(f"Drops: {drops} | Rate: {rate:.1f} drops/min | Status: {status}"), self.t)

    def uno(self, text, dt=0.0):
        self.t += dt
        self.m.feed_drip(parse_uno_line(text), self.t)

    def state(self, dt=0.0):
        self.t += dt
        return self.m.evaluate(self.t)

    def flowing(self, grams=430.0, drops=10, rate=60.0):
        """Fresh weight + a FLOWING line with enough drops for a trusted rate."""
        self.w(grams)
        self.d(0, 0, "WAITING")
        self.d(drops, rate, "FLOWING", dt=0.5)
        self.w(grams + 0.1)


@pytest.fixture
def bed():
    return Bed()


def codes(state):
    return [a["code"] for a in state["activeAlerts"]]
