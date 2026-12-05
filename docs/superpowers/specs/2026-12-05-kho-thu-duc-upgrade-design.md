# Thiết kế Nâng cấp Toàn diện Hệ thống Vận hành Chi nhánh Kho Thủ Đức

**Ngày lập:** 2026-12-05  
**Chi nhánh mặc định:** Kho Thủ Đức (`CN-HCM-TD`) — giữ cấu trúc `branch_id` + `UUID` + `external_ref_id` để sẵn sàng đấu nối Hệ thống Tổng.

---

## 1. Mục tiêu & Ràng buộc

* **Mục tiêu:**
  1. Đồng bộ 2 chiều toàn bộ dữ liệu thật với Supabase (PostgreSQL, Auth OAuth, Storage, RLS, RPCs) thay cho dữ liệu demo trong state trình duyệt.
  2. Chuẩn hóa luồng **Cách A**: Thủ kho xuất kho & chỉ định tài xế (kèm cảnh báo tải trọng xe) → Tài xế bấm nhận từng đơn → Chụp ảnh POD tự đóng dấu **GPS, Địa chỉ, Ngày giờ, Tên tài xế, Mã đơn**.
  3. Thêm **Danh mục Nhân sự** cho Trưởng chi nhánh duyệt tài khoản mới (`pending`), gán vai trò, KPI tháng và tải trọng xe tài xế.
  4. Thêm **Danh mục Công nợ**: NVKD theo dõi & thu nợ khách hàng của mình; Trưởng chi nhánh xem tổng hợp & lọc công nợ theo **mọi NVKD**.
  5. Thêm **Nhập dữ liệu Khách hàng & Sản phẩm hàng loạt từ Excel (`.xlsx/.xls/.csv`) và PDF văn bản** chạy 100% trên trình duyệt, có xem trước & kiểm lỗi.
  6. Đủ **4 chức năng thực chiến**: (a) Thu tiền còn lại/COD khi tài xế giao hàng, (b) Cảnh báo tổng tải trọng chuyến xe, (c) In/Xuất ảnh Phiếu Giao Hàng & Báo Giá Zalo, (d) Quét mã QR kệ mẫu/thùng gạch bằng camera điện thoại.
  7. Tối ưu hiển thị **Mobile-first** (Bottom Nav, Card View dưới 768px, nút chạm tối thiểu `44×44px`).
* **Quyết định nghiệp vụ đã chốt (Calls made by Architect):**
  * **Bảo mật Giá vốn (`product_costs`):** Tách `cost_price` sang bảng `product_costs` chỉ cho `branch_manager` đọc/ghi. Thủ kho chỉ import số lượng tồn theo Lô (`tile_lots`) cho các SKU đã có; Trưởng chi nhánh import được cả Sản phẩm mới & Giá vốn (mặc định `0` nếu file thiếu cột giá vốn).
  * **Quy trình duyệt Bể vỡ & Hoàn hàng 80%:** NVKD tạo phiếu yêu cầu (`adjustment_requests`); Trưởng chi nhánh bấm Duyệt mới trừ/cộng kho và hạch toán chi phí/lợi nhuận (Trưởng chi nhánh tự tạo thì duyệt ngay).
  * **Công nợ, Giá thợ & Thu hộ COD:** Đơn hàng liên kết `customer_id` + `sales_id`; tự áp `contractor_price` cho khách Thầu/Thiết kế/Dự án; công nợ cộng vào `customers.debt_balance` lúc Thủ kho xuất kho; Tài xế được giao hàng khi khách trả đủ, trả một phần hoặc mua chịu (phần thiếu giữ ở công nợ).
  * **Import tồn kho Lô:** Cho phép chọn chế độ *"Cộng thêm vào tồn (Nhập kho)"* hoặc *"Ghi đè tồn thực tế (Kiểm kê)"* ngay trên màn hình xem trước và luôn ghi `inventory_transactions`.

---

## 2. Phương án Kỹ thuật

