"""Simulation scenarios and the HTTP API (requirements 18, 19 and the API contract)."""
import pytest
from fastapi.testclient import TestClient

from conftest import T0, codes
from ivmon.app import Runtime, create_app
from ivmon.config import Config
from ivmon.simulator import SimulatedBed, UnoFirmwareModel


class FakeClock:
    def __init__(self):
        self.t = T0

    def __call__(self):
        return self.t


def run(rt, clock, seconds, step=0.25):
    for _ in range(int(seconds / step)):
        clock.t += step
        for s in rt.sims.values():
            s.step(clock.t)
        for m in rt.monitors.values():
            m.tick(clock.t)


@pytest.fixture
def sim():
    clock = FakeClock()
    rt = Runtime(Config.defaults(mode="simulation"), start_hardware=False, clock=clock)
    run(rt, clock, 15)
    return rt, clock


def bed(rt, n):
    return next(b for b in rt.snapshot()["beds"] if b["bedId"] == n)


def test_uno_model_matches_firmware_rules():
    u = UnoFirmwareModel()
    assert u.line(0).endswith("WAITING")
    u.drop(1.0)
    u.drop(1.05)  # < 100 ms: rejected like the firmware's debounce
    u.drop(2.0)
    assert u.drops == 2 and "Rate: 60.0" in u.line(2.1) and u.line(2.1).endswith("FLOWING")
    assert u.line(12.0).endswith("FLOW STOPPED") and "Rate: 0.0" in u.line(12.0)


def test_demo_beds_show_their_scenarios(sim):
    rt, _ = sim
    assert bed(rt, 2)["primaryStatus"] == "FLOW_STOPPED"
    assert bed(rt, 3)["primaryStatus"] == "LOW_FLUID"
    assert bed(rt, 4)["primaryStatus"] == "NORMAL"


def test_every_simulated_bed_is_labelled(sim):  # req 18
    rt, _ = sim
    snap = rt.snapshot()
    assert snap["mode"] == "SIMULATION"
    assert all(b["dataMode"] == "SIMULATION" for b in snap["beds"])


@pytest.mark.parametrize("scenario,expected", [
    ("flow_stopped", "FLOW_STOPPED"),
    ("low_fluid", "LOW_FLUID"),
    ("waiting", "WAITING"),
    ("weight_disconnected", "DISCONNECTED"),
    ("drip_disconnected", "DISCONNECTED"),
    ("stale", "DISCONNECTED"),
    ("invalid_calibration", "CALIBRATION_REQUIRED"),
])
def test_simulation_scenarios(sim, scenario, expected):
    rt, clock = sim
    rt.sims[1].set_scenario(scenario, clock.t)
    run(rt, clock, 12)
    assert bed(rt, 1)["primaryStatus"] == expected


def test_resume_after_stop_and_reset(sim):
    rt, clock = sim
    rt.sims[1].set_scenario("flow_stopped", clock.t)
    run(rt, clock, 12)
    stopped = bed(rt, 1)["stoppedDurationSeconds"]
    assert stopped and stopped > 0
    rt.sims[1].set_scenario("resume", clock.t)
    run(rt, clock, 4)
    b = bed(rt, 1)
    assert b["primaryStatus"] == "NORMAL" and b["stoppedDurationSeconds"] == 0
    rt.sims[1].set_scenario("invalid_calibration", clock.t)
    run(rt, clock, 2)
    rt.sims[1].set_scenario("reset", clock.t)
    run(rt, clock, 4)
    assert bed(rt, 1)["primaryStatus"] == "NORMAL"


def test_simulated_fluid_decreases(sim):
    rt, clock = sim
    rt.sims[1].speed = 60
    before = bed(rt, 1)["remainingFluidMl"]
    run(rt, clock, 10)
    assert bed(rt, 1)["remainingFluidMl"] < before


# --- API -----------------------------------------------------------------------------

@pytest.fixture
def live_client():
    """Live mode with no hardware attached (readers not started)."""
    app = create_app(Config.defaults(mode="live"), start_hardware=False)
    with TestClient(app) as c:
        yield c


def test_live_bed_without_hardware_is_disconnected_never_simulated(live_client):  # req 19
    snap = live_client.get("/api/state").json()
    b1 = snap["beds"][0]
    assert snap["mode"] == "LIVE" and b1["bedId"] == 1
    assert b1["dataMode"] == "LIVE"
    assert b1["primaryStatus"] == "DISCONNECTED"
    assert b1["weightGrams"] is None and b1["totalDrops"] is None and b1["dripRate"] is None
    assert [b["dataMode"] for b in snap["beds"][1:]] == ["SIMULATION"] * 3


def test_simulation_controls_refused_for_live_bed(live_client):  # req 19
    r = live_client.post("/api/beds/1/simulation", json={"scenario": "normal"})
    assert r.status_code == 409


def test_simulation_controls_work_for_demo_bed(live_client):
    r = live_client.post("/api/beds/4/simulation", json={"scenario": "flow_stopped"})
    assert r.status_code == 200 and r.json()["scenario"] == "flow_stopped"
    assert live_client.post("/api/beds/4/simulation", json={"scenario": "bogus"}).status_code == 400


def test_api_contract_fields(live_client):
    b = live_client.get("/api/beds/1").json()
    for key in ["bedId", "weightGrams", "weightDataValid", "remainingFluidMl", "remainingPercentage", "totalDrops",
                "dripRate", "flowStatus", "primaryStatus", "activeAlerts", "stoppedDurationSeconds",
                "weightSensorConnected", "dripSensorConnected", "weightLastUpdated", "dripLastUpdated",
                "dataMode", "timestamp"]:
        assert key in b, key


def test_settings_validation(live_client, tmp_path):
    assert live_client.patch("/api/beds/1/settings", json={"emptyBagWeightG": -5}).status_code == 400
    assert live_client.patch("/api/beds/1/settings", json={"nonsense": 1}).status_code == 400
    r = live_client.patch("/api/beds/1/settings", json={"emptyBagWeightG": 31.5, "initialVolumeMl": 500})
    assert r.status_code == 200 and r.json()["fluid"]["emptyBagWeightG"] == 31.5


def test_calibration_endpoint(live_client):
    assert live_client.post("/api/beds/1/calibration", json={"action": "confirm"}).json()["calibrationState"] == "VERIFIED"
    assert live_client.post("/api/beds/1/calibration", json={"action": "revoke"}).json()["calibrationState"] == "UNVERIFIED"
    assert live_client.post("/api/beds/1/calibration", json={"action": "x"}).status_code == 400


def test_history_and_events_endpoints(live_client):
    assert live_client.get("/api/beds/2/history").json()["dataMode"] == "SIMULATION"
    assert "events" in live_client.get("/api/events").json()
    assert live_client.get("/api/beds/9").status_code == 404


def test_cors_only_for_local_dashboard(live_client):
    ok = live_client.get("/api/health", headers={"Origin": "http://localhost:5173"})
    assert ok.headers.get("access-control-allow-origin") == "http://localhost:5173"
    bad = live_client.get("/api/health", headers={"Origin": "https://example.com"})
    assert "access-control-allow-origin" not in bad.headers
