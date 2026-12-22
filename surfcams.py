"""SurfCams - a local, Surfline-style dashboard for San Diego surf cams and forecasts.

Runs a small web server on 127.0.0.1 and opens it in your browser:

    uv run python SurfCams\\surfcams.py              # http://127.0.0.1:8765
    uv run python SurfCams\\surfcams.py --port 9000 --no-browser

Data (all free, no API keys):
  - Cameras: public feeds from their operators (YouTube, HDOnTap, IPCamLive, EarthCam, official
    Surfline embed widgets) listed in catalog.json. Surfline-only cams just link to surfline.com.
  - Swell / water temp: Open-Meteo Marine API.   - Wind / sun: Open-Meteo Forecast API.
  - Tides: NOAA CO-OPS predictions.                - Buoys: CDIP / NDBC realtime observations.

Surf height is an estimate from the swell partitions (Komar-Gaughan breaker height, scaled by how
directly each swell hits the beach); the rating combines size, period and wind direction.
"""

from __future__ import annotations

import argparse
import json
import math
import sys
import threading
import time
import urllib.parse
import urllib.request
import webbrowser
from datetime import datetime, timedelta
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

# Bump on every change (see "SurfCams - Version History.md").
__version__ = "1.3.0"

HERE = Path(__file__).resolve().parent
WEB_DIR = HERE / "web"
CATALOG = json.loads((HERE / "catalog.json").read_text(encoding="utf-8"))
SPOTS = {s["id"]: s for s in CATALOG["spots"]}
TZ = "America/Los_Angeles"
USER_AGENT = f"SurfCams/{__version__} (personal local app)"
FORECAST_DAYS = 7

RATINGS = ["VERY POOR", "POOR", "POOR TO FAIR", "FAIR", "FAIR TO GOOD", "GOOD", "EPIC"]
SIZE_WORDS = [
    (1, "Flat"), (2, "Shin to knee"), (3, "Knee to waist"), (4, "Waist to chest"),
    (5, "Chest to head"), (6, "Head high"), (8, "Overhead"), (10, "Well overhead"),
    (math.inf, "Double overhead+"),
]


# ---------------------------------------------------------------------------------------------
# Fetching + caching
# ---------------------------------------------------------------------------------------------

_cache: dict[str, tuple[float, object]] = {}
_cache_lock = threading.Lock()
_key_locks: dict[str, threading.Lock] = {}


def cached(key: str, ttl: float, loader):
    """Return a cached value, reloading after ttl seconds. Serves stale data if a reload fails."""
    with _cache_lock:
        lock = _key_locks.setdefault(key, threading.Lock())
    with lock:
        hit = _cache.get(key)
        if hit and time.time() - hit[0] < ttl:
            return hit[1]
        try:
            value = loader()
        except Exception:
            if hit:
                return hit[1]
            raise
        _cache[key] = (time.time(), value)
        return value


def http_get(url: str, params: dict | None = None, timeout: float = 25) -> str:
    if params:
        url += "?" + urllib.parse.urlencode(params)
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read().decode("utf-8", "replace")


# ---------------------------------------------------------------------------------------------
# Surf model
# ---------------------------------------------------------------------------------------------

def angle_diff(a: float, b: float) -> float:
    """Smallest absolute difference between two compass bearings (0-180)."""
    return abs((a - b + 180) % 360 - 180)


def in_window(direction: float, window: list[float]) -> bool:
    lo, hi = window
    return lo <= direction <= hi if lo <= hi else direction >= lo or direction <= hi


def breaking_height_ft(height_ft: float, period_s: float, direction: float, spot: dict) -> float:
    """Estimated breaking wave height (ft) at a spot for one swell partition."""
    if not height_ft or not period_s or direction is None:
        return 0.0
    window = spot.get("window") or [spot["facing"] - 85, spot["facing"] + 85]
    window = [w % 360 for w in window]
    if not in_window(direction % 360, window):
        return 0.0
    exposure = max(0.0, math.cos(math.radians(angle_diff(direction, spot["facing"]))))
    h0 = height_ft * 0.3048
    hb = 0.39 * 9.81 ** 0.2 * (period_s * h0 ** 2) ** 0.4  # Komar & Gaughan (1972)
    return hb * exposure * 0.65 / 0.3048  # 0.65: calibrates to "surf height" (not face height)


def surf_range(total_ft: float) -> tuple[int, int]:
    if total_ft < 0.6:
        return 0, 1
    lo = max(0, math.floor(total_ft * 0.85))
    hi = max(lo + 1, round(total_ft * 1.15))
    return lo, hi


