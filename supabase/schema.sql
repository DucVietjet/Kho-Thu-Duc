-- ============================================================================
-- HỆ THỐNG VẬN HÀNH CHI NHÁNH BÁN GẠCH ỐP TƯỜNG (ENTERPRISE-READY SCHEMA)
-- Chuẩn bị sẵn sàng đấu nối Hệ thống Tổng (UUID, branch_id, external_ref_id)
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. ENUMS
DO $$ BEGIN
  CREATE TYPE user_role AS ENUM ('branch_manager', 'sales', 'warehouse', 'driver', 'pending');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE order_status AS ENUM ('draft_ai', 'pending_warehouse', 'dispatched', 'delivered', 'cancelled');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE customer_type AS ENUM ('homeowner', 'contractor', 'designer', 'project');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE sync_status_type AS ENUM ('pending', 'synced', 'failed');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 2. CHI NHÁNH (Branches)
CREATE TABLE IF NOT EXISTS branches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  address TEXT,
  phone TEXT,
  monthly_target NUMERIC(15, 2) DEFAULT 0,
  external_ref_id TEXT,
  sync_status sync_status_type DEFAULT 'pending',
  created_at TIMESTAMPTZ DEFAULT now()
);

-- 3. HỒ SƠ NHÂN SỰ & PHÂN QUYỀN (User Profiles linked to Supabase OAuth)
CREATE TABLE IF NOT EXISTS user_profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  branch_id UUID REFERENCES branches(id),
  full_name TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL,
  avatar_url TEXT,
  role user_role NOT NULL DEFAULT 'pending',
  monthly_sales_target NUMERIC(15, 2) DEFAULT 0,
  is_active BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

-- Trigger tự động tạo profile khi nhân viên đăng nhập OAuth lần đầu
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
BEGIN
  INSERT INTO public.user_profiles (id, full_name, email, avatar_url, role)
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.raw_user_meta_data->>'name', split_part(NEW.email, '@', 1)),
    NEW.email,
    NEW.raw_user_meta_data->>'avatar_url',
    'pending'
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- 4. DANH MỤC GẠCH (Master Data dùng chung toàn doanh nghiệp)
CREATE TABLE IF NOT EXISTS products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sku TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  size_label TEXT NOT NULL, -- VD: '30x60', '60x60', '80x80'
  material TEXT DEFAULT 'Porcelain',
  surface TEXT DEFAULT 'Bóng kiếng',
  sqm_per_box NUMERIC(8, 4) NOT NULL DEFAULT 1.44,
  pieces_per_box INTEGER NOT NULL DEFAULT 4,
  weight_kg_per_box NUMERIC(8, 2) NOT NULL DEFAULT 28.5,
  retail_price NUMERIC(15, 2) NOT NULL,
  contractor_price NUMERIC(15, 2) NOT NULL,
  cost_price NUMERIC(15, 2) NOT NULL, -- Bảo mật: chỉ Trưởng chi nhánh được xem
  image_url TEXT,
  external_ref_id TEXT,
  is_active BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT now()
);

-- 5. TỒN KHO THEO LÔ MÀU (Lot / Shade Tracking)
CREATE TABLE IF NOT EXISTS tile_lots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id UUID NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  lot_code TEXT NOT NULL, -- VD: 'LOT-2026-A1'
  shade_tone TEXT,        -- VD: 'Tone S1 / Caliber 02'
  qty_on_hand INTEGER NOT NULL DEFAULT 0 CHECK (qty_on_hand >= 0),
  qty_reserved INTEGER NOT NULL DEFAULT 0 CHECK (qty_reserved >= 0),
  created_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE (branch_id, product_id, lot_code)
);

-- 6. KHÁCH HÀNG / THẦU THỢ (Shared Enterprise CRM Ready)
CREATE TABLE IF NOT EXISTS customers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id UUID NOT NULL REFERENCES branches(id),
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  address TEXT,
  customer_type customer_type NOT NULL DEFAULT 'homeowner',
  debt_balance NUMERIC(15, 2) DEFAULT 0,
  external_ref_id TEXT,
  created_at TIMESTAMPTZ DEFAULT now()
);

