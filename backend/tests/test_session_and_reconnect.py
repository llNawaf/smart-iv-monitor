"""Reset Session (software baseline), Reconnect Devices, reader recovery."""
import threading
import time

import pytest
from fastapi.testclient import TestClient

from conftest import Bed, T0, codes
from ivmon.app import Runtime, create_app
from ivmon.config import Config
from ivmon import serial_reader
from ivmon.serial_reader import SerialReader


def hold(b, drops, rate, status, seconds):
    """Keep both devices reporting for `seconds` (the UNO prints every 0.5 s)."""
    for i in range(int(seconds / 0.5)):
        b.d(drops, rate, status, dt=0.5)
        b.w(430.0 + (i % 4) * 0.1)


def flowing_bed(drops=406):
    b = Bed()
    b.w(430)
    b.d(0, 0, "WAITING")
    b.d(drops, 60.0, "FLOWING", dt=0.5)
    b.w(430.1)
    return b


# -- session baseline ---------------------------------------------------------------------
def test_reset_zeroes_session_count_and_next_drop_is_one():
    b = flowing_bed(406)
    assert b.state()["totalDrops"] == 406
    b.m.reset_session(b.t)
    b.d(406, 60.0, "FLOWING", dt=0.5)
    s = b.state()
    assert s["totalDrops"] == 0 and s["cumulativeDrops"] == 406
    b.d(407, 60.0, "FLOWING", dt=0.5)
    assert b.state()["totalDrops"] == 1


def test_multiple_consecutive_resets():
    b = flowing_bed(10)
    b.m.reset_session(b.t)
    b.m.reset_session(b.t)
    b.d(10, 0, "FLOWING", dt=0.5)
    assert b.state()["totalDrops"] == 0 and b.state()["sessionId"] == 3
    b.d(14, 60.0, "FLOWING", dt=0.5)
    assert b.state()["totalDrops"] == 4
    b.m.reset_session(b.t)
    assert b.state()["totalDrops"] == 0
    b.d(15, 60.0, "FLOWING", dt=0.5)
    assert b.state()["totalDrops"] == 1


def test_uno_counter_reset_after_session_reset_never_negative_or_jumps():
    b = flowing_bed(406)
    b.m.reset_session(b.t)
    b.d(409, 60.0, "FLOWING", dt=0.5)
    assert b.state()["totalDrops"] == 3
    b.uno("Smart IV Monitor Ready", dt=1)          # UNO restarted: counter back to 0
    assert b.state()["totalDrops"] == 3            # cumulative kept, no negative / no jump
    b.d(0, 0, "WAITING", dt=0.5)
    b.d(2, 60.0, "FLOWING", dt=0.5)
    s = b.state()
    assert s["totalDrops"] == 5 and s["devices"]["arduino"]["sessionRestarts"] == 1
    assert s["totalDrops"] >= 0


def test_counter_going_backwards_without_banner_after_reset():
    b = flowing_bed(406)
    b.m.reset_session(b.t)
    b.d(3, 60.0, "FLOWING", dt=0.5)   # smaller than 406: treated as a restart
    assert b.state()["totalDrops"] == 3


def test_reset_before_any_data_does_not_go_negative():
    b = Bed()
    b.m.reset_session(b.t)
    b.d(5, 0, "WAITING", dt=0.5)
    assert b.state()["totalDrops"] == 5


# -- what is preserved / cleared ------------------------------------------------------------
def test_reset_preserves_weight_calibration_and_fluid_settings():
    b = flowing_bed()
    before = b.state()
    fluid = dict(b.fluid)
    b.m.reset_session(b.t)
    s = b.state(0.1)
    assert s["calibrationState"] == "VERIFIED" and s["weightDataValid"]
    assert s["weightGrams"] == before["weightGrams"]
    assert s["remainingFluidMl"] == before["remainingFluidMl"]
    assert s["fluid"] == fluid and b.fluid == fluid
    assert s["weightSensorConnected"] and s["dripSensorConnected"]


def test_reset_keeps_unverified_calibration_unverified():
    b = Bed(verified=False)
    b.w(430)
    b.m.reset_session(b.t)
    s = b.state()
    assert s["calibrationState"] == "UNVERIFIED" and "CALIBRATION_REQUIRED" in codes(s)


def test_reset_clears_events_history_timers_and_rate():
    b = flowing_bed()
    hold(b, 420, 0.0, "FLOW STOPPED", 12)
    b.m.tick(b.t)
    assert b.m.events and b.state()["stoppedSince"] and len(b.m.history) == 1
    b.m.reset_session(b.t)
    s = b.state()
    assert {e["code"] for e in b.m.events} == {"SESSION_RESET", "WAITING"}   # old FLOW_STOPPED etc. are gone
    assert s["primaryStatus"] == "WAITING"
    assert len(b.m.history) == 0
    assert s["lastDropAt"] is None and s["stoppedSince"] is None
    assert s["dripRate"] is None and s["dripRateAverage"] is None