def size_words(hi_ft: float) -> str:
    return next(word for limit, word in SIZE_WORDS if hi_ft <= limit)


def wind_relation(wind_from: float, speed_mph: float, spot: dict) -> str:
    if speed_mph is None or wind_from is None:
        return "unknown"
    if speed_mph < 5:
        return "glassy"
    offshore_dir = (spot["facing"] + 180) % 360
    d = angle_diff(wind_from, offshore_dir)
    if d <= 45:
        return "offshore"
    if d <= 80:
        return "cross-offshore"
    if d <= 110:
        return "cross-shore"
    if d <= 135:
        return "cross-onshore"
    return "onshore"


def rate(surf_ft: float, period_s: float, wind_kind: str, speed_mph: float) -> int:
    """0-6 index into RATINGS."""
    size_score = [(1, 0), (2, 1), (3, 2), (5, 3), (8, 4), (math.inf, 4.5)]
    score = next(s for limit, s in size_score if surf_ft < limit)
    if surf_ft >= 1:
        score += 1 if period_s >= 13 else 0.5 if period_s >= 10 else -0.5 if period_s < 8 else 0
        speed = speed_mph or 0
        score += {
            "glassy": 0.75,
            "offshore": 0.75 if speed < 20 else 0,
            "cross-offshore": 0.25,
            "cross-shore": -0.5,
            "cross-onshore": -1 if speed >= 8 else -0.5,
            "onshore": -2 if speed >= 12 else -1,
        }.get(wind_kind, 0)
    return int(max(0, min(6, round(score))))


# ---------------------------------------------------------------------------------------------
# Forecast assembly
# ---------------------------------------------------------------------------------------------

MARINE_VARS = [
    "wave_height", "swell_wave_height", "swell_wave_period", "swell_wave_direction",
    "secondary_swell_wave_height", "secondary_swell_wave_period", "secondary_swell_wave_direction",
    "wind_wave_height", "wind_wave_period", "wind_wave_direction", "sea_surface_temperature",
]
WEATHER_VARS = ["wind_speed_10m", "wind_direction_10m", "wind_gusts_10m", "temperature_2m", "weather_code"]


def _batch_params(extra: dict) -> dict:
    spots = CATALOG["spots"]
    return {
        "latitude": ",".join(str(s["lat"]) for s in spots),
        "longitude": ",".join(str(s["lon"]) for s in spots),
        "timezone": TZ,
        "forecast_days": FORECAST_DAYS,
        **extra,
    }


def load_raw_forecast() -> dict:
    marine = json.loads(http_get("https://marine-api.open-meteo.com/v1/marine", _batch_params(
        {"hourly": ",".join(MARINE_VARS), "length_unit": "imperial"})))
    weather = json.loads(http_get("https://api.open-meteo.com/v1/forecast", _batch_params(
        {"hourly": ",".join(WEATHER_VARS), "daily": "sunrise,sunset",
         "wind_speed_unit": "mph", "temperature_unit": "fahrenheit"})))
    if isinstance(marine, dict):
        marine, weather = [marine], [weather]
    return {"marine": marine, "weather": weather, "fetched": datetime.now().isoformat(timespec="seconds")}


