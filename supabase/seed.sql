-- ============================================================================
-- DỮ LIỆU MẪU KHỞI TẠO KHO THỦ ĐỨC (CN-HCM-TD)
-- Bao gồm: Chi nhánh, Sản phẩm, Giá vốn (product_costs), Lô gạch & Khách hàng
-- Thiết kế idempotent: an toàn khi chạy lại nhiều lần hoặc nâng cấp từ CN-HCM-01
-- ============================================================================

INSERT INTO branches (id, code, name, address, phone, monthly_target)
VALUES (
  '11111111-1111-1111-1111-111111111111',
  'CN-HCM-TD',
  'Kho Thủ Đức',
  '128 Xa Lộ Hà Nội, P. Hiệp Phú, TP. Thủ Đức, TP.HCM',
  '0909 123 456',
  1500000000
)
ON CONFLICT (id) DO UPDATE SET
  code = EXCLUDED.code,
  name = EXCLUDED.name,
  address = EXCLUDED.address;

INSERT INTO products (id, sku, name, size_label, material, surface, sqm_per_box, pieces_per_box, weight_kg_per_box, retail_price, contractor_price)
VALUES
  ('22222222-2222-2222-2222-222222222201', 'G3060-VM01', 'Gạch Ốp Tường Vân Mây Trắng 30x60', '30x60', 'Ceramic', 'Bóng kiếng', 1.44, 8, 25.0, 265000, 240000),
  ('22222222-2222-2222-2222-222222222202', 'G6060-DA02', 'Gạch Porcelain Vân Đá Xám 60x60', '60x60', 'Porcelain', 'Mờ Matt', 1.44, 4, 31.5, 340000, 310000),
  ('22222222-2222-2222-2222-222222222203', 'G4080-GO03', 'Gạch Ốp Tường Giả Gỗ Ấm 40x80', '40x80', 'Granite', 'Nhám nhẹ', 1.28, 4, 29.0, 385000, 355000),
  ('22222222-2222-2222-2222-222222222204', 'G8080-CA04', 'Gạch Lát & Ốp Marble Kem 80x80', '80x80', 'Porcelain', 'Bóng Nano', 1.92, 3, 44.0, 520000, 480000)
ON CONFLICT DO NOTHING;

INSERT INTO product_costs (product_id, cost_price)
VALUES
  ('22222222-2222-2222-2222-222222222201', 185000),
  ('22222222-2222-2222-2222-222222222202', 235000),
  ('22222222-2222-2222-2222-222222222203', 270000),
  ('22222222-2222-2222-2222-222222222204', 365000)
ON CONFLICT (product_id) DO UPDATE SET
  cost_price = EXCLUDED.cost_price,
  updated_at = now();

INSERT INTO tile_lots (branch_id, product_id, lot_code, shade_tone, qty_on_hand, qty_reserved)
VALUES
  ('11111111-1111-1111-1111-111111111111', '22222222-2222-2222-2222-222222222201', 'LOT-26A1', 'Tone S1 / Cal 02', 120, 0),
  ('11111111-1111-1111-1111-111111111111', '22222222-2222-2222-2222-222222222201', 'LOT-26B4', 'Tone S2 / Cal 01', 18, 0),
  ('11111111-1111-1111-1111-111111111111', '22222222-2222-2222-2222-222222222202', 'LOT-26C2', 'Tone M1 / Cal 03', 85, 0),
  ('11111111-1111-1111-1111-111111111111', '22222222-2222-2222-2222-222222222203', 'LOT-26D1', 'Tone G1 / Cal 01', 64, 0),
  ('11111111-1111-1111-1111-111111111111', '22222222-2222-2222-2222-222222222204', 'LOT-26E5', 'Tone K2 / Cal 02', 42, 0)
ON CONFLICT (branch_id, product_id, lot_code) DO NOTHING;

INSERT INTO customers (id, branch_id, name, phone, address, customer_type, debt_balance)
VALUES
  ('33333333-3333-3333-3333-333333333301', '11111111-1111-1111-1111-111111111111', 'Anh Minh (Thầu xây dựng)', '0909888777', '88 Đường Số 12, P. Trường Thọ, TP. Thủ Đức', 'contractor', 0),
  ('33333333-3333-3333-3333-333333333302', '11111111-1111-1111-1111-111111111111', 'Chị Hương (Chủ nhà)', '0918222333', '12 Đỗ Xuân Hợp, P. Phước Long B, TP. Thủ Đức', 'homeowner', 0),
  ('33333333-3333-3333-3333-333333333303', '11111111-1111-1111-1111-111111111111', 'KTS Hoàng Tuấn (Thiết kế)', '0938555666', '45 Thảo Điền, P. Thảo Điền, TP. Thủ Đức', 'designer', 0),
  ('33333333-3333-3333-3333-333333333304', '11111111-1111-1111-1111-111111111111', 'Công ty Xây dựng An Phát (Dự án)', '0903777999', '210 Phạm Văn Đồng, P. Hiệp Bình Chánh, TP. Thủ Đức', 'project', 0)
ON CONFLICT DO NOTHING;
