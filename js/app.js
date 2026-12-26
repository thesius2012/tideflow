(function () {
  "use strict";
  const { TideModel: M, Moon } = window;
  const API = "https://marine-api.open-meteo.com/v1/marine?latitude=10.35&longitude=107.05" +
    "&hourly=sea_level_height_msl&timeformat=unixtime&past_days=2&forecast_days=9";
  const CACHE_KEY = "tideflow.sea.v1";
  const REFRESH_MS = 30 * 60e3;
  const { RISK_CM } = M;
  const DAY = 24 * M.HOUR;
  const $ = (id) => document.getElementById(id);
  let data = null; // {fetchedAt, time, sea}
  let failed = false;
  let loading = false;
  let gaugeShown = false;

  // ---- Định dạng, luôn theo giờ Việt Nam (UTC+7) ----
  const local = (t) => new Date(t + 7 * M.HOUR);
  const pad = (n) => String(n).padStart(2, "0");
  const clock = (t) => `${pad(local(t).getUTCHours())}:${pad(local(t).getUTCMinutes())}`;
  const dayNo = (t) => Math.floor((t + 7 * M.HOUR) / DAY);
  const date = (t) => `${local(t).getUTCDate()}/${local(t).getUTCMonth() + 1}`;
  const WD = ["Chủ nhật", "Thứ hai", "Thứ ba", "Thứ tư", "Thứ năm", "Thứ sáu", "Thứ bảy"];
  const SHORT = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];
  const metres = (cm) => (cm / 100).toFixed(2).replace(".", ",").replace("-", "−");
  function dayName(t, now) {
    const d = dayNo(t) - dayNo(now);
    if (d === 0) return "Hôm nay";
    if (d === 1) return "Ngày mai";
    return `${WD[local(t).getUTCDay()]} ${date(t)}`;
  }
  function duration(ms) {
    const m = Math.max(1, Math.round(ms / 60e3));
    const h = Math.floor(m / 60);
    return [h && `${h} giờ`, m % 60 && `${m % 60} phút`].filter(Boolean).join(" ");
  }

  // ---- DOM ----
  function el(tag, attrs = {}, ...kids) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    n.append(...kids);
    return n;
  }
  function svg(tag, attrs = {}, ...kids) {
    const n = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    n.append(...kids);
    return n;
  }
  function badge(cm) {
    const l = M.alarmLevel(cm);
    return el("span", { class: `badge l${l}` }, l ? `Báo động ${l}` : "Dưới báo động");
  }

  // ---- Thước nước ----
  function drawGauge(now, peak) {
    const y = (cm) => 200 - Math.max(-200, Math.min(200, cm)) * 0.92;
    const root = svg("svg", { viewBox: "0 0 210 400", role: "img",
      "aria-label": now === null ? "Thước nước, chưa có số liệu"
        : `Thước nước: bây giờ khoảng ${metres(now)} mét` + (peak ? `, đỉnh kế tiếp khoảng ${metres(peak.cm)} mét` : "") });
    root.append(svg("rect", { x: 78, y: 10, width: 48, height: 380, rx: 3, fill: "var(--staff)", stroke: "var(--line)" }));
    for (let cm = -200; cm < 200; cm += 20) {
      root.append(svg("rect", { x: 108, y: y(cm + 10), width: 18, height: 9.2, fill: "var(--staff-ink)" }));
    }
    for (let cm = -150; cm <= 150; cm += 50) {
      root.append(svg("text", { class: "num", x: 104, y: y(cm) + 4.5, "text-anchor": "end" },
        (cm / 100).toFixed(1).replace(".", ",").replace("-", "−")));
    }
    M.ALARMS.forEach((a, i) => root.append(
      svg("rect", { x: 128, y: y(a) - 1.5, width: 14, height: 3, fill: `var(--a${i + 1})` })));
    root.append(svg("text", { x: 146, y: y(160) + 1 }, "Báo động 3"));
    if (now !== null) {
      const w = y(now);
      const wave = `M58 ${w} q11.5 -5 23 0 t23 0 t23 0 t23 0 V390 H58 Z`;
      root.append(svg("clipPath", { id: "tank" }, svg("rect", { x: 50, y: 0, width: 110, height: 390 })));
      root.append(svg("g", { "clip-path": "url(#tank)" }, svg("g", { class: gaugeShown ? "" : "water" },
        svg("path", { d: wave, fill: "var(--water)", "fill-opacity": 0.55 }),
        svg("path", { d: `M58 ${w} q11.5 -5 23 0 t23 0 t23 0 t23 0`, fill: "none", stroke: "var(--water)", "stroke-width": 2.5 }))));
      gaugeShown = true;
      const ty = w < y(100) ? Math.max(w + 4, y(160) + 19) : w + 4;
      root.append(svg("text", { class: "now-text", x: 154, y: ty }, "Bây giờ"));
      root.append(svg("text", { class: "now-text", x: 154, y: ty + 15 }, `${metres(now)} m`));
    }
    if (peak) {
      const p = y(peak.cm);
      root.append(svg("path", { d: `M66 ${p - 5} L75 ${p} L66 ${p + 5} Z`, fill: "var(--ink)" }));
      root.append(svg("line", { x1: 75, x2: 126, y1: p, y2: p, stroke: "var(--ink)", "stroke-width": 1.5, "stroke-dasharray": "3 2" }));
      root.append(svg("text", { x: 60, y: p - 3, "text-anchor": "end" }, "Đỉnh tới"));
      root.append(svg("text", { x: 60, y: p + 12, "text-anchor": "end" }, `${metres(peak.cm)} m`));
    }
    $("gauge").replaceChildren(root);
  }

  // ---- Biểu đồ ----
  function drawChart(series, now) {
    const box = $("chart");
    const W = Math.max(300, box.clientWidth - 8);
    const H = 320;
    const L = 34, R = 38, T = 30, B = 26;
    const pts = series.filter((p) => p.t >= now - 12 * M.HOUR && p.t <= now + 7 * DAY);
    if (pts.length < 2) { box.replaceChildren(); return; }
    const t0 = pts[0].t, t1 = pts[pts.length - 1].t;
    const x = (t) => L + (t - t0) / (t1 - t0) * (W - L - R);
    const y = (cm) => T + (200 - cm) / 200 * (H - T - B);
    const root = svg("svg", { viewBox: `0 0 ${W} ${H}`, height: H, tabindex: 0, role: "img",
      "aria-label": "Biểu đồ mực nước ước tính 7 ngày tới. Dùng phím mũi tên trái, phải để xem từng giờ." });
    const clip = (id, top, bottom) => svg("clipPath", { id },
      svg("rect", { x: L, y: top, width: W - L - R, height: bottom - top }));
    root.append(svg("defs", {}, clip("above0", 0, y(0)), clip("aboveRisk", 0, y(RISK_CM))));

    for (const cm of [0, 50, 100, 200]) {
      root.append(svg("line", { x1: L, x2: W - R, y1: y(cm), y2: y(cm), stroke: "var(--line)" }));
      root.append(svg("text", { x: L - 6, y: y(cm) + 4, "text-anchor": "end" }, (cm / 100).toFixed(1).replace(".", ",")));
    }
    for (let d = dayNo(t0); d <= dayNo(t1); d++) {
      const start = d * DAY - 7 * M.HOUR;
      if (start > t0) root.append(svg("line", { x1: x(start), x2: x(start), y1: y(200), y2: y(0), stroke: "var(--line)" }));
      const a = x(Math.max(start, t0)), b = x(Math.min(start + DAY, t1));
      if (b - a > 34) {
        const noon = start + DAY / 2;
        root.append(svg("text", { x: (a + b) / 2, y: H - 8, "text-anchor": "middle" },
          b - a > 60 ? `${SHORT[local(noon).getUTCDay()]} ${date(noon)}` : `${SHORT[local(noon).getUTCDay()]} ${local(noon).getUTCDate()}`));
      }
    }
    const path = pts.map((p, i) => `${i ? "L" : "M"}${x(p.t).toFixed(1)} ${y(p.cm).toFixed(1)}`).join("");
    const area = `${path}L${x(t1)} ${H * 3}L${x(t0)} ${H * 3}Z`;
    root.append(svg("path", { d: area, fill: "var(--water)", "fill-opacity": 0.14, "clip-path": "url(#above0)" }));
    root.append(svg("path", { d: area, fill: "var(--a3)", "fill-opacity": 0.55, "clip-path": "url(#aboveRisk)" }));
    M.ALARMS.forEach((a, i) => {
      root.append(svg("line", { x1: L, x2: W - R, y1: y(a), y2: y(a), stroke: `var(--a${i + 1})`, "stroke-width": 1.25, "stroke-dasharray": "5 4" }));
      root.append(svg("text", { x: W - R + 5, y: y(a) + 4 }, `BĐ ${i + 1}`));
    });
    root.append(svg("path", { d: path, fill: "none", stroke: "var(--water)", "stroke-width": 2, "stroke-linejoin": "round", "clip-path": "url(#above0)" }));

    const nx = x(now);
    root.append(svg("line", { x1: nx, x2: nx, y1: T - 8, y2: y(0), stroke: "var(--now)", "stroke-width": 1.5 }));
    root.append(svg("text", { class: "now-text", x: nx, y: T - 13, "text-anchor": "middle" }, "Bây giờ"));
    const top = pts.filter((p) => p.t >= now).reduce((m, p) => (p.cm > m.cm ? p : m), { cm: -Infinity });
    if (Number.isFinite(top.cm)) {
      root.append(svg("circle", { cx: x(top.t), cy: y(top.cm), r: 4.5, fill: "var(--water)", stroke: "var(--surface)", "stroke-width": 2 }));
      const near = x(top.t) - nx < 60;
      root.append(svg("text", { class: "strong", x: x(top.t) + (near ? 7 : 0), y: y(top.cm) - 9, "text-anchor": near ? "start" : "middle" }, metres(top.cm)));
    }

    const cross = svg("g", { visibility: "hidden" });
    const hair = svg("line", { y1: y(200), y2: y(0), stroke: "var(--ink)" });
    const dot = svg("circle", { r: 5, fill: "var(--water)", stroke: "var(--surface)", "stroke-width": 2 });
    cross.append(hair, dot);
    root.append(cross);
    const tip = el("div", { class: "tip", hidden: "" });
    let at = -1;
    function show(i) {
      at = Math.max(0, Math.min(pts.length - 1, i));
      const p = pts[at], px = x(p.t);
      hair.setAttribute("x1", px); hair.setAttribute("x2", px);
      dot.setAttribute("cx", px); dot.setAttribute("cy", y(Math.max(0, p.cm)));
      dot.setAttribute("visibility", p.cm < 0 ? "hidden" : "inherit");
      cross.setAttribute("visibility", "visible");
      tip.hidden = false;
      tip.replaceChildren(el("strong", {}, `${metres(p.cm)} m`), `${clock(p.t)}, ${dayName(p.t, now)}`);
      const left = px + 14 + tip.offsetWidth > W ? px - tip.offsetWidth - 6 : px + 14;
      tip.style.left = `${Math.max(4, left)}px`;
    }
    const hide = () => { cross.setAttribute("visibility", "hidden"); tip.hidden = true; at = -1; };
    const move = (e) => {
      const r = root.getBoundingClientRect();
      show(Math.round(((e.clientX - r.left) / r.width * W - L) / (W - L - R) * (pts.length - 1)));
    };
    root.addEventListener("pointermove", move);
    root.addEventListener("pointerdown", move);
    root.addEventListener("pointerleave", hide);
    root.addEventListener("blur", hide);
    root.addEventListener("keydown", (e) => {
      const step = { ArrowLeft: -6, ArrowRight: 6 }[e.key];
      if (!step) return;
      e.preventDefault();
      show(at < 0 ? pts.findIndex((p) => p.t >= now) : at + step);
    });
    box.replaceChildren(root, tip);
  }

  // ---- Các phần chữ ----
  function drawHero(series, extremes, now) {
    const level = M.levelAt(series, now);
    if (level === null) return false;
    const next = extremes.find((e) => e.t > now);
    const high = extremes.find((e) => e.type === "high" && e.t > now);
    const slack = next && next.t - now < 20 * 60e3;
    const rising = next ? next.type === "high" : M.levelAt(series, now - M.STEP) < level;
    $("headline").textContent = slack ? (rising ? "Nước sắp tới đỉnh" : "Nước sắp ròng sát")
      : rising ? "Nước đang lên" : "Nước đang rút";
    if (high) {
      $("peak").replaceChildren(
        `${rising ? "Đỉnh" : "Đỉnh kế tiếp"} khoảng ${clock(high.t)} ${dayName(high.t, now).toLowerCase()}, còn ${duration(high.t - now)}. `, badge(high.cm));
    } else $("peak").replaceChildren();

    const win = M.windowsAbove(series, RISK_CM).find((w) => w.end > now);
    let text;
    if (!win) text = "7 ngày tới sông không lên tới mức dễ gây ngập.";
    else if (win.start <= now) text = `Đang trong khung giờ dễ ngập. Nên tránh đường trũng ven sông tới khoảng ${clock(win.end)}.`;
    else if (win.start - now < DAY) text = `Nên tránh đường trũng ven sông từ khoảng ${clock(win.start)} đến ${clock(win.end)} ${dayName(win.start, now).toLowerCase()}.`;
    else text = `24 giờ tới ít lo ngập do triều. Đợt dễ ngập kế tiếp: ${dayName(win.start, now).toLowerCase()}.`;
    $("advice").textContent = text;
    drawGauge(level, high);
    return true;
  }

  function drawWindows(series, now) {
    const wins = M.windowsAbove(series, RISK_CM).filter((w) => w.end > now && w.start < now + 7 * DAY);
    $("windows").replaceChildren(...(wins.length ? wins.map((w) => el("li", {},
      el("span", { class: "day" }, dayName(w.start, now)),
      el("span", { class: "time" }, `${clock(w.start)} – ${clock(w.end)}`),
      badge(w.peak.cm))) : [el("li", { class: "empty" }, "Không có khung giờ nào trong 7 ngày tới.")]));
  }

  function drawTable(extremes, now) {
    $("table").tBodies[0].replaceChildren(...extremes
      .filter((e) => e.t > now && e.t < now + 7 * DAY)
      .map((e) => el("tr", {},
        el("td", {}, dayName(e.t, now)), el("td", {}, clock(e.t)),
        el("td", {}, e.type === "high" ? "Nước lớn" : "Nước ròng"),
        el("td", { class: "num" }, metres(e.cm)),
        el("td", {}, e.type === "high" ? badge(e.cm) : ""))));
  }

  function drawMoons(now) {
    $("moons").replaceChildren(...Moon.upcoming(now - 4 * DAY, 5).map((m) => {
      const full = m.type === "full";
      const a = m.t + DAY, b = m.t + 3 * DAY;
      return el("li", {},
        svg("svg", { viewBox: "0 0 26 26", "aria-hidden": "true" },
          svg("circle", { cx: 13, cy: 13, r: m.isSuper ? 12 : 9, fill: full ? "var(--a1)" : "none", stroke: full ? "var(--a1)" : "var(--muted)", "stroke-width": 2 })),
        el("span", { class: "when" }, `${full ? "Trăng tròn" : "Trăng non"} ${date(m.t)}${m.isSuper ? ", siêu trăng" : ""}`),
        el("span", { class: "then" }, `Canh triều cao ${date(a)} – ${date(b)}`));
    }));
  }

  function render() {
    const now = Date.now();
    drawMoons(now);
    const series = data ? M.buildSeries(data.time, data.sea, now) : [];
    const extremes = M.findExtremes(series);
    const ok = series.length > 0 && drawHero(series, extremes, now);
    $("content").hidden = !ok;
    if (ok) {
      drawWindows(series, now);
      drawChart(series, now);
      drawTable(extremes, now);
    } else {
      drawGauge(null, null);
      $("headline").textContent = failed ? "Chưa có số liệu" : "Đang tải mực nước…";
      $("peak").replaceChildren();
      $("advice").textContent = failed ? "Kiểm tra kết nối mạng rồi bấm Cập nhật số liệu ở cuối trang." : "";
    }
    const stamp = data ? `${clock(data.fetchedAt)} ngày ${date(data.fetchedAt)}` : "";
    $("notice").hidden = !(failed && ok);
    $("notice").textContent = failed && ok ? `Không tải được số liệu mới. Đang dùng bản lưu lúc ${stamp}.` : "";
    $("updated").textContent = data ? `Số liệu tải lúc ${stamp}.` : "";
  }

  // ---- Tải dữ liệu ----
  function readCache() {
    try {
      const c = JSON.parse(localStorage.getItem(CACHE_KEY));
      return c && Array.isArray(c.time) && Array.isArray(c.sea) ? c : null;
    } catch { return null; }
  }
  async function load() {
    if (loading) return;
    loading = true;
    $("refresh").disabled = true;
    try {
      const res = await fetch(API, { signal: AbortSignal.timeout(15000), cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const { hourly } = await res.json();
      const fresh = { fetchedAt: Date.now(), time: hourly.time, sea: hourly.sea_level_height_msl };
      if (M.levelAt(M.buildSeries(fresh.time, fresh.sea, Date.now()), Date.now()) === null) throw new Error("Thiếu số liệu hiện tại");
      data = fresh;
      failed = false;
      try { localStorage.setItem(CACHE_KEY, JSON.stringify(data)); } catch { /* bộ nhớ đầy hoặc bị chặn */ }
    } catch (err) {
      console.warn("Không tải được mực nước:", err);
      failed = true;
    } finally {
      loading = false;
      $("refresh").disabled = false;
      render();
    }
  }
  const stale = () => failed || !data || Date.now() - data.fetchedAt > REFRESH_MS;

  data = readCache();
  render();
  load();
  setInterval(() => (stale() ? load() : render()), 60e3);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) stale() ? load() : render(); });
  window.addEventListener("online", load);
  $("refresh").addEventListener("click", load);
  let width = window.innerWidth;
  window.addEventListener("resize", () => { if (window.innerWidth !== width) { width = window.innerWidth; render(); } });

  if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
    navigator.serviceWorker.register("sw.js").catch((e) => console.warn("Không bật được chế độ ngoại tuyến:", e));
  }
})();
