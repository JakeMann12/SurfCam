"use strict";

const state = { catalog: null, overview: null, spot: null, region: "All", playableOnly: false, tides: null };
const RATING_COLORS = ["var(--r0)", "var(--r1)", "var(--r2)", "var(--r3)", "var(--r4)", "var(--r5)", "var(--r6)"];
const NEARBY_KM = 4;
const DESKTOP = !!(window.chrome && window.chrome.webview); // running inside surfcams_desktop.py
const POP_WHERE = DESKTOP ? "side pane" : "pop-out";
const $ = (sel, el = document) => el.querySelector(sel);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

async function api(path) {
  const res = await fetch(path);
  const body = await res.json();
  if (!res.ok || body.error) throw new Error(body.error || res.statusText);
  return body;
}

// ---------- helpers ----------
const COMPASS = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];
const compass = (deg) => (deg == null ? "–" : COMPASS[Math.round(((deg % 360) + 360) % 360 / 22.5) % 16]);
// "from" bearing -> arrow pointing where it travels
const arrow = (deg, cls = "") => deg == null ? "" : `<span class="arrow ${cls}" style="transform:rotate(${deg + 180}deg)">↑</span>`;
const fmtTime = (iso) => new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
const fmtHour = (iso) => new Date(iso).toLocaleTimeString([], { hour: "numeric" });
const fmtDay = (iso) => new Date(iso).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });
const surfText = (h) => (h.surf_max <= 1 ? "0-1" : `${h.surf_min}-${h.surf_max}`);
const ratingPill = (r) => `<span class="rating-pill" style="background:${RATING_COLORS[r]}">${state.catalog.ratings[r]}</span>`;
const kindLabel = (k) => ({ "glassy": "Glassy", "offshore": "Offshore", "cross-offshore": "Cross-offshore",
  "cross-shore": "Cross-shore", "cross-onshore": "Cross-onshore", "onshore": "Onshore" }[k] || "");

