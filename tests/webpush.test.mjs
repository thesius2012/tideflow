import test from "node:test";
import assert from "node:assert/strict";
import { b64u, unb64u, encrypt, vapidHeader, validSubscription, send } from "../worker/src/webpush.js";

const EC = { name: "ECDH", namedCurve: "P-256" };
const uaPublic = "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4";
const asPublic = "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8";
const auth = "BTBZMqHH6r4Tts7J_aSIgg";
const good = { endpoint: "https://fcm.googleapis.com/fcm/send/x", p256dh: uaPublic, auth };

test("mã hóa đúng bộ số mẫu trong phụ lục A của RFC 8291", async () => {
  const pub = unb64u(asPublic);
  const jwk = { kty: "EC", crv: "P-256", x: b64u(pub.slice(1, 33)), y: b64u(pub.slice(33)) };
  const keys = {
    publicKey: await crypto.subtle.importKey("jwk", jwk, EC, true, []),
    privateKey: await crypto.subtle.importKey("jwk", { ...jwk, d: "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw" }, EC, true, ["deriveBits"]),
  };
  const out = await encrypt({ p256dh: uaPublic, auth }, "When I grow up, I want to be a watermelon",
    { keys, salt: unb64u("DGv6ra1nlYgDCS1FRnbzlw") });
  assert.equal(b64u(out.slice(0, 21)), "DGv6ra1nlYgDCS1FRnbzlwAAEABB");
  assert.equal(b64u(out.slice(21, 86)), asPublic);
  assert.equal(b64u(out.slice(86)), "8pfeW0KbunFT06SuDKoJH9Ql87S1QUrdirN6GcG7sFz1y1sqLgVi1VhjVkHsUoEsbI_0LpXMuGvnzQ");
});

test("chữ ký VAPID kiểm tra được bằng khóa công khai", async () => {
  const kp = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const publicKey = b64u(await crypto.subtle.exportKey("raw", kp.publicKey));
  const { d } = await crypto.subtle.exportKey("jwk", kp.privateKey);
  const h = await vapidHeader(good.endpoint, { publicKey, privateKey: d, subject: "https://example.com/" }, 1e12);
  const [, head, body, sig] = h.match(/^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=/);
  assert.ok(await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, kp.publicKey, unb64u(sig), new TextEncoder().encode(`${head}.${body}`)));
  assert.deepEqual(JSON.parse(new TextDecoder().decode(unb64u(body))),
    { aud: "https://fcm.googleapis.com", exp: 1e9 + 43200, sub: "https://example.com/" });
});

test("chỉ nhận địa chỉ push của trình duyệt", () => {
  assert.ok(validSubscription(good));
  assert.ok(validSubscription({ ...good, endpoint: "https://web.push.apple.com/abc" }));
  for (const endpoint of ["http://fcm.googleapis.com/x", "https://evil.com/x", "https://fcm.googleapis.com.evil.com/x",
    "https://evilpush.apple.com/x", "https://fcm.googleapis.com:8443/x", "https://a@fcm.googleapis.com/x", "", undefined]) {
    assert.ok(!validSubscription({ ...good, endpoint }), String(endpoint));
  }
  assert.ok(!validSubscription({ ...good, auth: "AAAA" }));
  assert.ok(!validSubscription(undefined));
});

test("mất kết nối thì trả 0, không ném lỗi", async () => {
  const s = await send(good, { title: "a", body: "b", expires: 0 }, {}, 0, { auth: "x", fetcher: async () => { throw new Error("mạng"); } });
  assert.equal(s, 0);
});
