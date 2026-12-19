"""Monitoring logic (requirements 4-17)."""
from conftest import Bed, codes


def test_normal_when_everything_is_fresh_and_flowing(bed):
    bed.flowing(grams=430)
    s = bed.state()
    assert s["primaryStatus"] == "NORMAL"
    assert s["activeAlerts"] == []
    # median of the recent samples (430.0, 430.1) minus the 30 g empty bag, at 1 g/mL
    assert abs(s["remainingFluidMl"] - 400.05) <= 0.06
    assert s["remainingPercentage"] == 80.0
    assert s["flowStatus"] == "FLOWING" and s["dripRate"] == 60.0


def test_flowing_status_is_preserved(bed):  # req 4
    bed.flowing()
    s = bed.state()
    assert s["flowStatus"] == "FLOWING" and s["monitoringStarted"] and s["firstDropDetected"]


def test_flow_stopped_alert_and_zero_rate(bed):  # req 5
    bed.flowing()
    bed.d(14, 0.0, "FLOW STOPPED", dt=0.5)
    bed.w(430.2)
    s = bed.state()
    assert s["primaryStatus"] == "FLOW_STOPPED"
    assert s["flowStatus"] == "FLOW STOPPED"
    assert s["dripRate"] == 0.0  # never the old positive rate
    assert s["possibleCauses"] and all("may" in c["text"] for c in s["possibleCauses"])


def test_waiting_is_not_flow_stopped(bed):  # req 6
    bed.w(430)
    for i in range(40):  # 20 s of WAITING lines: far beyond the 10 s stop timeout
        bed.d(0, 0.0, "WAITING", dt=0.5)
        if i % 2:
            bed.w(430 + (i % 3) * 0.1)
    s = bed.state()
    assert s["primaryStatus"] == "WAITING"
    assert "FLOW_STOPPED" not in codes(s)
    assert s["dripRate"] is None and s["stoppedDurationSeconds"] == 0


def test_low_fluid_only_with_configuration():  # req 7
    unconfigured = Bed(fluid={"emptyBagWeightG": None, "initialVolumeMl": None})
    unconfigured.flowing(grams=40)  # would be very low IF configured
    s = unconfigured.state()
    assert "LOW_FLUID" not in codes(s)
    assert s["remainingFluidMl"] is None and s["remainingPercentage"] is None
    assert s["volumeStatus"] == "NOT_CONFIGURED"
    assert s["weightGrams"] == 40.1  # the measured weight stays visible
    assert "VOLUME_NOT_CONFIGURED" in codes(s)

    configured = Bed()
    configured.flowing(grams=110)  # 80 mL of 500 = 16 %
    s = configured.state()
    assert s["primaryStatus"] == "LOW_FLUID"
    assert s["remainingPercentage"] == 16.0


def test_low_fluid_threshold_is_inclusive():
    b = Bed()
    b.flowing(grams=130)  # 100 mL = exactly 20 %
    b.w(130.0)
    b.w(130.0)
    assert "LOW_FLUID" in codes(b.state())


def test_flow_stopped_outranks_low_fluid_and_both_are_kept(bed):  # req 8, 9
    bed.flowing(grams=100)
    bed.d(14, 0.0, "FLOW STOPPED", dt=0.5)
    bed.w(100.1)
    s = bed.state()
    assert s["primaryStatus"] == "FLOW_STOPPED"
    assert codes(s)[:2] == ["FLOW_STOPPED", "LOW_FLUID"]


def test_weight_disconnect_does_not_hide_flow_stopped(bed):  # req 8, 13
    bed.flowing()
    bed.d(14, 0.0, "FLOW STOPPED", dt=0.5)
    bed.m.set_weight_port(False, bed.t, error="unplugged")
    s = bed.state()
    assert s["primaryStatus"] == "FLOW_STOPPED"
    assert "WEIGHT_SENSOR_DISCONNECTED" in codes(s)
    assert s["remainingFluidMl"] is None


def test_stopped_duration_counts_from_the_transition(bed):  # req 10
    bed.flowing()
    bed.d(14, 0.0, "FLOW STOPPED", dt=0.5)
    start = bed.t
    for _ in range(20):  # repeated FLOW STOPPED lines must not restart the timer
        bed.d(14, 0.0, "FLOW STOPPED", dt=0.5)
        bed.w(430.0 + (_ % 2) * 0.1)
    s = bed.state()
    assert abs(s["stoppedDurationSeconds"] - (bed.t - start)) < 1e-6
    assert s["stoppedDurationSeconds"] == 10.0