def build_spot_forecast(spot: dict, marine: dict, weather: dict) -> dict:
    mh, wh = marine["hourly"], weather["hourly"]
    wtimes = {t: i for i, t in enumerate(wh["time"])}
    hours = []
    for i, t in enumerate(mh["time"]):
        swells = []
        for prefix in ("swell_wave", "secondary_swell_wave", "wind_wave"):
            h, p, d = mh[f"{prefix}_height"][i], mh[f"{prefix}_period"][i], mh[f"{prefix}_direction"][i]
            if h and p and d is not None and h >= 0.3:
                swells.append({"height": round(h, 1), "period": round(p, 1), "direction": round(d),
                               "kind": "wind swell" if prefix == "wind_wave" else "swell",
                               "surf": breaking_height_ft(h, p, d, spot)})
        swells.sort(key=lambda s: s["surf"], reverse=True)
        total = math.sqrt(sum(s["surf"] ** 2 for s in swells))
        lo, hi = surf_range(total)
        dom_period = swells[0]["period"] if swells else 0
        wi = wtimes.get(t)
        speed = wh["wind_speed_10m"][wi] if wi is not None else None
        wdir = wh["wind_direction_10m"][wi] if wi is not None else None
        kind = wind_relation(wdir, speed, spot)
        sst_c = mh["sea_surface_temperature"][i]
        hours.append({
            "time": t,
            "surf_min": lo, "surf_max": hi, "surf": round(total, 2),
            "rating": rate(hi, dom_period, kind, speed),
            "swells": [{k: v for k, v in s.items() if k != "surf"} | {"impact": round(s["surf"], 1)}
                       for s in swells[:3]],
            "wave_height": mh["wave_height"][i],
            "wind_speed": speed, "wind_dir": wdir, "wind_kind": kind,
            "wind_gust": wh["wind_gusts_10m"][wi] if wi is not None else None,
            "air_temp": wh["temperature_2m"][wi] if wi is not None else None,
            "weather_code": wh["weather_code"][wi] if wi is not None else None,
            "water_temp": round(sst_c * 9 / 5 + 32) if sst_c is not None else None,
        })
    daily = weather.get("daily", {})
    sun = [{"date": d, "sunrise": r, "sunset": s}
           for d, r, s in zip(daily.get("time", []), daily.get("sunrise", []), daily.get("sunset", []))]
    return {"spot": spot, "hours": hours, "sun": sun}


def forecasts() -> dict:
    raw = cached("forecast", 30 * 60, load_raw_forecast)
    out = {}
    for spot, marine, weather in zip(CATALOG["spots"], raw["marine"], raw["weather"]):
        out[spot["id"]] = build_spot_forecast(spot, marine, weather)
    return {"fetched": raw["fetched"], "spots": out}


def current_index(hours: list[dict]) -> int:
    now = datetime.now().strftime("%Y-%m-%dT%H:00")
    for i, h in enumerate(hours):
        if h["time"] >= now:
            return i
    return max(0, len(hours) - 1)


def overview() -> dict:
    data = forecasts()
    result = []
    for sid, f in data["spots"].items():
        h = f["hours"][current_index(f["hours"])] if f["hours"] else {}
        result.append({"id": sid, **{k: h.get(k) for k in (
            "surf_min", "surf_max", "rating", "wind_speed", "wind_dir", "wind_kind", "water_temp")}})
    return {"fetched": data["fetched"], "spots": result}


# ---------------------------------------------------------------------------------------------
# Tides
# ---------------------------------------------------------------------------------------------

def load_tides(station: str) -> dict:
    begin = (datetime.now() - timedelta(days=1)).strftime("%Y%m%d")
    base = {"product": "predictions", "application": "SurfCams", "begin_date": begin,
            "range": 24 * (FORECAST_DAYS + 1), "datum": "MLLW", "station": station,
            "time_zone": "lst_ldt", "units": "english", "format": "json"}
    url = "https://api.tidesandcurrents.noaa.gov/api/prod/datagetter"
    hilo = json.loads(http_get(url, {**base, "interval": "hilo"}))["predictions"]
    curve = json.loads(http_get(url, {**base, "interval": "30"}))["predictions"]
    fix = lambda t: t.replace(" ", "T")  # noqa: E731
    return {
        "station": CATALOG["tide_station"],
        "hilo": [{"time": fix(p["t"]), "height": round(float(p["v"]), 2), "type": p["type"]} for p in hilo],
        "curve": [{"time": fix(p["t"]), "height": round(float(p["v"]), 2)} for p in curve],
    }


# ---------------------------------------------------------------------------------------------
# Buoys (NDBC realtime2 standard meteorological text)
# ---------------------------------------------------------------------------------------------

def _num(v: str):
    return None if v in ("MM", "") else float(v)


def parse_ndbc(text: str, hours: int = 24) -> list[dict]:
    lines = text.splitlines()
    if len(lines) < 3:
        return []
    cols = lines[0].lstrip("#").split()
    rows = []
    for line in lines[2:]:
        parts = line.split()
        if len(parts) != len(cols):
            continue
        r = dict(zip(cols, parts))
        stamp = datetime(int(r["YY"]), int(r["MM"]), int(r["DD"]), int(r["hh"]), int(r["mm"]))
        wvht, wtmp, wspd = _num(r.get("WVHT", "MM")), _num(r.get("WTMP", "MM")), _num(r.get("WSPD", "MM"))
        rows.append({
            "time_utc": stamp.isoformat() + "Z",
            "wave_height": round(wvht * 3.28084, 1) if wvht is not None else None,
            "dominant_period": _num(r.get("DPD", "MM")),
            "average_period": _num(r.get("APD", "MM")),
            "direction": _num(r.get("MWD", "MM")),
            "water_temp": round(wtmp * 9 / 5 + 32, 1) if wtmp is not None else None,
            "wind_speed": round(wspd * 2.23694, 1) if wspd is not None else None,
            "wind_dir": _num(r.get("WDIR", "MM")),
        })
    if not rows:
        return rows
    newest = datetime.fromisoformat(rows[0]["time_utc"][:-1])
    return [r for r in rows if newest - datetime.fromisoformat(r["time_utc"][:-1]) <= timedelta(hours=hours)]