function distKm(a, b) {
  const R = 6371, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

// ---------- cam rendering ----------
const isPlayable = (c) => c.type !== "link";
const ytEmbed = (id) => `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&mute=1&playsinline=1&rel=0`;
const snapUrl = (src) => src + (src.includes("?") ? "&" : "?") + "t=" + Math.floor(Date.now() / 60000);

function thumbHtml(cam) {
  if (cam.type === "youtube")
    return `<span class="badge live">LIVE</span><img loading="lazy" src="https://i.ytimg.com/vi/${cam.video}/hqdefault_live.jpg" onerror="this.onerror=null;this.src='https://i.ytimg.com/vi/${cam.video}/hqdefault.jpg'" alt="">`;
  if (cam.type === "snapshot")
    return `<span class="badge still">EVERY MIN</span><img loading="lazy" data-snap="${esc(cam.views[0].src)}" src="${esc(snapUrl(cam.views[0].src))}" alt="">`;
  if (cam.type === "iframe") return `<span class="badge live">LIVE</span><span class="ph">▶ Live player</span>`;
  return `<span class="badge">${DESKTOP ? "SIDE PANE" : "POP-OUT"}</span><span class="ph">⧉ Plays in ${POP_WHERE} · ${esc(new URL(cam.url).hostname.replace("www.", ""))}</span>`;
}

function playerHtml(cam, viewIdx = 0) {
  let inner;
  if (cam.type === "youtube") {
    inner = `<iframe src="${ytEmbed(cam.video)}" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>`;
  } else if (cam.type === "iframe") {
    inner = `<iframe src="${esc(cam.src)}" allow="autoplay; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>`;
  } else if (cam.type === "snapshot") {
    const v = cam.views[viewIdx];
    const btns = cam.views.length > 1 ? `<div class="views">${cam.views.map((x, i) =>
      `<button data-view-idx="${i}" class="${i === viewIdx ? "active" : ""}">${esc(x.label)}</button>`).join("")}</div>` : "";
    inner = `${btns}<img data-snap="${esc(v.src)}" src="${esc(snapUrl(v.src))}" alt="${esc(cam.name)}">
      <span class="stamp">Still image · refreshes every minute</span>`;
  } else if (DESKTOP && cam.pane) {
    inner = `<div class="link-card"><div style="font-size:18px">${esc(cam.name)}</div>
      <div class="muted">Playing live in the side pane →</div>
      <a class="rating-pill" style="background:var(--accent)" href="${esc(cam.url)}" data-popout data-title="${esc(cam.name)}">▶ Reload in side pane</a></div>`;
  } else {
    inner = `<div class="link-card"><div style="font-size:18px">${esc(cam.name)}</div>
      <div class="muted">This operator only allows the stream on their own site, so it plays in the ${POP_WHERE}.</div>
      <a class="rating-pill" style="background:var(--accent)" href="${esc(cam.url)}" data-popout data-title="${esc(cam.name)}">▶ Watch live</a></div>`;
  }
  const watchLive = cam.type === "snapshot" ? `<a href="${esc(cam.url)}" data-popout data-title="${esc(cam.name)}">▶ Watch live (${POP_WHERE})</a> · ` : "";
  return `<div class="player" data-cam="${esc(cam.id)}">${inner}</div>
    <div class="player-caption"><span><b style="color:var(--text)">${esc(cam.name)}</b> · ${esc(cam.where || cam.region)} · ${esc(cam.credit)}</span>
    <span style="white-space:nowrap">${watchLive}<a href="${esc(cam.url)}" target="_blank" rel="noopener">source ↗</a></span></div>`;
}

// Operators that block embedding get their own player: in the desktop app (WebView2) a side pane,
// in a normal browser one reusable window docked to the right edge.
function popOut(url, title = "", force = false) {
  if (DESKTOP) return window.chrome.webview.postMessage(JSON.stringify({ type: "cam", url, title, force }));
  const w = Math.min(1000, Math.round(screen.availWidth * 0.5)), h = Math.round(w * 0.62);
  const left = (screen.availLeft || 0) + screen.availWidth - w, top = (screen.availTop || 0) + 40;
  const win = window.open(url, "surfcam-popout", `popup=yes,width=${w},height=${h},left=${left},top=${top}`);
  if (!win) return window.open(url, "_blank", "noopener");
  win.opener = null;
  win.focus();
}
document.addEventListener("click", (e) => {
  const a = e.target.closest("[data-popout]");
  if (!a) return;
  e.preventDefault();
  e.stopPropagation();
  popOut(a.getAttribute("href"), a.dataset.title || "", true);
});

function wireSnapshotViews(container, cam) {
  container.querySelectorAll("[data-view-idx]").forEach((b) => b.addEventListener("click", (e) => {
    e.stopPropagation();
    const holder = b.closest(".player").parentElement;
    holder.innerHTML = playerHtml(cam, +b.dataset.viewIdx);
    wireSnapshotViews(holder, cam);
  }));
}

function openModal(cam) {
  if (cam.type === "link") return popOut(cam.url, cam.name);
  const m = $("#modal");
  $("#modal-content").innerHTML = playerHtml(cam);
  wireSnapshotViews($("#modal-content"), cam);
  m.hidden = false;
}
function closeModal() { $("#modal").hidden = true; $("#modal-content").innerHTML = ""; }

setInterval(() => document.querySelectorAll("img[data-snap]").forEach((img) => { img.src = snapUrl(img.dataset.snap); }), 60000);

// ---------- forecast view ----------
function renderSpotList() {
  const ov = Object.fromEntries((state.overview?.spots || []).map((s) => [s.id, s]));
  let html = "", region = null;
  for (const s of state.catalog.spots) {
    if (s.region !== region) { region = s.region; html += `<div class="region-head">${esc(region)}</div>`; }
    const o = ov[s.id];
    const surf = o ? `${o.surf_max <= 1 ? "0-1" : `${o.surf_min}-${o.surf_max}`} ft` : "…";
    const color = o ? RATING_COLORS[o.rating] : "var(--line)";
    html += `<div class="spot-row ${state.spot === s.id ? "active" : ""}" data-spot="${s.id}" title="${o ? state.catalog.ratings[o.rating] : ""}">
      <span class="rbar" style="background:${color}"></span><span class="name">${esc(s.name)}</span><span class="surf">${surf}</span></div>`;
  }
  $("#spot-list").innerHTML = html;
}

function nearbyCams(spot) {
  const cams = state.catalog.cams
    .map((c) => ({ c, d: distKm(spot, c) }))
    .filter((x) => x.d <= NEARBY_KM)
    .sort((a, b) => (isPlayable(b.c) - isPlayable(a.c)) || a.d - b.d)
    .map((x) => x.c);
  // A spot can pin its main cam (catalog "default_cam"), e.g. Tourmaline -> the north-facing PB cam.
  const pinned = cams.findIndex((c) => c.id === spot.default_cam);
  if (pinned > 0) cams.unshift(...cams.splice(pinned, 1));
  return cams;
}

// Desktop app only: the spot's pinned cam, else the closest important owner-site cam, auto-plays in the side pane.
function sidePaneCam(spot) {
  if (!DESKTOP) return null;
  const pinned = state.catalog.cams.find((c) => c.id === spot.default_cam && c.pane);
  if (pinned) return pinned;
  return state.catalog.cams.filter((c) => c.pane && distKm(spot, c) <= NEARBY_KM)
    .sort((a, b) => distKm(spot, a) - distKm(spot, b))[0] || null;
}

async function selectSpot(id) {
  state.spot = id;
  location.hash = `spot=${id}`;
  renderSpotList();
  const el = $("#spot-detail");
  el.innerHTML = `<div class="loading">Loading forecast…</div>`;
  try {
    const [f, tides] = await Promise.all([api(`/api/forecast?spot=${id}`), state.tides || api("/api/tides")]);
    state.tides = tides;
    if (state.spot === id) renderSpot(f, tides);
  } catch (e) {
    el.innerHTML = `<div class="error">Couldn't load forecast: ${esc(e.message)}</div>`;
  }
}

function tideNow(tides) {
  const now = Date.now();
  const curve = tides.curve.map((p) => ({ t: new Date(p.time).getTime(), h: p.height }));
  let i = curve.findIndex((p) => p.t >= now);
  if (i <= 0) i = 1;
  const a = curve[i - 1], b = curve[i];
  const h = a.h + (b.h - a.h) * ((now - a.t) / (b.t - a.t));
  const next = tides.hilo.filter((p) => new Date(p.time).getTime() > now).slice(0, 2);
  return { h, rising: b.h > a.h, next };
}

function renderSpot(f, tides) {
  const spot = f.spot, now = f.hours[f.now_index];
  const cams = nearbyCams(spot);
  const sl = state.catalog.surfline.filter((s) => s.spot === spot.id);
  const today = f.sun.find((s) => s.date === now.time.slice(0, 10)) || f.sun[0];
  const t = tideNow(tides);

  const camBlock = cams.length ? `
    <div class="cam-block">
      <div id="main-player">${playerHtml(cams[0])}</div>
      <div class="cam-side">${cams.map((c, i) => `<div class="mini ${i === 0 ? "active" : ""}" data-cam-pick="${c.id}">
        <div class="thumb">${thumbHtml(c)}</div><span>${esc(c.name)}</span></div>`).join("")}</div>
    </div>` : `<div class="card muted" style="margin-bottom:18px">No free embeddable cams within ${NEARBY_KM} km — try the Surfline links below or the Cams tab.</div>`;
  const slLinks = sl.length ? `<div class="sl-links"><span class="muted">Surfline cams:</span>${sl.map((s) =>
    `<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.name)} ↗</a>`).join("")}</div>` : "";

  const swells = now.swells.length ? now.swells.map((s) => `<div class="swell-line">${arrow(s.direction)}
      <b>${s.height.toFixed(1)}ft</b> ${s.period.toFixed(0)}s <span class="muted">${compass(s.direction)} ${s.direction}°${s.kind === "wind swell" ? " (wind)" : ""}</span></div>`).join("")
    : `<div class="muted">No significant swell</div>`;

  $("#spot-detail").innerHTML = `
    <div class="spot-head">
      <div><div class="muted">${esc(spot.region)} · beach faces ${compass(spot.facing)} (${spot.facing}°)</div><h1>${esc(spot.name)}</h1></div>
      <div><div class="big-surf">${surfText(now)} <small>ft · ${esc(f.size_words)}</small></div></div>
      <div>${ratingPill(now.rating)}</div>
    </div>
    ${camBlock}${slLinks}
    <div class="cards">
      <div class="card"><h3>Swells</h3>${swells}</div>
      <div class="card"><h3>Wind</h3><div class="val">${arrow(now.wind_dir, "kind-" + now.wind_kind)} ${Math.round(now.wind_speed ?? 0)} <small>mph ${compass(now.wind_dir)}</small></div>
        <div class="sub"><span class="kind-${now.wind_kind}">${kindLabel(now.wind_kind)}</span> · gusts ${Math.round(now.wind_gust ?? 0)} mph</div></div>
      <div class="card"><h3>Tide</h3><div class="val">${t.h.toFixed(1)} <small>ft ${t.rising ? "▲ rising" : "▼ falling"}</small></div>
        <div class="sub">${t.next.map((p) => `${p.type === "H" ? "High" : "Low"} ${p.height.toFixed(1)}ft ${fmtTime(p.time)}`).join(" · ")}</div></div>
      <div class="card"><h3>Water / Air</h3><div class="val">${now.water_temp ?? "–"}°F</div>
        <div class="sub">Air ${Math.round(now.air_temp ?? 0)}°F · ${wetsuit(now.water_temp)}</div></div>
      <div class="card"><h3>Sun</h3><div class="val" style="font-size:18px">☀ ${today ? fmtTime(today.sunrise) : "–"}</div>
        <div class="sub">Sunset ${today ? fmtTime(today.sunset) : "–"}</div></div>
    </div>
    <div class="chart"><h3>Surf height (ft) · 7 days</h3>${surfChart(f)}</div>
    <div class="chart"><h3>Wind (mph)</h3>${windChart(f)}</div>
    <div class="chart"><h3>Tide (ft) · ${esc(tides.station.name)}</h3>${tideChart(f, tides)}</div>
    ${dayTable(f)}
    <p class="muted small">Forecast from Open-Meteo (updated ${esc(f.fetched.replace("T", " "))}). Surf height is a model estimate from swell size, period and direction — always check the cam.</p>`;

  $("#spot-detail").querySelectorAll("[data-cam-pick]").forEach((m) => m.addEventListener("click", () => {
    const cam = state.catalog.cams.find((c) => c.id === m.dataset.camPick);
    if (DESKTOP && cam.pane) popOut(cam.url, cam.name);
    if (cam.type === "link" && !(DESKTOP && cam.pane)) return popOut(cam.url, cam.name);
    $("#main-player").innerHTML = playerHtml(cam);
    wireSnapshotViews($("#main-player"), cam);
    $("#spot-detail").querySelectorAll(".mini").forEach((x) => x.classList.toggle("active", x === m));
  }));
  if (cams.length) wireSnapshotViews($("#main-player"), cams[0]);
  const pane = sidePaneCam(spot);
  if (pane) popOut(pane.url, pane.name);
}

