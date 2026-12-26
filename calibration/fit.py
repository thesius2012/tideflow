"""Khớp mô hình Vũng Tàu -> Phú An và in tham số cho js/model.js.

Chạy: python calibration/fit.py   (cần numpy)
"""
import datetime as dt
import json
from pathlib import Path

import numpy as np

HERE = Path(__file__).parent
EPOCH = dt.datetime(2025, 1, 1)
LAGS = [0, 2, 4, 6]
RIDGE = 3000
# Đỉnh triều Phú An tháng 12 do báo đăng lại từ Đài KTTV Nam Bộ: (từ, đến, cm)
DECEMBER = [
    ("2025-12-02T00:00", "2025-12-03T00:00", 153),
    ("2025-12-03T00:00", "2025-12-04T00:00", 157),
    ("2025-12-04T00:00", "2025-12-05T00:00", 163),
    ("2026-12-26T00:00", "2026-12-26T10:00", 170),
]


def hours(s):
    return (dt.datetime.fromisoformat(s) - EPOCH).total_seconds() / 3600


SEA = {}
for name in ("vungtau-2025-12.json", "vungtau-2026.json"):
    d = json.loads((HERE / name).read_text())
    t0 = int(hours(d["start"][:16]))
    SEA.update({t0 + i: v * 100 for i, v in enumerate(d["values"])})
OBS = json.loads((HERE / "phuan-2026.json").read_text())


def sea(t):
    i = int(np.floor(t))
    u = t - i
    a, b, c, d = (SEA[i + k] for k in (-1, 0, 1, 2))
    return 0.5 * (2*b + (c-a)*u + (2*a-5*b+4*c-d)*u*u + (3*b-a-3*c+d)*u**3)


def slope(t):
    return (sea(t + 0.25) - sea(t - 0.25)) / 0.5


def fit(rows):
    A, y = [], []

    def add(a, b, w):
        A.append(np.array(a, float) * w)
        y.append(b * w)

    for o in rows:
        for key, w in (("max", 1.5), ("min", 0.6)):
            t = hours(o[key][0])
            add([1] + [sea(t - k) for k in LAGS], o[key][1], w)
            if 1 <= t % 24 <= 23:  # tại đỉnh và chân triều, độ dốc bằng 0
                add([0] + [slope(t - k) for k in LAGS], 0, 1)
        t = hours(o["bulletin"] + "T07:00")
        add([1] + [sea(t - k) for k in LAGS], o["h07"], 1)
    A, y = np.array(A), np.array(y)
    P = np.eye(A.shape[1]) * RIDGE
    P[0, 0] = 0
    return np.linalg.solve(A.T @ A + P, A.T @ y)


def top(c, start, end):
    ts = np.arange(hours(start), hours(end), 1 / 6)
    v = [c[0] + sum(w * sea(t - k) for w, k in zip(c[1:], LAGS)) for t in ts]
    return max(v)


def day_top(c, o):
    day = dt.datetime.fromisoformat(o["max"][0][:10])
    return top(c, day.isoformat(), (day + dt.timedelta(days=1)).isoformat())


if __name__ == "__main__":
    # Kiểm tra chéo: mỗi khối 10 ngày được đoán bằng mô hình không thấy khối đó.
    first = dt.date.fromisoformat(OBS[0]["bulletin"])
    block = [(dt.date.fromisoformat(o["bulletin"]) - first).days // 10 for o in OBS]
    pairs = []
    for b in sorted(set(block)):
        c = fit([o for o, k in zip(OBS, block) if k != b])
        pairs += [(day_top(c, o), o["max"][1]) for o, k in zip(OBS, block) if k == b]
    coef = fit(OBS)
    pairs += [(top(coef, a, b), cm) for a, b, cm in DECEMBER]
    p, y = np.array(pairs, float).T

    def squash(x, knee, s):
        return np.where(x < knee, x, knee + s * (x - knee))

    knee, s = min(((k, s) for k in range(120, 180, 5) for s in np.arange(0, 1.01, 0.1)),
                  key=lambda q: np.abs(squash(p, *q) - y).mean())
    e = np.abs(squash(p, knee, s) - y)
    print("offset", coef[0].round(4), "weights", coef[1:].round(4).tolist())
    print("knee", knee, "kneeSlope", round(float(s), 1))
    print(f"n={len(e)} MAE={e.mean():.1f}cm p90={np.quantile(e, .9):.1f}cm trong 10cm={np.mean(e <= 10):.0%}")
    print(f"thang 12: MAE={e[-len(DECEMBER):].mean():.1f}cm (chi {len(DECEMBER)} diem)")
