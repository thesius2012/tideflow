import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import M from "../js/model.js";
import { dueAlerts } from "../worker/src/alerts.js";

const sea = JSON.parse(readFileSync(new URL("../calibration/vungtau-2026.json", import.meta.url)));
const t0 = Date.parse(sea.start);
const series = M.buildSeries(sea.values.map((_, i) => t0 / 1000 + i * 3600), sea.values, t0 + 9e8);
const vn = (s) => Date.parse(s + ":00+07:00");
const kinds = (s) => dueAlerts(series, vn(s)).map((a) => a.kind);
const windows = M.windowsAbove(series, M.RISK_CM);

test("tối 26/12 báo các khung giờ ngày 27/12, chỉ trong 20:00-21:59", () => {
  const [a] = dueAlerts(series, vn("2026-12-26T20:00"));
  assert.equal(a.kind, "eve");
  assert.match(a.title, /^Ngày mai dễ ngập 03:\d0–06:\d0$/);
  assert.match(a.body, /^Thêm khung 18:\d0–21:\d0\. Đỉnh khoảng .* báo động 3\./);
  assert.ok(a.expires > vn("2026-12-27T06:00"));
  assert.deepEqual(kinds("2026-12-26T19:58"), []);
  assert.deepEqual(kinds("2026-12-26T22:00"), []);
});

test("báo trước tối đa 2 tiếng vào ban ngày, im lặng ban đêm", () => {
  const w = windows.find((x) => x.start > vn("2026-12-27T12:00"));
  assert.deepEqual(dueAlerts(series, w.start - 2 * 3600e3 - 60e3), []);
  assert.equal(dueAlerts(series, w.start - 2 * 3600e3)[0].kind, "soon");
  assert.deepEqual(dueAlerts(series, w.start + 60e3), []);
  assert.deepEqual(kinds("2026-12-27T02:00"), []); // khung 03:30, đang nửa đêm
});

test("không có khung giờ nào thì không gửi", () => {
  assert.deepEqual(kinds("2026-12-31T20:30"), []);
});

test("cả năm: mọi khung giờ đều được báo trước ít nhất một lần", () => {
  const checks = windows.filter((w) => w.start > series[0].t + 2 * 864e5);
  assert.ok(checks.length > 20);
  for (const w of checks) {
    let hit = false;
    for (let t = w.start - 34 * 3600e3; t < w.start && !hit; t += 10 * 60e3) {
      hit = dueAlerts(series, t).some((a) => a.expires === w.end || a.body.includes(
        new Date(w.start + 7 * 3600e3).toISOString().slice(11, 16) + "–"));
    }
    assert.ok(hit, new Date(w.start).toISOString());
  }
});