function wetsuit(f) {
  if (f == null) return "";
  if (f >= 72) return "boardshorts";
  if (f >= 67) return "spring suit / 2mm";
  if (f >= 62) return "3/2 fullsuit";
  if (f >= 57) return "4/3 fullsuit";
  return "4/3 + booties";
}

// ---------- charts (plain SVG) ----------
const W = 1000, PAD_L = 34, PAD_R = 8;
function timeScale(f) {
  const t0 = new Date(f.hours[0].time).getTime(), t1 = new Date(f.hours[f.hours.length - 1].time).getTime() + 3600e3;
  return { t0, t1, x: (t) => PAD_L + ((new Date(t).getTime() - t0) / (t1 - t0)) * (W - PAD_L - PAD_R) };
}
function dayGrid(f, sc, H, top = 0) {
  let g = "";
  const days = [...new Set(f.hours.map((h) => h.time.slice(0, 10)))];
  for (const d of days) {
    const x = sc.x(`${d}T00:00`);
    g += `<line x1="${x}" x2="${x}" y1="${top}" y2="${H - 16}" stroke="var(--line)"/>
      <text x="${x + 4}" y="${H - 3}">${fmtDay(`${d}T12:00`)}</text>`;
  }
  for (const s of f.sun) { // shade night
    const next = f.sun.find((n) => n.date > s.date);
    const a = sc.x(s.sunset), b = next ? sc.x(next.sunrise) : W - PAD_R;
    if (a < W - PAD_R) g = `<rect x="${a}" y="${top}" width="${Math.max(0, Math.min(b, W - PAD_R) - a)}" height="${H - 16 - top}" fill="rgba(0,0,0,.25)"/>` + g;
  }
  const first = f.sun[0];
  if (first) g = `<rect x="${PAD_L}" y="${top}" width="${Math.max(0, sc.x(first.sunrise) - PAD_L)}" height="${H - 16 - top}" fill="rgba(0,0,0,.25)"/>` + g;
  const nx = sc.x(f.hours[f.now_index].time);
  g += `<line x1="${nx}" x2="${nx}" y1="${top}" y2="${H - 16}" stroke="var(--accent)" stroke-dasharray="3 3"/>`;
  return g;
}
function yAxis(max, H, top, unit, step) {
  let g = "";
  for (let v = 0; v <= max; v += step) {
    const y = H - 16 - (v / max) * (H - 16 - top);
    g += `<line x1="${PAD_L}" x2="${W - PAD_R}" y1="${y}" y2="${y}" stroke="var(--line)" stroke-opacity=".5"/><text x="2" y="${y + 4}">${v}${unit}</text>`;
  }
  return g;
}

