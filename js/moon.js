// Thời điểm trăng non, trăng tròn và khoảng cách Trái Đất - Mặt Trăng.
// Công thức rút gọn theo Jean Meeus, Astronomical Algorithms, chương 47 và 49.
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.Moon = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  const RAD = Math.PI / 180;
  const SUPERMOON_KM = 360000;
  const s = (d) => Math.sin(d * RAD);
  const c = (d) => Math.cos(d * RAD);
  const jdToMs = (jd) => (jd - 2440587.5) * 86400e3;

  function phaseTime(k) { // k nguyên: trăng non; k + 0.5: trăng tròn
    const T = k / 1236.85;
    const E = 1 - 0.002516 * T;
    const M = 2.5534 + 29.1053567 * k;
    const m = 201.5643 + 385.81693528 * k;
    const F = 160.7108 + 390.67050284 * k;
    const full = Math.abs(k % 1) > 0.25;
    const a = full
      ? [-0.40614, 0.17302, 0.01614, 0.01043, 0.00734, -0.00515, 0.00209]
      : [-0.4072, 0.17241, 0.01608, 0.01039, 0.00739, -0.00514, 0.00208];
    const jde = 2451550.09766 + 29.530588861 * k + 0.00015437 * T * T +
      a[0] * s(m) + a[1] * E * s(M) + a[2] * s(2 * m) + a[3] * s(2 * F) +
      a[4] * E * s(m - M) + a[5] * E * s(m + M) + a[6] * E * E * s(2 * M) -
      0.00111 * s(m - 2 * F) - 0.00057 * s(m + 2 * F);
    return jdToMs(jde) - 70e3; // giờ động lực sang UTC
  }

  function distanceKm(ms) {
    const T = (ms / 86400e3 + 2440587.5 - 2451545) / 36525;
    const D = 297.8501921 + 445267.1114034 * T;
    const M = 357.5291092 + 35999.0502909 * T;
    const m = 134.9633964 + 477198.8675055 * T;
    const F = 93.272095 + 483202.0175233 * T;
    return 385000.56 - 20905.355 * c(m) - 3699.111 * c(2 * D - m) - 2955.968 * c(2 * D) -
      569.925 * c(2 * m) + 48.888 * c(M) + 246.158 * c(2 * D - 2 * m) -
      152.138 * c(2 * D - M - m) - 170.733 * c(2 * D + m) - 204.586 * c(2 * D - M) -
      129.62 * c(M - m) + 108.743 * c(D) + 104.755 * c(M + m) + 79.661 * c(m - 2 * F) -
      34.782 * c(4 * D - m) - 23.21 * c(3 * m) - 21.636 * c(4 * D - 2 * m) +
      24.208 * c(2 * D + M - m) + 30.824 * c(2 * D + M) - 16.675 * c(D + M) -
      12.831 * c(2 * D - M + m) - 10.445 * c(2 * D + 2 * m) - 11.65 * c(4 * D) +
      14.403 * c(2 * D - 3 * m);
  }

  // Các kỳ trăng non, trăng tròn từ thời điểm fromMs
  function upcoming(fromMs, count) {
    const out = [];
    let k = Math.floor((fromMs - jdToMs(2451550.09766)) / 86400e3 / 29.530588861 * 2) / 2 - 1;
    while (out.length < count) {
      const t = phaseTime(k);
      if (t >= fromMs) {
        const km = distanceKm(t);
        out.push({ t, type: Number.isInteger(k) ? "new" : "full", km, isSuper: km < SUPERMOON_KM });
      }
      k += 0.5;
    }
    return out;
  }

  return { phaseTime, distanceKm, upcoming, SUPERMOON_KM };
});
