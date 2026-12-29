"use strict";
const $ = (id) => document.getElementById(id);
const rad = Math.PI / 180,
  fmt = (n, d = 2) =>
    Number.isFinite(n)
      ? n.toLocaleString("pt-PT", {
          minimumFractionDigits: d,
          maximumFractionDigits: d,
        })
      : "—";
function dist(a, b) {
  const x = (b.lat - a.lat) * rad,
    y = (b.lon - a.lon) * rad,
    h =
      Math.sin(x / 2) ** 2 +
      Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(y / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(Math.min(1, h)));
}
const child = (n, key) =>
  Array.from(n.children).find((c) => c.localName === key);
const val = (n, key) => child(n, key)?.textContent.trim() || "";
function point(n) {
  const lat = Number(n.getAttribute("lat")),
    lon = Number(n.getAttribute("lon")),
    e = val(n, "ele");
  if (
    !n.getAttribute("lat")?.trim() ||
    !n.getAttribute("lon")?.trim() ||
    !n.hasAttribute("lat") ||
    !n.hasAttribute("lon") ||
    !Number.isFinite(lat) ||
    !Number.isFinite(lon) ||
    Math.abs(lat) > 90 ||
    Math.abs(lon) > 180
  )
    throw Error("Coordenadas GPX inválidas");
  return {
    lat,
    lon,
    z: e && Number.isFinite(Number(e)) ? Number(e) : null,
    k: 0,
  };
}
function nearest(segments, w) {
  let best = { off: Infinity, k: 0, z: null };
  const c = Math.cos(w.lat * rad);
  for (const seg of segments) {
    for (let i = 1; i < seg.length; i++) {
      const a = seg[i - 1],
        b = seg[i],
        x = (a.lon - w.lon) * c,
        y = a.lat - w.lat,
        dx = (b.lon - a.lon) * c,
        dy = b.lat - a.lat,
        t = Math.max(
          0,
          Math.min(1, -(x * dx + y * dy) / (dx * dx + dy * dy || 1)),
        );
      const off = Math.hypot(x + t * dx, y + t * dy) * 111195;
      if (off < best.off)
        best = {
          off,
          k: a.k + t * (b.k - a.k),
          z: a.z === null || b.z === null ? null : a.z + t * (b.z - a.z),
        };
    }
  }
  return best;
}
let routes = [],
  current = null,
  selected = -1,
  hover = null,
  plot = null;
const map = L.map("map", { zoomControl: true }).setView([57, -5.6], 7);
L.control.scale({ imperial: false }).addTo(map);
const bases = {
  topo: [
    "https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png",
    "© OpenStreetMap · SRTM · OpenTopoMap (CC BY-SA)",
    17,
  ],
  esri: [
    "https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}",
    "Tiles © Esri and contributors",
    19,
  ],
  sat: [
    "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
    "Tiles © Esri",
    19,
  ],
  osm: [
    "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
    "© OpenStreetMap contributors",
    19,
  ],
};
let baseLayer;
const routeLayer = L.layerGroup().addTo(map),
  wpLayer = L.layerGroup().addTo(map),
  endLayer = L.layerGroup().addTo(map),
  hoverLayer = L.layerGroup().addTo(map);
