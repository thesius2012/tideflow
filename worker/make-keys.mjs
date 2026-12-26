// Tạo cặp khóa VAPID một lần. Khóa riêng nằm trong .dev.vars (không đưa lên git).
import { existsSync, readFileSync, writeFileSync } from "node:fs";
const vars = new URL(".dev.vars", import.meta.url);
if (existsSync(vars)) throw new Error(".dev.vars đã có. Đổi khóa sẽ làm mọi người đang nhận phải bật lại thông báo.");
const kp = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign"]);
const publicKey = Buffer.from(await crypto.subtle.exportKey("raw", kp.publicKey)).toString("base64url");
const { d } = await crypto.subtle.exportKey("jwk", kp.privateKey);
writeFileSync(vars, `VAPID_PRIVATE_KEY=${d}\n`, { mode: 0o600 });
console.log(publicKey);
