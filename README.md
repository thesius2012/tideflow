# TideFlow

Trang web ước tính giờ đỉnh triều và khung giờ dễ ngập ở Bình Quới, Thanh Đa (TP.HCM). Trang web là file tĩnh, không cần cài gói nào. Riêng thông báo đẩy cần một Cloudflare Worker nhỏ trong `worker/`.

## Chạy

Mở thẳng `index.html`, hoặc chạy `python -m http.server 8123` rồi vào http://localhost:8123. Chế độ ngoại tuyến và cài lên màn hình chính cần `localhost` hoặc HTTPS.

Để dùng trên điện thoại, đưa cả thư mục lên một dịch vụ web tĩnh có HTTPS.

## Cách tính

1. `js/app.js` lấy mực nước biển theo giờ ở Vũng Tàu từ Open-Meteo.
2. `js/model.js` quy về trạm Phú An: tổng có trọng số của mực nước biển 0, 2, 4, 6 giờ trước. Phần trên 155 cm chỉ tính 40%, vì nước đã tràn bờ.
3. `js/moon.js` tính trăng tròn, trăng non và siêu trăng (gần hơn 360.000 km).

Tham số được khớp bằng `python calibration/fit.py` (cần numpy) từ 112 bản tin của kttv.gov.vn (7–11/2026) và 4 đỉnh triều tháng 12 báo chí đăng lại.

## Thông báo

Người dùng bấm "Bật thông báo" (`js/push.js`), địa chỉ nhận được lưu ở Cloudflare D1. Worker chạy 2 phút một lần và gửi hai loại tin (`worker/src/alerts.js`):

- 20:00–21:59: các khung giờ dễ ngập từ nay tới hết ngày mai.
- Trước khung giờ dễ ngập tối đa 2 tiếng, chỉ gửi từ 6:00 đến 21:59.

Database chỉ lưu địa chỉ push, khóa mã hóa của trình duyệt và lúc gửi gần nhất. Tối đa 500 máy (`MAX_SUBS`), mỗi lần chạy gửi 15 tin để vừa gói miễn phí.

Đưa bản mới lên: `cd worker && npm install && npx wrangler deploy`. Khóa riêng VAPID nằm trong secret của Worker và `worker/.dev.vars` (không có trong git). Mất hay đổi khóa này thì mọi người phải bật lại thông báo.

## Giới hạn

- Ngưỡng báo động 140/150/160 cm là của trạm Phú An. Bình Quới, Thanh Đa không có mốc riêng; mốc cảnh giác 150 cm (`RISK_CM` trong `js/model.js`) là lựa chọn của dự án.
- Đỉnh trên 160 cm có ít số đo để khớp.
- Sai số được đo trên số liệu đã qua, chưa đo riêng cho dự báo trước nhiều ngày.
- Không tính mưa, xả hồ, vỡ bờ bao.
- Open-Meteo miễn phí cho mục đích phi thương mại.

## Test

`node --test tests/*.test.js tests/*.test.mjs`
