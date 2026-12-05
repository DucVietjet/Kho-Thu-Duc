# Kho Thủ Đức Full Upgrade Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Nâng cấp ứng dụng Kho Thủ Đức lên đồng bộ dữ liệu thật 2 chiều với Supabase, hoàn thiện luồng Thủ kho chỉ định Tài xế & chụp ảnh POD đóng dấu GPS/ngày giờ/tên tài xế, thêm Nhân sự, Công nợ NVKD/Trưởng CN, Import Excel/PDF trên trình duyệt, 4 chức năng thực chiến và tối ưu Mobile-first.

**Architecture:** Next.js 16 Static Export (`output: 'export'`) triển khai trên GitHub Pages, toàn bộ xử lý file (`xlsx`, `pdfjs-dist`), đóng dấu ảnh Canvas, sinh/quét QR (`qrcode`, `html5-qrcode`) chạy hoàn toàn ở trình duyệt và gọi trực tiếp Supabase PostgreSQL RPC (`SECURITY DEFINER`), Storage (`pod-images`) và RLS policies.

**Tech Stack:** Next.js 16 (Static Export), React 19, TypeScript, Tailwind CSS v4, Supabase JS & SSR, `xlsx`, `pdfjs-dist`, `qrcode`, `html5-qrcode`, `html-to-image`, `lucide-react`, Vitest.

**Spec:** [2026-12-05-kho-thu-duc-upgrade-design.md](docs/superpowers/specs/2026-12-05-kho-thu-duc-upgrade-design.md)

## Global Constraints
- Static export only (`output: 'export'`): tuyệt đối không dùng Next.js `/api/*` hay Server Actions.
- Bảo mật Giá vốn (`product_costs.cost_price`): chỉ `branch_manager` được đọc/ghi; mọi tính toán chi phí bể vỡ thực hiện trong Supabase RPC.
- Mọi thao tác nhạy cảm (tạo đơn + giữ kho, xuất kho + trừ tồn + gán tài xế, nhận đơn, giao hàng POD + thu COD, duyệt bể vỡ/hoàn 80%, thu nợ) phải chạy qua Supabase RPC nguyên tử và ghi `audit_logs`.
- UI chuẩn `ui-ux-pro-max` & `frontend-design`: `Fira Sans` / `Fira Code`, không emoji thay icon, không template chrome (`•`, `—`, nhãn ALL-CAPS), nút chạm `>= 44×44px`, hỗ trợ Mobile Bottom Nav & Card View dưới `768px`.

## Review Focus
1. **Tài xế từ chối/tắt GPS khi chụp ảnh POD:** Ảnh vẫn phải được chụp và đóng dấu `"Chưa xác định GPS (Thiết bị tắt vị trí)"`, `gps_lat`/`gps_lng` lưu `NULL` trong `delivery_pods`, không làm kẹt thao tác giao hàng tại công trình.
2. **File PDF scan dạng ảnh không có lớp text:** `pdfjs-dist` đọc ra 0 dòng text → hiển thị thông báo rõ ràng hướng dẫn người dùng tải File Excel Mẫu hoặc xuất PDF văn bản, không để crash hay import dữ liệu rỗng.
3. **Import Excel có hàng lỗi xen kẽ hàng hợp lệ:** Hàng thiếu SKU/SĐT hoặc số lượng âm bị đánh dấu đỏ tại bảng xem trước và loại khỏi payload gửi lên Supabase, chỉ cho bấm Import khi không còn hàng lỗi (hoặc cho bỏ chọn hàng lỗi).
4. **Hoàn hàng 80% trên đơn đang còn công nợ:** RPC `process_return_80_percent` phải ưu tiên trừ số tiền 80% vào `customers.debt_balance` trước; chỉ khi số tiền hoàn vượt quá dư nợ hiện tại mới ghi dòng chi tiền mặt/chuyển khoản (`cashflow_transactions`) cho phần chênh lệch.
5. **Thủ kho xuất kho khi `qty_reserved` bị chỉnh tay hoặc thiếu tồn:** RPC `confirm_warehouse_export` phải dùng `qty_reserved = GREATEST(0, qty_reserved - qty)` và kiểm tra `qty_on_hand >= qty` có khóa dòng (`FOR UPDATE`) để tránh race condition khi 2 đơn xuất cùng lúc.

