CREATE TABLE IF NOT EXISTS subs (
  endpoint   TEXT PRIMARY KEY,
  p256dh     TEXT NOT NULL,
  auth       TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  eve_day    INTEGER NOT NULL DEFAULT 0, -- ngày (giờ VN) đã gửi tin buổi tối
  soon_at    INTEGER NOT NULL DEFAULT 0, -- lúc gửi tin "sắp ngập" gần nhất, ms
  fails      INTEGER NOT NULL DEFAULT 0, -- số lần gửi liên tiếp chưa xong
  retry_at   INTEGER NOT NULL DEFAULT 0  -- không gửi lại trước lúc này, ms
);
CREATE TABLE IF NOT EXISTS cache (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
