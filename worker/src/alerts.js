// Quyết định lúc này cần gửi thông báo nào. Không đụng tới mạng hay database.
import M from "../../js/model.js";

const HOUR = 3600e3;
const DAY = 24 * HOUR;
const LEAD = 2 * HOUR;
const local = (t) => new Date(t + 7 * HOUR);
const pad = (n) => String(n).padStart(2, "0");
const clock = (t) => `${pad(local(t).getUTCHours())}:${pad(local(t).getUTCMinutes())}`;
const metres = (cm) => (cm / 100).toFixed(2).replace(".", ",");
const span = (w) => `${clock(w.start)}–${clock(w.end)}`;
export const dayNo = (t) => Math.floor((t + 7 * HOUR) / DAY);

function level(cm) {
  return `${metres(cm)} m, báo động ${M.alarmLevel(cm)}`;
}

// Trả về [{kind, title, body, expires}]
//  - "eve": 20:00-21:59, báo các khung giờ từ nay tới hết ngày mai
//  - "soon": trước khung giờ dễ ngập tối đa 2 tiếng, chỉ gửi từ 6:00 đến 21:59
export function dueAlerts(series, now) {
  const hour = local(now).getUTCHours();
  const windows = M.windowsAbove(series, M.RISK_CM).filter((w) => w.start > now);
  const out = [];

  if (hour === 20 || hour === 21) {
    const list = windows.filter((w) => w.start > now + LEAD && dayNo(w.start) <= dayNo(now) + 1);
    if (list.length) {
      const top = list.reduce((m, w) => (w.peak.cm > m.peak.cm ? w : m));
      const when = dayNo(list[0].start) === dayNo(now) ? "Đêm nay" : "Ngày mai";
      out.push({
        kind: "eve",
        title: `${when} dễ ngập ${span(list[0])}`,
        body: (list.length > 1 ? `Thêm khung ${list.slice(1).map(span).join(", ")}. ` : "") +
          `Đỉnh khoảng ${clock(top.peak.t)}, ước tính ${level(top.peak.cm)}. Nên dời xe, kê đồ ở chỗ trũng.`,
        expires: list[0].end,
      });
    }
  }

  if (hour >= 6 && hour < 22) {
    const w = windows.find((x) => x.start <= now + LEAD);
    if (w) {
      out.push({
        kind: "soon",
        title: `Sắp tới giờ dễ ngập: ${span(w)}`,
        body: `Đỉnh khoảng ${clock(w.peak.t)}, ước tính ${level(w.peak.cm)}. ` +
          "Tránh đường trũng ven sông ở Bình Quới, Thanh Đa.",
        expires: w.end,
      });
    }
  }
  return out;
}