---

### Task 1: Nâng cấp Schema Supabase, RLS, Storage Policies và Dữ liệu Mẫu Kho Thủ Đức

**Files:**
- Modify: `supabase/schema.sql`
- Modify: `supabase/seed.sql`

**Interfaces:**
- Produces SQL tables/columns/enums: `order_status ('draft_ai', 'pending_warehouse', 'dispatched', 'in_transit', 'delivered', 'cancelled')`, `product_costs`, `adjustment_requests`, `user_profiles (phone, vehicle_plate, vehicle_capacity_kg)`, `customers (assigned_sales_id, UNIQUE(branch_id, phone))`, `orders (assigned_at, picked_up_at)`, `delivery_pods (driver_name_snapshot, gps_lat, gps_lng, gps_accuracy_m, location_text, cod_collected_amount, cod_payment_method, captured_at)`.
- Produces RPCs: `create_branch_order`, `confirm_warehouse_export`, `driver_accept_order`, `driver_confirm_delivery`, `approve_adjustment_request`, `collect_customer_debt`, `record_operating_expense`, `bulk_import_tile_lots`.

- [ ] **Step 1: Cập nhật Enum, bảng `product_costs`, `adjustment_requests` và các cột mới trong `supabase/schema.sql`**
  Thêm `in_transit` vào `order_status`, tách `cost_price` từ `products` sang `product_costs`, thêm cột xe/SĐT cho `user_profiles`, `UNIQUE(branch_id, phone)` + `assigned_sales_id` cho `customers`, cột GPS/COD cho `delivery_pods`.
- [ ] **Step 2: Viết đầy đủ các Stored Procedures (`SECURITY DEFINER`) trong `supabase/schema.sql`**
  Đảm bảo khóa `FOR UPDATE` trên `tile_lots` & `orders`, tự động tính `debt_balance` khi xuất kho, thu COD, hoàn hàng 80% (trừ nợ trước, chi tiền phần dư), và tính chi phí bể vỡ từ `product_costs`.
- [ ] **Step 3: Bổ sung đầy đủ RLS Policies & Storage Bucket Policies trong `supabase/schema.sql`**
  Scope theo `current_user_branch_id()`; khóa `product_costs` chỉ `branch_manager`; mở `user_profiles` cho `warehouse` đọc tài xế; thêm policy cho `customers`, `inventory_transactions`, `adjustment_requests`, `audit_logs`, và `storage.objects`.
- [ ] **Step 4: Cập nhật `supabase/seed.sql` sang Kho Thủ Đức (`CN-HCM-TD`) và seed bảng `product_costs` + `customers`**
- [ ] **Step 5: Kiểm tra cú pháp SQL & Commit**
  Run: `git status` và kiểm tra lại toàn bộ khóa ngoại/RLS trong `supabase/schema.sql`.
  Commit: `feat(db): Nang cap schema Supabase cho luong tai xe, cong no, nhan su va bao mat gia von`

---

### Task 2: Cài đặt Thư viện Client & Cập nhật Types + Lớp Truy vấn Supabase

**Files:**
- Modify: `package.json`
- Modify: `src/types/domain.ts`
- Create: `src/lib/supabase/data-service.ts`

**Interfaces:**
- Produces TS interfaces in `src/types/domain.ts`: `OrderStatus` (thêm `'in_transit'`), `UserProfile` (thêm `phone`, `vehicle_plate`, `vehicle_capacity_kg`), `Customer`, `AdjustmentRequest`, `DeliveryPodInput`.
- Produces functions in `src/lib/supabase/data-service.ts`: `fetchBranchSnapshot(branchId, role)`, `createOrderRpc`, `exportOrderRpc`, `driverAcceptOrderRpc`, `driverConfirmDeliveryRpc`, `createAdjustmentRequest`, `approveAdjustmentRequestRpc`, `collectCustomerDebtRpc`, `recordOperatingExpenseRpc`, `updateStaffProfile`, `bulkUpsertProducts`, `bulkUpsertCustomers`, `bulkImportTileLotsRpc`, `uploadPodImage`.