def test_stopped_duration_resets_when_flow_resumes(bed):  # req 11
    bed.flowing()
    bed.d(14, 0.0, "FLOW STOPPED", dt=0.5)
    bed.d(14, 0.0, "FLOW STOPPED", dt=5)
    bed.d(15, 2.3, "FLOWING", dt=5)  # first drop after the stop: rate spans the gap
    bed.w(430)
    s = bed.state()
    assert s["primaryStatus"] != "FLOW_STOPPED"
    assert s["stoppedDurationSeconds"] == 0 and s["stoppedSince"] is None
    assert s["dripRate"] is None  # the 2.3 drops/min "rate" across the stop is not shown
    bed.d(17, 61.0, "FLOWING", dt=0.5)  # two drops after resuming: trusted again
    bed.w(430.1)
    s = bed.state()
    assert s["dripRate"] == 61.0 and s["primaryStatus"] == "NORMAL"
    # a new stop gets a new timer
    bed.d(17, 0.0, "FLOW STOPPED", dt=10)
    assert bed.state(dt=2)["stoppedDurationSeconds"] == 2.0


def test_missing_serial_data_never_becomes_zero(bed):  # req 12
    bed.flowing(grams=430)
    s = bed.state(dt=60)  # nothing received for a minute
    assert s["dripRate"] is None and s["flowStatus"] is None
    assert s["remainingFluidMl"] is None and s["remainingPercentage"] is None
    assert s["weightDataValid"] is False and s["weightDataFresh"] is False
    assert s["weightGrams"] == 430.1  # last value is kept but flagged stale, never zeroed
    assert s["stoppedDurationSeconds"] is None


def test_never_received_anything():
    b = Bed()
    s = b.state()
    assert s["primaryStatus"] == "DISCONNECTED"
    assert s["weightGrams"] is None and s["totalDrops"] is None and s["dripRate"] is None


def test_disconnected_sensors_are_identified():  # req 13
    b = Bed(ports_open=False)
    s = b.state()
    assert s["primaryStatus"] == "DISCONNECTED"
    assert {"WEIGHT_SENSOR_DISCONNECTED", "DRIP_SENSOR_DISCONNECTED"} <= set(codes(s))
    assert s["weightSensorConnected"] is False and s["dripSensorConnected"] is False


def test_stale_readings_are_marked(bed):  # req 14
    bed.flowing()
    bed.d(10, 60.0, "FLOWING", dt=0.5)
    s = bed.state(dt=4)  # drip stale after 3 s; weight still within 5 s
    assert s["dripDataFresh"] is False and s["dripStatus"] == "STALE"
    assert "DRIP_SENSOR_DISCONNECTED" in codes(s)
    assert s["primaryStatus"] == "DISCONNECTED"
    s = bed.state(dt=2)
    assert s["weightStatus"] == "STALE" and s["weightDataValid"] is False


def test_stale_drip_data_cannot_raise_flow_stopped(bed):
    bed.flowing()
    bed.d(14, 0.0, "FLOW STOPPED", dt=0.5)
    s = bed.state(dt=10)
    assert "FLOW_STOPPED" not in codes(s)
    assert s["primaryStatus"] == "DISCONNECTED"


def test_stop_timer_restarts_honestly_after_a_data_gap(bed):
    bed.flowing()
    bed.d(14, 0.0, "FLOW STOPPED", dt=0.5)
    bed.state(dt=10)  # data gap: monitoring was not continuous
    bed.d(14, 0.0, "FLOW STOPPED", dt=0.1)
    bed.w(430)
    s = bed.state(dt=1)
    assert s["stoppedDurationSeconds"] == 1.0
    assert s["stopTimerRestartedAfterGap"] is True


def test_uno_restart_keeps_cumulative_drops(bed):  # req 15
    bed.flowing(drops=40)
    bed.uno("Smart IV Monitor Ready", dt=0.5)
    bed.d(0, 0.0, "WAITING", dt=0.5)
    bed.d(3, 60.0, "FLOWING", dt=0.5)
    s = bed.state()
    assert s["totalDrops"] == 43 and s["deviceDropCount"] == 3
    assert s["devices"]["arduino"]["restarts"] == 1


def test_counter_drop_without_banner_is_treated_as_restart(bed):  # req 15
    bed.flowing(drops=40)
    bed.d(1, 60.0, "FLOWING", dt=0.5)
    s = bed.state()
    assert s["totalDrops"] == 41
    assert s["dripRate"] is None  # one drop since the restart: no interval to trust yet
    bed.d(2, 58.0, "FLOWING", dt=0.5)
    assert bed.state()["dripRate"] == 58.0  # both drops after the restart: valid


