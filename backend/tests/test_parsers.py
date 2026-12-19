"""Requirement 1-5: serial line parsing (formats taken from the real devices' output)."""
from ivmon.parsers import parse_esp32_line, parse_uno_line


def test_valid_weight_line():  # req 1
    p = parse_esp32_line(b"Weight: 439.60 g\r\n")
    assert p.kind == "weight" and p.weight_g == 439.60


def test_negative_weight_is_parsed_but_kept_as_value():  # req 2 (judged later by the state model)
    p = parse_esp32_line("Weight: -0.29 g")
    assert p.kind == "weight" and p.weight_g == -0.29


def test_malformed_weight_lines():  # req 2
    for bad in ["Weight: abc g", "Weight: 12.3", "Weight:", "Weight: nan g", "Weight: 1.2.3 g"]:
        assert parse_esp32_line(bad).kind == "malformed", bad
    assert parse_esp32_line("").kind == "ignored"
    assert parse_esp32_line(b"\xff\xfe garbage").kind == "ignored"


def test_esp32_boot_banner_and_warnings():
    assert parse_esp32_line("rst:0x1 (POWERON_RESET),boot:0x17 (SPI_FAST_FLASH_BOOT)").kind == "boot"
    assert parse_esp32_line("Smart IV Monitoring System").kind == "boot"
    assert parse_esp32_line("Tare completed!").kind == "tare"
    assert parse_esp32_line("HX711 not detected!").kind == "hx711_missing"
    assert parse_esp32_line("load:0x40078000,len:16532").kind == "ignored"


def test_valid_drip_line():  # req 3
    p = parse_uno_line("Drops: 29 | Rate: 89.3 drops/min | Status: FLOWING")
    assert (p.kind, p.drops, p.rate, p.status) == ("drip", 29, 89.3, "FLOWING")


def test_flowing_and_stopped_status():  # req 4, 5
    assert parse_uno_line("Drops: 29 | Rate: 89.3 drops/min | Status: FLOWING").status == "FLOWING"
    p = parse_uno_line("Drops: 14 | Rate: 0.0 drops/min | Status: FLOW STOPPED")
    assert p.status == "FLOW STOPPED" and p.rate == 0.0
    assert parse_uno_line("Drops: 0 | Rate: 0.0 drops/min | Status: WAITING").status == "WAITING"


def test_malformed_drip_lines():
    for bad in ["Drops: x | Rate: 1 drops/min | Status: FLOWING",
                "Drops: 3 | Rate: 1 drops/min | Status: EXPLODED",
                "Drops: 3 | Rate: -5 drops/min | Status: FLOWING",
                "Drops: 3 | Rate: 1 drops/min"]:
        assert parse_uno_line(bad).kind == "malformed", bad
    assert parse_uno_line("Smart IV Monitor Ready").kind == "boot"
