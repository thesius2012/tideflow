import M from "../../js/model.js";
import { dayNo, dueAlerts } from "./alerts.js";
import { send, validSubscription, vapidHeader } from "./webpush.js";

const SEA_URL = "https://marine-api.open-meteo.com/v1/marine?latitude=10.35&longitude=107.05" +
  "&hourly=sea_level_height_msl&timeformat=unixtime&past_days=1&forecast_days=4";
const HOUR = 3600e3;
const MAX_SUBS = 500;
const BATCH = 15; // gói miễn phí chỉ có 10 ms CPU mỗi lần chạy
const RETRY = 6 * 60e3; // chờ 6, 12, 24... phút giữa các lần gửi lại
const GONE = [404, 410];
const ok = (status) => status >= 200 && status < 300;

const vapidOf = (env) => ({ publicKey: env.VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY, subject: env.SITE_URL });

async function seaLevel(env, now) {
  const row = await env.DB.prepare("SELECT value, updated_at FROM cache WHERE key = 'sea'").first();
  if (row && now - row.updated_at < HOUR / 2) return JSON.parse(row.value);
  try {
    const res = await fetch(SEA_URL, { signal: AbortSignal.timeout(15000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const { hourly } = await res.json();
    const sea = { time: hourly.time, level: hourly.sea_level_height_msl };
    if (!M.buildSeries(sea.time, sea.level, now).length) throw new Error("số liệu rỗng");
    await env.DB.prepare("INSERT INTO cache VALUES ('sea', ?1, ?2) ON CONFLICT(key) DO UPDATE SET value = ?1, updated_at = ?2")
      .bind(JSON.stringify(sea), now).run();
    return sea;
  } catch (e) {
    console.error("Không tải được mực nước biển:", e.message);
    if (row && now - row.updated_at < 12 * HOUR) return JSON.parse(row.value);
    throw e;
  }
}

export async function runAlerts(env, now) {
  const { n } = await env.DB.prepare("SELECT COUNT(*) AS n FROM subs").first();
  if (!n) return;
  const sea = await seaLevel(env, now); // tải cả ban đêm để luôn có bản dự phòng
  const hour = new Date(now + 7 * HOUR).getUTCHours();
  if (hour < 6 || hour >= 22) return; // giờ yên lặng
  const alerts = dueAlerts(M.buildSeries(sea.time, sea.level, now), now);
  const tokens = new Map();
  let room = BATCH;
  for (const alert of alerts) {
    if (room <= 0) return;
    const [column, value, unsent] = alert.kind === "eve"
      ? ["eve_day", dayNo(now), dayNo(now)] : ["soon_at", now, now - 6 * HOUR];
    // Giữ chỗ trước, gửi xong mới ghi là đã gửi. Worker bị ngắt giữa chừng thì tin
    // được gửi lại sau vài phút, thưa dần để không làm phiền.
    const { results } = await env.DB.prepare(
      `UPDATE subs SET fails = fails + 1, retry_at = ?1 + ?2 * (1 << MIN(fails, 5)) WHERE endpoint IN
         (SELECT endpoint FROM subs WHERE ${column} < ?3 AND retry_at <= ?1 ORDER BY fails LIMIT ?4)
       RETURNING endpoint, p256dh, auth`).bind(now, RETRY, unsent, room).all();
    room -= results.length;
    const after = await Promise.all(results.map(async (sub) => {
      const origin = new URL(sub.endpoint).origin;
      if (!tokens.has(origin)) tokens.set(origin, vapidHeader(sub.endpoint, vapidOf(env), now));
      const status = await send(sub, alert, vapidOf(env), now, { auth: await tokens.get(origin) });
      if (ok(status)) return env.DB.prepare(`UPDATE subs SET ${column} = ?2, fails = 0, retry_at = 0 WHERE endpoint = ?1`).bind(sub.endpoint, value);
      console.warn(`Push ${alert.kind} lỗi ${status} tại ${origin}`);
      if (GONE.includes(status)) return env.DB.prepare("DELETE FROM subs WHERE endpoint = ?").bind(sub.endpoint);
      return null;
    }));
    const writes = after.filter(Boolean);
    if (writes.length) await env.DB.batch(writes);
    console.log(`Đã xử lý ${after.length} người nhận, tin ${alert.kind}`);
  }
}

async function subscribe(env, body, now) {
  const sub = { endpoint: body?.endpoint, p256dh: body?.keys?.p256dh, auth: body?.keys?.auth };
  if (!validSubscription(sub)) return [400, { error: "invalid" }];
  const known = await env.DB.prepare("SELECT 1 FROM subs WHERE endpoint = ?").bind(sub.endpoint).first();
  if (known) {
    await env.DB.prepare("UPDATE subs SET p256dh = ?2, auth = ?3 WHERE endpoint = ?1").bind(sub.endpoint, sub.p256dh, sub.auth).run();
    return [200, { ok: true }];
  }
  const { n } = await env.DB.prepare("SELECT COUNT(*) AS n FROM subs").first();
  if (n >= MAX_SUBS) return [503, { error: "full" }];
  const status = await send(sub, {
    kind: "hello",
    title: "Đã bật thông báo TideFlow",
    body: "Bạn sẽ nhận tin tối hôm trước và khoảng 2 tiếng trước giờ dễ ngập.",
    expires: now + HOUR,
  }, vapidOf(env), now);
  if (!ok(status)) {
    console.warn(`Tin xác nhận lỗi ${status} tại ${new URL(sub.endpoint).origin}`);
    return [502, { error: "push" }];
  }
  await env.DB.prepare("INSERT INTO subs (endpoint, p256dh, auth, created_at) VALUES (?, ?, ?, ?) ON CONFLICT(endpoint) DO NOTHING")
    .bind(sub.endpoint, sub.p256dh, sub.auth, now).run();
  return [201, { ok: true }];
}

export default {
  async fetch(req, env) {
    const origin = req.headers.get("Origin");
    const cors = env.ALLOWED_ORIGINS.split(",").includes(origin)
      ? { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Max-Age": "86400", Vary: "Origin" } : {};
    const reply = (status, body) => Response.json(body, { status, headers: cors });
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    const { pathname } = new URL(req.url);
    if (req.method !== "POST" || !["/subscribe", "/unsubscribe"].includes(pathname)) return reply(404, { error: "not found" });
    if (!cors["Access-Control-Allow-Origin"]) return reply(403, { error: "origin" });
    let body;
    try {
      const text = await req.text();
      if (text.length > 4000) return reply(413, { error: "too large" });
      body = JSON.parse(text);
    } catch { return reply(400, { error: "invalid" }); }
    if (pathname === "/unsubscribe") {
      if (typeof body?.endpoint !== "string") return reply(400, { error: "invalid" });
      await env.DB.prepare("DELETE FROM subs WHERE endpoint = ?").bind(body.endpoint).run();
      return reply(200, { ok: true });
    }
    return reply(...await subscribe(env, body, Date.now()));
  },
  async scheduled(event, env) {
    await runAlerts(env, event.scheduledTime);
  },
};