function surfChart(f) {
  const H = 170, top = 10, sc = timeScale(f);
  const max = Math.max(4, ...f.hours.map((h) => h.surf_max)) + 1;
  const step = max > 12 ? 4 : 2;
  const y = (v) => H - 16 - (v / max) * (H - 16 - top);
  const bw = ((W - PAD_L - PAD_R) / f.hours.length) * 3 - 2;
  let bars = "";
  f.hours.forEach((h, i) => {
    if (i % 3) return;
    const x = sc.x(h.time) + 1;
    bars += `<g><title>${fmtDay(h.time)} ${fmtHour(h.time)}: ${surfText(h)} ft · ${state.catalog.ratings[h.rating]}</title>
      <rect x="${x}" y="${y(h.surf_max)}" width="${bw}" height="${H - 16 - y(h.surf_max)}" fill="${RATING_COLORS[h.rating]}" opacity=".45" rx="2"/>
      <rect x="${x}" y="${y(h.surf_min)}" width="${bw}" height="${H - 16 - y(h.surf_min)}" fill="${RATING_COLORS[h.rating]}" rx="2"/></g>`;
  });
  return `<svg viewBox="0 0 ${W} ${H}">${dayGrid(f, sc, H, top)}${yAxis(max, H, top, "", step)}${bars}</svg>`;
}