-- 7. ĐƠN HÀNG (Orders - hỗ trợ AI Zalo & Chỉnh sửa)
CREATE TABLE IF NOT EXISTS orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id UUID NOT NULL REFERENCES branches(id),
  order_code TEXT UNIQUE NOT NULL,
  customer_id UUID REFERENCES customers(id),
  customer_name TEXT NOT NULL,
  customer_phone TEXT,
  delivery_address TEXT,
  sales_id UUID REFERENCES user_profiles(id),
  driver_id UUID REFERENCES user_profiles(id),
  status order_status NOT NULL DEFAULT 'pending_warehouse',
  source TEXT NOT NULL DEFAULT 'manual', -- 'manual' | 'zalo_ai'
  zalo_raw_message TEXT,
  total_amount NUMERIC(15, 2) NOT NULL DEFAULT 0,
  deposit_amount NUMERIC(15, 2) NOT NULL DEFAULT 0,
  paid_amount NUMERIC(15, 2) NOT NULL DEFAULT 0,
  total_weight_kg NUMERIC(10, 2) NOT NULL DEFAULT 0,
  notes TEXT,
  external_ref_id TEXT,
  sync_status sync_status_type DEFAULT 'pending',
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS order_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES products(id),
  lot_id UUID REFERENCES tile_lots(id),
  qty_boxes INTEGER NOT NULL CHECK (qty_boxes > 0),
  unit_price NUMERIC(15, 2) NOT NULL,
  line_total NUMERIC(15, 2) NOT NULL,
  item_type TEXT NOT NULL DEFAULT 'normal', -- 'normal' | 'addon' | 'breakage_replacement'
  created_at TIMESTAMPTZ DEFAULT now()
);

-- 8. LỊCH SỬ XUẤT / NHẬP KHO
CREATE TABLE IF NOT EXISTS inventory_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id UUID NOT NULL REFERENCES branches(id),
  order_id UUID REFERENCES orders(id),
  product_id UUID NOT NULL REFERENCES products(id),
  lot_id UUID NOT NULL REFERENCES tile_lots(id),
  tx_type TEXT NOT NULL, -- 'export_sale' | 'import_purchase' | 'import_transfer' | 'export_transfer' | 'breakage_out' | 'return_in'
  qty_boxes INTEGER NOT NULL,
  performed_by UUID REFERENCES user_profiles(id),
  note TEXT,
  created_at TIMESTAMPTZ DEFAULT now()
);

-- 9. BÁO CÁO GIAO HÀNG BẰNG HÌNH ẢNH (Driver POD)
CREATE TABLE IF NOT EXISTS delivery_pods (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  driver_id UUID REFERENCES user_profiles(id),
  image_url TEXT NOT NULL,
  has_breakage BOOLEAN DEFAULT false,
  breakage_note TEXT,
  breakage_image_url TEXT,
  delivered_at TIMESTAMPTZ DEFAULT now()
);

-- 10. CHI PHÍ VẬN HÀNH CHI NHÁNH (Bao gồm Chi phí Bể vỡ)
CREATE TABLE IF NOT EXISTS branch_expenses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id UUID NOT NULL REFERENCES branches(id),
  expense_type TEXT NOT NULL, -- 'breakage' | 'delivery_fuel' | 'loading_labor' | 'utilities' | 'commission' | 'other'
  amount NUMERIC(15, 2) NOT NULL CHECK (amount >= 0),
  order_id UUID REFERENCES orders(id),
  description TEXT NOT NULL,
  created_by UUID REFERENCES user_profiles(id),
  expense_date DATE NOT NULL DEFAULT CURRENT_DATE,
  external_ref_id TEXT,
  created_at TIMESTAMPTZ DEFAULT now()
);