- [ ] **Step 1: Cài đặt dependencies phục vụ Import, QR, Print PNG và Vitest**
  Run: `npm.cmd install xlsx pdfjs-dist qrcode html5-qrcode html-to-image` và `npm.cmd install -D vitest @types/qrcode`
- [ ] **Step 2: Cập nhật `src/types/domain.ts`**
  Bổ sung đầy đủ type cho `OrderStatus`, `Customer`, `AdjustmentRequest`, `UserProfile`, `DeliveryPod` và cập nhật `ROLE_PERMISSIONS` (thêm `canViewDebts`, `canManageStaff`, `canImportCatalog`).
- [ ] **Step 3: Tạo `src/lib/supabase/data-service.ts`**
  Triển khai toàn bộ hàm query/RPC/Storage upload lên Supabase với xử lý lỗi tiếng Việt rõ ràng.
- [ ] **Step 4: Chạy kiểm tra TypeScript**
  Run: `npx.cmd tsc --noEmit` (Expected: PASS, 0 errors).
- [ ] **Step 5: Commit**
  Commit: `feat(core): Bo sung types, dependencies va lop truy van Supabase data-service`

---

### Task 3: Tiện ích Đóng dấu Ảnh POD (GPS + Ngày giờ + Tên tài xế) & Bộ đọc Excel / PDF

**Files:**
- Create: `src/lib/pod-watermark.ts`
- Create: `src/lib/file-importer.ts`
- Test: `src/lib/__tests__/file-importer.test.ts`

**Interfaces:**
- Produces in `src/lib/pod-watermark.ts`: `getCurrentPositionSafe(): Promise<GpsReading | null>`, `watermarkPodImage(file: File, meta: { orderCode: string; driverName: string; address: string; gps: GpsReading | null; capturedAt: Date }): Promise<Blob>`.
- Produces in `src/lib/file-importer.ts`: `parseSpreadsheetRows(buffer: ArrayBuffer): Promise<RawRow[]>`, `parsePdfTableRows(buffer: ArrayBuffer): Promise<RawRow[]>`, `mapProductImportRows(rows: RawRow[], existingSkus: Set<string>, allowCostPrice: boolean): ImportPreviewResult<ProductImportRow>`, `mapCustomerImportRows(rows: RawRow[], existingPhones: Set<string>): ImportPreviewResult<CustomerImportRow>`.

- [ ] **Step 1: Viết unit test kiểm tra logic map cột, chuẩn hóa SĐT và validate dòng lỗi trong `src/lib/__tests__/file-importer.test.ts`**
- [ ] **Step 2: Chạy Vitest để xác nhận test fail trước khi code**
  Run: `npx.cmd vitest run src/lib/__tests__/file-importer.test.ts` (Expected: FAIL).
- [ ] **Step 3: Implement `src/lib/file-importer.ts` (Excel `xlsx` + PDF `pdfjs-dist` + validation tiếng Việt) và `src/lib/pod-watermark.ts` (Canvas watermark + Geolocation)**
- [ ] **Step 4: Chạy Vitest để xác nhận test pass**
  Run: `npx.cmd vitest run src/lib/__tests__/file-importer.test.ts` (Expected: PASS).
- [ ] **Step 5: Commit**
  Commit: `feat(utils): Them bo doc Excel/PDF va dong dau anh POD co GPS`

---

### Task 4: Danh mục Nhân sự (`StaffWorkspace`) & Kết nối Đăng nhập Thật

**Files:**
- Create: `src/components/StaffWorkspace.tsx`
- Modify: `src/app/login/page.tsx`

**Interfaces:**
- Produces `<StaffWorkspace staffList={UserProfile[]} onUpdateStaff={(id, patch) => Promise<void>} />` hỗ trợ duyệt người dùng `pending`, chọn vai trò, đặt `monthly_sales_target`, cấu hình `vehicle_plate` & `vehicle_capacity_kg` cho tài xế, và khóa/mở tài khoản.