function windChart(f) {
  const H = 130, top = 22, sc = timeScale(f);
  const max = Math.max(15, ...f.hours.map((h) => h.wind_gust ?? 0)) + 3;
  const y = (v) => H - 16 - (v / max) * (H - 16 - top);
  const line = (k) => f.hours.map((h, i) => `${i ? "L" : "M"}${sc.x(h.time).toFixed(1)},${y(h[k] ?? 0).toFixed(1)}`).join("");
  let arrows = "";
  f.hours.forEach((h, i) => {
    if (i % 3 || h.wind_dir == null) return;
    const x = sc.x(h.time) + 6;
    const color = { "glassy": "#3ccf6e", "offshore": "#3ccf6e", "cross-offshore": "#a6e05a", "cross-shore": "#f5c518",
      "cross-onshore": "#ff8a3d", "onshore": "#ff5a5a" }[h.wind_kind] || "#888";
    arrows += `<g transform="translate(${x},11) rotate(${h.wind_dir + 180})"><title>${fmtDay(h.time)} ${fmtHour(h.time)}: ${Math.round(h.wind_speed)} mph ${compass(h.wind_dir)} (${kindLabel(h.wind_kind)})</title>
      <path d="M0,-7 L4,4 L0,1 L-4,4 Z" fill="${color}"/></g>`;
  });
  return `<svg viewBox="0 0 ${W} ${H}">${dayGrid(f, sc, H, top)}${yAxis(max, H, top, "", 10)}
    <path d="${line("wind_gust")}" fill="none" stroke="#8aa0b8" stroke-dasharray="2 3"/>
    <path d="${line("wind_speed")}" fill="none" stroke="var(--accent)" stroke-width="2"/>${arrows}</svg>`;
}

function tideChart(f, tides) {
  const H = 130, top = 16, sc = timeScale(f);
  const pts = tides.curve.filter((p) => { const t = new Date(p.time).getTime(); return t >= sc.t0 && t <= sc.t1; });
  if (!pts.length) return "";
  const lo = Math.min(...pts.map((p) => p.height)), hi = Math.max(...pts.map((p) => p.height));
  const min = Math.floor(lo) - 0.5, max = Math.ceil(hi) + 0.5;
  const y = (v) => H - 16 - ((v - min) / (max - min)) * (H - 16 - top);
  const d = pts.map((p, i) => `${i ? "L" : "M"}${sc.x(p.time).toFixed(1)},${y(p.height).toFixed(1)}`).join("");
  const area = `${d}L${sc.x(pts[pts.length - 1].time)},${H - 16}L${sc.x(pts[0].time)},${H - 16}Z`;
  const labels = tides.hilo.filter((p) => { const t = new Date(p.time).getTime(); return t >= sc.t0 && t <= sc.t1; })
    .map((p) => `<text x="${sc.x(p.time) - 12}" y="${p.type === "H" ? y(p.height) - 4 : y(p.height) + 12}" style="fill:var(--text);font-size:10px">${p.height.toFixed(1)}</text>`).join("");
  return `<svg viewBox="0 0 ${W} ${H}">${dayGrid(f, sc, H, top)}
    <path d="${area}" fill="rgba(46,168,255,.18)"/><path d="${d}" fill="none" stroke="var(--accent)" stroke-width="2"/>${labels}
    <text x="2" y="${y(Math.ceil(hi)) + 4}">${Math.ceil(hi)}ft</text><text x="2" y="${y(Math.floor(lo)) + 4}">${Math.floor(lo)}ft</text></svg>`;
}

