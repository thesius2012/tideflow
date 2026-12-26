(function () {
  "use strict";
  const { url, publicKey } = window.TIDEFLOW_PUSH;
  const text = document.getElementById("push-text");
  const button = document.getElementById("push-button");
  const SYNC_KEY = "tideflow.push.synced";
  const DAY = 24 * 3600e3;
  const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const installed = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  let subscription = null;

  function show(message, label) {
    text.textContent = message;
    button.hidden = !label;
    if (label) button.textContent = label;
    button.classList.toggle("quiet", Boolean(subscription));
  }
  const showOff = (message) => show(message || "Nhận tin trên điện thoại vào tối hôm trước và khoảng 2 tiếng trước giờ dễ ngập.", "Bật thông báo");
  const showOn = () => show("Đã bật thông báo trên máy này. Từ 22 giờ đến 6 giờ TideFlow không gửi tin.", "Tắt thông báo");

  async function post(path, body) {
    const res = await fetch(url + path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `HTTP ${res.status}`);
  }
  function markSynced() {
    try { localStorage.setItem(SYNC_KEY, String(Date.now())); } catch { /* bộ nhớ bị chặn */ }
  }

  async function turnOn() {
    if (await Notification.requestPermission() !== "granted") return showBlocked();
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: publicKey });
    try { await post("/subscribe", sub); } catch (e) {
      await sub.unsubscribe();
      throw e;
    }
    subscription = sub;
    markSynced();
    showOn();
  }
  async function turnOff() {
    const { endpoint } = subscription;
    await subscription.unsubscribe();
    subscription = null;
    showOff("Đã tắt thông báo trên máy này.");
    // Nếu bước này lỗi, máy chủ tự xóa khi lần gửi sau báo địa chỉ không còn.
    await post("/unsubscribe", { endpoint }).catch((e) => console.warn("Chưa xóa được trên máy chủ:", e));
  }
  function showBlocked() {
    if (Notification.permission === "denied") {
      show("Trình duyệt đang chặn thông báo của TideFlow. Mở cài đặt trang web trong trình duyệt, cho phép Thông báo rồi tải lại trang.");
    } else showOff("Bạn chưa cho phép thông báo. Bấm lại và chọn Cho phép.");
  }

  button.addEventListener("click", async () => {
    button.disabled = true;
    try { await (subscription ? turnOff() : turnOn()); } catch (e) {
      console.warn("Không đổi được cài đặt thông báo:", e);
      showOff(e.message === "full" ? "TideFlow đã đủ số người nhận thông báo, chưa thêm được máy này."
        : "Chưa bật được thông báo. Kiểm tra mạng rồi bấm lại.");
    } finally { button.disabled = false; }
  });

  (async () => {
    if (isIOS && !installed) {
      return show("Để nhận thông báo trên iPhone: bấm nút Chia sẻ, chọn Thêm vào MH chính, rồi mở TideFlow từ màn hình chính.");
    }
    if (!("serviceWorker" in navigator && "PushManager" in window && "Notification" in window) || !location.protocol.startsWith("http")) {
      return show("Trình duyệt này không nhận được thông báo. Mở trang bằng Chrome, Edge, Firefox hoặc Safari.");
    }
    if (Notification.permission === "denied") return showBlocked();
    const reg = await navigator.serviceWorker.ready;
    subscription = await reg.pushManager.getSubscription();
    if (!subscription) return showOff();
    showOn();
    // Mỗi ngày nhắc lại máy chủ một lần, phòng khi máy chủ mất địa chỉ này.
    let last = 0;
    try { last = Number(localStorage.getItem(SYNC_KEY)); } catch { /* bộ nhớ bị chặn */ }
    if (Date.now() - last > DAY) await post("/subscribe", subscription).then(markSynced);
  })().catch((e) => console.warn("Thông báo:", e));
})();