function setBase() {
  if (baseLayer) map.removeLayer(baseLayer);
  const b = bases[$("base").value];
  baseLayer = L.tileLayer(b[0], {
    attribution: b[1],
    maxNativeZoom: b[2],
    maxZoom: 19,
  }).addTo(map);
}
setBase();
$("base").onchange = setBase;
const xy = (p) => [p.lat, p.lon];
function icon(cls, txt) {
  return L.divIcon({
    className: cls,
    html: txt,
    iconSize: [24, 24],
    iconAnchor: [12, 12],
  });
}
function fit() {
  if (current)
    map.fitBounds(L.latLngBounds(current.pts.map(xy)), {
      padding: [44, 44],
      maxZoom: 16,
    });
}
function drawStageFlags(view) {
  const parts = view.parts?.length > 1 ? view.parts : [view];
  const start = view.pts[0],
    finish = view.pts.at(-1);
  const loop = dist(start, finish) < 0.025;
  function flag(point, label, title) {
    const tip = document.createElement("span");
    tip.textContent = title;
    const icon = L.divIcon({
      className: "stageFlag",
      html: label,
      iconSize: [Math.max(32, label.length * 9 + 8), 24],
      iconAnchor: [2, 39],
    });
    L.marker(xy(point), { icon, title, zIndexOffset: 1500 })
      .bindTooltip(tip, { direction: "top", offset: [14, -38] })
      .addTo(endLayer);
  }
  flag(
    start,
    loop ? "A/B" : "A",
    (loop ? "Início / fim" : "Início") + " · " + parts[0].label,
  );
  for (let i = 1; i < parts.length; i++) {
    const prev = parts[i - 1].pts.at(-1),
      next = parts[i].pts[0];
    const gap = dist(prev, next) > 0.025;
    if (gap) flag(prev, "F" + (parts[i-1].stageIndex + 1), "Fim · " + parts[i - 1].label);
    flag(
      next,
      "E" + (parts[i].stageIndex + 1),
      (gap ? "Início · " : "Fim de " + parts[i - 1].label + " → ") +
        parts[i].label,
    );
  }
  if (!loop) flag(finish, "B", "Fim · " + parts.at(-1).label);
}
// Use the original stage order even when only one stage is visible.
const stagePalette = [
  "#006bb0", "#ce4800", "#00785e", "#8a45ad",
  "#a76b00", "#243e83", "#bc306a", "#486b20",
];
function stageColor(view, segment = 0) {
  const i = view.stageIndex ?? view.parts?.[view.stageIndices?.[segment]]?.stageIndex;
  if (i == null) return "#17666d";
  return stagePalette[i] ?? `hsl(${(i * 137.508) % 360} 72% ${i % 2 ? 34 : 43}%)`;
}
function mapDraw() {
  routeLayer.clearLayers();
  wpLayer.clearLayers();
  endLayer.clearLayers();
  if (!current) return;
  for (const [i, s] of current.segments.entries()) {
    L.polyline(s.map(xy), {
      color: "white",
      weight: 7,
      interactive: false,
    }).addTo(routeLayer);
    L.polyline(s.map(xy), {
      color: stageColor(current, i),
      weight: 4,
      interactive: false,
    }).addTo(routeLayer);
  }
  if ($("ends").checked) drawStageFlags(current);
  if ($("wps").checked)
    current.wps.forEach((w, i) => {
      const m = L.marker(xy(w), { icon: icon("wpicon", String(i + 1)) }).addTo(
        wpLayer,
      );
      const tip = document.createElement("span");
      tip.textContent = w.name;
      m.bindTooltip(tip);
      m.on("click", () => selectWP(i, true));
    });
}
function el(tag, text, cls) {
  const n = document.createElement(tag);
  if (text !== undefined) n.textContent = text;
  if (cls) n.className = cls;
  return n;
}
function showStats() {
  const d = current;
  const days = d.walkDays || d.parts?.length || 1;
  const vals = [
    ["Distância", fmt(d.k) + " km"],
    ["D+", d.up === null ? "—" : "+" + fmt(d.up, 0) + " m"],
    ["D−", d.down === null ? "—" : "−" + fmt(d.down, 0) + " m"],
    ["km/dia", fmt(d.k / days, 1) + " km"],
    ["D+/dia", d.up === null ? "—" : "+" + fmt(d.up / days, 0) + " m"],
    ["D−/dia", d.down === null ? "—" : "−" + fmt(d.down / days, 0) + " m"],
    ["Alt. mín.", d.min === null ? "—" : fmt(d.min, 0) + " m"],
    ["Alt. máx.", d.max === null ? "—" : fmt(d.max, 0) + " m"],
  ];
  $("stats").replaceChildren(
    ...vals.map(([k, v]) => {
      let n = el("div", undefined, "stat");
      n.append(el("small", k), el("b", v));
      return n;
    }),
  );
}
function selectWP(i, focus) {
  selected = i;
  const w = current.wps[i];
  wpLayer.getLayers().forEach((m, j) => {
    m.getElement()?.classList.toggle("chosen", j === i);
    m.setZIndexOffset(j === i ? 1000 : 0);
  });
  if (focus) map.setView(xy(w), Math.max(map.getZoom(), 15));
  drawProfile();
}
function interpolate(a, b, k) {
  const t = b.k === a.k ? 0 : Math.max(0, Math.min(1, (k - a.k) / (b.k - a.k)));
  return {
    k,
    lat: a.lat + t * (b.lat - a.lat),
    lon: a.lon + t * (b.lon - a.lon),
    z: a.z === null || b.z === null ? null : a.z + t * (b.z - a.z),
  };
}
function at(k) {
  for (const s of current.segments) {
    if (k <= s.at(-1).k) {
      for (let i = 1; i < s.length; i++)
        if (s[i].k >= k) return interpolate(s[i - 1], s[i], k);
    }
  }
  return current.pts.at(-1);
}
function drawProfile() {
  if (!current) return;
  const cv = $("profile"),
    w = cv.getBoundingClientRect().width,
    h = cv.clientHeight;
  if (!w || !h) return;
  const dpr = devicePixelRatio || 1;
  cv.width = w * dpr;
  cv.height = h * dpr;
  const ctx = cv.getContext("2d");
  ctx.scale(dpr, dpr);
  const d = current,
    refs = window.plannerLayers?.profiles() || [],
    all = [d, ...refs.map((r) => r.view)],
    axis = Math.max(...all.map((v) => v.k)),
    heights = all.filter((v) => v.min !== null),
    lo = heights.length
      ? Math.floor(Math.min(...heights.map((v) => v.min)) / 25) * 25
      : 0,
    hi = Math.max(
      lo + 25,
      heights.length
        ? Math.ceil(Math.max(...heights.map((v) => v.max)) / 25) * 25
        : 25,
    ),
    x = (k) => 44 + (k / axis) * (w - 58),
    bottom = h - (d.stageIndices ? 42 : 26),
    y = (z) => 13 + ((hi - z) / (hi - lo)) * (bottom - 13);
  plot = { w, h, x, y, axis };
  ctx.font = "11px system-ui";
  ctx.fillStyle = "#52666b";
  for (let i = 0; i <= 4; i++) {
    const z = lo + ((hi - lo) * i) / 4,
      k = (axis * i) / 4;
    ctx.fillText(fmt(z, 0) + " m", 0, y(z) + 4);
    ctx.strokeStyle = "#e0e8e5";
    ctx.beginPath();
    ctx.moveTo(44, y(z));
    ctx.lineTo(w - 14, y(z));
    ctx.stroke();
    ctx.fillText(fmt(k, 1) + " km", Math.min(w - 47, x(k) - 7), h - 6);
  }
  if (!heights.length) {
    ctx.fillText("GPX sem altitudes", 55, 40);
    return;
  }
  function trace(view, color, width, dash) {
    ctx.save();
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.setLineDash(dash);
    for (const [i, s] of view.segments.entries()) {
      ctx.beginPath();
      let started = false;
      for (const p of s) {
        if (p.z === null) {
          started = false;
          continue;
        }
        if (started) ctx.lineTo(x(p.k), y(p.z));
        else ctx.moveTo(x(p.k), y(p.z));
        started = true;
      }
      ctx.strokeStyle = color ?? stageColor(view, i);
      ctx.lineWidth = width;
      ctx.stroke();
    }
    ctx.restore();
  }
  function marks(points, color) {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    for (const { p, kind } of points) {
      if (p.z === null) continue;
      ctx.save();
      ctx.translate(x(p.k), y(p.z));
      ctx.beginPath();
      if (kind === "start") ctx.arc(0, 0, 3, 0, Math.PI * 2);
      else {
        if (kind === "join") ctx.rotate(Math.PI / 4);
        ctx.rect(-2.6, -2.6, 5.2, 5.2);
      }
      ctx.fillStyle = kind === "start" ? "white" : color;
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
  }
  for (const ref of refs)
    trace(ref.view, ref.color, 1.65, ref.dash.split(" ").map(Number));
  trace(d, null, refs.length ? 2.4 : 2, []);
  if (d.stageIndices) {
    ctx.save();
    ctx.textAlign = "center";
    ctx.font = "bold 10px system-ui";
    let lastRight = 42;
    for (let i = 0; i < d.segments.length; i++) {
      const stage = d.stageIndices[i];
      if (stage == null) continue;
      const left = x(d.segments[i][0].k);
      while (d.stageIndices[i + 1] === stage) i++;
      const width = x(d.segments[i].at(-1).k) - left;
      const label = "E" + (d.parts[stage].stageIndex + 1);
      ctx.fillStyle = stageColor(d, i);
      ctx.fillRect(left, bottom + 3, Math.max(0, width - 1), 3);
      const half = ctx.measureText(label).width / 2, center = left + width / 2;
      if (center - half >= lastRight) {
        lastRight = center + half + 3;
        ctx.fillStyle = "#172d32";
        ctx.fillText(label, left + width / 2, bottom + 17);
      }
    }
    ctx.restore();
  }
  if ($("ends").checked) for (const ref of refs) marks(ref.marks, ref.color);
  const labels = [];
  if ($("wps").checked)
    d.wps.forEach((p, i) => {
      const ps = [p];
      ps.forEach((q, j) => {
        const xx = x(q.k);
        if (
          i !== selected &&
          (labels.some((v) => Math.abs(v - xx) < 25) ||
            (selected >= 0 && Math.abs(xx - x(d.wps[selected].k)) < 25))
        )
          return;
        labels.push(xx);
        ctx.setLineDash([3, 3]);
        ctx.strokeStyle = selected === i ? "#855b16" : "#9ba8a7";
        ctx.beginPath();
        ctx.moveTo(xx, 12);
        ctx.lineTo(xx, bottom);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = "#172d32";
        ctx.fillText(
          String(i + 1) + (ps.length > 1 ? String.fromCharCode(97 + j) : ""),
          xx - 3,
          10,
        );
      });
    });
  if (hover) {
    ctx.strokeStyle = "#172d32";
    ctx.beginPath();
    ctx.moveTo(x(hover.k), 12);
    ctx.lineTo(x(hover.k), bottom);
    ctx.stroke();
    if (hover.z !== null) {
      ctx.fillStyle = "#fff";
      ctx.beginPath();
      ctx.arc(x(hover.k), y(hover.z), 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }
}
function hoverAt(e) {
  if (!current || !plot) return;
  const r = $("profile").getBoundingClientRect(),
    k = ((e.clientX - r.left - 44) / (r.width - 58)) * plot.axis;
  if (k < 0 || k > current.k) {
    clearProfileHover();
    return;
  }
  hover = at(k);
  hoverLayer.clearLayers();
  L.circleMarker(xy(hover), {
    radius: 6,
    color: "#172d32",
    weight: 3,
    fillColor: "white",
    fillOpacity: 1,
    interactive: false,
  }).addTo(hoverLayer);
  $("readout").textContent =
    "Ponto selecionado · km " +
    fmt(hover.k) +
    " · " +
    (hover.z === null ? "Altitude indisponível" : fmt(hover.z, 0) + " m");
  drawProfile();
}
$("profile").addEventListener("pointermove", hoverAt);
$("profile").addEventListener("pointerdown", hoverAt);
$("profile").addEventListener("pointerleave", clearProfileHover);
function clearProfileHover() {
  hover = null;
  hoverLayer.clearLayers();
  $("readout").textContent = "";
  drawProfile();
}
let activeKey = "";
// Integrate the linear GPX profile over a centred window in kilometres.
// Shorten both halves equally at boundaries to preserve endpoint heights.
function smoothSegment(raw, metres) {
  const out = raw.map((p) => ({ ...p }));
  for (let first = 0; first < raw.length;) {
    if (raw[first].z === null) {
      first++;
      continue;
    }
    let end = first;
    while (
      end + 1 < raw.length &&
      raw[end + 1].z !== null &&
      raw[end + 1].k > raw[end].k
    )
      end++;
    const areas = [0];
    for (let i = first + 1; i <= end; i++) {
      const u = raw[i - 1],
        v = raw[i];
      areas.push(areas.at(-1) + ((v.k - u.k) * (u.z + v.z)) / 2);
    }
    function integral(x) {
      let lo = first,
        hi = end;
      while (hi - lo > 1) {
        const mid = Math.floor((lo + hi) / 2);
        if (raw[mid].k <= x) lo = mid;
        else hi = mid;
      }
      const u = raw[lo],
        v = raw[hi],
        dx = x - u.k;
      return (
        areas[lo - first] + dx * (u.z + (dx * (v.z - u.z)) / (2 * (v.k - u.k)))
      );
    }
    for (let i = first + 1; i < end; i++) {
      const x = raw[i].k,
        r = Math.min(metres / 2000, x - raw[first].k, raw[end].k - x);
      if (r > 1e-9) out[i].z = (integral(x + r) - integral(x - r)) / (2 * r);
    }
    first = end + 1;
  }
  return out;
}
function smoothView(view, metres) {
  const segments = view.segments.map((s) => smoothSegment(s, metres)),
    pts = segments.flat();
  let up = 0,
    down = 0,
    min = Infinity,
    max = -Infinity;
  for (const s of segments)
    for (const [i, p] of s.entries()) {
      if (p.z === null) continue;
      min = Math.min(min, p.z);
      max = Math.max(max, p.z);
      if (i && s[i - 1].z !== null) {
        const dz = p.z - s[i - 1].z;
        up += Math.max(0, dz);
        down += Math.max(0, -dz);
      }
    }
  return {
    ...view,
    segments,
    pts,
    up: view.complete ? up : null,
    down: view.complete ? down : null,
    min: isFinite(min) ? min : null,
    max: isFinite(max) ? max : null,
  };
}
let filtered = null;
$("smooth").onchange = () => {
  if (!current) return;
  const [i, j] = activeKey.split("/").map(Number);
  activate(i, j, true);
};
function activate(i, j = 0, preserve = false) {
  const master = routes[i],
    metres = Number($("smooth").value);
  if (!filtered || filtered.master !== master || filtered.metres !== metres) {
    const raw = [master, ...master.parts];
    filtered = {
      master,
      metres,
      views: metres ? raw.map((v) => smoothView(v, metres)) : raw,
    };
  }
  const views = filtered.views;
  current = views[j];
  window.plannerLayers?.activate(master);
  activeKey = i + "/" + j;

  $("stages").hidden = views.length < 3;
  $("stageCount").textContent =
    "· " + (j ? current.label + " / " : "") + master.parts.length;
  $("choices").replaceChildren(
    ...views.map((v, n) => {
      const b = el("button", n ? v.label : "Todas as etapas");
      if (n) {
        const swatch = el("span");
        swatch.style.cssText = "display:inline-block;width:1em;height:.65em;border-radius:3px;border:1px solid white;margin-right:.4em;background:" + stageColor(v);
        b.prepend(swatch);
      }
      b.setAttribute("aria-pressed", String(n === j));
      b.append(
        el(
          "small",
          fmt(v.k) +
            " km  ·  D+ " +
            fmt(v.up, 0) +
            " m  ·  D− " +
            fmt(v.down, 0) +
            " m",
        ),
      );
      b.onclick = () => {
        activate(routes.indexOf(master), n);
        $("choices").children[n].focus({ preventScroll: true });
      };
      return b;
    }),
  );
  if (!current) return;
  if (!preserve) selected = -1;
  hover = null;
  hoverLayer.clearLayers();
  $("readout").textContent = "";
  $("title").hidden = !j;
  $("title").textContent = current.label;
  $("scope").value = i;
  $("all").disabled = !i && !j;
  $("descScope").textContent = j ? "· " + current.label : "· Percurso completo";
  const text = $("routeText");
  text.textContent = current.description || (j
    ? "O GPX não inclui uma descrição desta etapa."
    : "O GPX não inclui uma descrição deste percurso.");
  text.classList.toggle("muted", !current.description);
  $("description").textContent =
    current.pts.length +
    " pontos · " +
    current.segments.length +
    (current.segments.length === 1 ? " segmento" : " segmentos") +
    (current.complete ? "" : " · Altitude incompleta; D+/D− indisponíveis");
  showStats();
  if (!preserve) {
    mapDraw();
    fit();
  }
  drawProfile();
}
function options(i) {
  $("route").replaceChildren(
    ...routes.map((r, j) => {
      const n = el("option", r.label + " · " + fmt(r.k) + " km");
      n.value = j;
      return n;
    }),
  );
  $("route").value = i;
  activate(i);
}
$("route").onchange = () => activate(Number($("route").value));
$("fit").onclick = fit;
$("wps").onchange = () => {
  mapDraw();
  drawProfile();
};
$("ends").onchange = mapDraw;
new ResizeObserver(() => {
  map.invalidateSize();
  drawProfile();
}).observe($("profile"));
(function immersiveMode() {
  const toggle = $("immersiveToggle"),
    profileControl = $("imProfileControl"),
    profileToggle = $("imProfileToggle");
  let active = false,
    scroll = 0,
    profileVisible = true;
  const panel = $("navigationPanel");
  const credits = panel.querySelector(".leaflet-bottom.leaflet-right");
  const scale = panel.querySelector(".leaflet-bottom.leaflet-left");
  function alignProfile() {
    if (active)
      panel.style.setProperty(
        "--credit-height",
        Math.max(credits.offsetHeight, scale.offsetHeight) + "px",
      );
  }
  const controls = new ResizeObserver(alignProfile);
  controls.observe(credits);
  controls.observe(scale);
  new ResizeObserver(() => {
    if (active) map.invalidateSize({ pan: false });
  }).observe($("map"));
  // An installed iPhone app may report a viewport shorter than the display
  // even with viewport-fit=cover and a translucent status bar.
  function sizePanel() {
    panel.style.removeProperty("height");
    const standalone =
      navigator.standalone || matchMedia("(display-mode: standalone)").matches;
    if (!active || !standalone || !/iPhone/.test(navigator.userAgent)) return;
    const rect = panel.getBoundingClientRect();
    const target =
      rect.width > rect.height
        ? Math.min(screen.width, screen.height)
        : Math.max(screen.width, screen.height);
    const gap = target - rect.bottom;
    if (gap > 0 && gap <= 100 && Math.abs(rect.top) < 1)
      panel.style.height = target + "px";
  }
  function resize() {
    sizePanel();
    alignProfile();
    requestAnimationFrame(() => {
      map.invalidateSize({ pan: false });
      drawProfile();
    });
  }
  function setProfile(show) {
    profileVisible = show;
    document.body.classList.toggle("immersive-profile-hidden", active && !show);
    profileToggle.textContent = show ? "▾" : "▴";
    profileToggle.setAttribute("aria-expanded", String(show));
    profileToggle.setAttribute(
      "aria-label",
      show ? "Recolher altimetria" : "Mostrar altimetria",
    );
    resize();
  }
  function set(on) {
    if (on === active) return;
    if (on) scroll = window.scrollY;
    active = on;
    document.body.classList.toggle("immersive", on);
    profileControl.hidden = !on;
    toggle.setAttribute("aria-pressed", String(on));
    toggle.setAttribute(
      "aria-label",
      on ? "Sair do ecrã inteiro" : "Mapa em ecrã inteiro",
    );
    toggle.title = on ? "Sair do ecrã inteiro" : "Ecrã inteiro";
    toggle
      .querySelector("path")
      .setAttribute(
        "d",
        on
          ? "M3 8h5V3m13 5h-5V3M8 21v-5H3m13 5v-5h5"
          : "M8 3H3v5m13-5h5v5M3 16v5h5m13-5h5v-5",
      );
    if (on) {
      setProfile(profileVisible);
    } else {
      document.body.classList.remove("immersive-profile-hidden");
      window.scrollTo(0, scroll);
    }
    resize();
  }
  toggle.onclick = () => set(!active);
  profileToggle.onclick = () => setProfile(!profileVisible);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && active) set(false);
  });
  window.addEventListener("resize", () => {
    if (active) resize();
  });
  window.visualViewport?.addEventListener("resize", () => {
    if (active) resize();
  });
})();