def load_buoys() -> list[dict]:
    out = []
    for b in CATALOG["buoys"]:
        try:
            rows = parse_ndbc(http_get(f"https://www.ndbc.noaa.gov/data/realtime2/{b['id']}.txt"))
        except Exception as exc:
            out.append({**b, "error": str(exc), "latest": None, "history": []})
            continue
        latest = next((r for r in rows if r["wave_height"] is not None or r["wind_speed"] is not None), None)
        out.append({**b, "latest": latest, "history": list(reversed(rows)),
                    "url": f"https://www.ndbc.noaa.gov/station_page.php?station={b['id']}"})
    return out


# ---------------------------------------------------------------------------------------------
# HTTP server
# ---------------------------------------------------------------------------------------------

CONTENT_TYPES = {".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
                 ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png",
                 ".ico": "image/x-icon", ".json": "application/json"}


class Handler(BaseHTTPRequestHandler):
    server_version = f"SurfCams/{__version__}"

    def log_message(self, fmt, *args):  # keep the console quiet
        pass

    def _send(self, status: int, body: bytes, ctype: str):
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _json(self, obj, status: int = 200):
        self._send(status, json.dumps(obj).encode(), "application/json")

    def do_GET(self):  # noqa: N802
        parsed = urllib.parse.urlparse(self.path)
        path, query = parsed.path, urllib.parse.parse_qs(parsed.query)
        try:
            if path == "/api/catalog":
                return self._json({**CATALOG, "version": __version__, "ratings": RATINGS})
            if path == "/api/overview":
                return self._json(overview())
            if path == "/api/forecast":
                sid = query.get("spot", [""])[0]
                if sid not in SPOTS:
                    return self._json({"error": f"unknown spot {sid!r}"}, 404)
                data = forecasts()
                f = data["spots"][sid]
                return self._json({**f, "fetched": data["fetched"], "now_index": current_index(f["hours"]),
                                   "size_words": size_words(f["hours"][current_index(f["hours"])]["surf_max"])
                                   if f["hours"] else ""})
            if path == "/api/tides":
                station = CATALOG["tide_station"]["id"]
                return self._json(cached(f"tides-{station}-{datetime.now():%Y%m%d}", 6 * 3600,
                                         lambda: load_tides(station)))
            if path == "/api/buoys":
                return self._json(cached("buoys", 10 * 60, load_buoys))
            return self._static(path)
        except Exception as exc:  # surface upstream failures to the UI instead of hanging
            return self._json({"error": f"{type(exc).__name__}: {exc}"}, 502)

    def _static(self, path: str):
        rel = "index.html" if path in ("", "/") else path.lstrip("/")
        target = (WEB_DIR / rel).resolve()
        if WEB_DIR not in target.parents or not target.is_file():
            return self._send(404, b"not found", "text/plain")
        self._send(200, target.read_bytes(), CONTENT_TYPES.get(target.suffix, "application/octet-stream"))


class Server(ThreadingHTTPServer):
    # Python's HTTPServer sets SO_REUSEADDR, which on Windows lets a second instance silently share the port.
    allow_reuse_address = sys.platform != "win32"
    daemon_threads = True


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--port", type=int, default=8765)
    ap.add_argument("--no-browser", action="store_true", help="don't open a browser tab")
    args = ap.parse_args()
    url = f"http://127.0.0.1:{args.port}/"
    try:
        server = Server(("127.0.0.1", args.port), Handler)
    except OSError:
        print(f"Port {args.port} is already in use - SurfCams is probably already running at {url}")
        if not args.no_browser:
            webbrowser.open(url)
        return
    print(f"SurfCams v{__version__} running at {url}  (Ctrl+C to stop)")
    threading.Thread(target=lambda: cached("forecast", 30 * 60, load_raw_forecast), daemon=True).start()
    if not args.no_browser:
        webbrowser.open(url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