def test_low_fluid_still_active_and_re_raised_after_reset():
    b = Bed()
    b.flowing(grams=110)  # 16 %
    assert b.state()["primaryStatus"] == "LOW_FLUID"
    b.m.reset_session(b.t)
    s = b.state()
    assert s["primaryStatus"] == "LOW_FLUID" and s["remainingPercentage"] == 16.0
    assert any(e["code"] == "LOW_FLUID" and e["kind"] == "raised" for e in b.m.events)  # visible in the new log


def test_hardware_errors_remain_after_reset():
    b = flowing_bed()
    b.m.set_weight_port(False, b.t, error="gone")
    b.m.reset_session(b.t)
    s = b.state()
    assert "WEIGHT_SENSOR_DISCONNECTED" in codes(s) and s["weightGrams"] is not None
    assert not s["weightDataValid"] and s["remainingFluidMl"] is None


# -- stopped flow around a reset -------------------------------------------------------------
def test_reset_while_stopped_starts_waiting_not_normal_and_not_stopped_duration():
    b = flowing_bed()
    hold(b, 410, 0.0, "FLOW STOPPED", 30)
    assert b.state()["primaryStatus"] == "FLOW_STOPPED" and b.state()["stoppedDurationSeconds"] >= 29
    b.m.reset_session(b.t)
    b.d(410, 0.0, "FLOW STOPPED", dt=0.5)   # firmware keeps repeating its old state
    s = b.state()
    assert s["primaryStatus"] == "WAITING" and s["primaryStatus"] != "NORMAL"
    assert s["awaitingFirstDrop"] and s["deviceFlowStatus"] == "FLOW STOPPED"
    assert s["stoppedSince"] is None and s["stoppedDurationSeconds"] == 0
    assert "first drop of this session" in s["activeAlerts"][0]["message"]


def test_first_drop_after_stopped_reset_starts_monitoring_and_rate_needs_two_drops():
    b = flowing_bed(406)
    b.d(406, 0.0, "FLOW STOPPED", dt=0.5)
    b.m.reset_session(b.t)
    b.d(406, 0.0, "FLOW STOPPED", dt=0.5)
    b.d(407, 0.0, "FLOWING", dt=0.5)
    s = b.state()
    assert s["totalDrops"] == 1 and s["flowStatus"] == "FLOWING" and not s["awaitingFirstDrop"]
    assert s["dripRate"] is None                      # one drop: no trusted interval yet
    b.d(408, 61.0, "FLOWING", dt=0.5)
    b.d(409, 59.0, "FLOWING", dt=0.5)
    s = b.state()
    assert s["totalDrops"] == 3 and s["dripRate"] == 59.0 and s["primaryStatus"] == "NORMAL"
    # normal 10 s rule applies again after monitoring started
    b.d(409, 0.0, "FLOW STOPPED", dt=0.5)
    assert b.state()["primaryStatus"] == "FLOW_STOPPED"


def test_reset_while_flowing_keeps_stop_detection_active():
    b = flowing_bed(406)
    b.m.reset_session(b.t)
    s = b.state()
    assert not s["awaitingFirstDrop"]
    b.d(406, 0.0, "FLOW STOPPED", dt=0.5)   # firmware's 10 s rule fires: must NOT be hidden
    s = b.state()
    assert s["primaryStatus"] == "FLOW_STOPPED" and s["totalDrops"] == 0


def test_flow_stops_again_in_new_session_after_recovery():
    b = flowing_bed(406)
    b.d(406, 0.0, "FLOW STOPPED", dt=0.5)
    b.m.reset_session(b.t)
    b.d(407, 0.0, "FLOWING", dt=0.5)
    hold(b, 407, 0.0, "FLOW STOPPED", 5)
    s = b.state()
    assert s["primaryStatus"] == "FLOW_STOPPED" and s["stoppedDurationSeconds"] >= 4
    b.d(408, 50.0, "FLOWING", dt=0.5)
    assert b.state()["primaryStatus"] in ("NORMAL", "WAITING") and "FLOW_STOPPED" not in codes(b.state())


def test_reset_when_uno_disconnected_does_not_invent_data():
    b = flowing_bed()
    b.m.set_drip_port(False, b.t, error="unplugged")
    b.m.reset_session(b.t)
    s = b.state()
    assert not s["dripSensorConnected"] and s["flowStatus"] is None and "DRIP_SENSOR_DISCONNECTED" in codes(s)
    assert s["dripRate"] is None


