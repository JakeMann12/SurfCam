# SurfCams - Version History

Bump `__version__` in `surfcams.py` for every change (MAJOR.MINOR.PATCH) and add an entry here.

## v1.0.0 - December 21st 2026 1:50 pm PST - JakeMonarchMann
- Local Surfline-style dashboard for San Diego: 21 surf spots with a surf-height estimate, color rating,
  swells, wind (offshore/onshore), tide, water temp, sunrise/sunset and 7-day charts + table.
- 53 public cams (YouTube, official Surfline embed widgets, IPCamLive, EarthCam, HDOnTap stills) plus
  66 Surfline cam links; nearest cams shown on each spot page.
- Live CDIP/NDBC buoy readings with 24 h sparklines.

## v1.0.1 - December 21st 2026 2:20 pm PST - JakeMonarchMann
- Removed the two Mission Bay (bay-side) YouTube cams; they were useless for surf and hijacked the
  Tourmaline / PB player.
- "Mission Beach & Crystal Pier" now shows the live HDOnTap Crystal Pier still in-app instead of linking
  out, so Tourmaline and Pacific Beach open on a real PB pier view.

## v1.2.0 - December 21st 2026 3:00 pm PST - JakeMonarchMann
- New desktop app (`surfcams_desktop.py`, `run_gui_desktop.bat`): the dashboard and a built-in cam browser
  pane (Edge WebView2) side by side in one window. Owner-site cams play in the pane instead of a pop-up.
- HDOnTap "Pacific Beach Live Surf Webcam" (186699) and "Mission Beach & Crystal Pier" (475932) are marked
  as key cams: on Tourmaline / PB the nearest one auto-plays in the pane while the dashboard shows the
  Crystal Pier still. Streams autoplay in the pane.
- New Map tab (Leaflet + OpenStreetMap): surf spots colored by rating, every cam (play from the popup)
  and the CDIP/NDBC buoys with live readings.
- Fixed: on Windows a second server instance could silently share port 8765; it now reports that
  SurfCams is already running and opens it instead.

## v1.2.1 - December 21st 2026 3:05 pm PST - JakeMonarchMann
- Spots can pin their main cam with `"default_cam"` in `catalog.json`. Tourmaline now defaults to the
  north-facing HDOnTap "Pacific Beach Live Surf Webcam" (186699) instead of the Crystal Pier still.

## v1.3.0 - December 21st 2026 4:50 pm PST - JakeMonarchMann
- iPhone app: every push to `main` builds an unsigned `SurfCams.ipa` (GitHub Actions, BeeWare Briefcase)
  and publishes it to the `ios-latest` release for sideloading with Sideloadly / AltStore. The app runs
  the same server in-process and shows the dashboard in a WebView.

## v1.1.0 - December 21st 2026 2:35 pm PST - JakeMonarchMann
- Cams whose operators block embedding (HDOnTap, SkylineWebcams, etc.) now play in a single reusable
  pop-out window docked to the right of the screen instead of a new tab.
- Still-image cams (e.g. Crystal Pier) get a "Watch live (pop-out)" button for the operator's video.
