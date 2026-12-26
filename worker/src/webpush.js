// Gửi Web Push: mã hóa nội dung theo RFC 8291, ký VAPID theo RFC 8292.
const te = new TextEncoder();
const EC = { name: "ECDH", namedCurve: "P-256" };

export function b64u(bytes) {
  return btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
export function unb64u(s) {
  return Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
}
function concat(...parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
async function hkdf(salt, ikm, info, length) {
  const key = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, length * 8));
}

// keys, salt chỉ truyền vào khi test với bộ số mẫu của RFC.
export async function encrypt(sub, plaintext, { keys, salt } = {}) {
  keys ??= await crypto.subtle.generateKey(EC, true, ["deriveBits"]);
  salt ??= crypto.getRandomValues(new Uint8Array(16));
  const uaPublic = unb64u(sub.p256dh);
  const asPublic = new Uint8Array(await crypto.subtle.exportKey("raw", keys.publicKey));
  const uaKey = await crypto.subtle.importKey("raw", uaPublic, EC, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: uaKey }, keys.privateKey, 256));
  const ikm = await hkdf(unb64u(sub.auth), shared, concat(te.encode("WebPush: info\0"), uaPublic, asPublic), 32);
  const cek = await hkdf(salt, ikm, te.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, te.encode("Content-Encoding: nonce\0"), 12);
  const key = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const sealed = await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, key, concat(te.encode(plaintext), Uint8Array.of(2)));
  return concat(salt, Uint8Array.of(0, 0, 16, 0, asPublic.length), asPublic, new Uint8Array(sealed));
}

export async function vapidHeader(endpoint, vapid, now) {
  const pub = unb64u(vapid.publicKey);
  const key = await crypto.subtle.importKey("jwk", {
    kty: "EC", crv: "P-256", d: vapid.privateKey, x: b64u(pub.slice(1, 33)), y: b64u(pub.slice(33)),
  }, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const part = (o) => b64u(te.encode(JSON.stringify(o)));
  const body = `${part({ typ: "JWT", alg: "ES256" })}.${part({
    aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: vapid.subject,
  })}`;
  const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, te.encode(body));
  return `vapid t=${body}.${b64u(sig)}, k=${vapid.publicKey}`;
}

// Chỉ gửi tới máy chủ push của các trình duyệt, để không ai lợi dụng worker gọi đi nơi khác.
const HOSTS = [/^fcm\.googleapis\.com$/, /(^|\.)push\.services\.mozilla\.com$/, /(^|\.)push\.apple\.com$/, /(^|\.)notify\.windows\.com$/];
export function validSubscription(s) {
  try {
    const u = new URL(s.endpoint);
    return s.endpoint.length < 1000 && u.protocol === "https:" && !u.port && !u.username &&
      HOSTS.some((h) => h.test(u.hostname)) &&
      unb64u(s.p256dh).length === 65 && unb64u(s.p256dh)[0] === 4 && unb64u(s.auth).length === 16;
  } catch { return false; }
}

// Trả về mã HTTP của máy chủ push; 0 nếu không kết nối được.
export async function send(sub, message, vapid, now, { auth, fetcher = fetch } = {}) {
  try {
    const res = await fetcher(sub.endpoint, {
      method: "POST",
      redirect: "manual",
      headers: {
        Authorization: auth ?? await vapidHeader(sub.endpoint, vapid, now),
        "Content-Encoding": "aes128gcm",
        "Content-Type": "application/octet-stream",
        TTL: String(Math.max(60, Math.floor((message.expires - now) / 1000))),
        Urgency: "high",
      },
      body: await encrypt(sub, JSON.stringify({ kind: message.kind, title: message.title, body: message.body })),
    });
    await res.body?.cancel();
    return res.status;
  } catch (e) {
    console.warn("Không gửi được push:", e.message);
    return 0;
  }
}