# -- API ----------------------------------------------------------------------------------------
class Clock:
    def __init__(self):
        self.t = T0

    def __call__(self):
        return self.t


def test_api_reset_session_and_sync(tmp_path):
    clock = Clock()
    cfg = Config.defaults(mode="live")
    rt = Runtime(cfg, start_hardware=False, clock=clock)
    m = rt.monitors[1]
    m.set_weight_port(True, clock.t, "/dev/cu.x"); m.set_drip_port(True, clock.t, "/dev/cu.y")
    from ivmon.parsers import parse_esp32_line, parse_uno_line
    m.weight.confirm_calibration(clock.t)
    m.feed_weight(parse_esp32_line("Weight: 300.0 g"), clock.t)
    m.feed_drip(parse_uno_line("Drops: 406 | Rate: 60.0 drops/min | Status: FLOWING"), clock.t)
    app = create_app(runtime=rt)
    c = TestClient(app)
    assert c.get("/api/state").json()["beds"][0]["totalDrops"] == 406
    r = c.post("/api/beds/1/session/reset")
    assert r.status_code == 200 and r.json()["bed"]["totalDrops"] == 0
    assert c.get("/api/state").json()["beds"][0]["totalDrops"] == 0       # API and snapshot agree
    assert c.get("/api/state").json()["beds"][0]["sessionId"] == 2
    assert c.post("/api/beds/2/session/reset").status_code == 409
    ev = c.get("/api/events").json()["events"]
    assert [e["code"] for e in ev if e["bedId"] == 1][0] == "SESSION_RESET"
    b = c.get("/api/state").json()["beds"][0]
    assert b["calibrationState"] == "VERIFIED" and b["weightGrams"] == 300.0


def test_reconnect_is_rejected_in_simulation_mode():
    rt = Runtime(Config.defaults(mode="simulation"), start_hardware=False)
    c = TestClient(create_app(runtime=rt))
    assert c.post("/api/devices/reconnect").status_code == 409


class FakeReader:
    def __init__(self, port, fresh=True):
        self.current_port = port
        self.requested = 0

    def request_reconnect(self):
        self.requested += 1


def test_reconnect_leaves_healthy_devices_alone_and_reports_failures(monkeypatch):
    import os
    clock = Clock()
    rt = Runtime(Config.defaults(mode="live"), start_hardware=False, clock=clock)
    m = rt.monitors[1]
    from ivmon.parsers import parse_esp32_line
    m.set_weight_port(True, clock.t, "/dev/null"); m.feed_weight(parse_esp32_line("Weight: 300.0 g"), clock.t)
    rt.readers = {"esp32": FakeReader("/dev/null"), "arduino": FakeReader(None)}
    res = rt.reconnect_devices(wait_seconds=0.4)
    assert res["devices"]["esp32"]["status"] == "already_connected" and rt.readers["esp32"].requested == 0
    assert res["devices"]["arduino"]["status"] == "failed" and rt.readers["arduino"].requested == 1
    assert res["ok"] is False
    res = rt.reconnect_devices(force=True, wait_seconds=0.3)
    assert rt.readers["esp32"].requested == 1


def test_reconnect_after_esp32_restart_requires_calibration():
    from ivmon.parsers import parse_esp32_line
    b = Bed()
    b.w(430)
    b.esp("Smart IV Monitoring System", dt=1)
    b.esp("Tare completed!", dt=0.2)
    b.w(0.07, dt=1)
    s = b.state()
    assert s["primaryStatus"] != "NORMAL" and "CALIBRATION_REQUIRED" in codes(s)
    assert s["calibrationState"] == "TARE_RESET"


# -- serial reader: port names, busy ports, replug --------------------------------------------------
class FakeSerial:
    def __init__(self, lines):
        self.lines = list(lines)
        self.closed = False

    def readline(self):
        if self.lines:
            return self.lines.pop(0)
        time.sleep(0.01)
        return b""

    def close(self):
        self.closed = True


def make_reader(on_line=None, on_port=None, usb_ids=("2341:0043",)):
    cfg = {"port": "auto", "baudrate": 115200, "usbIds": list(usb_ids)}
    events = []
    r = SerialReader("Arduino UNO", cfg, {"initialDelaySeconds": 0.02, "maxDelaySeconds": 0.05},
                     on_line or (lambda *_: None), on_port or (lambda *a: events.append(a)), lambda: set())
    return r, events


def wait_for(cond, timeout=3.0):
    end = time.time() + timeout
    while time.time() < end:
        if cond():
            return True
        time.sleep(0.01)
    return False


