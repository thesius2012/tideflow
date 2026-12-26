const test = require("node:test");
const assert = require("node:assert/strict");
const Moon = require("../js/moon.js");
const near = (a, iso, min) => assert.ok(Math.abs(a - Date.parse(iso)) < min * 60e3, new Date(a).toISOString());

test("siêu trăng 24/12/2026 lúc 01:28 UTC, cách khoảng 356.700 km", () => {
  const [p] = Moon.upcoming(Date.parse("2026-12-20T00:00Z"), 1);
  assert.equal(p.type, "full");
  near(p.t, "2026-12-24T01:28Z", 10);
  assert.ok(p.isSuper && Math.abs(p.km - 356740) < 300, String(p.km));
});

test("ví dụ của Meeus: trăng non 18/2/1977 03:37 UTC", () => {
  const [p] = Moon.upcoming(Date.parse("1977-02-10T00:00Z"), 1);
  assert.equal(p.type, "new");
  near(p.t, "1977-02-18T03:37Z", 10);
});

test("ví dụ của Meeus: khoảng cách ngày 12/4/1992 là 368.409,7 km", () => {
  assert.ok(Math.abs(Moon.distanceKm(Date.parse("1992-04-12T00:00Z")) - 368409.7) < 100);
});

test("trăng non và trăng tròn xen kẽ, cách nhau 13-16 ngày", () => {
  const l = Moon.upcoming(Date.parse("2026-12-26T00:00Z"), 24);
  for (let i = 1; i < l.length; i++) {
    assert.notEqual(l[i].type, l[i - 1].type);
    const d = (l[i].t - l[i - 1].t) / 86400e3;
    assert.ok(d > 13 && d < 16.5);
  }
});