function dayTable(f) {
  const slots = [["6am", "06"], ["9am", "09"], ["Noon", "12"], ["3pm", "15"], ["6pm", "18"]];
  const days = [...new Set(f.hours.map((h) => h.time.slice(0, 10)))];
  const byTime = Object.fromEntries(f.hours.map((h) => [h.time, h]));
  const rows = days.map((d) => `<tr><td><b>${fmtDay(`${d}T12:00`)}</b></td>${slots.map(([, hh]) => {
    const h = byTime[`${d}T${hh}:00`];
    if (!h) return "<td></td>";
    return `<td><span class="cell-surf"><span class="dot" style="background:${RATING_COLORS[h.rating]}"></span><b>${surfText(h)}</b>
      <span class="muted small">${Math.round(h.wind_speed ?? 0)}${compass(h.wind_dir)}</span></span></td>`;
  }).join("")}</tr>`).join("");
  return `<table class="days"><thead><tr><th>Day</th>${slots.map(([l]) => `<th>${l}</th>`).join("")}</tr></thead><tbody>${rows}</tbody></table>
    <div class="muted small" style="margin-top:6px">${state.catalog.ratings.map((r, i) => `<span class="dot" style="background:${RATING_COLORS[i]}"></span> ${r}`).join(" &nbsp; ")}</div>`;
}

// ---------- cams view ----------
function renderCams() {
  const regions = ["All", ...new Set([...state.catalog.cams.map((c) => c.region)])];
  $("#region-filter").innerHTML = regions.map((r) => `<button data-region="${esc(r)}" class="${r === state.region ? "active" : ""}">${esc(r)}</button>`).join("");
  const cams = state.catalog.cams.filter((c) => (state.region === "All" || c.region === state.region) && (!state.playableOnly || isPlayable(c)));
  $("#cam-grid").innerHTML = cams.map((c) => `<div class="tile" data-cam-open="${c.id}">
      <div class="thumb">${thumbHtml(c)}</div>
      <div class="meta"><b>${esc(c.name)}</b><span>${esc(c.where || c.region)} · ${esc(c.credit)}</span></div></div>`).join("")
    || `<div class="muted">No cams match.</div>`;

  const groups = {};
  for (const s of state.catalog.surfline) {
    if (state.region !== "All" && s.region !== state.region) continue;
    const spot = state.catalog.spots.find((x) => x.id === s.spot);
    (groups[spot ? spot.name : "Other"] ||= []).push(s);
  }
  $("#surfline-list").innerHTML = Object.entries(groups).map(([g, list]) => `<div class="grp"><b>${esc(g)}</b>${list.map((s) =>
    `<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.name)} ↗</a>`).join("")}</div>`).join("") || `<div class="muted">None in this region.</div>`;
}

// ---------- buoys view ----------
async function renderBuoys() {
  try {
    const buoys = await api("/api/buoys");
    $("#buoy-grid").innerHTML = buoys.map((b) => {
      const l = b.latest;
      if (!l) return `<div class="card buoy"><h3>${esc(b.name)} · ${b.id}</h3><div class="muted">No recent data</div></div>`;
      const hist = b.history.filter((r) => r.wave_height != null);
      let spark = "";
      if (hist.length > 1) {
        const vals = hist.map((r) => r.wave_height), mn = Math.min(...vals), mx = Math.max(...vals) || 1;
        const pts = vals.map((v, i) => `${(i / (vals.length - 1)) * 300},${45 - ((v - mn) / (mx - mn || 1)) * 40}`).join(" ");
        spark = `<svg viewBox="0 0 300 50" preserveAspectRatio="none"><polyline points="${pts}" fill="none" stroke="var(--accent)" stroke-width="2"/></svg>
          <div class="sub">24h: ${mn.toFixed(1)}–${mx.toFixed(1)} ft</div>`;
      }
      const ago = Math.round((Date.now() - new Date(l.time_utc).getTime()) / 60000);
      const main = l.wave_height != null
        ? `<div class="val">${l.wave_height.toFixed(1)} <small>ft @ ${l.dominant_period ?? "–"}s</small> ${arrow(l.direction)} <small>${compass(l.direction)} ${l.direction ?? ""}°</small></div>`
        : `<div class="val">${arrow(l.wind_dir)} ${l.wind_speed ?? "–"} <small>mph ${compass(l.wind_dir)}</small></div>`;
      return `<div class="card buoy"><h3><a href="${esc(b.url)}" target="_blank" rel="noopener">${esc(b.name)} · ${b.id}</a></h3>${main}
        <div class="sub">${l.water_temp != null ? `Water ${l.water_temp}°F · ` : ""}${l.average_period != null ? `avg period ${l.average_period}s · ` : ""}${ago} min ago</div>${spark}</div>`;
    }).join("");
  } catch (e) {
    $("#buoy-grid").innerHTML = `<div class="error">Couldn't load buoys: ${esc(e.message)}</div>`;
  }
}

