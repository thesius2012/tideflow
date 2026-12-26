// Ước tính mực nước trạm Phú An (cm) từ mực nước biển Vũng Tàu theo giờ.
// Hệ số lấy từ calibration/fit.py. Chạy được cả trong trình duyệt lẫn Node.
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.TideModel = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const HOUR = 3600e3;
  const STEP = 10 * 60e3;

  const PARAMS = {
    offset: -58.8404,
    lags: [0, 2, 4, 6], // giờ
    weights: [0.0065, 0.1119, 1.1274, -0.3022],
    knee: 155, // trên mức này sông tràn bờ, nước lên chậm lại
    kneeSlope: 0.4,
  };

  // Mực nước báo động tại Phú An, Quyết định 05/2020/QĐ-TTg
  const ALARMS = [140, 150, 160];
  // Mức cảnh giác do TideFlow chọn, dùng chung cho trang web và thông báo
  const RISK_CM = 150;

  function alarmLevel(cm) {
    return ALARMS.filter((a) => Math.round(cm) >= a).length; // khớp với số hiển thị
  }

  function interpolate(v, x) {
    const i = Math.floor(x);
    const u = x - i;
    if (u === 0) return v[i];
    const p1 = v[i];
    const p2 = v[i + 1];
    const p0 = i > 0 ? v[i - 1] : p1;
    const p3 = i + 2 < v.length ? v[i + 2] : p2;
    return 0.5 * (2 * p1 + (p2 - p0) * u + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u * u +
      (3 * p1 - p0 - 3 * p2 + p3) * u * u * u);
  }

  function compress(cm) {
    return cm <= PARAMS.knee ? cm : PARAMS.knee + PARAMS.kneeSlope * (cm - PARAMS.knee);
  }

  // timesSec: giây Unix cách đều 1 giờ. seaM: mét, có thể có null.
  // Trả về đoạn liền mạch chứa nowMs (hoặc đoạn dài nhất): [{t: ms, cm}]
  function buildSeries(timesSec, seaM, nowMs) {
    const runs = [];
    let start = -1;
    for (let i = 0; i <= seaM.length; i++) {
      const ok = i < seaM.length && Number.isFinite(seaM[i]) &&
        (start < 0 || i === start || timesSec[i] - timesSec[i - 1] === 3600);
      if (ok && start < 0) start = i;
      if (!ok && start >= 0) {
        runs.push([start, i]);
        start = -1;
        if (i < seaM.length && Number.isFinite(seaM[i])) start = i;
      }
    }
    const maxLag = Math.max(...PARAMS.lags);
    const usable = runs.filter(([a, b]) => b - a > maxLag + 1);
    if (!usable.length) return [];
    const covers = ([a, b]) =>
      nowMs >= (timesSec[a] + maxLag * 3600) * 1000 && nowMs <= timesSec[b - 1] * 1000;
    const [a, b] = usable.find(covers) ||
      usable.reduce((m, r) => (r[1] - r[0] > m[1] - m[0] ? r : m));
    const sea = seaM.slice(a, b).map((m) => m * 100);
    const t0 = timesSec[a] * 1000;
    const out = [];
    for (let t = t0 + maxLag * HOUR; t <= t0 + (sea.length - 1) * HOUR; t += STEP) {
      const h = (t - t0) / HOUR;
      let cm = PARAMS.offset;
      PARAMS.lags.forEach((lag, k) => { cm += PARAMS.weights[k] * interpolate(sea, h - lag); });
      out.push({ t, cm: compress(cm) });
    }
    return out;
  }

  // Đỉnh và chân triều xen kẽ nhau; bỏ các gợn nhỏ hơn minSwing cm.
  function findExtremes(series, minSwing = 5) {
    const ex = [];
    for (let i = 1; i < series.length - 1; i++) {
      const [p, c, n] = [series[i - 1].cm, series[i].cm, series[i + 1].cm];
      if (c >= p && c > n) ex.push({ ...series[i], type: "high" });
      else if (c <= p && c < n) ex.push({ ...series[i], type: "low" });
    }
    for (;;) {
      let at = -1;
      let min = minSwing;
      for (let i = 0; i + 1 < ex.length; i++) {
        const d = Math.abs(ex[i].cm - ex[i + 1].cm);
        if (d < min) { min = d; at = i; }
      }
      if (at < 0) return ex;
      if (at === 0) ex.splice(0, 1);
      else if (at + 2 === ex.length) ex.splice(at + 1, 1);
      else ex.splice(at, 2);
    }
  }

  // Các khoảng thời gian mực nước >= threshold: [{start, end, peak}]
  function windowsAbove(series, threshold) {
    const out = [];
    let w = null;
    for (const p of series) {
      if (Math.round(p.cm) >= threshold) {
        if (!w) w = { start: p.t, end: p.t, peak: p };
        w.end = p.t;
        if (p.cm > w.peak.cm) w.peak = p;
      } else if (w) { out.push(w); w = null; }
    }
    if (w) out.push(w);
    return out;
  }

  function levelAt(series, t) {
    if (!series.length || t < series[0].t || t > series[series.length - 1].t) return null;
    const x = (t - series[0].t) / STEP;
    const i = Math.min(Math.floor(x), series.length - 2);
    return series[i].cm + (series[i + 1].cm - series[i].cm) * (x - i);
  }

  return { PARAMS, ALARMS, RISK_CM, HOUR, STEP, alarmLevel, buildSeries, findExtremes, windowsAbove, levelAt };
});