-- 11. HOÀN HÀNG 80% & GHI NHẬN LỢI NHUẬN 20%
CREATE TABLE IF NOT EXISTS return_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id UUID NOT NULL REFERENCES branches(id),
  order_id UUID NOT NULL REFERENCES orders(id),
  product_id UUID NOT NULL REFERENCES products(id),
  lot_id UUID NOT NULL REFERENCES tile_lots(id),
  qty_boxes INTEGER NOT NULL CHECK (qty_boxes > 0),
  original_value NUMERIC(15, 2) NOT NULL,
  refund_amount_80 NUMERIC(15, 2) NOT NULL, -- 80% trả lại / trừ công nợ khách
  profit_fee_20 NUMERIC(15, 2) NOT NULL,    -- 20% chênh lệch tính vào lợi nhuận
  processed_by UUID REFERENCES user_profiles(id),
  note TEXT,
  created_at TIMESTAMPTZ DEFAULT now()
);

-- 12. DÒNG TIỀN CHI NHÁNH (Cashflow Ledger)
CREATE TABLE IF NOT EXISTS cashflow_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id UUID NOT NULL REFERENCES branches(id),
  direction TEXT NOT NULL CHECK (direction IN ('in', 'out')),
  category TEXT NOT NULL, -- 'order_deposit' | 'order_payment' | 'debt_collection' | 'return_refund_80' | 'operating_expense'
  payment_method TEXT NOT NULL DEFAULT 'bank_transfer', -- 'cash' | 'bank_transfer' | 'card'
  amount NUMERIC(15, 2) NOT NULL CHECK (amount >= 0),
  order_id UUID REFERENCES orders(id),
  note TEXT,
  tx_date DATE NOT NULL DEFAULT CURRENT_DATE,
  created_by UUID REFERENCES user_profiles(id),
  created_at TIMESTAMPTZ DEFAULT now()
);

-- 13. NHẬT KÝ CHỈNH SỬA (Audit Logs)
CREATE TABLE IF NOT EXISTS audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id UUID REFERENCES branches(id),
  actor_id UUID REFERENCES user_profiles(id),
  action TEXT NOT NULL,
  table_name TEXT NOT NULL,
  record_id UUID,
  old_data JSONB,
  new_data JSONB,
  reason TEXT,
  created_at TIMESTAMPTZ DEFAULT now()
);

-- ============================================================================
-- STORED PROCEDURES (ATOMIC TRANSACTIONS) - CHỐNG LỆCH KHO & TÀI CHÍNH
-- ============================================================================

-- A. Thủ kho xác nhận xuất kho -> Tự động trừ kho & cập nhật trạng thái đơn
CREATE OR REPLACE FUNCTION public.confirm_warehouse_export(p_order_id UUID, p_actor_id UUID)
RETURNS VOID AS $$
DECLARE
  v_order RECORD;
  v_item RECORD;
BEGIN
  SELECT * INTO v_order FROM orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Không tìm thấy đơn hàng'; END IF;
  IF v_order.status <> 'pending_warehouse' THEN
    RAISE EXCEPTION 'Đơn hàng không ở trạng thái Chờ xuất kho';
  END IF;

  FOR v_item IN SELECT * FROM order_items WHERE order_id = p_order_id LOOP
    IF v_item.lot_id IS NULL THEN
      RAISE EXCEPTION 'Sản phẩm chưa được chọn Lô màu (Lot)';
    END IF;

    UPDATE tile_lots
    SET qty_on_hand = qty_on_hand - v_item.qty_boxes
    WHERE id = v_item.lot_id AND qty_on_hand >= v_item.qty_boxes;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Tồn kho lô gạch không đủ để xuất';
    END IF;

    INSERT INTO inventory_transactions (branch_id, order_id, product_id, lot_id, tx_type, qty_boxes, performed_by, note)
    VALUES (v_order.branch_id, p_order_id, v_item.product_id, v_item.lot_id, 'export_sale', -v_item.qty_boxes, p_actor_id, 'Xuất kho theo đơn ' || v_order.order_code);
  END LOOP;

  UPDATE orders SET status = 'dispatched', updated_at = now() WHERE id = p_order_id;

  INSERT INTO audit_logs (branch_id, actor_id, action, table_name, record_id, new_data, reason)
  VALUES (v_order.branch_id, p_actor_id, 'WAREHOUSE_EXPORT', 'orders', p_order_id, jsonb_build_object('status', 'dispatched'), 'Thủ kho xác nhận xuất kho');
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- B. Ghi nhận bể vỡ -> Trừ kho xuất bù & Tự động trừ vào Chi phí vận hành (theo giá vốn)
CREATE OR REPLACE FUNCTION public.record_breakage_and_replace(
  p_branch_id UUID,
  p_order_id UUID,
  p_product_id UUID,
  p_lot_id UUID,
  p_qty_boxes INTEGER,
  p_actor_id UUID,
  p_note TEXT DEFAULT 'Bể vỡ khi giao/bốc xếp'
)
RETURNS VOID AS $$
DECLARE
  v_cost_price NUMERIC(15, 2);
  v_expense_amount NUMERIC(15, 2);
