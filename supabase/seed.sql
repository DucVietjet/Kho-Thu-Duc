-- Dữ liệu mẫu khởi tạo Chi nhánh 1 & Danh mục gạch ốp tường
INSERT INTO branches (id, code, name, address, phone, monthly_target)
VALUES (
  '11111111-1111-1111-1111-111111111111',
  'CN-HCM-01',
  'Chi nhánh Quận 7 - TP.HCM',
  '458 Nguyễn Văn Linh, P. Tân Phú, Q.7, TP.HCM',
  '0909 123 456',
  1500000000
) ON CONFLICT (code) DO NOTHING;

INSERT INTO products (id, sku, name, size_label, material, surface, sqm_per_box, pieces_per_box, weight_kg_per_box, retail_price, contractor_price, cost_price)
VALUES
  ('22222222-2222-2222-2222-222222222201', 'G3060-VM01', 'Gạch Ốp Tường Vân Mây Trắng 30x60', '30x60', 'Ceramic', 'Bóng kiếng', 1.44, 8, 25.0, 265000, 240000, 185000),
  ('22222222-2222-2222-2222-222222222202', 'G6060-DA02', 'Gạch Porcelain Vân Đá Xám 60x60', '60x60', 'Porcelain', 'Mờ Matt', 1.44, 4, 31.5, 340000, 310000, 235000),
  ('22222222-2222-2222-2222-222222222203', 'G4080-GO03', 'Gạch Ốp Tường Giả Gỗ Ấm 40x80', '40x80', 'Granite', 'Nhám nhẹ', 1.28, 4, 29.0, 385000, 355000, 270000),
  ('22222222-2222-2222-2222-222222222204', 'G8080-CA04', 'Gạch Lát & Ốp Marble Kem 80x80', '80x80', 'Porcelain', 'Bóng Nano', 1.92, 3, 44.0, 520000, 480000, 365000)
ON CONFLICT (sku) DO NOTHING;

INSERT INTO tile_lots (branch_id, product_id, lot_code, shade_tone, qty_on_hand, qty_reserved)
VALUES
  ('11111111-1111-1111-1111-111111111111', '22222222-2222-2222-2222-222222222201', 'LOT-26A1', 'Tone S1 / Cal 02', 120, 0),
  ('11111111-1111-1111-1111-111111111111', '22222222-2222-2222-2222-222222222201', 'LOT-26B4', 'Tone S2 / Cal 01', 18, 0),
  ('11111111-1111-1111-1111-111111111111', '22222222-2222-2222-2222-222222222202', 'LOT-26C2', 'Tone M1 / Cal 03', 85, 0),
  ('11111111-1111-1111-1111-111111111111', '22222222-2222-2222-2222-222222222203', 'LOT-26D1', 'Tone G1 / Cal 01', 64, 0),
  ('11111111-1111-1111-1111-111111111111', '22222222-2222-2222-2222-222222222204', 'LOT-26E5', 'Tone K2 / Cal 02', 42, 0)
ON CONFLICT (branch_id, product_id, lot_code) DO NOTHING;
