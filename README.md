# TideFlow

Trang web ước tính giờ đỉnh triều và khung giờ dễ ngập ở Bình Quới, Thanh Đa (TP.HCM). Không cần server riêng, không cần cài gói nào.

## Chạy

Mở thẳng `index.html`, hoặc chạy `python -m http.server 8123` rồi vào http://localhost:8123. Chế độ ngoại tuyến và cài lên màn hình chính cần `localhost` hoặc HTTPS.

Để dùng trên điện thoại, đưa cả thư mục lên một dịch vụ web tĩnh có HTTPS.

## Cách tính

1. `js/app.js` lấy mực nước biển theo giờ ở Vũng Tàu từ Open-Meteo.
2. `js/model.js` quy về trạm Phú An: tổng có trọng số của mực nước biển 0, 2, 4, 6 giờ trước. Phần trên 155 cm chỉ tính 40%, vì nước đã tràn bờ.
3. `js/moon.js` tính trăng tròn, trăng non và siêu trăng (gần hơn 360.000 km).

Tham số được khớp bằng `python calibration/fit.py` (cần numpy) từ 112 bản tin của kttv.gov.vn (7–11/2026) và 4 đỉnh triều tháng 12 báo chí đăng lại.

## Giới hạn

- Ngưỡng báo động 140/150/160 cm là của trạm Phú An. Bình Quới, Thanh Đa không có mốc riêng; mốc cảnh giác 150 cm (`RISK_CM` trong `js/app.js`) là lựa chọn của dự án.
- Đỉnh trên 160 cm có ít số đo để khớp.
- Sai số được đo trên số liệu đã qua, chưa đo riêng cho dự báo trước nhiều ngày.
- Không tính mưa, xả hồ, vỡ bờ bao.
- Open-Meteo miễn phí cho mục đích phi thương mại.

## Test

`node --test tests/*.test.js`