- [ ] **Step 1: Tạo `src/components/StaffWorkspace.tsx`**
  Hiển thị 2 khối: *Tài khoản chờ duyệt (`pending`)* ở trên cùng và *Danh sách nhân sự chi nhánh* (Card View trên mobile, Table View trên desktop) với form chỉnh sửa inline hoặc modal `44px` touch target.
- [ ] **Step 2: Kiểm tra lại `src/app/login/page.tsx` đảm bảo hiển thị tốt trên mobile 375px**
- [ ] **Step 3: Chạy TypeScript check**
  Run: `npx.cmd tsc --noEmit` (Expected: PASS).
- [ ] **Step 4: Commit**
  Commit: `feat(staff): Them danh muc Nhan su duyet tai khoan, KPI va tai trong xe`

---

### Task 5: Nâng cấp Thủ kho Chỉ định Tài xế, Cảnh báo Tải trọng & Tài xế Nhận đơn + POD GPS + Thu COD

**Files:**
- Modify: `src/components/WarehouseWorkspace.tsx`
- Modify: `src/components/DriverPodWorkspace.tsx`

**Interfaces:**
- Consumes: `getCurrentPositionSafe`, `watermarkPodImage` from `src/lib/pod-watermark.ts`.
- Updates `WarehouseWorkspace` props: thêm `drivers: UserProfile[]`, `activeDriverLoads: Record<string, number>`, `onConfirmExport(orderId, driverId)`, `onOpenImportModal()`, `onOpenQrScanner()`, `onOpenQrLabel(product, lot)`.
- Updates `DriverPodWorkspace` props: thêm `currentUser: UserProfile`, `onAcceptOrder(orderId)`, `onConfirmDelivery(orderId, podPayload)`.

- [ ] **Step 1: Nâng cấp `src/components/WarehouseWorkspace.tsx`**
  Thêm dropdown chọn Tài xế khi xuất kho + thanh hiển thị tải trọng xe (`kg đang gán + kg đơn này / vehicle_capacity_kg`) + cảnh báo vượt tải + nút mở Import Excel/PDF, In tem QR lô gạch, Quét QR.
- [ ] **Step 2: Nâng cấp `src/components/DriverPodWorkspace.tsx`**
  Chia 3 tab: *Chờ nhận (`dispatched`)* → nút **Nhận đơn đi giao**; *Đang giao (`in_transit`)* → chụp camera (`capture="environment"`), tự lấy GPS, đóng dấu watermark Canvas xem trước ảnh kèm tọa độ/giờ/tên tài xế, ô thu tiền COD còn lại (`Tiền mặt / Chuyển khoản / Mua chịu`), báo vỡ; *Đã giao (`delivered`)*. Thiết kế tối ưu 1 tay cho mobile.
- [ ] **Step 3: Chạy TypeScript check**
  Run: `npx.cmd tsc --noEmit` (Expected: PASS).
- [ ] **Step 4: Commit**
  Commit: `feat(logistics): Hoan thien luong Thu kho chi dinh tai xe, canh bao tai trong va POD GPS`

---

### Task 6: Danh mục Công nợ NVKD & Trưởng Chi nhánh (`DebtWorkspace`) + Duyệt Bể vỡ/Hoàn 80% + Bán hàng & Giá thợ

**Files:**
- Create: `src/components/DebtWorkspace.tsx`
- Modify: `src/components/SalesOrderWorkspace.tsx`
- Modify: `src/components/ManagerReportWorkspace.tsx`

**Interfaces:**
- Produces `<DebtWorkspace currentUser={UserProfile} orders={Order[]} customers={Customer[]} staffList={UserProfile[]} onCollectDebt={(orderId, customerId, amount, method, note) => Promise<void>} />`.
- Updates `SalesOrderWorkspace`: chọn/tạo `Customer` (tự áp `contractor_price` cho thầu/thiết kế), gửi phiếu yêu cầu Bể vỡ/Hoàn 80% (thay vì tự trừ trực tiếp), nút In/Gửi ảnh phiếu Zalo, nút Quét QR, nút Import Khách hàng Excel/PDF.
- Updates `ManagerReportWorkspace`: thêm khối **Duyệt phiếu Bể vỡ / Hoàn hàng 80%**, form **Nhập Chi phí vận hành**, và liên kết lọc Công nợ mọi NVKD.

