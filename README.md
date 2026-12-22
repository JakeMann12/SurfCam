# SurfCams

A local, personal Surfline-style dashboard for San Diego: cams, surf forecast, tides and buoys.

## Desktop app (recommended)
```powershell
uv run python SurfCams\surfcams_desktop.py   # or double-click run_gui_desktop.bat
```
One window with two Edge WebView2 panes: the dashboard on the left, and a cam browser on the right.
Cams whose operators only allow playback on their own site (HDOnTap, SkylineWebcams, hotel cams) load
there as normal pages, like a browser tab. Nothing is stripped from them. On Tourmaline and Pacific
Beach, the HDOnTap "Pacific Beach Live Surf Webcam" auto-plays in the pane while the dashboard shows
the Crystal Pier still. Cams marked `"pane": true` in `catalog.json` get this treatment. Needs
`pywebview` (in `pyproject.toml`) and the WebView2 runtime that ships with Windows.

## Browser mode
```powershell
uv run python SurfCams\surfcams.py           # opens http://127.0.0.1:8765 in your default browser
uv run python SurfCams\surfcams.py --port 9000 --no-browser
```

Or double-click `run_gui.bat`. The server itself uses only the Python standard library. Open it in
Edge or Chrome. VS Code's built-in browser doesn't include the video codecs that YouTube and IPCamLive
need. Owner-site cams open in a reusable pop-out window instead of the side pane.

## iPhone app (sideload)
Every push to `main` runs [.github/workflows/ios.yml](.github/workflows/ios.yml). It builds an unsigned
`SurfCams.ipa` and publishes it to the
[`ios-latest` release](https://github.com/JakeMann12/SurfCam/releases/tag/ios-latest). The IPA is also
attached to each run as an artifact. Install it with Sideloadly or AltStore, which re-sign it with your
Apple ID. A free Apple ID's signature expires after 7 days, so re-sideload after that. The app
(`ios/`, BeeWare Briefcase + Toga) runs the same `surfcams.py` server inside the app and shows the
dashboard in a WebView. Owner-site cams (pop-out/side-pane ones) don't open in the app.

## Tabs
- **Forecast**: pick a spot on the left. You get the nearest cams, the current surf estimate and rating,
  swells, wind, tide, water temperature, sun times, 7-day surf/wind/tide charts and a day table.
- **Map**: every surf spot (colored by rating, with surf height), every cam (click to play) and the
  buoys with their live readings. Layers can be toggled. Uses Leaflet and OpenStreetMap tiles.
- **Cams**: every cam, filterable by region. Click to play. Cams marked **SIDE PANE** (desktop) or
  **POP-OUT** (browser) only stream on their owner's website. Still-image cams have a "Watch live"
  button. Surfline cams are listed as links to surfline.com.
- **Buoys**: latest CDIP / NDBC readings (height, period, direction, water temp) with 24 h trends.

## Data sources (free, no keys)
| What | Source |
| --- | --- |
| Swell, water temp | [Open-Meteo Marine](https://open-meteo.com/en/docs/marine-weather-api) |
| Wind, air temp, sunrise/sunset | [Open-Meteo Forecast](https://open-meteo.com/en/docs) |
| Tides | [NOAA CO-OPS](https://api.tidesandcurrents.noaa.gov/api/prod/) station 9410230 (La Jolla) |
| Buoys | [NDBC realtime2](https://www.ndbc.noaa.gov/) (CDIP buoys) |
| Cams | Operators' own public players. The list is in `catalog.json` |

Responses are cached in memory: forecast 30 min, buoys 10 min, tides 6 h.

## Surf height and rating
Surf height is an estimate. Each swell part (primary, secondary, wind swell) gets a breaking height
from the Komar-Gaughan formula. That height is scaled by how directly the swell hits the beach (the
spot's `facing`, optionally limited by a `window` of allowed directions), and the parts are combined as
root-sum-square. The rating mixes size, period and how offshore or onshore the wind is for that beach.
Tweak `facing`/`window` per spot in `catalog.json`.

## Editing cams and spots
`catalog.json` holds `spots`, `cams` (`type`: `youtube` | `iframe` | `snapshot` | `link`), `surfline`
links and `buoys`. A spot's `"default_cam": "<cam id>"` pins which cam it opens on (otherwise the
nearest playable cam is used). YouTube live IDs change sometimes. When one goes dead, grab the new ID
from the channel's live page.

## Tests
```powershell
cd SurfCams; uv run python -m unittest test_surfcams -v
```