BEGIN
  SELECT cost_price INTO v_cost_price FROM products WHERE id = p_product_id;
  v_expense_amount := COALESCE(v_cost_price, 0) * p_qty_boxes;

  UPDATE tile_lots
  SET qty_on_hand = qty_on_hand - p_qty_boxes
  WHERE id = p_lot_id AND qty_on_hand >= p_qty_boxes;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Không đủ tồn kho lô gạch để xuất bù bể vỡ';
  END IF;

  INSERT INTO inventory_transactions (branch_id, order_id, product_id, lot_id, tx_type, qty_boxes, performed_by, note)
  VALUES (p_branch_id, p_order_id, p_product_id, p_lot_id, 'breakage_out', -p_qty_boxes, p_actor_id, p_note);

  INSERT INTO branch_expenses (branch_id, expense_type, amount, order_id, description, created_by)
  VALUES (p_branch_id, 'breakage', v_expense_amount, p_order_id, 'Chi phí bể vỡ ' || p_qty_boxes || ' thùng: ' || p_note, p_actor_id);

  INSERT INTO audit_logs (branch_id, actor_id, action, table_name, record_id, new_data, reason)
  VALUES (p_branch_id, p_actor_id, 'RECORD_BREAKAGE', 'branch_expenses', p_order_id, jsonb_build_object('qty_boxes', p_qty_boxes, 'expense_amount', v_expense_amount), p_note);
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- C. Xử lý hoàn hàng 80% -> Cộng lại kho + Hoàn 80% cho khách + 20% vào Lợi nhuận
CREATE OR REPLACE FUNCTION public.process_return_80_percent(
  p_branch_id UUID,
  p_order_id UUID,
  p_product_id UUID,
  p_lot_id UUID,
  p_qty_boxes INTEGER,
  p_unit_price NUMERIC,
  p_actor_id UUID,
  p_note TEXT DEFAULT 'Khách hoàn hàng nguyên đai kiện'
)
RETURNS VOID AS $$
DECLARE
  v_original NUMERIC(15, 2);
  v_refund_80 NUMERIC(15, 2);
  v_profit_20 NUMERIC(15, 2);
BEGIN
  v_original := p_qty_boxes * p_unit_price;
  v_refund_80 := ROUND(v_original * 0.80, 0);
  v_profit_20 := v_original - v_refund_80;

  UPDATE tile_lots
  SET qty_on_hand = qty_on_hand + p_qty_boxes
  WHERE id = p_lot_id;

  INSERT INTO inventory_transactions (branch_id, order_id, product_id, lot_id, tx_type, qty_boxes, performed_by, note)
  VALUES (p_branch_id, p_order_id, p_product_id, p_lot_id, 'return_in', p_qty_boxes, p_actor_id, 'Nhập hoàn hàng: ' || p_note);

  INSERT INTO return_records (branch_id, order_id, product_id, lot_id, qty_boxes, original_value, refund_amount_80, profit_fee_20, processed_by, note)
  VALUES (p_branch_id, p_order_id, p_product_id, p_lot_id, p_qty_boxes, v_original, v_refund_80, v_profit_20, p_actor_id, p_note);

  INSERT INTO cashflow_transactions (branch_id, direction, category, payment_method, amount, order_id, note, created_by)
  VALUES (p_branch_id, 'out', 'return_refund_80', 'bank_transfer', v_refund_80, p_order_id, 'Hoàn tiền 80% giá trị hàng trả (giữ lại 20% lợi nhuận)', p_actor_id);

  INSERT INTO audit_logs (branch_id, actor_id, action, table_name, record_id, new_data, reason)
  VALUES (p_branch_id, p_actor_id, 'RETURN_80_PERCENT', 'return_records', p_order_id, jsonb_build_object('qty_boxes', p_qty_boxes, 'refund_80', v_refund_80, 'profit_20', v_profit_20), p_note);
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- ============================================================================
-- ROW LEVEL SECURITY (RLS) - MA TRẬN PHÂN QUYỀN TẠI TẦNG DATABASE
-- ============================================================================