- [ ] **Step 1: Tạo `src/components/DebtWorkspace.tsx`**
  NVKD chỉ thấy đơn/khách của mình (`sales_id = currentUser.id`); Trưởng chi nhánh có bộ lọc chọn từng NVKD, thống kê tổng dư nợ, phân nhóm tuổi nợ (≤7 ngày, 8–30 ngày, >30 ngày) và modal **Ghi nhận thu nợ**.
- [ ] **Step 2: Cập nhật `src/components/SalesOrderWorkspace.tsx` & `src/components/ManagerReportWorkspace.tsx`**
- [ ] **Step 3: Chạy TypeScript check**
  Run: `npx.cmd tsc --noEmit` (Expected: PASS).
- [ ] **Step 4: Commit**
  Commit: `feat(sales-debt): Them danh muc Cong no, ap gia tho, phieu duyet va nhap chi phi`

---

### Task 7: Import Modal Excel/PDF + In/Xuất ảnh Phiếu Zalo + Quét & In QR + Tối ưu Mobile Bottom Nav & Kết nối Supabase Live

**Files:**
- Create: `src/components/ImportDataModal.tsx`
- Create: `src/components/OrderPrintSheet.tsx`
- Create: `src/components/QrScannerModal.tsx`
- Create: `src/components/QrLabelModal.tsx`
- Modify: `src/app/page.tsx`
- Modify: `src/app/globals.css`

**Interfaces:**
- Consumes: `file-importer.ts`, `data-service.ts`, tất cả Workspace components.
- Mobile UX: Bottom Navigation Bar (`md:hidden`) với `pb-[env(safe-area-inset-bottom)]` và `pb-20` cho `<main>` trên mobile; nút quét QR nhanh trên mobile header.

- [ ] **Step 1: Tạo `ImportDataModal.tsx`, `OrderPrintSheet.tsx`, `QrScannerModal.tsx`, `QrLabelModal.tsx`**
- [ ] **Step 2: Kết nối toàn bộ `src/app/page.tsx` với `data-service.ts` (load & mutate dữ liệu thật trên Supabase, bỏ hoàn toàn fallback demo array tĩnh)**
- [ ] **Step 3: Thêm Mobile Bottom Navigation Bar và responsive spacing trong `src/app/page.tsx` & `src/app/globals.css`**
- [ ] **Step 4: Chạy toàn bộ test + TypeScript + Static Export build**
  Run: `npx.cmd vitest run` và `npx.cmd tsc --noEmit` và `$env:NEXT_PUBLIC_BASE_PATH="/Kho-Thu-Duc"; npm.cmd run build` (Expected: PASS, 0 errors).
- [ ] **Step 5: Commit & Push lên GitHub**
  Commit: `feat: Ket noi Supabase live, Import Excel/PDF, QR, Phieu in Zalo va toi uu Mobile`
  Push: `git push origin main`

---

## Self-Review Check
* **Spec coverage:** Đầy đủ mọi mục trong `docs/superpowers/specs/2026-12-05-kho-thu-duc-upgrade-design.md` (Cách A Thủ kho→Tài xế, POD đóng dấu GPS/ngày giờ/tên tài xế, Nhân sự, Công nợ NVKD/Trưởng CN, Import Excel/PDF, 4 chức năng thực chiến, Mobile-first, Supabase live).
* **Step scan:** Mỗi bước nêu rõ file tạo/sửa, chữ ký hàm chính, lệnh kiểm tra cụ thể.
* **Type consistency:** Tên bảng, cột, enum (`in_transit`, `product_costs`, `adjustment_requests`), và tên RPC khớp 100% từ Task 1 đến Task 7.
* **Review Focus coverage:** 5 tình huống biên đều có xử lý và kiểm tra ở Task 1, Task 3, Task 5, Task 6.