* **Phương án 1 (Đã chọn):** Xử lý đọc Excel (`xlsx`), PDF văn bản (`pdfjs-dist`), đóng dấu ảnh POD (`<canvas>`), tạo/quét mã QR (`qrcode` + `html5-qrcode`) và xuất ảnh phiếu giao hàng (`html-to-image` / `<canvas>`) hoàn toàn ở trình duyệt để chạy 100% trên GitHub Pages Static Export (`output: 'export'`), kết nối thẳng Supabase Client + RPC + Storage.

---

## 3. Thay đổi Cơ sở dữ liệu (`supabase/schema.sql` & `supabase/seed.sql`)

1. **Enum & Bảng mới:**
   * `order_status`: thêm `'in_transit'` (`pending_warehouse` → `dispatched` → `in_transit` → `delivered` | `cancelled`).
   * `product_costs (product_id PK REFERENCES products, cost_price NUMERIC(15,2), updated_at)`: tách riêng giá vốn khỏi `products`.
   * `adjustment_requests (id, branch_id, order_id, product_id, lot_id, request_type ['breakage_replace'|'return_80'], qty_boxes, unit_price, note, status ['pending'|'approved'|'rejected'], requested_by, reviewed_by, reviewed_at, created_at)`.
2. **Nâng cấp Bảng hiện có:**
   * `user_profiles`: thêm `phone TEXT`, `vehicle_plate TEXT`, `vehicle_capacity_kg NUMERIC(10,2) DEFAULT 1500`.
   * `customers`: thêm `assigned_sales_id UUID REFERENCES user_profiles(id)` và `UNIQUE (branch_id, phone)`.
   * `orders`: thêm `assigned_at TIMESTAMPTZ`, `picked_up_at TIMESTAMPTZ`.
   * `delivery_pods`: thêm `driver_name_snapshot TEXT NOT NULL`, `gps_lat NUMERIC(10,7)`, `gps_lng NUMERIC(10,7)`, `gps_accuracy_m INTEGER`, `location_text TEXT`, `cod_collected_amount NUMERIC(15,2) DEFAULT 0`, `cod_payment_method TEXT DEFAULT 'none'`, `captured_at TIMESTAMPTZ DEFAULT now()`.
   * `cashflow_transactions`: thêm `customer_id UUID REFERENCES customers(id)`, `collected_by UUID REFERENCES user_profiles(id)`.
3. **Nâng cấp & Bổ sung RPC (`SECURITY DEFINER`):**
   * `create_branch_order(...)`: Tạo `orders` + `order_items`, tăng `tile_lots.qty_reserved`, nếu `deposit_amount > 0` ghi `cashflow_transactions`, ghi `audit_logs`.
   * `confirm_warehouse_export(p_order_id, p_actor_id, p_driver_id)`: Kiểm tra `driver_id` hợp lệ, trừ `qty_on_hand` và `qty_reserved`, chuyển đơn sang `dispatched`, cộng `total_amount - paid_amount` vào `customers.debt_balance`, ghi `inventory_transactions` và `audit_logs`.
   * `driver_accept_order(p_order_id, p_driver_id)`: Kiểm tra `driver_id = p_driver_id` và `status = 'dispatched'`, chuyển sang `in_transit`, set `picked_up_at = now()`.
   * `driver_confirm_delivery(...)`: Kiểm tra `in_transit`, lưu `delivery_pods`, chuyển `delivered`, nếu `cod_collected_amount > 0` thì tăng `orders.paid_amount`, giảm `customers.debt_balance`, ghi `cashflow_transactions`.
   * `approve_adjustment_request(p_request_id, p_manager_id, p_approved)`: Nếu duyệt `breakage_replace` → đọc `product_costs.cost_price` ở server ghi `branch_expenses`, trừ `tile_lots`; nếu duyệt `return_80` → cộng `tile_lots`, tính 80%/20% vào `return_records`, giảm `customers.debt_balance` trước, phần dư mới chi tiền mặt/chuyển khoản `cashflow_transactions`.
   * `collect_customer_debt(p_branch_id, p_order_id, p_customer_id, p_amount, p_payment_method, p_actor_id, p_note)`: Tăng `orders.paid_amount`, giảm `customers.debt_balance`, ghi `cashflow_transactions` (`debt_collection`) và `audit_logs`.
   * `bulk_import_tile_lots(...)`: Nhập hàng loạt lô gạch theo chế độ `add` hoặc `overwrite`, ghi `inventory_transactions`.