ALTER TABLE branches ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE products ENABLE ROW LEVEL SECURITY;
ALTER TABLE tile_lots ENABLE ROW LEVEL SECURITY;
ALTER TABLE customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE inventory_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE delivery_pods ENABLE ROW LEVEL SECURITY;
ALTER TABLE branch_expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE return_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE cashflow_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;

-- Helper function lấy role của user hiện tại
CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS user_role AS $$
  SELECT role FROM public.user_profiles WHERE id = auth.uid();
$$ LANGUAGE sql STABLE SECURITY DEFINER;

-- Policies cơ bản cho nhân sự đã được kích hoạt (role <> 'pending')
CREATE POLICY "Active users read branches" ON branches FOR SELECT USING (public.current_user_role() <> 'pending');
CREATE POLICY "Users read own profile or manager reads all" ON user_profiles FOR SELECT USING (id = auth.uid() OR public.current_user_role() = 'branch_manager');
CREATE POLICY "Manager updates user roles" ON user_profiles FOR UPDATE USING (public.current_user_role() = 'branch_manager');

CREATE POLICY "Active users read products" ON products FOR SELECT USING (public.current_user_role() <> 'pending');
CREATE POLICY "Manager manages products" ON products FOR ALL USING (public.current_user_role() = 'branch_manager');

CREATE POLICY "Active users read tile_lots" ON tile_lots FOR SELECT USING (public.current_user_role() <> 'pending');
CREATE POLICY "Warehouse & Manager update tile_lots" ON tile_lots FOR ALL USING (public.current_user_role() IN ('branch_manager', 'warehouse'));

CREATE POLICY "Sales & Manager manage orders" ON orders FOR ALL USING (public.current_user_role() IN ('branch_manager', 'sales'));
CREATE POLICY "Warehouse & Driver read orders" ON orders FOR SELECT USING (public.current_user_role() IN ('warehouse', 'driver'));

CREATE POLICY "Sales & Manager manage order_items" ON order_items FOR ALL USING (public.current_user_role() IN ('branch_manager', 'sales'));
CREATE POLICY "Warehouse & Driver read order_items" ON order_items FOR SELECT USING (public.current_user_role() IN ('warehouse', 'driver'));

CREATE POLICY "Driver & Manager manage PODs" ON delivery_pods FOR ALL USING (public.current_user_role() IN ('branch_manager', 'driver'));
CREATE POLICY "Sales & Warehouse read PODs" ON delivery_pods FOR SELECT USING (public.current_user_role() IN ('sales', 'warehouse'));

-- Bảo mật tài chính: CHỈ Trưởng chi nhánh xem được Chi phí vận hành, Dòng tiền & Hoàn hàng
CREATE POLICY "Only Manager accesses branch_expenses" ON branch_expenses FOR ALL USING (public.current_user_role() = 'branch_manager');
CREATE POLICY "Only Manager accesses cashflow" ON cashflow_transactions FOR ALL USING (public.current_user_role() = 'branch_manager');
CREATE POLICY "Manager & Sales read return_records" ON return_records FOR SELECT USING (public.current_user_role() IN ('branch_manager', 'sales'));

-- ============================================================================
-- STORAGE BUCKETS (Ảnh giao hàng POD & Ảnh gạch bể vỡ)
-- ============================================================================
INSERT INTO storage.buckets (id, name, public) VALUES ('pod-images', 'pod-images', true) ON CONFLICT (id) DO NOTHING;
INSERT INTO storage.buckets (id, name, public) VALUES ('breakage-images', 'breakage-images', true) ON CONFLICT (id) DO NOTHING;