def test_esp32_restart_requires_recalibration_not_low_fluid():  # req 17
    b = Bed()
    b.flowing(grams=430)
    assert b.state()["primaryStatus"] == "NORMAL"
    # what the real ESP32 printed when its port was opened with the bag hanging:
    for line in ["ets Jul 29 2019 12:21:46", "rst:0x1 (POWERON_RESET),boot:0x17 (SPI_FAST_FLASH_BOOT)",
                 "Smart IV Monitoring System", "Starting...", "Tare completed!", "Ready to measure weight.",
                 "HX711 not detected!"]:
        b.esp(line, dt=0.05)
    b.w(0.07, dt=0.5)
    b.d(12, 60.0, "FLOWING", dt=0.1)
    s = b.state()
    assert s["primaryStatus"] == "CALIBRATION_REQUIRED"
    assert "LOW_FLUID" not in codes(s)
    assert s["remainingFluidMl"] is None and s["remainingPercentage"] is None
    assert s["calibrationState"] == "TARE_RESET"
    assert s["weightGrams"] == 0.07  # still shown, just not trusted
    # if the operator confirms anyway, ~0 g against a 30 g empty bag is flagged, not "empty"
    b.m.confirm_calibration(b.t)
    b.w(0.1, dt=0.5)
    b.d(13, 60.0, "FLOWING", dt=0.1)
    s = b.state()
    assert s["primaryStatus"] == "INVALID_MEASUREMENT"
    assert s["volumeStatus"] == "INVALID" and s["remainingFluidMl"] is None


def test_unverified_calibration_at_startup():
    b = Bed(verified=False)
    b.flowing(grams=430)
    s = b.state()
    assert s["primaryStatus"] == "CALIBRATION_REQUIRED"
    assert s["remainingFluidMl"] is None
    b.m.confirm_calibration(b.t)
    assert b.state()["primaryStatus"] == "NORMAL"


def test_large_negative_weight_is_a_measurement_problem(bed):  # req 2
    bed.flowing(grams=-80)
    s = bed.state()
    assert s["primaryStatus"] == "INVALID_MEASUREMENT"
    assert s["remainingFluidMl"] is None and "LOW_FLUID" not in codes(s)


def test_small_noise_below_empty_weight_clamps_to_zero():
    b = Bed()
    b.flowing(grams=27)  # 3 g below the 30 g empty bag: noise, not an error
    s = b.state()
    assert s["remainingFluidMl"] == 0.0 and s["remainingPercentage"] == 0.0
    assert s["primaryStatus"] == "LOW_FLUID"


def test_frozen_weight_value_is_invalid(bed):
    bed.flowing()
    for _ in range(70):  # identical value for 35 s while the drip sensor keeps working
        bed.w(430.1, dt=0.5)
        bed.d(10, 60.0, "FLOWING")
    s = bed.state()
    assert s["weightStatus"] == "FROZEN"
    assert s["primaryStatus"] == "INVALID_MEASUREMENT"


def test_repeated_identical_lines_are_deduplicated(bed):
    for _ in range(700):  # the real firmware repeats each value ~700x per second
        bed.w(437.24)
    assert len(bed.m.weight.samples) == 1


def test_percentage_is_bounded(bed):
    bed.flowing(grams=900)  # more than the configured initial volume
    s = bed.state()
    assert s["remainingPercentage"] == 100.0


def test_alert_since_and_event_log(bed):
    bed.flowing()
    bed.m.tick(bed.t)
    bed.d(14, 0.0, "FLOW STOPPED", dt=0.5)
    bed.w(430)
    bed.m.tick(bed.t)
    bed.d(16, 60.0, "FLOWING", dt=3)
    bed.w(430.1)
    bed.m.tick(bed.t)
    kinds = [(e["kind"], e["code"]) for e in bed.m.events]
    assert ("raised", "FLOW_STOPPED") in kinds and ("cleared", "FLOW_STOPPED") in kinds


def test_startup_grace_keeps_port_opening_noise_out_of_the_log():
    from ivmon.config import Config
    from ivmon.state import BedMonitor, DripChannel, WeightChannel
    cfg = Config.defaults()
    m = BedMonitor(1, "LIVE", WeightChannel(cfg.get("esp32"), cfg.get("weight"), False), DripChannel(cfg.get("arduino")),
                   lambda: {"emptyBagWeightG": None, "initialVolumeMl": None, "fluidDensityGPerMl": 1.0,
                            "lowFluidThresholdPercent": 20.0, "fluidName": "W"})
    t = 1000.0
    assert m.tick(t)["primaryStatus"] == "DISCONNECTED"  # status is still reported immediately
    m.set_weight_port(True, t + 0.5, "/dev/x"); m.set_drip_port(True, t + 0.5, "/dev/y")
    from ivmon.parsers import parse_esp32_line, parse_uno_line
    for k in range(12):
        now = t + 1 + k * 0.5
        m.feed_weight(parse_esp32_line(f"Weight: {k*0.1:.2f} g"), now)
        m.feed_drip(parse_uno_line("Drops: 0 | Rate: 0.0 drops/min | Status: WAITING"), now)
        m.tick(now)
    raised = [e["code"] for e in m.events if e["kind"] == "raised"]
    assert "WEIGHT_SENSOR_DISCONNECTED" not in raised and "DRIP_SENSOR_DISCONNECTED" not in raised
    assert "CALIBRATION_REQUIRED" in raised  # a lasting condition is still logged once the grace ends