// ---------- map view ----------
const mapState = { map: null, layers: {} };
const camColor = (c) => (c.type === "youtube" || c.type === "iframe") ? "#e0245e" : c.type === "snapshot" ? "#2563eb" : "#a855f7";

function camPopup(cam) {
  const thumb = cam.type === "youtube" || cam.type === "snapshot" ? `<div class="thumb">${thumbHtml(cam)}</div>` : "";
  return `<b>${esc(cam.name)}</b><div class="muted small">${esc(cam.where || cam.region)} · ${esc(cam.credit)}</div>${thumb}
    <button class="map-btn" data-map-cam="${esc(cam.id)}">▶ ${cam.type === "link" || (DESKTOP && cam.pane) ? `Watch (${POP_WHERE})` : "Play"}</button>`;
}

function spotPopup(spot) {
  const o = (state.overview?.spots || []).find((s) => s.id === spot.id);
  const sl = state.catalog.surfline.filter((s) => s.spot === spot.id);
  const now = o ? `<div style="font-size:20px;font-weight:700">${o.surf_max <= 1 ? "0-1" : `${o.surf_min}-${o.surf_max}`} ft</div>
    ${ratingPill(o.rating)} <span class="muted small">${Math.round(o.wind_speed ?? 0)} mph ${compass(o.wind_dir)} · ${kindLabel(o.wind_kind)} · water ${o.water_temp ?? "–"}°F</span>` : "";
  const cams = nearbyCams(spot).slice(0, 4).map((c) => `<a href="#" data-map-cam="${esc(c.id)}">${esc(c.name)}</a>`).join(" · ");
  return `<b>${esc(spot.name)}</b><div class="muted small">${esc(spot.region)}</div>${now}
    ${cams ? `<div class="small" style="margin-top:6px">Cams: ${cams}</div>` : ""}
    ${sl.length ? `<div class="small">Surfline: ${sl.map((s) => `<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.name)}</a>`).join(" · ")}</div>` : ""}
    <button class="map-btn" data-map-spot="${esc(spot.id)}">Forecast →</button>`;
}

function spotIcon(spot) {
  const o = (state.overview?.spots || []).find((s) => s.id === spot.id);
  const label = o ? `${o.surf_max <= 1 ? "0-1" : `${o.surf_min}-${o.surf_max}`}ft` : "…";
  const color = o ? RATING_COLORS[o.rating] : "var(--muted)";
  const showName = (mapState.map?.getZoom() ?? 10) >= 12;
  return L.divIcon({ className: "", iconSize: null, iconAnchor: [-6, 12],
    html: `<div class="spot-pin" style="background:${color}">${showName ? `${esc(spot.name)} · ` : ""}${label}</div>` });
}

function refreshSpotMarkers() {
  const layer = mapState.layers.spots;
  if (!layer) return;
  layer.eachLayer((m) => { if (m.options.spot) m.setIcon(spotIcon(m.options.spot)); });
}