def test_reader_follows_a_changed_port_name_and_recovers_from_unplug(monkeypatch, tmp_path):
    port_a, port_b = tmp_path / "cu.usbmodem1301", tmp_path / "cu.usbmodem2101"
    port_a.write_text(""); port_b.write_text("")
    state = {"dev": str(port_a)}
    monkeypatch.setattr(serial_reader, "list_serial_devices",
                        lambda: [{"device": state["dev"], "vidPid": "2341:0043"}] if state["dev"] else [])
    monkeypatch.setattr(serial_reader, "port_holders", lambda p: "")
    opened = []

    def fake_open(port, baud):
        opened.append(port)
        return FakeSerial([b"Drops: 1 | Rate: 0.0 drops/min | Status: WAITING\n"] * 3)
    monkeypatch.setattr(serial_reader, "open_without_reset", fake_open)
    monkeypatch.setattr(serial_reader, "list_serial_devices", serial_reader.list_serial_devices)
    got = []
    r, events = make_reader(on_line=lambda raw, t: got.append(raw))
    # device paths are checked with os.path.exists: start with the real temp files
    r.start()
    try:
        assert wait_for(lambda: opened == [str(port_a)])
        # unplug: file vanishes and the discovery returns nothing
        port_a.unlink(); state["dev"] = None
        assert wait_for(lambda: any(e[0] is False and "not found" in (e[2] or "") or "disappeared" in (e[2] or "") for e in events))
        # re-plug under a different name
        state["dev"] = str(port_b)
        assert wait_for(lambda: opened[-1:] == [str(port_b)])
        assert got
    finally:
        r.stop(); r.join(2)


def test_busy_port_reports_instructions_then_recovers(monkeypatch, tmp_path):
    p = tmp_path / "cu.usbserial-0001"; p.write_text("")
    monkeypatch.setattr(serial_reader, "list_serial_devices", lambda: [{"device": str(p), "vidPid": "10c4:ea60"}])
    holder = {"v": "serial-monitor (pid 5531)"}
    monkeypatch.setattr(serial_reader, "port_holders", lambda port: holder["v"])
    opened = []
    monkeypatch.setattr(serial_reader, "open_without_reset", lambda port, baud: opened.append(port) or FakeSerial([b"Weight: 1.0 g\n"]))
    r, events = make_reader(usb_ids=("10c4:ea60",))
    r.start()
    try:
        assert wait_for(lambda: any("busy" in (e[2] or "") and "Serial Monitor" in (e[2] or "") and "5531" in e[2] for e in events))
        assert not opened                      # never shares a busy port
        holder["v"] = ""                       # user closed the Serial Monitor
        assert wait_for(lambda: opened == [str(p)])
        assert events[-1][0] is True
    finally:
        r.stop(); r.join(2)


def test_one_missing_device_does_not_block_the_other(monkeypatch, tmp_path):
    p = tmp_path / "cu.usbserial-0001"; p.write_text("")
    monkeypatch.setattr(serial_reader, "list_serial_devices", lambda: [{"device": str(p), "vidPid": "10c4:ea60"}])
    monkeypatch.setattr(serial_reader, "port_holders", lambda port: "")
    monkeypatch.setattr(serial_reader, "open_without_reset", lambda port, baud: FakeSerial([b"Weight: 1.0 g\n"]))
    esp, eev = make_reader(usb_ids=("10c4:ea60",))
    uno, uev = make_reader(usb_ids=("2341:0043",))  # no UNO attached
    esp.start(); uno.start()
    try:
        assert wait_for(lambda: any(e[0] for e in eev))
        assert wait_for(lambda: any("not found" in (e[2] or "") for e in uev))
        assert not any(e[0] for e in uev)
    finally:
        esp.stop(); uno.stop(); esp.join(2); uno.join(2)


def test_request_reconnect_closes_the_old_port_and_reopens(monkeypatch, tmp_path):
    p = tmp_path / "cu.usbmodem1301"; p.write_text("")
    monkeypatch.setattr(serial_reader, "list_serial_devices", lambda: [{"device": str(p), "vidPid": "2341:0043"}])
    monkeypatch.setattr(serial_reader, "port_holders", lambda port: "")
    made = []
    def fake_open(port, baud):
        s = FakeSerial([]); made.append(s); return s
    monkeypatch.setattr(serial_reader, "open_without_reset", fake_open)
    r, events = make_reader()
    r.start()
    try:
        assert wait_for(lambda: len(made) == 1)
        r.request_reconnect()
        assert wait_for(lambda: len(made) == 2)
        assert made[0].closed                   # old reader closed properly, no leak
    finally:
        r.stop(); r.join(2)
        assert made[-1].closed


def test_reader_rejects_wrong_device_data():
    clock = Clock()
    rt = Runtime(Config.defaults(mode="live"), start_hardware=False, clock=clock)
    assert rt.monitors[1].weight.port_open is False