4. **RLS chặt chẽ:**
   * Scope `branch_id = current_user_branch_id()` trên toàn bộ bảng chi nhánh.
   * `product_costs`: chỉ `branch_manager`.
   * `user_profiles`: `warehouse` được SELECT danh sách tài xế đang hoạt động (`role = 'driver' AND is_active = true`).
   * `orders` / `customers`: `sales` chỉ sửa/thu nợ khách & đơn thuộc `sales_id = auth.uid()` (hoặc xem khi tạo đơn); `branch_manager` xem/quản lý tất cả NVKD.
   * Bổ sung RLS cho `customers`, `inventory_transactions`, `audit_logs`, `adjustment_requests`, và `storage.objects` (`pod-images`, `breakage-images`).

---

## 4. Các Phân hệ UI & Luồng Tương tác

1. **Nhân sự (`StaffWorkspace` - Chỉ `branch_manager`):** Duyệt tài khoản `pending`, gán vai trò, sửa KPI tháng NVKD, cấu hình biển số & tải trọng xe Tài xế, khóa/mở tài khoản.
2. **Bán hàng, Đơn hàng & Phiếu duyệt (`SalesOrderWorkspace`):** Chọn/tạo khách hàng (áp giá thợ/lẻ), tạo nhanh từ Zalo, quét QR kiểm tra lô, nút In/Tải ảnh Phiếu Giao Hàng/Báo Giá Zalo, gửi yêu cầu Bể vỡ / Hoàn hàng 80%, nút nhập Khách hàng Excel/PDF.
3. **Công nợ (`DebtWorkspace` - `sales` & `branch_manager`):**
   * NVKD thấy công nợ các đơn chưa thu đủ & dư nợ khách hàng của mình, ghi nhận thu nợ từng đợt.
   * Trưởng chi nhánh có bộ lọc theo từng NVKD, thống kê tổng công nợ toàn chi nhánh, tuổi nợ (≤7 ngày, 8–30 ngày, >30 ngày) và tỷ lệ thu hồi.
4. **Kho & Lô màu (`WarehouseWorkspace`):**
   * Xuất kho: chọn Tài xế, hiển thị thanh tải trọng xe (`kg đã gán + kg đơn này / sức chở xe`), cảnh báo vượt tải.
   * Tồn kho: In tem QR cho từng lô, Quét QR kiểm kê/xuất nhanh, Import Excel/PDF tồn kho lô (và Sản phẩm mới nếu là Trưởng chi nhánh).
5. **Giao hàng & Ảnh POD (`DriverPodWorkspace`):**
   * Tab *Chờ nhận (`dispatched`)* → bấm **Nhận đơn đi giao**.
   * Tab *Đang giao (`in_transit`)* → chụp ảnh camera (`capture="environment"`), tự lấy GPS, đóng dấu watermark lên ảnh (`Mã đơn | Tên tài xế | Ngày giờ | GPS & Địa chỉ`), nhập số tiền thu hộ COD, báo vỡ nếu có → **Xác nhận đã giao**.
   * Tab *Đã giao (`delivered`)* → xem lại ảnh POD đã đóng dấu và thông tin thu tiền.
6. **Báo cáo Trưởng chi nhánh (`ManagerReportWorkspace`):** Bổ sung form nhập Chi phí vận hành ngoài đơn (dầu xe, bốc xếp, điện nước, hoa hồng) + hàng chờ duyệt Phiếu Bể vỡ / Hoàn hàng 80% + Doanh số Tổng / Đã đạt / Dòng tiền / P&L thực từ Supabase.
7. **Mobile-first Navigation & Cards:** Bottom Navigation Bar cố định đáy trên `< 768px`, Card View tối ưu ngón tay `44px+`, Desktop giữ Table View gọn.
