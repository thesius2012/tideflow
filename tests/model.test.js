const test = require("node:test");
const assert = require("node:assert/strict");
const M = require("../js/model.js");
const sea = require("../calibration/vungtau-2026.json");
const obs = require("../calibration/phuan-2026.json");

const t0 = Date.parse(sea.start);
const times = sea.values.map((_, i) => t0 / 1000 + i * 3600);
const series = M.buildSeries(times, sea.values, t0 + 100 * M.HOUR);
const vn = (iso) => Date.parse(iso + "+07:00");
const fake = (cms) => cms.map((cm, i) => ({ t: i * M.STEP, cm }));

test("đỉnh triều ngày khớp số đo Phú An, sai trung bình dưới 8 cm", () => {
  const errs = obs.map((o) => {
    const day = vn(o.max[0].slice(0, 10) + "T00:00:00");
    const top = Math.max(...series.filter((p) => p.t >= day && p.t < day + 24 * M.HOUR).map((p) => p.cm));
    return Math.abs(top - o.max[1]);
  });
  assert.equal(errs.length, 112);
  assert.ok(errs.reduce((a, b) => a + b) / errs.length < 8);
});

test("sáng 26/12/2026 đo được 170 cm, ước tính lệch không quá 5 cm", () => {
  const am = M.findExtremes(series).find((e) => e.type === "high" && e.t > vn("2026-12-26T00:00:00"));
  assert.ok(Math.abs(am.cm - 170) <= 5, String(am.cm));
  assert.ok(am.t < vn("2026-12-26T07:00:00"));
});

test("mức báo động đúng ở ngay ngưỡng và khớp số đã làm tròn", () => {
  assert.deepEqual([139.4, 139.6, 140, 149.6, 160, 200].map(M.alarmLevel), [0, 1, 1, 2, 3, 3]);
  assert.equal(M.windowsAbove(fake([100, 149.6, 100]), 150).length, 1);
});

test("đỉnh và chân triều xen kẽ, gợn nhỏ bị bỏ", () => {
  const ex = M.findExtremes(fake([0, 50, 100, 98, 101, 40, 0, 60, 90, 20]));
  assert.deepEqual(ex.map((e) => [e.type, e.cm]), [["high", 101], ["low", 0], ["high", 90]]);
  const all = M.findExtremes(series);
  for (let i = 1; i < all.length; i++) assert.notEqual(all[i].type, all[i - 1].type);
});

test("khung giờ vượt ngưỡng, kể cả khi chạm cuối dữ liệu", () => {
  const w = M.windowsAbove(fake([100, 150, 170, 155, 100, 160]), 150);
  assert.deepEqual(w.map((x) => [x.start / M.STEP, x.end / M.STEP, x.peak.cm]), [[1, 3, 170], [5, 5, 160]]);
});

test("dữ liệu thiếu: bỏ null ở cuối, chọn đoạn chứa hiện tại, không đủ thì trả rỗng", () => {
  const v = sea.values.slice(0, 100);
  const cut = v.map((x, i) => (i >= 90 ? null : x));
  assert.equal(M.buildSeries(times.slice(0, 100), cut, t0).at(-1).t, t0 + 89 * M.HOUR);
  const gap = v.map((x, i) => (i === 60 ? null : x));
  const s = M.buildSeries(times.slice(0, 100), gap, t0 + 80 * M.HOUR);
  assert.equal(s[0].t, t0 + 67 * M.HOUR);
  assert.ok(s.every((p) => Number.isFinite(p.cm)));
  assert.deepEqual(M.buildSeries(times.slice(0, 5), v.slice(0, 5), t0), []);
  assert.deepEqual(M.buildSeries([], [], t0), []);
});

test("levelAt nội suy và trả null ngoài khoảng", () => {
  const s = fake([100, 110]);
  assert.equal(M.levelAt(s, M.STEP / 2), 105);
  assert.equal(M.levelAt(s, M.STEP), 110);
  assert.equal(M.levelAt(s, M.STEP * 2), null);
});
