import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import worker, { runAlerts } from "../worker/src/index.js";
import { b64u } from "../worker/src/webpush.js";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const sea = JSON.parse(read("../calibration/vungtau-2026.json"));
const t0 = Date.parse(sea.start) / 1000;
const hourly = { time: sea.values.map((_, i) => t0 + i * 3600), sea_level_height_msl: sea.values };
const vn = (s) => Date.parse(s + ":00+07:00");
const MIN = 60e3;

const kp = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign"]);
const ua = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
const keys = { p256dh: b64u(await crypto.subtle.exportKey("raw", ua.publicKey)), auth: b64u(new Uint8Array(16)) };
const vapid = {
  VAPID_PUBLIC_KEY: b64u(await crypto.subtle.exportKey("raw", kp.publicKey)),
  VAPID_PRIVATE_KEY: (await crypto.subtle.exportKey("jwk", kp.privateKey)).d,
};

// D1 thu nhỏ chạy trên SQLite trong bộ nhớ
function setup(t, count, reply) {
  const db = new DatabaseSync(":memory:");
  db.exec(read("../worker/schema.sql"));
  const prepare = (sql) => {
    let args = [];
    const q = {
      // node:sqlite coi ?1, ?2 là tham số có tên
      bind: (...a) => { args = /\?\d/.test(sql) ? [Object.fromEntries(a.map((v, i) => [`?${i + 1}`, v]))] : a; return q; },
      first: async () => db.prepare(sql).get(...args) ?? null,
      all: async () => ({ results: db.prepare(sql).all(...args) }),
      run: async () => db.prepare(sql).run(...args),
    };
    return q;
  };
  const env = { ...vapid, SITE_URL: "https://site.test/", ALLOWED_ORIGINS: "https://site.test",
    DB: { prepare, batch: (list) => Promise.all(list.map((q) => q.run())) } };
  for (let i = 0; i < count; i++) {
    db.prepare("INSERT INTO subs (endpoint, p256dh, auth, created_at) VALUES (?, ?, ?, 0)")
      .run(`https://fcm.googleapis.com/${i}`, keys.p256dh, keys.auth);
  }
  const pushes = [];
  t.mock.method(globalThis, "fetch", async (url) => {
    if (String(url).includes("open-meteo")) return Response.json({ hourly });
    pushes.push(String(url));
    return new Response(null, { status: reply(pushes.length) });
  });
  t.mock.method(console, "log", () => {});
  t.mock.method(console, "warn", () => {});
  return { db, env, pushes };
}
const evening = vn("2026-12-26T20:00");

test("mỗi máy nhận đúng một tin mỗi tối, dù phải chia nhiều lượt", async (t) => {
  const { env, pushes } = setup(t, 40, () => 201);
  for (let i = 0; i < 30; i++) await runAlerts(env, evening + i * 2 * MIN);
  assert.equal(pushes.length, 40);
  assert.equal(new Set(pushes).size, 40);
});

test("bị ngắt trước khi ghi kết quả thì gửi lại sau 6 phút", async (t) => {
  const { env, pushes } = setup(t, 1, () => 201);
  const { batch } = env.DB;
  env.DB.batch = async () => { throw new Error("hết CPU"); };
  await assert.rejects(runAlerts(env, evening));
  env.DB.batch = batch;
  await runAlerts(env, evening + 4 * MIN);
  assert.equal(pushes.length, 1);
  await runAlerts(env, evening + 6 * MIN);
  await runAlerts(env, evening + 30 * MIN);
  assert.equal(pushes.length, 2);
});

test("lỗi tạm thời thì thử lại thưa dần, địa chỉ đã mất thì xóa", async (t) => {
  const a = setup(t, 1, () => 500);
  for (let i = 0; i < 60; i++) await runAlerts(a.env, evening + i * 2 * MIN);
  assert.equal(a.pushes.length, 5); // phút 0, 6, 18, 42, 90
  t.mock.restoreAll();
  const b = setup(t, 1, () => 410);
  await runAlerts(b.env, evening);
  assert.equal(b.db.prepare("SELECT COUNT(*) n FROM subs").get().n, 0);
});

test("ban đêm không gửi gì", async (t) => {
  const { env, pushes } = setup(t, 1, () => 201);
  for (const s of ["2026-12-26T22:00", "2026-12-27T02:00", "2026-12-27T05:58"]) await runAlerts(env, vn(s));
  assert.equal(pushes.length, 0);
});

test("đăng ký: gửi tin xác nhận một lần, tin lỗi thì không lưu", async (t) => {
  let status = 403;
  const { db, env, pushes } = setup(t, 0, () => status);
  const post = (path, body, origin = "https://site.test") => worker.fetch(new Request("https://w.test" + path,
    { method: "POST", headers: { Origin: origin }, body: JSON.stringify(body) }), env).then((r) => r.status);
  const count = () => db.prepare("SELECT COUNT(*) n FROM subs").get().n;
  const sub = { endpoint: "https://web.push.apple.com/a", keys };
  assert.equal(await post("/subscribe", sub), 502);
  assert.equal(count(), 0);
  status = 201;
  assert.equal(await post("/subscribe", sub), 201);
  assert.equal(await post("/subscribe", sub), 200);
  assert.equal(pushes.length, 2);
  assert.equal(await post("/subscribe", sub, "https://evil.test"), 403);
  assert.equal(await post("/unsubscribe", { endpoint: sub.endpoint }), 200);
  assert.equal(count(), 0);
});
