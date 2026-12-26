// Giữ sẵn khung ứng dụng để mở được khi mất mạng, và hiện thông báo đẩy.
// Số liệu mực nước do app.js tự lưu.
importScripts("js/config.js");
const CACHE = "tideflow-v2";
const SHELL = ["./", "index.html", "styles.css", "js/model.js", "js/moon.js", "js/app.js", "js/config.js", "js/push.js", "icon.svg", "icon-192.png", "manifest.webmanifest"];
self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith("tideflow-") && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET" || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request).then((res) => {
    if (res.ok) { const copy = res.clone(); e.waitUntil(caches.open(CACHE).then((c) => c.put(e.request, copy))); }
    return res;
  }).catch(async () => (await caches.match(e.request, { ignoreSearch: true })) || Response.error()));
});

self.addEventListener("push", (e) => {
  let m = {};
  try { m = e.data.json(); } catch { /* dùng câu mặc định bên dưới */ }
  e.waitUntil(self.registration.showNotification(m.title || "Sắp tới giờ dễ ngập", {
    body: m.body || "Mở TideFlow để xem khung giờ nên tránh.",
    icon: "icon-192.png",
    tag: `tideflow-${m.kind || "alert"}`,
    renotify: true,
    lang: "vi",
  }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  e.waitUntil((async () => {
    const tabs = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const open = tabs.find((t) => t.url.startsWith(self.registration.scope));
    return open ? open.focus() : self.clients.openWindow("./");
  })());
});
// Trình duyệt đôi khi tự đổi địa chỉ nhận; đăng ký lại để không mất thông báo.
self.addEventListener("pushsubscriptionchange", (e) => {
  const { url, publicKey } = self.TIDEFLOW_PUSH;
  e.waitUntil((async () => {
    const sub = e.newSubscription || await self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: publicKey });
    const post = (path, body) => fetch(url + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    await post("/subscribe", sub);
    if (e.oldSubscription) await post("/unsubscribe", { endpoint: e.oldSubscription.endpoint });
  })());
});
