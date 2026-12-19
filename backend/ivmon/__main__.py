"""Entry point:  python -m ivmon [--mode live|simulation] [--log-level INFO]"""
from __future__ import annotations

import argparse
import logging
import sys

import uvicorn

from .config import Config, ConfigError
from .serial_reader import list_serial_devices


def main(argv=None):
    ap = argparse.ArgumentParser(prog="ivmon", description="Smart IV Monitor backend (localhost only)")
    ap.add_argument("--mode", choices=["live", "simulation"], help="override config.json mode")
    ap.add_argument("--config", help="path to config.json (default: backend/config.json)")
    ap.add_argument("--port", type=int, help="HTTP port (default 8000)")
    ap.add_argument("--log-level", default="INFO", choices=["DEBUG", "INFO", "WARNING", "ERROR"])
    ap.add_argument("--list-ports", action="store_true", help="list USB serial devices and exit")
    args = ap.parse_args(argv)

    logging.basicConfig(level=args.log_level, format="%(asctime)s %(levelname)-7s %(name)s: %(message)s", datefmt="%H:%M:%S")

    if args.list_ports:
        for d in list_serial_devices():
            print(f"{d['device']:32} {d['vidPid'] or '-':10} {d['manufacturer'] or ''} {d['product'] or ''}")
        return 0

    overrides = {}
    if args.mode:
        overrides["mode"] = args.mode
    if args.port:
        overrides["port"] = args.port
    try:
        config = Config.load(args.config, overrides)
    except ConfigError as e:
        print(f"Config error: {e}", file=sys.stderr)
        return 2

    host = config.get("host")
    if host not in ("127.0.0.1", "localhost", "::1"):
        print(f"Refusing to bind to {host}: the backend is localhost-only.", file=sys.stderr)
        return 2

    from .app import create_app  # imported late so --list-ports works without FastAPI startup

    app = create_app(config)
    uvicorn.run(app, host=host, port=config.get("port"), log_level=args.log_level.lower(), access_log=False)
    return 0


if __name__ == "__main__":
    sys.exit(main())