async function renderMap() {
  if (typeof L === "undefined") { $("#map").innerHTML = `<div class="error">Map library failed to load (needs internet).</div>`; return; }
  if (mapState.map) { mapState.map.invalidateSize(); refreshSpotMarkers(); return; }
  const map = L.map("map", { zoomControl: true }).setView([32.86, -117.27], 10);
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 18, attribution: "© OpenStreetMap contributors" }).addTo(map);
  mapState.map = map;

  const spots = L.layerGroup(), cams = L.layerGroup(), buoys = L.layerGroup();
  for (const s of state.catalog.spots) {
    L.circleMarker([s.lat, s.lon], { radius: 4, color: "#fff", weight: 1, fillOpacity: 1 }).addTo(spots);
    L.marker([s.lat, s.lon], { icon: spotIcon(s), spot: s }).bindTooltip(s.name).bindPopup(() => spotPopup(s)).addTo(spots);
  }
  for (const c of state.catalog.cams) {
    L.circleMarker([c.lat, c.lon], { radius: c.pane ? 9 : 7, color: "#fff", weight: c.pane ? 3 : 1.5,
      fillColor: camColor(c), fillOpacity: 0.95 }).bindTooltip(c.name).bindPopup(() => camPopup(c), { maxWidth: 320 }).addTo(cams);
  }
  mapState.layers = { spots, cams, buoys };
  [spots, cams, buoys].forEach((l) => l.addTo(map));
  map.on("zoomend", refreshSpotMarkers);

  try {
    const data = await api("/api/buoys");
    for (const b of data) {
      if (b.lat == null) continue;
      const l = b.latest;
      const txt = l ? (l.wave_height != null ? `${l.wave_height.toFixed(1)}ft ${l.dominant_period ?? ""}s` : `${l.wind_speed ?? "–"}mph`) : "–";
      L.marker([b.lat, b.lon], { icon: L.divIcon({ className: "", iconSize: null, iconAnchor: [0, 10], html: `<div class="buoy-pin">⚓ ${txt}</div>` }) })
        .bindPopup(`<b><a href="${esc(b.url)}" target="_blank" rel="noopener">${esc(b.name)} · ${b.id}</a></b>
          ${l ? `<div>${txt} ${l.direction != null ? `from ${compass(l.direction)} ${l.direction}°` : ""}</div>
          <div class="muted small">${l.water_temp != null ? `Water ${l.water_temp}°F` : ""}</div>` : ""}`).addTo(buoys);
    }
  } catch { /* buoys are optional on the map */ }

  document.querySelectorAll(".map-legend [data-layer]").forEach((cb) => cb.addEventListener("change", () => {
    const l = mapState.layers[cb.dataset.layer];
    cb.checked ? l.addTo(map) : map.removeLayer(l);
  }));
  document.addEventListener("click", (e) => {
    const camBtn = e.target.closest("#map [data-map-cam]"), spotBtn = e.target.closest("#map [data-map-spot]");
    if (camBtn) {
      e.preventDefault();
      const cam = state.catalog.cams.find((c) => c.id === camBtn.dataset.mapCam);
      if (DESKTOP && cam.pane) popOut(cam.url, cam.name, true);
      else openModal(cam);
    } else if (spotBtn) {
      showView("forecast");
      selectSpot(spotBtn.dataset.mapSpot);
    }
  });
}

// ---------- shell ----------
function showView(name) {
  document.querySelectorAll("nav button").forEach((b) => b.classList.toggle("active", b.dataset.view === name));
  document.querySelectorAll(".view").forEach((v) => v.classList.toggle("active", v.id === `view-${name}`));
  if (name === "cams") renderCams();
  if (name === "buoys") renderBuoys();
  if (name === "map") renderMap();
  if (name !== "forecast") history.replaceState(null, "", `#${name}`);
  else if (state.spot) history.replaceState(null, "", `#spot=${state.spot}`);
}

async function refreshOverview() {
  try {
    state.overview = await api("/api/overview");
    $("#updated").textContent = `Forecast updated ${state.overview.fetched.replace("T", " ")}`;
    renderSpotList();
    refreshSpotMarkers();
  } catch (e) {
    $("#updated").textContent = `Forecast unavailable: ${e.message}`;
  }
}

async function init() {
  state.catalog = await api("/api/catalog");
  $("#version").textContent = `v${state.catalog.version}`;
  document.querySelector("nav").addEventListener("click", (e) => { if (e.target.dataset.view) showView(e.target.dataset.view); });
  $("#spot-list").addEventListener("click", (e) => { const r = e.target.closest("[data-spot]"); if (r) selectSpot(r.dataset.spot); });
  $("#region-filter").addEventListener("click", (e) => { if (e.target.dataset.region) { state.region = e.target.dataset.region; renderCams(); } });
  $("#playable-only").addEventListener("change", (e) => { state.playableOnly = e.target.checked; renderCams(); });
  $("#cam-grid").addEventListener("click", (e) => {
    const t = e.target.closest("[data-cam-open]");
    if (t) openModal(state.catalog.cams.find((c) => c.id === t.dataset.camOpen));
  });
  $("#modal").addEventListener("click", (e) => { if (e.target.id === "modal" || e.target.classList.contains("modal-close")) closeModal(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeModal(); });

  renderSpotList();
  const hash = location.hash.slice(1);
  const spotFromHash = hash.startsWith("spot=") ? hash.slice(5) : null;
  const first = state.catalog.spots.find((s) => s.id === spotFromHash) ? spotFromHash : "pacific-beach";
  selectSpot(first);
  if (["cams", "buoys", "map"].includes(hash)) showView(hash);
  window.addEventListener("hashchange", () => {
    const h = location.hash.slice(1);
    if (["cams", "buoys", "map"].includes(h)) return showView(h);
    const id = h.startsWith("spot=") ? h.slice(5) : null;
    if (id && state.catalog.spots.some((s) => s.id === id)) { showView("forecast"); if (id !== state.spot) selectSpot(id); }
  });
  await refreshOverview();
  setInterval(refreshOverview, 15 * 60 * 1000);
}

init().catch((e) => { $("#spot-detail").innerHTML = `<div class="error">Failed to start: ${esc(e.message)}</div>`; });
