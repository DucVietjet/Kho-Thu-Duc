-- ============================================================================
-- HỆ THỐNG VẬN HÀNH CHI NHÁNH BÁN GẠCH ỐP TƯỜNG (ENTERPRISE-READY SCHEMA)
-- Chuẩn bị sẵn sàng đấu nối Hệ thống Tổng (UUID, branch_id, external_ref_id)
-- Thiết kế idempotent: có thể chạy lại an toàn trong Supabase SQL Editor
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ============================================================================
-- 1. ENUMS
-- ============================================================================
DO $$ BEGIN
  CREATE TYPE user_role AS ENUM ('branch_manager', 'accountant', 'sales', 'warehouse', 'driver', 'pending');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Đảm bảo enum user_role trên DB cũ được bổ sung 'accountant' (chạy top-level, ngoài DO $$)
ALTER TYPE user_role ADD VALUE IF NOT EXISTS 'accountant';

DO $$ BEGIN
  CREATE TYPE order_status AS ENUM ('draft_ai', 'pending_warehouse', 'dispatched', 'in_transit', 'delivered', 'cancelled');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Đảm bảo enum order_status trên DB cũ được bổ sung 'in_transit' (phải chạy top-level, ngoài DO $$)
ALTER TYPE order_status ADD VALUE IF NOT EXISTS 'in_transit' AFTER 'dispatched';

DO $$ BEGIN
  CREATE TYPE customer_type AS ENUM ('homeowner', 'contractor', 'designer', 'project');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE sync_status_type AS ENUM ('pending', 'synced', 'failed');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ============================================================================
-- 2. CHI NHÁNH (Branches)
-- ============================================================================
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

-- ============================================================================
-- 3. HỒ SƠ NHÂN SỰ & PHÂN QUYỀN (User Profiles linked to Supabase OAuth)
-- ============================================================================
CREATE TABLE IF NOT EXISTS user_profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  branch_id UUID REFERENCES branches(id),
  full_name TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL,
  avatar_url TEXT,
  phone TEXT,
  role user_role NOT NULL DEFAULT 'pending',
  monthly_sales_target NUMERIC(15, 2) DEFAULT 0,
  vehicle_plate TEXT,
  vehicle_capacity_kg NUMERIC(10, 2) DEFAULT 1500,
  is_active BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

ALTER TABLE public.user_profiles ADD COLUMN IF NOT EXISTS phone TEXT;
ALTER TABLE public.user_profiles ADD COLUMN IF NOT EXISTS vehicle_plate TEXT;
ALTER TABLE public.user_profiles ADD COLUMN IF NOT EXISTS vehicle_capacity_kg NUMERIC(10, 2) DEFAULT 1500;

-- Danh sách nhân sự được Trưởng chi nhánh thêm / cấp quyền trước khi đăng nhập Google lần đầu
CREATE TABLE IF NOT EXISTS staff_invitations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id UUID NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  full_name TEXT NOT NULL,
  phone TEXT,
  role user_role NOT NULL DEFAULT 'sales',
  monthly_sales_target NUMERIC(15, 2) DEFAULT 0,
  vehicle_plate TEXT,
  vehicle_capacity_kg NUMERIC(10, 2) DEFAULT 1500,
  invited_by UUID REFERENCES user_profiles(id),
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now(),
  CONSTRAINT staff_invitations_role_check CHECK (role <> 'pending')
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_staff_invitations_lower_email
  ON public.staff_invitations (LOWER(TRIM(email)));
CREATE INDEX IF NOT EXISTS idx_staff_invitations_branch
  ON public.staff_invitations(branch_id, created_at DESC);

-- Trigger tự động tạo profile khi nhân viên đăng nhập OAuth lần đầu (tự khớp nếu đã được Trưởng CN cấp quyền trước)
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
DECLARE
  v_email TEXT;
  v_invite RECORD;
BEGIN
  v_email := LOWER(TRIM(COALESCE(NEW.email, NEW.raw_user_meta_data->>'email', '')));
  IF v_email = '' THEN
    RETURN NEW;
  END IF;

  SELECT * INTO v_invite
  FROM public.staff_invitations
  WHERE LOWER(TRIM(email)) = v_email
  LIMIT 1
  FOR UPDATE;

  IF FOUND THEN
    BEGIN
      INSERT INTO public.user_profiles (
        id,
        branch_id,
        full_name,
        email,
        avatar_url,
        phone,
        role,
        monthly_sales_target,
        vehicle_plate,
        vehicle_capacity_kg,
        is_active
      )
      VALUES (
        NEW.id,
        v_invite.branch_id,
        COALESCE(
          NULLIF(TRIM(v_invite.full_name), ''),
          NEW.raw_user_meta_data->>'full_name',
          NEW.raw_user_meta_data->>'name',
          split_part(v_email, '@', 1)
        ),
        v_email,
        NEW.raw_user_meta_data->>'avatar_url',
        v_invite.phone,
        v_invite.role,
        COALESCE(v_invite.monthly_sales_target, 0),
        v_invite.vehicle_plate,
        COALESCE(v_invite.vehicle_capacity_kg, 1500),
        true
      )
      ON CONFLICT (id) DO UPDATE SET
        branch_id = COALESCE(public.user_profiles.branch_id, EXCLUDED.branch_id),
        full_name = COALESCE(NULLIF(TRIM(EXCLUDED.full_name), ''), public.user_profiles.full_name),
        phone = COALESCE(EXCLUDED.phone, public.user_profiles.phone),
        role = CASE
          WHEN public.user_profiles.role = 'pending' THEN EXCLUDED.role
          ELSE public.user_profiles.role
        END,
        monthly_sales_target = CASE
          WHEN public.user_profiles.role = 'pending' THEN EXCLUDED.monthly_sales_target
          ELSE public.user_profiles.monthly_sales_target
        END,
        vehicle_plate = CASE
          WHEN public.user_profiles.role = 'pending' THEN EXCLUDED.vehicle_plate
          ELSE public.user_profiles.vehicle_plate
        END,
        vehicle_capacity_kg = CASE
          WHEN public.user_profiles.role = 'pending' THEN EXCLUDED.vehicle_capacity_kg
          ELSE public.user_profiles.vehicle_capacity_kg
        END,
        is_active = true,
        updated_at = now();

      DELETE FROM public.staff_invitations WHERE id = v_invite.id;
    EXCEPTION WHEN OTHERS THEN
      -- Không chặn tạo user OAuth; claim_my_staff_invitation() sẽ xử lý tiếp khi vào app
      RAISE WARNING 'handle_new_user invite sync warning for %: %', v_email, SQLERRM;
    END;
    RETURN NEW;
  END IF;

  BEGIN
    INSERT INTO public.user_profiles (id, full_name, email, avatar_url, role)
    VALUES (
      NEW.id,
      COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.raw_user_meta_data->>'name', split_part(v_email, '@', 1)),
      v_email,
      NEW.raw_user_meta_data->>'avatar_url',
      'pending'
    )
    ON CONFLICT (id) DO NOTHING;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'handle_new_user fallback warning for %: %', v_email, SQLERRM;
  END;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- ============================================================================
-- 4. DANH MỤC GẠCH & BẢNG GIÁ VỐN BẢO MẬT (Master Data & Product Costs)
-- ============================================================================
CREATE TABLE IF NOT EXISTS products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sku TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  product_category TEXT NOT NULL DEFAULT 'architectural_tile' CHECK (product_category IN ('architectural_tile', 'sanitary_ware')),
  product_group TEXT NOT NULL DEFAULT 'I',
  unit_label TEXT NOT NULL DEFAULT 'Thùng',
  size_label TEXT NOT NULL, -- VD: '30x60', '60x60', '80x80'
  material TEXT DEFAULT 'Porcelain',
  surface TEXT DEFAULT 'Bóng kiếng',
  sqm_per_box NUMERIC(8, 4) NOT NULL DEFAULT 1.44,
  pieces_per_box INTEGER NOT NULL DEFAULT 4,
  weight_kg_per_box NUMERIC(8, 2) NOT NULL DEFAULT 28.5,
  retail_price NUMERIC(15, 2) NOT NULL,
  contractor_price NUMERIC(15, 2) NOT NULL,
  image_url TEXT,
  external_ref_id TEXT,
  is_active BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT now()
);

ALTER TABLE public.products ADD COLUMN IF NOT EXISTS product_category TEXT NOT NULL DEFAULT 'architectural_tile';
ALTER TABLE public.products ADD COLUMN IF NOT EXISTS product_group TEXT NOT NULL DEFAULT 'I';
ALTER TABLE public.products ADD COLUMN IF NOT EXISTS unit_label TEXT NOT NULL DEFAULT 'Thùng';

CREATE TABLE IF NOT EXISTS product_costs (
  product_id UUID PRIMARY KEY REFERENCES products(id) ON DELETE CASCADE,
  cost_price NUMERIC(15, 2) NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ DEFAULT now()
);

-- Di chuyển dữ liệu products.cost_price (nếu có từ schema cũ) sang product_costs rồi xóa cột ở products
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'products'
      AND column_name = 'cost_price'
  ) THEN
    EXECUTE '
      INSERT INTO public.product_costs (product_id, cost_price, updated_at)
      SELECT id, COALESCE(cost_price, 0), now()
      FROM public.products
      ON CONFLICT (product_id) DO UPDATE
        SET cost_price = EXCLUDED.cost_price,
            updated_at = now()
    ';
    EXECUTE 'ALTER TABLE public.products DROP COLUMN IF EXISTS cost_price';
  END IF;
END $$;

-- ============================================================================
-- 5. TỒN KHO THEO LÔ MÀU (Lot / Shade Tracking)
-- ============================================================================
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

-- ============================================================================
-- 6. KHÁCH HÀNG / THẦU THỢ (Shared Enterprise CRM Ready)
-- ============================================================================
CREATE TABLE IF NOT EXISTS customers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id UUID NOT NULL REFERENCES branches(id),
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  address TEXT,
  tax_code TEXT,
  contact_name TEXT,
  customer_type customer_type NOT NULL DEFAULT 'contractor',
  assigned_sales_id UUID REFERENCES user_profiles(id),
  debt_balance NUMERIC(15, 2) NOT NULL DEFAULT 0,
  external_ref_id TEXT,
  is_active BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE (branch_id, phone)
);

ALTER TABLE public.customers ADD COLUMN IF NOT EXISTS assigned_sales_id UUID REFERENCES user_profiles(id);
ALTER TABLE public.customers ADD COLUMN IF NOT EXISTS tax_code TEXT;
ALTER TABLE public.customers ADD COLUMN IF NOT EXISTS contact_name TEXT;
ALTER TABLE public.customers ADD COLUMN IF NOT EXISTS is_active BOOLEAN DEFAULT true;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint c
    JOIN pg_class t ON c.conrelid = t.oid
    JOIN pg_namespace n ON t.relnamespace = n.oid
    WHERE n.nspname = 'public'
      AND t.relname = 'customers'
      AND c.contype = 'u'
      AND pg_get_constraintdef(c.oid) LIKE '%(branch_id, phone)%'
  ) THEN
    ALTER TABLE public.customers ADD CONSTRAINT customers_branch_id_phone_key UNIQUE (branch_id, phone);
  END IF;
END $$;

-- ============================================================================
-- 7. ĐƠN HÀNG (Orders - hỗ trợ AI Zalo, Phân công tài xế & Thu hộ COD)
-- ============================================================================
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
  invoice_type TEXT NOT NULL DEFAULT 'store' CHECK (invoice_type IN ('store', 'consumer')),
  zalo_raw_message TEXT,
  total_amount NUMERIC(15, 2) NOT NULL DEFAULT 0,
  deposit_amount NUMERIC(15, 2) NOT NULL DEFAULT 0,
  paid_amount NUMERIC(15, 2) NOT NULL DEFAULT 0,
  total_weight_kg NUMERIC(10, 2) NOT NULL DEFAULT 0,
  notes TEXT,
  external_ref_id TEXT,
  sync_status sync_status_type DEFAULT 'pending',
  assigned_at TIMESTAMPTZ,
  picked_up_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS assigned_at TIMESTAMPTZ;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS picked_up_at TIMESTAMPTZ;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS invoice_type TEXT NOT NULL DEFAULT 'store';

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

-- ============================================================================
-- 8. LỊCH SỬ XUẤT / NHẬP KHO
-- ============================================================================
CREATE TABLE IF NOT EXISTS inventory_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id UUID NOT NULL REFERENCES branches(id),
  order_id UUID REFERENCES orders(id),
  product_id UUID NOT NULL REFERENCES products(id),
  lot_id UUID NOT NULL REFERENCES tile_lots(id),
  tx_type TEXT NOT NULL, -- 'export_sale' | 'import_purchase' | 'import_transfer' | 'export_transfer' | 'breakage_out' | 'return_in' | 'stocktake_adjust'
  qty_boxes INTEGER NOT NULL,
  performed_by UUID REFERENCES user_profiles(id),
  note TEXT,
  created_at TIMESTAMPTZ DEFAULT now()
);

-- ============================================================================
-- 9. BÁO CÁO GIAO HÀNG BẰNG HÌNH ẢNH (Driver POD + GPS + COD)
-- ============================================================================
CREATE TABLE IF NOT EXISTS delivery_pods (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  driver_id UUID REFERENCES user_profiles(id),
  driver_name_snapshot TEXT NOT NULL DEFAULT '',
  image_url TEXT NOT NULL,
  gps_lat NUMERIC(10, 7),
  gps_lng NUMERIC(10, 7),
  gps_accuracy_m INTEGER,
  location_text TEXT,
  cod_collected_amount NUMERIC(15, 2) NOT NULL DEFAULT 0,
  cod_payment_method TEXT NOT NULL DEFAULT 'none' CHECK (cod_payment_method IN ('none', 'cash', 'bank_transfer', 'card')),
  has_breakage BOOLEAN DEFAULT false,
  breakage_note TEXT,
  breakage_image_url TEXT,
  captured_at TIMESTAMPTZ DEFAULT now(),
  delivered_at TIMESTAMPTZ DEFAULT now()
);

ALTER TABLE public.delivery_pods ADD COLUMN IF NOT EXISTS driver_name_snapshot TEXT NOT NULL DEFAULT '';
ALTER TABLE public.delivery_pods ADD COLUMN IF NOT EXISTS gps_lat NUMERIC(10, 7);
ALTER TABLE public.delivery_pods ADD COLUMN IF NOT EXISTS gps_lng NUMERIC(10, 7);
ALTER TABLE public.delivery_pods ADD COLUMN IF NOT EXISTS gps_accuracy_m INTEGER;
ALTER TABLE public.delivery_pods ADD COLUMN IF NOT EXISTS location_text TEXT;
ALTER TABLE public.delivery_pods ADD COLUMN IF NOT EXISTS cod_collected_amount NUMERIC(15, 2) NOT NULL DEFAULT 0;
ALTER TABLE public.delivery_pods ADD COLUMN IF NOT EXISTS cod_payment_method TEXT NOT NULL DEFAULT 'none';
ALTER TABLE public.delivery_pods ADD COLUMN IF NOT EXISTS captured_at TIMESTAMPTZ DEFAULT now();

-- ============================================================================
-- 10. CHI PHÍ VẬN HÀNH CHI NHÁNH (Bao gồm Chi phí Bể vỡ)
-- ============================================================================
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

-- ============================================================================
-- 11. HOÀN HÀNG 80% & GHI NHẬN LỢI NHUẬN 20%
-- ============================================================================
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

-- ============================================================================
-- 12. PHIẾU YÊU CẦU ĐIỀU CHỈNH (Bể vỡ / Hoàn hàng 80% chờ Trưởng CN duyệt)
-- ============================================================================
CREATE TABLE IF NOT EXISTS adjustment_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id UUID NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES products(id),
  lot_id UUID NOT NULL REFERENCES tile_lots(id),
  request_type TEXT NOT NULL CHECK (request_type IN ('breakage_replace', 'return_80')),
  qty_boxes INTEGER NOT NULL CHECK (qty_boxes > 0),
  unit_price NUMERIC(15, 2) NOT NULL DEFAULT 0 CHECK (unit_price >= 0),
  note TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  requested_by UUID REFERENCES user_profiles(id),
  reviewed_by UUID REFERENCES user_profiles(id),
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT now()
);

-- ============================================================================
-- 12B. CHỈ TIÊU DOANH SỐ THEO TỪNG THÁNG (Trưởng CN thiết lập cho Chi nhánh & NVKD)
-- ============================================================================
CREATE TABLE IF NOT EXISTS monthly_sales_targets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id UUID NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
  target_month TEXT NOT NULL CHECK (target_month ~ '^\d{4}-\d{2}$'), -- 'YYYY-MM'
  sales_id UUID REFERENCES user_profiles(id) ON DELETE CASCADE,      -- NULL = Chỉ tiêu chi nhánh
  target_amount NUMERIC(15, 2) NOT NULL DEFAULT 0 CHECK (target_amount >= 0),
  updated_by UUID REFERENCES user_profiles(id),
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_monthly_sales_targets_unique
  ON public.monthly_sales_targets (branch_id, target_month, COALESCE(sales_id, '00000000-0000-0000-0000-000000000000'::uuid));

-- ============================================================================
-- 12C. QUẢN LÝ THUẾ CHI NHÁNH (Kế toán & Trưởng CN)
-- ============================================================================
CREATE TABLE IF NOT EXISTS tax_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id UUID NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
  period_key TEXT NOT NULL, -- VD: '2026-12' hoặc '2026-Q4'
  tax_type TEXT NOT NULL DEFAULT 'vat_out' CHECK (tax_type IN ('vat_out', 'vat_in', 'cit', 'license', 'other')),
  tax_rate NUMERIC(5, 2) NOT NULL DEFAULT 8 CHECK (tax_rate >= 0),
  taxable_amount NUMERIC(15, 2) NOT NULL DEFAULT 0 CHECK (taxable_amount >= 0),
  tax_amount NUMERIC(15, 2) NOT NULL DEFAULT 0 CHECK (tax_amount >= 0),
  status TEXT NOT NULL DEFAULT 'declared' CHECK (status IN ('draft', 'declared', 'paid')),
  reference_code TEXT,
  note TEXT,
  due_date DATE,
  paid_at DATE,
  created_by UUID REFERENCES user_profiles(id),
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_tax_records_branch_period ON public.tax_records(branch_id, period_key DESC);

-- ============================================================================
-- 12D. ĐỀ NGHỊ CHI TỪ NHÂN SỰ (Nhân sự tạo -> Kế toán / Trưởng CN duyệt chi)
-- ============================================================================
CREATE TABLE IF NOT EXISTS expense_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id UUID NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
  expense_type TEXT NOT NULL CHECK (expense_type IN ('breakage', 'delivery_fuel', 'loading_labor', 'utilities', 'commission', 'other')),
  amount NUMERIC(15, 2) NOT NULL CHECK (amount > 0),
  payment_method TEXT NOT NULL DEFAULT 'cash' CHECK (payment_method IN ('cash', 'bank_transfer')),
  expense_date DATE NOT NULL DEFAULT CURRENT_DATE,
  description TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  requested_by UUID REFERENCES user_profiles(id),
  reviewed_by UUID REFERENCES user_profiles(id),
  review_note TEXT,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_expense_requests_branch_status ON public.expense_requests(branch_id, status, created_at DESC);

-- ============================================================================
-- 13. DÒNG TIỀN CHI NHÁNH (Cashflow Ledger)
-- ============================================================================
CREATE TABLE IF NOT EXISTS cashflow_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id UUID NOT NULL REFERENCES branches(id),
  direction TEXT NOT NULL CHECK (direction IN ('in', 'out')),
  category TEXT NOT NULL, -- 'order_deposit' | 'order_payment' | 'debt_collection' | 'return_refund_80' | 'operating_expense'
  payment_method TEXT NOT NULL DEFAULT 'bank_transfer', -- 'cash' | 'bank_transfer' | 'card'
  amount NUMERIC(15, 2) NOT NULL CHECK (amount >= 0),
  order_id UUID REFERENCES orders(id),
  customer_id UUID REFERENCES customers(id),
  collected_by UUID REFERENCES user_profiles(id),
  note TEXT,
  tx_date DATE NOT NULL DEFAULT CURRENT_DATE,
  created_by UUID REFERENCES user_profiles(id),
  created_at TIMESTAMPTZ DEFAULT now()
);

ALTER TABLE public.cashflow_transactions ADD COLUMN IF NOT EXISTS customer_id UUID REFERENCES customers(id);
ALTER TABLE public.cashflow_transactions ADD COLUMN IF NOT EXISTS collected_by UUID REFERENCES user_profiles(id);

-- ============================================================================
-- 14. NHẬT KÝ CHỈNH SỬA (Audit Logs)
-- ============================================================================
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
-- 15. CHỈ MỤC TỐI ƯU TRUY VẤN CHI NHÁNH
-- ============================================================================
CREATE INDEX IF NOT EXISTS idx_user_profiles_branch_role ON public.user_profiles(branch_id, role, is_active);
CREATE INDEX IF NOT EXISTS idx_tile_lots_branch_product ON public.tile_lots(branch_id, product_id);
CREATE INDEX IF NOT EXISTS idx_customers_branch_sales ON public.customers(branch_id, assigned_sales_id);
CREATE INDEX IF NOT EXISTS idx_orders_branch_status ON public.orders(branch_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_driver_status ON public.orders(driver_id, status);
CREATE INDEX IF NOT EXISTS idx_orders_sales_id ON public.orders(sales_id);
CREATE INDEX IF NOT EXISTS idx_order_items_order_id ON public.order_items(order_id);
CREATE INDEX IF NOT EXISTS idx_inventory_tx_branch_created ON public.inventory_transactions(branch_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_delivery_pods_order_id ON public.delivery_pods(order_id);
CREATE INDEX IF NOT EXISTS idx_adjustment_requests_branch_status ON public.adjustment_requests(branch_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_branch_expenses_branch_date ON public.branch_expenses(branch_id, expense_date DESC);
CREATE INDEX IF NOT EXISTS idx_cashflow_branch_date ON public.cashflow_transactions(branch_id, tx_date DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_branch_created ON public.audit_logs(branch_id, created_at DESC);

-- ============================================================================
-- 16. HELPER FUNCTIONS CHO RLS
-- ============================================================================
CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS user_role AS $$
  SELECT CASE WHEN is_active THEN role ELSE 'pending'::user_role END
  FROM public.user_profiles
  WHERE id = auth.uid();
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public;

CREATE OR REPLACE FUNCTION public.current_user_branch_id()
RETURNS UUID AS $$
  SELECT branch_id
  FROM public.user_profiles
  WHERE id = auth.uid() AND is_active = true;
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public;

-- Trigger bảo vệ customers.debt_balance khỏi chỉnh sửa trực tiếp qua RLS
CREATE OR REPLACE FUNCTION public.guard_customer_debt_balance()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.debt_balance IS DISTINCT FROM OLD.debt_balance THEN
    IF current_setting('app.allow_debt_mutation', true) IS DISTINCT FROM '1'
       AND public.current_user_role() IS DISTINCT FROM 'branch_manager' THEN
      RAISE EXCEPTION 'Không được sửa trực tiếp công nợ khách hàng; vui lòng thao tác qua RPC xuất kho, thu nợ hoặc hoàn hàng';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

DROP TRIGGER IF EXISTS trg_guard_customer_debt_balance ON public.customers;
CREATE TRIGGER trg_guard_customer_debt_balance
  BEFORE UPDATE ON public.customers
  FOR EACH ROW EXECUTE FUNCTION public.guard_customer_debt_balance();

-- ============================================================================
-- 17. STORED PROCEDURES (ATOMIC TRANSACTIONS) - CHỐNG LỆCH KHO & TÀI CHÍNH
-- ============================================================================

-- A. Tạo đơn hàng mới + giữ tồn kho (qty_reserved) + ghi nhận cọc + tự liên kết khách hàng
DROP FUNCTION IF EXISTS public.create_branch_order(UUID, UUID, UUID, TEXT, TEXT, TEXT, TEXT, TEXT, NUMERIC, TEXT, TEXT, JSONB, UUID);
CREATE OR REPLACE FUNCTION public.create_branch_order(
  p_branch_id UUID,
  p_sales_id UUID,
  p_customer_id UUID DEFAULT NULL,
  p_customer_name TEXT DEFAULT '',
  p_customer_phone TEXT DEFAULT NULL,
  p_delivery_address TEXT DEFAULT NULL,
  p_source TEXT DEFAULT 'manual',
  p_zalo_raw_message TEXT DEFAULT NULL,
  p_deposit_amount NUMERIC DEFAULT 0,
  p_deposit_payment_method TEXT DEFAULT 'bank_transfer',
  p_notes TEXT DEFAULT NULL,
  p_items JSONB DEFAULT '[]'::JSONB,
  p_actor_id UUID DEFAULT NULL,
  p_invoice_type TEXT DEFAULT 'store'
)
RETURNS JSONB AS $$
DECLARE
  v_actor_id UUID;
  v_actor RECORD;
  v_sales_profile RECORD;
  v_customer RECORD;
  v_customer_id UUID;
  v_customer_type customer_type := 'contractor';
  v_invoice_type TEXT;
  v_customer_name TEXT;
  v_customer_phone TEXT;
  v_delivery_address TEXT;
  v_item JSONB;
  v_product RECORD;
  v_lot RECORD;
  v_product_id UUID;
  v_lot_id UUID;
  v_qty_boxes INTEGER;
  v_unit_price NUMERIC(15, 2);
  v_line_total NUMERIC(15, 2);
  v_item_type TEXT;
  v_total_amount NUMERIC(15, 2) := 0;
  v_total_weight_kg NUMERIC(10, 2) := 0;
  v_deposit NUMERIC(15, 2) := 0;
  v_deposit_method TEXT;
  v_order_id UUID;
  v_order_code TEXT;
BEGIN
  v_actor_id := COALESCE(p_actor_id, auth.uid(), p_sales_id);
  IF auth.uid() IS NOT NULL AND v_actor_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Không khớp danh tính người tạo đơn';
  END IF;

  SELECT * INTO v_actor
  FROM public.user_profiles
  WHERE id = v_actor_id AND is_active = true;

  IF NOT FOUND OR v_actor.role NOT IN ('sales', 'branch_manager') THEN
    RAISE EXCEPTION 'Bạn không có quyền tạo đơn hàng';
  END IF;

  IF v_actor.branch_id IS DISTINCT FROM p_branch_id THEN
    RAISE EXCEPTION 'Không đúng chi nhánh đang công tác';
  END IF;

  IF v_actor.role = 'sales' AND p_sales_id IS NOT NULL AND p_sales_id IS DISTINCT FROM v_actor_id THEN
    RAISE EXCEPTION 'NVKD chỉ được tạo đơn hàng cho chính mình';
  END IF;

  SELECT * INTO v_sales_profile
  FROM public.user_profiles
  WHERE id = COALESCE(p_sales_id, v_actor_id)
    AND branch_id = p_branch_id
    AND is_active = true
    AND role IN ('sales', 'branch_manager');

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Nhân viên kinh doanh phụ trách không hợp lệ';
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Đơn hàng phải có ít nhất 1 dòng gạch';
  END IF;

  v_customer_phone := NULLIF(TRIM(COALESCE(p_customer_phone, '')), '');
  v_customer_name := NULLIF(TRIM(COALESCE(p_customer_name, '')), '');
  v_delivery_address := NULLIF(TRIM(COALESCE(p_delivery_address, '')), '');

  IF p_customer_id IS NOT NULL THEN
    SELECT * INTO v_customer
    FROM public.customers
    WHERE id = p_customer_id AND branch_id = p_branch_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Không tìm thấy khách hàng thuộc chi nhánh';
    END IF;

    v_customer_id := v_customer.id;
    v_customer_type := v_customer.customer_type;
    v_customer_name := COALESCE(v_customer_name, v_customer.name);
    v_customer_phone := COALESCE(v_customer_phone, v_customer.phone);
    v_delivery_address := COALESCE(v_delivery_address, v_customer.address);
  ELSIF v_customer_phone IS NOT NULL THEN
    SELECT * INTO v_customer
    FROM public.customers
    WHERE branch_id = p_branch_id AND phone = v_customer_phone;

    IF FOUND THEN
      v_customer_id := v_customer.id;
      v_customer_type := v_customer.customer_type;
      v_customer_name := COALESCE(v_customer_name, v_customer.name);
      v_delivery_address := COALESCE(v_delivery_address, v_customer.address);
    ELSIF v_customer_name IS NOT NULL THEN
      INSERT INTO public.customers (branch_id, name, phone, address, customer_type, assigned_sales_id)
      VALUES (p_branch_id, v_customer_name, v_customer_phone, v_delivery_address, 'homeowner', v_sales_profile.id)
      ON CONFLICT (branch_id, phone) DO NOTHING
      RETURNING id, customer_type INTO v_customer_id, v_customer_type;

      IF v_customer_id IS NULL THEN
        SELECT id, customer_type INTO v_customer_id, v_customer_type
        FROM public.customers
        WHERE branch_id = p_branch_id AND phone = v_customer_phone;
      END IF;
    END IF;
  END IF;

  IF v_customer_name IS NULL THEN
    RAISE EXCEPTION 'Vui lòng nhập tên cửa hàng / khách hàng';
  END IF;

  v_invoice_type := CASE WHEN TRIM(COALESCE(p_invoice_type, '')) = 'consumer' THEN 'consumer' ELSE 'store' END;
  v_order_code := 'DH-' || to_char(now(), 'YYMM') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));

  INSERT INTO public.orders (
    branch_id,
    order_code,
    customer_id,
    customer_name,
    customer_phone,
    delivery_address,
    sales_id,
    status,
    source,
    invoice_type,
    zalo_raw_message,
    total_amount,
    deposit_amount,
    paid_amount,
    total_weight_kg,
    notes
  )
  VALUES (
    p_branch_id,
    v_order_code,
    v_customer_id,
    v_customer_name,
    v_customer_phone,
    v_delivery_address,
    v_sales_profile.id,
    'pending_warehouse',
    CASE WHEN p_source IN ('manual', 'zalo_ai') THEN p_source ELSE 'manual' END,
    v_invoice_type,
    p_zalo_raw_message,
    0,
    0,
    0,
    0,
    p_notes
  )
  RETURNING id INTO v_order_id;

  FOR v_item IN
    SELECT elem
    FROM jsonb_array_elements(p_items) AS elem
    ORDER BY (elem->>'lot_id')
  LOOP
    v_product_id := (v_item->>'product_id')::UUID;
    v_lot_id := (v_item->>'lot_id')::UUID;
    v_qty_boxes := COALESCE((v_item->>'qty_boxes')::INTEGER, 0);
    v_item_type := COALESCE(NULLIF(v_item->>'item_type', ''), 'normal');

    IF v_product_id IS NULL OR v_lot_id IS NULL OR v_qty_boxes <= 0 THEN
      RAISE EXCEPTION 'Dòng sản phẩm trong đơn không hợp lệ';
    END IF;

    IF v_item_type NOT IN ('normal', 'addon', 'breakage_replacement') THEN
      RAISE EXCEPTION 'Loại dòng đơn hàng không hợp lệ';
    END IF;

    SELECT * INTO v_product
    FROM public.products
    WHERE id = v_product_id AND is_active = true;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Sản phẩm không tồn tại hoặc đã ngưng kinh doanh';
    END IF;

    SELECT * INTO v_lot
    FROM public.tile_lots
    WHERE id = v_lot_id
      AND branch_id = p_branch_id
      AND product_id = v_product_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Không tìm thấy lô gạch hợp lệ tại chi nhánh';
    END IF;

    IF (v_lot.qty_on_hand - v_lot.qty_reserved) < v_qty_boxes THEN
      RAISE EXCEPTION 'Tồn kho khả dụng lô % chỉ còn %, không đủ giữ %',
        v_lot.lot_code, GREATEST(0, v_lot.qty_on_hand - v_lot.qty_reserved), v_qty_boxes;
    END IF;

    v_unit_price := CASE
      WHEN (v_item ? 'unit_price') AND NULLIF(TRIM(COALESCE(v_item->>'unit_price', '')), '') IS NOT NULL
        THEN (v_item->>'unit_price')::NUMERIC
      WHEN v_invoice_type = 'store' OR v_customer_type IN ('contractor', 'designer', 'project')
        THEN v_product.contractor_price
      ELSE v_product.retail_price
    END;

    IF v_unit_price < 0 THEN
      RAISE EXCEPTION 'Đơn giá sản phẩm không được âm';
    END IF;

    v_line_total := ROUND(v_qty_boxes * v_unit_price, 0);
    v_total_amount := v_total_amount + v_line_total;
    v_total_weight_kg := v_total_weight_kg + (v_qty_boxes * COALESCE(v_product.weight_kg_per_box, 0));

    UPDATE public.tile_lots
    SET qty_reserved = qty_reserved + v_qty_boxes
    WHERE id = v_lot_id;

    INSERT INTO public.order_items (
      order_id, product_id, lot_id, qty_boxes, unit_price, line_total, item_type
    )
    VALUES (
      v_order_id, v_product_id, v_lot_id, v_qty_boxes, v_unit_price, v_line_total, v_item_type
    );
  END LOOP;

  v_deposit := GREATEST(0, COALESCE(p_deposit_amount, 0));
  IF v_deposit > v_total_amount THEN
    RAISE EXCEPTION 'Tiền cọc (%) không thể vượt quá tổng tiền đơn hàng (%)', v_deposit, v_total_amount;
  END IF;

  v_deposit_method := COALESCE(NULLIF(TRIM(COALESCE(p_deposit_payment_method, '')), ''), 'bank_transfer');
  IF v_deposit_method NOT IN ('cash', 'bank_transfer') THEN
    RAISE EXCEPTION 'Hình thức nhận cọc chỉ hỗ trợ Tiền mặt hoặc Chuyển khoản';
  END IF;

  UPDATE public.orders
  SET total_amount = v_total_amount,
      deposit_amount = v_deposit,
      paid_amount = v_deposit,
      total_weight_kg = v_total_weight_kg,
      updated_at = now()
  WHERE id = v_order_id;

  IF v_deposit > 0 THEN
    INSERT INTO public.cashflow_transactions (
      branch_id, direction, category, payment_method, amount, order_id, customer_id, collected_by, note, created_by
    )
    VALUES (
      p_branch_id, 'in', 'order_deposit', v_deposit_method, v_deposit, v_order_id, v_customer_id, v_actor_id,
      'Khách cọc đơn ' || v_order_code || ' (' || v_customer_name || ')', v_actor_id
    );
  END IF;

  INSERT INTO public.audit_logs (branch_id, actor_id, action, table_name, record_id, new_data, reason)
  VALUES (
    p_branch_id,
    v_actor_id,
    'CREATE_ORDER',
    'orders',
    v_order_id,
    jsonb_build_object(
      'order_code', v_order_code,
      'customer_id', v_customer_id,
      'total_amount', v_total_amount,
      'deposit_amount', v_deposit,
      'total_weight_kg', v_total_weight_kg
    ),
    'Tạo đơn hàng và giữ kho theo lô'
  );

  RETURN jsonb_build_object(
    'id', v_order_id,
    'order_id', v_order_id,
    'order_code', v_order_code,
    'customer_id', v_customer_id,
    'total_amount', v_total_amount,
    'total_weight_kg', v_total_weight_kg
  );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- A2. Hủy đơn hàng trước khi xuất kho & tự động nhả tồn kho đang giữ chỗ (qty_reserved)
CREATE OR REPLACE FUNCTION public.cancel_branch_order(
  p_order_id UUID,
  p_actor_id UUID,
  p_reason TEXT DEFAULT NULL
)
RETURNS VOID AS $$
DECLARE
  v_actor RECORD;
  v_order RECORD;
  v_item RECORD;
  v_reason TEXT;
  v_refund_method TEXT;
BEGIN
  IF auth.uid() IS NOT NULL AND p_actor_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Không khớp danh tính người hủy đơn hàng';
  END IF;

  SELECT * INTO v_actor
  FROM public.user_profiles
  WHERE id = p_actor_id AND is_active = true AND role::text IN ('branch_manager', 'sales');

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Bạn không có quyền hủy đơn hàng';
  END IF;

  SELECT * INTO v_order
  FROM public.orders
  WHERE id = p_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Không tìm thấy đơn hàng cần hủy';
  END IF;

  IF v_order.branch_id IS DISTINCT FROM v_actor.branch_id THEN
    RAISE EXCEPTION 'Đơn hàng không thuộc chi nhánh của bạn';
  END IF;

  IF v_actor.role = 'sales' AND v_order.sales_id IS DISTINCT FROM p_actor_id THEN
    RAISE EXCEPTION 'NVKD chỉ được hủy đơn hàng do mình phụ trách';
  END IF;

  IF v_order.status::text NOT IN ('draft_ai', 'pending_warehouse') THEN
    RAISE EXCEPTION 'Chỉ có thể hủy đơn chưa xuất kho (trạng thái hiện tại: %)', v_order.status;
  END IF;

  FOR v_item IN
    SELECT product_id, lot_id, SUM(qty_boxes)::INTEGER AS total_boxes
    FROM public.order_items
    WHERE order_id = p_order_id
    GROUP BY product_id, lot_id
    ORDER BY lot_id
  LOOP
    UPDATE public.tile_lots
    SET qty_reserved = GREATEST(0, COALESCE(qty_reserved, 0) - v_item.total_boxes)
    WHERE id = v_item.lot_id;
  END LOOP;

  v_reason := COALESCE(NULLIF(TRIM(COALESCE(p_reason, '')), ''), 'Hủy đơn hàng trước xuất kho');

  UPDATE public.orders
  SET status = 'cancelled',
      notes = CASE
        WHEN COALESCE(notes, '') = '' THEN '[Đã hủy] ' || v_reason
        ELSE notes || ' | [Đã hủy] ' || v_reason
      END,
      updated_at = now()
  WHERE id = p_order_id;

  IF COALESCE(v_order.deposit_amount, 0) > 0 THEN
    v_refund_method := COALESCE(
      (
        SELECT payment_method
        FROM public.cashflow_transactions
        WHERE order_id = p_order_id AND category = 'order_deposit' AND direction = 'in'
        ORDER BY created_at DESC
        LIMIT 1
      ),
      'bank_transfer'
    );

    INSERT INTO public.cashflow_transactions (
      branch_id, direction, category, payment_method, amount, order_id, customer_id, collected_by, note, created_by
    )
    VALUES (
      v_order.branch_id,
      'out',
      'order_deposit_refund',
      v_refund_method,
      v_order.deposit_amount,
      p_order_id,
      v_order.customer_id,
      p_actor_id,
      'Hoàn cọc do hủy đơn ' || v_order.order_code || ': ' || v_reason,
      p_actor_id
    );
  END IF;

  INSERT INTO public.audit_logs (branch_id, actor_id, action, table_name, record_id, old_data, new_data, reason)
  VALUES (
    v_order.branch_id,
    p_actor_id,
    'CANCEL_ORDER',
    'orders',
    p_order_id,
    jsonb_build_object('status', v_order.status, 'total_amount', v_order.total_amount, 'deposit_amount', v_order.deposit_amount),
    jsonb_build_object('status', 'cancelled'),
    v_reason
  );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- B. Thủ kho xác nhận xuất kho & chỉ định tài xế (hoặc để mở cho tài xế tự nhận đơn) -> Trừ kho, giải phóng reserved, cộng công nợ
DROP FUNCTION IF EXISTS public.confirm_warehouse_export(UUID, UUID);
CREATE OR REPLACE FUNCTION public.confirm_warehouse_export(
  p_order_id UUID,
  p_actor_id UUID,
  p_driver_id UUID DEFAULT NULL
)
RETURNS VOID AS $$
DECLARE
  v_actor RECORD;
  v_driver RECORD;
  v_has_driver BOOLEAN := false;
  v_order RECORD;
  v_item RECORD;
  v_lot RECORD;
  v_unpaid NUMERIC(15, 2) := 0;
  v_tx_note_suffix TEXT := '';
BEGIN
  IF auth.uid() IS NOT NULL AND p_actor_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Không khớp danh tính người xuất kho';
  END IF;

  SELECT * INTO v_actor
  FROM public.user_profiles
  WHERE id = p_actor_id AND is_active = true;

  IF NOT FOUND OR v_actor.role NOT IN ('warehouse', 'branch_manager') THEN
    RAISE EXCEPTION 'Chỉ Thủ kho hoặc Trưởng chi nhánh mới được xác nhận xuất kho';
  END IF;

  SELECT * INTO v_order
  FROM public.orders
  WHERE id = p_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Không tìm thấy đơn hàng';
  END IF;

  IF v_order.branch_id IS DISTINCT FROM v_actor.branch_id THEN
    RAISE EXCEPTION 'Đơn hàng không thuộc chi nhánh của bạn';
  END IF;

  IF v_order.status::text <> 'pending_warehouse' THEN
    RAISE EXCEPTION 'Đơn hàng không ở trạng thái Chờ xuất kho';
  END IF;

  IF p_driver_id IS NOT NULL THEN
    SELECT * INTO v_driver
    FROM public.user_profiles
    WHERE id = p_driver_id
      AND branch_id = v_order.branch_id
      AND role::text IN ('driver', 'sales', 'branch_manager')
      AND is_active = true;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Tài xế được chỉ định không hợp lệ hoặc đã ngưng hoạt động';
    END IF;

    v_has_driver := true;
    v_tx_note_suffix := ' giao tài xế ' || v_driver.full_name;
  ELSE
    v_has_driver := false;
    v_tx_note_suffix := ' (Mở cho tài xế tự nhận đơn)';
  END IF;

  FOR v_item IN
    SELECT *
    FROM public.order_items
    WHERE order_id = p_order_id
    ORDER BY lot_id
  LOOP
    IF v_item.lot_id IS NULL THEN
      RAISE EXCEPTION 'Sản phẩm chưa được chọn Lô màu (Lot)';
    END IF;

    SELECT * INTO v_lot
    FROM public.tile_lots
    WHERE id = v_item.lot_id
      AND branch_id = v_order.branch_id
    FOR UPDATE;

    IF NOT FOUND OR v_lot.qty_on_hand < v_item.qty_boxes THEN
      RAISE EXCEPTION 'Tồn kho lô gạch không đủ để xuất';
    END IF;

    UPDATE public.tile_lots
    SET qty_on_hand = qty_on_hand - v_item.qty_boxes,
        qty_reserved = GREATEST(0, qty_reserved - v_item.qty_boxes)
    WHERE id = v_item.lot_id;

    INSERT INTO public.inventory_transactions (
      branch_id, order_id, product_id, lot_id, tx_type, qty_boxes, performed_by, note
    )
    VALUES (
      v_order.branch_id,
      p_order_id,
      v_item.product_id,
      v_item.lot_id,
      'export_sale',
      -v_item.qty_boxes,
      p_actor_id,
      'Xuất kho đơn ' || v_order.order_code || v_tx_note_suffix
    );
  END LOOP;

  UPDATE public.orders
  SET status = 'dispatched',
      driver_id = CASE WHEN v_has_driver THEN p_driver_id ELSE NULL END,
      assigned_at = CASE WHEN v_has_driver THEN now() ELSE NULL END,
      updated_at = now()
  WHERE id = p_order_id;

  v_unpaid := GREATEST(0, COALESCE(v_order.total_amount, 0) - COALESCE(v_order.paid_amount, 0));
  IF v_order.customer_id IS NOT NULL AND v_unpaid > 0 THEN
    PERFORM set_config('app.allow_debt_mutation', '1', true);
    UPDATE public.customers
    SET debt_balance = COALESCE(debt_balance, 0) + v_unpaid
    WHERE id = v_order.customer_id;
    PERFORM set_config('app.allow_debt_mutation', '0', true);
  END IF;

  INSERT INTO public.audit_logs (branch_id, actor_id, action, table_name, record_id, new_data, reason)
  VALUES (
    v_order.branch_id,
    p_actor_id,
    'WAREHOUSE_EXPORT',
    'orders',
    p_order_id,
    jsonb_build_object(
      'status', 'dispatched',
      'driver_id', CASE WHEN v_has_driver THEN p_driver_id ELSE NULL END,
      'dispatch_mode', CASE WHEN v_has_driver THEN 'assigned' ELSE 'self_claim' END,
      'debt_added', v_unpaid
    ),
    CASE
      WHEN v_has_driver THEN 'Thủ kho xác nhận xuất kho & chỉ định tài xế ' || v_driver.full_name
      ELSE 'Thủ kho xác nhận xuất kho — Mở cho tài xế tự nhận đơn'
    END
  );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- C. Tài xế bấm nhận đơn đi giao (hỗ trợ cả đơn được chỉ định lẫn đơn mở tự nhận)
CREATE OR REPLACE FUNCTION public.driver_accept_order(
  p_order_id UUID,
  p_driver_id UUID
)
RETURNS VOID AS $$
DECLARE
  v_driver RECORD;
  v_order RECORD;
  v_was_unassigned BOOLEAN := false;
BEGIN
  IF auth.uid() IS NOT NULL AND p_driver_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Không khớp danh tính tài xế';
  END IF;

  SELECT * INTO v_driver
  FROM public.user_profiles
  WHERE id = p_driver_id AND role::text IN ('driver', 'sales', 'branch_manager') AND is_active = true;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Tài khoản người giao hàng không hợp lệ hoặc đã bị khóa';
  END IF;

  SELECT * INTO v_order
  FROM public.orders
  WHERE id = p_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Không tìm thấy đơn hàng';
  END IF;

  IF v_order.branch_id IS DISTINCT FROM v_driver.branch_id THEN
    RAISE EXCEPTION 'Đơn hàng không thuộc chi nhánh của bạn';
  END IF;

  IF v_order.status::text <> 'dispatched' THEN
    RAISE EXCEPTION 'Đơn hàng đã có tài xế khác nhận hoặc không ở trạng thái Chờ tài xế nhận';
  END IF;

  v_was_unassigned := (v_order.driver_id IS NULL);

  IF NOT v_was_unassigned
     AND v_order.driver_id IS DISTINCT FROM p_driver_id
     AND v_driver.role::text NOT IN ('branch_manager', 'sales') THEN
    RAISE EXCEPTION 'Đơn hàng này đã được chỉ định cho tài xế khác';
  END IF;

  UPDATE public.orders
  SET status = ('in_transit')::text::order_status,
      driver_id = COALESCE(driver_id, p_driver_id),
      assigned_at = COALESCE(assigned_at, now()),
      picked_up_at = now(),
      updated_at = now()
  WHERE id = p_order_id;

  INSERT INTO public.audit_logs (branch_id, actor_id, action, table_name, record_id, new_data, reason)
  VALUES (
    v_order.branch_id,
    p_driver_id,
    'DRIVER_ACCEPT_ORDER',
    'orders',
    p_order_id,
    jsonb_build_object(
      'status', 'in_transit',
      'driver_id', COALESCE(v_order.driver_id, p_driver_id),
      'self_claimed', v_was_unassigned,
      'picked_up_at', now()
    ),
    'Tài xế ' || v_driver.full_name || CASE
      WHEN v_was_unassigned THEN ' đã tự nhận đơn đi giao'
      ELSE ' đã nhận đơn đi giao'
    END
  );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- D. Tài xế xác nhận đã giao + Lưu ảnh POD đóng dấu GPS + Thu hộ COD (nếu có)
CREATE OR REPLACE FUNCTION public.driver_confirm_delivery(
  p_order_id UUID,
  p_driver_id UUID,
  p_image_url TEXT,
  p_gps_lat NUMERIC DEFAULT NULL,
  p_gps_lng NUMERIC DEFAULT NULL,
  p_gps_accuracy_m INTEGER DEFAULT NULL,
  p_location_text TEXT DEFAULT NULL,
  p_cod_collected_amount NUMERIC DEFAULT 0,
  p_cod_payment_method TEXT DEFAULT 'none',
  p_has_breakage BOOLEAN DEFAULT false,
  p_breakage_note TEXT DEFAULT NULL,
  p_breakage_image_url TEXT DEFAULT NULL,
  p_captured_at TIMESTAMPTZ DEFAULT now()
)
RETURNS UUID AS $$
DECLARE
  v_driver RECORD;
  v_order RECORD;
  v_cod NUMERIC(15, 2);
  v_remaining NUMERIC(15, 2);
  v_method TEXT;
  v_pod_id UUID;
BEGIN
  IF auth.uid() IS NOT NULL AND p_driver_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Không khớp danh tính tài xế';
  END IF;

  SELECT * INTO v_driver
  FROM public.user_profiles
  WHERE id = p_driver_id AND role::text IN ('driver', 'sales', 'branch_manager') AND is_active = true;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Tài khoản người giao hàng không hợp lệ hoặc đã bị khóa';
  END IF;

  SELECT * INTO v_order
  FROM public.orders
  WHERE id = p_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Không tìm thấy đơn hàng';
  END IF;

  IF v_order.branch_id IS DISTINCT FROM v_driver.branch_id
     OR (v_driver.role::text NOT IN ('branch_manager', 'sales') AND v_order.driver_id IS DISTINCT FROM p_driver_id) THEN
    RAISE EXCEPTION 'Bạn không phải người phụ trách giao đơn hàng này';
  END IF;

  IF v_order.status::text <> 'in_transit' THEN
    RAISE EXCEPTION 'Đơn hàng phải ở trạng thái Đang giao mới có thể xác nhận POD';
  END IF;

  IF NULLIF(TRIM(COALESCE(p_image_url, '')), '') IS NULL THEN
    RAISE EXCEPTION 'Vui lòng chụp ảnh POD xác nhận giao hàng';
  END IF;

  v_cod := GREATEST(0, COALESCE(p_cod_collected_amount, 0));
  v_remaining := GREATEST(0, COALESCE(v_order.total_amount, 0) - COALESCE(v_order.paid_amount, 0));

  IF v_cod > v_remaining THEN
    RAISE EXCEPTION 'Số tiền thu hộ COD (%) vượt quá phần còn lại của đơn (%)', v_cod, v_remaining;
  END IF;

  IF v_cod > 0 THEN
    v_method := COALESCE(NULLIF(NULLIF(TRIM(COALESCE(p_cod_payment_method, '')), ''), 'none'), 'cash');
    IF v_method NOT IN ('cash', 'bank_transfer', 'card') THEN
      RAISE EXCEPTION 'Phương thức thu hộ COD không hợp lệ';
    END IF;
  ELSE
    v_method := 'none';
  END IF;

  INSERT INTO public.delivery_pods (
    order_id,
    driver_id,
    driver_name_snapshot,
    image_url,
    gps_lat,
    gps_lng,
    gps_accuracy_m,
    location_text,
    cod_collected_amount,
    cod_payment_method,
    has_breakage,
    breakage_note,
    breakage_image_url,
    captured_at,
    delivered_at
  )
  VALUES (
    p_order_id,
    p_driver_id,
    v_driver.full_name,
    p_image_url,
    p_gps_lat,
    p_gps_lng,
    p_gps_accuracy_m,
    COALESCE(NULLIF(TRIM(COALESCE(p_location_text, '')), ''), 'Chưa xác định GPS (Thiết bị tắt vị trí)'),
    v_cod,
    v_method,
    COALESCE(p_has_breakage, false),
    p_breakage_note,
    p_breakage_image_url,
    COALESCE(p_captured_at, now()),
    now()
  )
  RETURNING id INTO v_pod_id;

  UPDATE public.orders
  SET status = 'delivered',
      paid_amount = COALESCE(paid_amount, 0) + v_cod,
      updated_at = now()
  WHERE id = p_order_id;

  IF v_cod > 0 THEN
    IF v_order.customer_id IS NOT NULL THEN
      PERFORM set_config('app.allow_debt_mutation', '1', true);
      UPDATE public.customers
      SET debt_balance = GREATEST(0, COALESCE(debt_balance, 0) - v_cod)
      WHERE id = v_order.customer_id;
      PERFORM set_config('app.allow_debt_mutation', '0', true);
    END IF;

    INSERT INTO public.cashflow_transactions (
      branch_id, direction, category, payment_method, amount, order_id, customer_id, collected_by, note, created_by
    )
    VALUES (
      v_order.branch_id,
      'in',
      'order_payment',
      v_method,
      v_cod,
      p_order_id,
      v_order.customer_id,
      p_driver_id,
      'Tài xế ' || v_driver.full_name || ' thu COD đơn ' || v_order.order_code,
      p_driver_id
    );
  END IF;

  INSERT INTO public.audit_logs (branch_id, actor_id, action, table_name, record_id, new_data, reason)
  VALUES (
    v_order.branch_id,
    p_driver_id,
    'DRIVER_CONFIRM_DELIVERY',
    'orders',
    p_order_id,
    jsonb_build_object(
      'pod_id', v_pod_id,
      'status', 'delivered',
      'cod_collected_amount', v_cod,
      'cod_payment_method', v_method,
      'has_breakage', COALESCE(p_has_breakage, false)
    ),
    'Tài xế xác nhận giao hàng thành công & lưu ảnh POD'
  );

  RETURN v_pod_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- E. Trưởng chi nhánh duyệt Phiếu Bể vỡ hoặc Hoàn hàng 80% (tính giá vốn ở server, trừ nợ khách trước)
CREATE OR REPLACE FUNCTION public.approve_adjustment_request(
  p_request_id UUID,
  p_manager_id UUID,
  p_approved BOOLEAN
)
RETURNS VOID AS $$
DECLARE
  v_manager RECORD;
  v_req RECORD;
  v_lot RECORD;
  v_order RECORD;
  v_customer RECORD;
  v_cost_price NUMERIC(15, 2) := 0;
  v_expense_amount NUMERIC(15, 2) := 0;
  v_unit_price NUMERIC(15, 2) := 0;
  v_original NUMERIC(15, 2) := 0;
  v_refund_80 NUMERIC(15, 2) := 0;
  v_profit_20 NUMERIC(15, 2) := 0;
  v_debt NUMERIC(15, 2) := 0;
  v_debt_credit NUMERIC(15, 2) := 0;
  v_order_credit NUMERIC(15, 2) := 0;
  v_rem_credit NUMERIC(15, 2) := 0;
  v_other_order RECORD;
  v_other_alloc NUMERIC(15, 2) := 0;
  v_cash_refund NUMERIC(15, 2) := 0;
BEGIN
  IF auth.uid() IS NOT NULL AND p_manager_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Không khớp danh tính Trưởng chi nhánh';
  END IF;

  SELECT * INTO v_manager
  FROM public.user_profiles
  WHERE id = p_manager_id AND role::text IN ('branch_manager', 'sales') AND is_active = true;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Chỉ Trưởng chi nhánh hoặc NVKD mới có quyền duyệt phiếu hoàn/vỡ';
  END IF;

  SELECT * INTO v_req
  FROM public.adjustment_requests
  WHERE id = p_request_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Không tìm thấy phiếu yêu cầu điều chỉnh';
  END IF;

  IF v_req.branch_id IS DISTINCT FROM v_manager.branch_id THEN
    RAISE EXCEPTION 'Phiếu yêu cầu không thuộc chi nhánh của bạn';
  END IF;

  IF v_req.status <> 'pending' THEN
    RAISE EXCEPTION 'Phiếu yêu cầu này đã được xử lý trước đó';
  END IF;

  UPDATE public.adjustment_requests
  SET status = CASE WHEN p_approved THEN 'approved' ELSE 'rejected' END,
      reviewed_by = p_manager_id,
      reviewed_at = now()
  WHERE id = p_request_id;

  IF NOT p_approved THEN
    INSERT INTO public.audit_logs (branch_id, actor_id, action, table_name, record_id, new_data, reason)
    VALUES (
      v_req.branch_id,
      p_manager_id,
      'REJECT_ADJUSTMENT_REQUEST',
      'adjustment_requests',
      p_request_id,
      jsonb_build_object('status', 'rejected', 'request_type', v_req.request_type),
      COALESCE(v_req.note, 'Trưởng chi nhánh từ chối phiếu điều chỉnh')
    );
    RETURN;
  END IF;

  SELECT * INTO v_lot
  FROM public.tile_lots
  WHERE id = v_req.lot_id
    AND branch_id = v_req.branch_id
    AND product_id = v_req.product_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Không tìm thấy lô gạch liên quan';
  END IF;

  SELECT * INTO v_order
  FROM public.orders
  WHERE id = v_req.order_id AND branch_id = v_req.branch_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Không tìm thấy đơn hàng liên quan';
  END IF;

  IF v_req.request_type = 'breakage_replace' THEN
    IF v_order.status::text = 'cancelled' THEN
      RAISE EXCEPTION 'Không thể xuất bù bể vỡ cho đơn hàng đã hủy';
    END IF;

    IF (v_lot.qty_on_hand - v_lot.qty_reserved) < v_req.qty_boxes THEN
      RAISE EXCEPTION 'Tồn kho khả dụng lô % chỉ còn % thùng (đang giữ %), không đủ xuất bù bể vỡ % thùng',
        v_lot.lot_code, GREATEST(0, v_lot.qty_on_hand - v_lot.qty_reserved), v_lot.qty_reserved, v_req.qty_boxes;
    END IF;

    SELECT COALESCE(cost_price, 0) INTO v_cost_price
    FROM public.product_costs
    WHERE product_id = v_req.product_id;

    v_expense_amount := COALESCE(v_cost_price, 0) * v_req.qty_boxes;

    UPDATE public.tile_lots
    SET qty_on_hand = qty_on_hand - v_req.qty_boxes
    WHERE id = v_req.lot_id;

    INSERT INTO public.inventory_transactions (
      branch_id, order_id, product_id, lot_id, tx_type, qty_boxes, performed_by, note
    )
    VALUES (
      v_req.branch_id,
      v_req.order_id,
      v_req.product_id,
      v_req.lot_id,
      'breakage_out',
      -v_req.qty_boxes,
      p_manager_id,
      COALESCE(v_req.note, 'Xuất bù bể vỡ đơn ' || v_order.order_code)
    );

    INSERT INTO public.branch_expenses (
      branch_id, expense_type, amount, order_id, description, created_by
    )
    VALUES (
      v_req.branch_id,
      'breakage',
      v_expense_amount,
      v_req.order_id,
      'Chi phí bể vỡ ' || v_req.qty_boxes || ' thùng (đơn ' || v_order.order_code || '): ' || COALESCE(v_req.note, ''),
      p_manager_id
    );

    INSERT INTO public.audit_logs (branch_id, actor_id, action, table_name, record_id, new_data, reason)
    VALUES (
      v_req.branch_id,
      p_manager_id,
      'APPROVE_BREAKAGE_REPLACE',
      'adjustment_requests',
      p_request_id,
      jsonb_build_object(
        'status', 'approved',
        'qty_boxes', v_req.qty_boxes,
        'expense_amount', v_expense_amount
      ),
      COALESCE(v_req.note, 'Duyệt xuất bù bể vỡ & hạch toán theo giá vốn')
    );

  ELSIF v_req.request_type = 'return_80' THEN
    IF v_order.status::text NOT IN ('dispatched', 'in_transit', 'delivered') THEN
      RAISE EXCEPTION 'Chỉ xử lý hoàn hàng 80%% cho đơn hàng đã xuất kho hoặc đã giao (trạng thái hiện tại: %)', v_order.status;
    END IF;

    v_unit_price := COALESCE(NULLIF(v_req.unit_price, 0), 0);
    IF v_unit_price = 0 THEN
      SELECT oi.unit_price INTO v_unit_price
      FROM public.order_items oi
      WHERE oi.order_id = v_req.order_id AND oi.product_id = v_req.product_id
      ORDER BY oi.created_at
      LIMIT 1;
    END IF;
    IF COALESCE(v_unit_price, 0) = 0 THEN
      SELECT retail_price INTO v_unit_price
      FROM public.products
      WHERE id = v_req.product_id;
    END IF;

    v_original := v_req.qty_boxes * COALESCE(v_unit_price, 0);
    v_refund_80 := ROUND(v_original * 0.80, 0);
    v_profit_20 := v_original - v_refund_80;

    UPDATE public.tile_lots
    SET qty_on_hand = qty_on_hand + v_req.qty_boxes
    WHERE id = v_req.lot_id;

    INSERT INTO public.inventory_transactions (
      branch_id, order_id, product_id, lot_id, tx_type, qty_boxes, performed_by, note
    )
    VALUES (
      v_req.branch_id,
      v_req.order_id,
      v_req.product_id,
      v_req.lot_id,
      'return_in',
      v_req.qty_boxes,
      p_manager_id,
      'Nhập hoàn hàng đơn ' || v_order.order_code || ': ' || COALESCE(v_req.note, '')
    );

    INSERT INTO public.return_records (
      branch_id, order_id, product_id, lot_id, qty_boxes, original_value, refund_amount_80, profit_fee_20, processed_by, note
    )
    VALUES (
      v_req.branch_id,
      v_req.order_id,
      v_req.product_id,
      v_req.lot_id,
      v_req.qty_boxes,
      v_original,
      v_refund_80,
      v_profit_20,
      p_manager_id,
      COALESCE(v_req.note, 'Hoàn hàng nguyên đai kiện 80%')
    );

    -- Ưu tiên trừ công nợ khách hàng trước, chỉ chi tiền mặt/CK phần vượt quá dư nợ
    IF v_order.customer_id IS NOT NULL THEN
      SELECT * INTO v_customer
      FROM public.customers
      WHERE id = v_order.customer_id
      FOR UPDATE;

      v_debt := GREATEST(0, COALESCE(v_customer.debt_balance, 0));
      v_debt_credit := LEAST(v_debt, v_refund_80);

      IF v_debt_credit > 0 THEN
        PERFORM set_config('app.allow_debt_mutation', '1', true);
        UPDATE public.customers
        SET debt_balance = GREATEST(0, COALESCE(debt_balance, 0) - v_debt_credit)
        WHERE id = v_order.customer_id;
        PERFORM set_config('app.allow_debt_mutation', '0', true);
      END IF;
    ELSE
      v_debt := GREATEST(0, COALESCE(v_order.total_amount, 0) - COALESCE(v_order.paid_amount, 0));
      v_debt_credit := LEAST(v_debt, v_refund_80);
    END IF;

    IF v_debt_credit > 0 THEN
      v_order_credit := LEAST(
        GREATEST(0, COALESCE(v_order.total_amount, 0) - COALESCE(v_order.paid_amount, 0)),
        v_debt_credit
      );
      IF v_order_credit > 0 THEN
        UPDATE public.orders
        SET paid_amount = LEAST(total_amount, COALESCE(paid_amount, 0) + v_order_credit),
            updated_at = now()
        WHERE id = v_req.order_id;
      END IF;

      v_rem_credit := v_debt_credit - v_order_credit;
      IF v_rem_credit > 0 AND v_order.customer_id IS NOT NULL THEN
        FOR v_other_order IN
          SELECT id, total_amount, paid_amount
          FROM public.orders
          WHERE branch_id = v_req.branch_id
            AND customer_id = v_order.customer_id
            AND id <> v_req.order_id
            AND status::text IN ('dispatched', 'in_transit', 'delivered')
            AND COALESCE(total_amount, 0) > COALESCE(paid_amount, 0)
          ORDER BY created_at ASC, id ASC
          FOR UPDATE
        LOOP
          EXIT WHEN v_rem_credit <= 0;
          v_other_alloc := LEAST(
            v_rem_credit,
            GREATEST(0, COALESCE(v_other_order.total_amount, 0) - COALESCE(v_other_order.paid_amount, 0))
          );
          IF v_other_alloc > 0 THEN
            UPDATE public.orders
            SET paid_amount = LEAST(total_amount, COALESCE(paid_amount, 0) + v_other_alloc),
                updated_at = now()
            WHERE id = v_other_order.id;
            v_rem_credit := v_rem_credit - v_other_alloc;
          END IF;
        END LOOP;
      END IF;
    END IF;

    v_cash_refund := v_refund_80 - v_debt_credit;
    IF v_cash_refund > 0 THEN
      INSERT INTO public.cashflow_transactions (
        branch_id, direction, category, payment_method, amount, order_id, customer_id, note, created_by
      )
      VALUES (
        v_req.branch_id,
        'out',
        'return_refund_80',
        'bank_transfer',
        v_cash_refund,
        v_req.order_id,
        v_order.customer_id,
        'Hoàn tiền 80% phần dư sau trừ nợ đơn ' || v_order.order_code || ' (20% vào lợi nhuận)',
        p_manager_id
      );
    END IF;

    INSERT INTO public.audit_logs (branch_id, actor_id, action, table_name, record_id, new_data, reason)
    VALUES (
      v_req.branch_id,
      p_manager_id,
      'APPROVE_RETURN_80',
      'adjustment_requests',
      p_request_id,
      jsonb_build_object(
        'status', 'approved',
        'qty_boxes', v_req.qty_boxes,
        'refund_80', v_refund_80,
        'debt_credited', v_debt_credit,
        'cash_refunded', v_cash_refund,
        'profit_20', v_profit_20
      ),
      COALESCE(v_req.note, 'Duyệt hoàn hàng 80% (ưu tiên trừ công nợ trước)')
    );
  END IF;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- E1. Hàm trực tiếp ghi nhận bể vỡ (chỉ dành cho Trưởng chi nhánh - đọc giá vốn từ product_costs)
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
  v_actor RECORD;
  v_order RECORD;
  v_lot RECORD;
  v_cost_price NUMERIC(15, 2) := 0;
  v_expense_amount NUMERIC(15, 2) := 0;
BEGIN
  IF auth.uid() IS NOT NULL AND p_actor_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Không khớp danh tính Trưởng chi nhánh';
  END IF;

  SELECT * INTO v_actor
  FROM public.user_profiles
  WHERE id = p_actor_id AND role::text IN ('branch_manager', 'sales') AND is_active = true AND branch_id = p_branch_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Chỉ Trưởng chi nhánh hoặc NVKD mới có quyền duyệt xử lý bể vỡ';
  END IF;

  IF p_qty_boxes IS NULL OR p_qty_boxes <= 0 THEN
    RAISE EXCEPTION 'Số lượng thùng bể vỡ phải lớn hơn 0';
  END IF;

  IF p_order_id IS NOT NULL THEN
    SELECT * INTO v_order
    FROM public.orders
    WHERE id = p_order_id AND branch_id = p_branch_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Không tìm thấy đơn hàng liên quan';
    END IF;

    IF v_order.status::text = 'cancelled' THEN
      RAISE EXCEPTION 'Không thể xuất bù bể vỡ cho đơn hàng đã hủy';
    END IF;
  END IF;

  SELECT COALESCE(cost_price, 0) INTO v_cost_price
  FROM public.product_costs
  WHERE product_id = p_product_id;

  v_expense_amount := COALESCE(v_cost_price, 0) * p_qty_boxes;

  SELECT * INTO v_lot
  FROM public.tile_lots
  WHERE id = p_lot_id AND branch_id = p_branch_id AND product_id = p_product_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Không tìm thấy lô gạch liên quan';
  END IF;

  IF (v_lot.qty_on_hand - v_lot.qty_reserved) < p_qty_boxes THEN
    RAISE EXCEPTION 'Tồn kho khả dụng lô % chỉ còn % thùng (đang giữ %), không đủ xuất bù bể vỡ % thùng',
      v_lot.lot_code, GREATEST(0, v_lot.qty_on_hand - v_lot.qty_reserved), v_lot.qty_reserved, p_qty_boxes;
  END IF;

  UPDATE public.tile_lots
  SET qty_on_hand = qty_on_hand - p_qty_boxes
  WHERE id = p_lot_id;

  INSERT INTO public.inventory_transactions (branch_id, order_id, product_id, lot_id, tx_type, qty_boxes, performed_by, note)
  VALUES (p_branch_id, p_order_id, p_product_id, p_lot_id, 'breakage_out', -p_qty_boxes, p_actor_id, p_note);

  INSERT INTO public.branch_expenses (branch_id, expense_type, amount, order_id, description, created_by)
  VALUES (p_branch_id, 'breakage', v_expense_amount, p_order_id, 'Chi phí bể vỡ ' || p_qty_boxes || ' thùng: ' || COALESCE(p_note, ''), p_actor_id);

  INSERT INTO public.audit_logs (branch_id, actor_id, action, table_name, record_id, new_data, reason)
  VALUES (p_branch_id, p_actor_id, 'RECORD_BREAKAGE', 'branch_expenses', p_order_id, jsonb_build_object('qty_boxes', p_qty_boxes, 'expense_amount', v_expense_amount), p_note);
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- E2. Hàm trực tiếp xử lý hoàn hàng (tùy chỉnh % khấu hao, mặc định 20% -> hoàn 80%)
DROP FUNCTION IF EXISTS public.process_return_80_percent(UUID, UUID, UUID, UUID, INTEGER, NUMERIC, UUID, TEXT);
CREATE OR REPLACE FUNCTION public.process_return_80_percent(
  p_branch_id UUID,
  p_order_id UUID,
  p_product_id UUID,
  p_lot_id UUID,
  p_qty_boxes INTEGER,
  p_unit_price NUMERIC,
  p_actor_id UUID,
  p_note TEXT DEFAULT 'Khách hoàn hàng nguyên đai kiện',
  p_fee_percent NUMERIC DEFAULT 20
)
RETURNS VOID AS $$
DECLARE
  v_actor RECORD;
  v_order RECORD;
  v_customer RECORD;
  v_fee_pct NUMERIC(5, 2) := 20;
  v_original NUMERIC(15, 2);
  v_refund_80 NUMERIC(15, 2);
  v_profit_20 NUMERIC(15, 2);
  v_debt NUMERIC(15, 2) := 0;
  v_debt_credit NUMERIC(15, 2) := 0;
  v_order_credit NUMERIC(15, 2) := 0;
  v_rem_credit NUMERIC(15, 2) := 0;
  v_other_order RECORD;
  v_other_alloc NUMERIC(15, 2) := 0;
  v_cash_refund NUMERIC(15, 2) := 0;
BEGIN
  IF auth.uid() IS NOT NULL AND p_actor_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Không khớp danh tính Trưởng chi nhánh';
  END IF;

  SELECT * INTO v_actor
  FROM public.user_profiles
  WHERE id = p_actor_id AND role::text IN ('branch_manager', 'sales') AND is_active = true AND branch_id = p_branch_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Chỉ Trưởng chi nhánh hoặc NVKD mới có quyền duyệt hoàn hàng 80%%';
  END IF;

  IF p_qty_boxes IS NULL OR p_qty_boxes <= 0 THEN
    RAISE EXCEPTION 'Số lượng thùng hoàn phải lớn hơn 0';
  END IF;

  IF p_unit_price IS NULL OR p_unit_price < 0 THEN
    RAISE EXCEPTION 'Đơn giá hoàn hàng không hợp lệ';
  END IF;

  SELECT * INTO v_order
  FROM public.orders
  WHERE id = p_order_id AND branch_id = p_branch_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Không tìm thấy đơn hàng';
  END IF;

  IF v_order.status::text NOT IN ('dispatched', 'in_transit', 'delivered') THEN
    RAISE EXCEPTION 'Chỉ xử lý hoàn hàng 80%% cho đơn hàng đã xuất kho hoặc đã giao (trạng thái hiện tại: %)', v_order.status;
  END IF;

  PERFORM 1
  FROM public.tile_lots
  WHERE id = p_lot_id AND branch_id = p_branch_id AND product_id = p_product_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Không tìm thấy lô gạch liên quan';
  END IF;

  v_fee_pct := COALESCE(p_fee_percent, 20);
  IF v_fee_pct < 0 OR v_fee_pct > 100 THEN
    RAISE EXCEPTION 'Phần trăm khấu hao hoàn hàng phải từ 0%% đến 100%%';
  END IF;

  v_original := p_qty_boxes * p_unit_price;
  v_refund_80 := ROUND(v_original * (100 - v_fee_pct) / 100.0, 0);
  v_profit_20 := v_original - v_refund_80;

  UPDATE public.tile_lots
  SET qty_on_hand = qty_on_hand + p_qty_boxes
  WHERE id = p_lot_id;

  INSERT INTO public.inventory_transactions (branch_id, order_id, product_id, lot_id, tx_type, qty_boxes, performed_by, note)
  VALUES (p_branch_id, p_order_id, p_product_id, p_lot_id, 'return_in', p_qty_boxes, p_actor_id, 'Nhập hoàn hàng: ' || COALESCE(p_note, ''));

  INSERT INTO public.return_records (branch_id, order_id, product_id, lot_id, qty_boxes, original_value, refund_amount_80, profit_fee_20, processed_by, note)
  VALUES (p_branch_id, p_order_id, p_product_id, p_lot_id, p_qty_boxes, v_original, v_refund_80, v_profit_20, p_actor_id, p_note);

  IF v_order.customer_id IS NOT NULL THEN
    SELECT * INTO v_customer
    FROM public.customers
    WHERE id = v_order.customer_id
    FOR UPDATE;

    v_debt := GREATEST(0, COALESCE(v_customer.debt_balance, 0));
    v_debt_credit := LEAST(v_debt, v_refund_80);

    IF v_debt_credit > 0 THEN
      PERFORM set_config('app.allow_debt_mutation', '1', true);
      UPDATE public.customers
      SET debt_balance = GREATEST(0, COALESCE(debt_balance, 0) - v_debt_credit)
      WHERE id = v_order.customer_id;
      PERFORM set_config('app.allow_debt_mutation', '0', true);
    END IF;
  ELSE
    v_debt := GREATEST(0, COALESCE(v_order.total_amount, 0) - COALESCE(v_order.paid_amount, 0));
    v_debt_credit := LEAST(v_debt, v_refund_80);
  END IF;

  IF v_debt_credit > 0 THEN
    v_order_credit := LEAST(
      GREATEST(0, COALESCE(v_order.total_amount, 0) - COALESCE(v_order.paid_amount, 0)),
      v_debt_credit
    );
    IF v_order_credit > 0 THEN
      UPDATE public.orders
      SET paid_amount = LEAST(total_amount, COALESCE(paid_amount, 0) + v_order_credit),
          updated_at = now()
      WHERE id = p_order_id;
    END IF;

    v_rem_credit := v_debt_credit - v_order_credit;
    IF v_rem_credit > 0 AND v_order.customer_id IS NOT NULL THEN
      FOR v_other_order IN
        SELECT id, total_amount, paid_amount
        FROM public.orders
        WHERE branch_id = p_branch_id
          AND customer_id = v_order.customer_id
          AND id <> p_order_id
          AND status::text IN ('dispatched', 'in_transit', 'delivered')
          AND COALESCE(total_amount, 0) > COALESCE(paid_amount, 0)
        ORDER BY created_at ASC, id ASC
        FOR UPDATE
      LOOP
        EXIT WHEN v_rem_credit <= 0;
        v_other_alloc := LEAST(
          v_rem_credit,
          GREATEST(0, COALESCE(v_other_order.total_amount, 0) - COALESCE(v_other_order.paid_amount, 0))
        );
        IF v_other_alloc > 0 THEN
          UPDATE public.orders
          SET paid_amount = LEAST(total_amount, COALESCE(paid_amount, 0) + v_other_alloc),
              updated_at = now()
          WHERE id = v_other_order.id;
          v_rem_credit := v_rem_credit - v_other_alloc;
        END IF;
      END LOOP;
    END IF;
  END IF;

  v_cash_refund := v_refund_80 - v_debt_credit;
  IF v_cash_refund > 0 THEN
    INSERT INTO public.cashflow_transactions (
      branch_id, direction, category, payment_method, amount, order_id, customer_id, note, created_by
    )
    VALUES (
      p_branch_id, 'out', 'return_refund_80', 'bank_transfer', v_cash_refund, p_order_id, v_order.customer_id,
      'Hoàn tiền 80% phần dư sau trừ nợ (giữ lại 20% lợi nhuận)', p_actor_id
    );
  END IF;

  INSERT INTO public.audit_logs (branch_id, actor_id, action, table_name, record_id, new_data, reason)
  VALUES (
    p_branch_id,
    p_actor_id,
    'RETURN_80_PERCENT',
    'return_records',
    p_order_id,
    jsonb_build_object('qty_boxes', p_qty_boxes, 'refund_80', v_refund_80, 'debt_credited', v_debt_credit, 'cash_refunded', v_cash_refund, 'profit_20', v_profit_20),
    p_note
  );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- F. Thu công nợ khách hàng (NVKD thu đơn của mình / Trưởng CN thu mọi đơn)
CREATE OR REPLACE FUNCTION public.collect_customer_debt(
  p_branch_id UUID,
  p_order_id UUID,
  p_customer_id UUID,
  p_amount NUMERIC,
  p_payment_method TEXT,
  p_actor_id UUID,
  p_note TEXT DEFAULT NULL
)
RETURNS VOID AS $$
DECLARE
  v_actor RECORD;
  v_order RECORD;
  v_customer RECORD;
  v_customer_id UUID;
  v_remaining NUMERIC(15, 2) := 0;
  v_method TEXT;
  v_unpaid_order_ids UUID[] := ARRAY[]::UUID[];
  v_unpaid_order_amounts NUMERIC[] := ARRAY[]::NUMERIC[];
  v_order_rem NUMERIC(15, 2) := 0;
  v_total_unpaid_orders NUMERIC(15, 2) := 0;
  v_max_collectible NUMERIC(15, 2) := 0;
  v_alloc_remaining NUMERIC(15, 2) := 0;
  v_alloc NUMERIC(15, 2) := 0;
  v_allocations JSONB := '[]'::JSONB;
  v_idx INTEGER;
BEGIN
  IF auth.uid() IS NOT NULL AND p_actor_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Không khớp danh tính người thu công nợ';
  END IF;

  SELECT * INTO v_actor
  FROM public.user_profiles
  WHERE id = p_actor_id
    AND branch_id = p_branch_id
    AND is_active = true
    AND role::text IN ('sales', 'branch_manager', 'accountant');

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Bạn không có quyền thu công nợ khách hàng';
  END IF;

  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Số tiền thu nợ phải lớn hơn 0';
  END IF;

  v_method := COALESCE(NULLIF(TRIM(COALESCE(p_payment_method, '')), ''), 'bank_transfer');
  IF v_method NOT IN ('cash', 'bank_transfer', 'card') THEN
    RAISE EXCEPTION 'Phương thức thanh toán không hợp lệ';
  END IF;

  IF p_order_id IS NOT NULL THEN
    SELECT * INTO v_order
    FROM public.orders
    WHERE id = p_order_id AND branch_id = p_branch_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Không tìm thấy đơn hàng thuộc chi nhánh';
    END IF;

    IF v_order.status::text NOT IN ('dispatched', 'in_transit', 'delivered') THEN
      RAISE EXCEPTION 'Chỉ thu công nợ cho đơn hàng đã xuất kho hoặc đã giao (trạng thái hiện tại: %)', v_order.status;
    END IF;

    IF v_actor.role = 'sales' AND v_order.sales_id IS DISTINCT FROM p_actor_id THEN
      RAISE EXCEPTION 'NVKD chỉ được thu nợ các đơn hàng do mình phụ trách';
    END IF;

    IF p_customer_id IS NOT NULL AND (v_order.customer_id IS NULL OR p_customer_id IS DISTINCT FROM v_order.customer_id) THEN
      RAISE EXCEPTION 'Khách hàng truyền vào không khớp với khách hàng của đơn hàng';
    END IF;

    v_remaining := GREATEST(0, COALESCE(v_order.total_amount, 0) - COALESCE(v_order.paid_amount, 0));
    IF p_amount > v_remaining THEN
      RAISE EXCEPTION 'Số tiền thu (%) vượt quá dư nợ còn lại của đơn (%)', p_amount, v_remaining;
    END IF;

    v_customer_id := COALESCE(p_customer_id, v_order.customer_id);

    UPDATE public.orders
    SET paid_amount = COALESCE(paid_amount, 0) + p_amount,
        updated_at = now()
    WHERE id = p_order_id;

    v_allocations := jsonb_build_array(
      jsonb_build_object(
        'order_id', p_order_id,
        'allocated_amount', p_amount
      )
    );

    IF v_customer_id IS NOT NULL THEN
      SELECT * INTO v_customer
      FROM public.customers
      WHERE id = v_customer_id AND branch_id = p_branch_id
      FOR UPDATE;

      IF NOT FOUND THEN
        RAISE EXCEPTION 'Không tìm thấy khách hàng thuộc chi nhánh';
      END IF;

      PERFORM set_config('app.allow_debt_mutation', '1', true);
      UPDATE public.customers
      SET debt_balance = GREATEST(0, COALESCE(debt_balance, 0) - p_amount)
      WHERE id = v_customer_id;
      PERFORM set_config('app.allow_debt_mutation', '0', true);
    END IF;
  ELSE
    IF p_customer_id IS NULL THEN
      RAISE EXCEPTION 'Cần chỉ định đơn hàng hoặc khách hàng để thu nợ';
    END IF;
    v_customer_id := p_customer_id;

    -- Khóa các đơn chưa thu đủ theo thứ tự FIFO (created_at ASC, id ASC) trước khi khóa khách hàng để đồng bộ thứ tự khóa
    FOR v_order IN
      SELECT id, total_amount, paid_amount
      FROM public.orders
      WHERE branch_id = p_branch_id
        AND customer_id = v_customer_id
        AND status::text IN ('dispatched', 'in_transit', 'delivered')
        AND COALESCE(total_amount, 0) > COALESCE(paid_amount, 0)
        AND (v_actor.role <> 'sales' OR sales_id = p_actor_id)
      ORDER BY created_at ASC, id ASC
      FOR UPDATE
    LOOP
      v_order_rem := GREATEST(0, COALESCE(v_order.total_amount, 0) - COALESCE(v_order.paid_amount, 0));
      IF v_order_rem > 0 THEN
        v_unpaid_order_ids := array_append(v_unpaid_order_ids, v_order.id);
        v_unpaid_order_amounts := array_append(v_unpaid_order_amounts, v_order_rem);
        v_total_unpaid_orders := v_total_unpaid_orders + v_order_rem;
      END IF;
    END LOOP;

    SELECT * INTO v_customer
    FROM public.customers
    WHERE id = v_customer_id AND branch_id = p_branch_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Không tìm thấy khách hàng thuộc chi nhánh';
    END IF;

    IF v_actor.role = 'sales' AND v_customer.assigned_sales_id IS DISTINCT FROM p_actor_id THEN
      RAISE EXCEPTION 'NVKD chỉ được thu nợ khách hàng do mình phụ trách';
    END IF;

    IF v_actor.role = 'sales' THEN
      v_max_collectible := v_total_unpaid_orders;
    ELSE
      v_max_collectible := GREATEST(COALESCE(v_customer.debt_balance, 0), v_total_unpaid_orders);
    END IF;

    IF p_amount > v_max_collectible THEN
      RAISE EXCEPTION 'Số tiền thu (%) vượt quá dư nợ có thể thu (%)', p_amount, v_max_collectible;
    END IF;

    v_alloc_remaining := p_amount;
    IF array_length(v_unpaid_order_ids, 1) IS NOT NULL THEN
      FOR v_idx IN 1..array_length(v_unpaid_order_ids, 1) LOOP
        EXIT WHEN v_alloc_remaining <= 0;
        v_alloc := LEAST(v_alloc_remaining, v_unpaid_order_amounts[v_idx]);
        IF v_alloc > 0 THEN
          UPDATE public.orders
          SET paid_amount = LEAST(total_amount, COALESCE(paid_amount, 0) + v_alloc),
              updated_at = now()
          WHERE id = v_unpaid_order_ids[v_idx];

          v_alloc_remaining := v_alloc_remaining - v_alloc;
          v_allocations := v_allocations || jsonb_build_array(
            jsonb_build_object(
              'order_id', v_unpaid_order_ids[v_idx],
              'allocated_amount', v_alloc
            )
          );
        END IF;
      END LOOP;
    END IF;

    PERFORM set_config('app.allow_debt_mutation', '1', true);
    UPDATE public.customers
    SET debt_balance = GREATEST(0, COALESCE(debt_balance, 0) - p_amount)
    WHERE id = v_customer_id;
    PERFORM set_config('app.allow_debt_mutation', '0', true);
  END IF;

  INSERT INTO public.cashflow_transactions (
    branch_id, direction, category, payment_method, amount, order_id, customer_id, collected_by, note, created_by
  )
  VALUES (
    p_branch_id,
    'in',
    'debt_collection',
    v_method,
    p_amount,
    p_order_id,
    v_customer_id,
    p_actor_id,
    COALESCE(NULLIF(TRIM(COALESCE(p_note, '')), ''), 'Thu công nợ khách hàng'),
    p_actor_id
  );

  INSERT INTO public.audit_logs (branch_id, actor_id, action, table_name, record_id, new_data, reason)
  VALUES (
    p_branch_id,
    p_actor_id,
    'COLLECT_CUSTOMER_DEBT',
    CASE WHEN p_order_id IS NOT NULL THEN 'orders' ELSE 'customers' END,
    COALESCE(p_order_id, v_customer_id),
    jsonb_build_object(
      'order_id', p_order_id,
      'customer_id', v_customer_id,
      'amount', p_amount,
      'payment_method', v_method,
      'allocated_orders', v_allocations
    ),
    COALESCE(NULLIF(TRIM(COALESCE(p_note, '')), ''), 'Ghi nhận thu công nợ khách hàng')
  );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- G. Ghi nhận chi phí vận hành ngoài đơn (dầu xe, bốc xếp, điện nước, hoa hồng)
CREATE OR REPLACE FUNCTION public.record_operating_expense(
  p_branch_id UUID,
  p_expense_type TEXT,
  p_amount NUMERIC,
  p_description TEXT,
  p_actor_id UUID,
  p_payment_method TEXT DEFAULT 'cash',
  p_expense_date DATE DEFAULT CURRENT_DATE,
  p_order_id UUID DEFAULT NULL
)
RETURNS UUID AS $$
DECLARE
  v_actor RECORD;
  v_method TEXT;
  v_expense_id UUID;
BEGIN
  IF auth.uid() IS NOT NULL AND p_actor_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Không khớp danh tính Trưởng chi nhánh';
  END IF;

  SELECT * INTO v_actor
  FROM public.user_profiles
  WHERE id = p_actor_id AND role::text IN ('branch_manager', 'accountant') AND is_active = true AND branch_id = p_branch_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Chỉ Trưởng chi nhánh hoặc Kế toán mới được nhập chi phí vận hành';
  END IF;

  IF p_expense_type NOT IN ('breakage', 'delivery_fuel', 'loading_labor', 'utilities', 'commission', 'other') THEN
    RAISE EXCEPTION 'Loại chi phí không hợp lệ';
  END IF;

  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Số tiền chi phí phải lớn hơn 0';
  END IF;

  IF NULLIF(TRIM(COALESCE(p_description, '')), '') IS NULL THEN
    RAISE EXCEPTION 'Vui lòng nhập nội dung chi phí';
  END IF;

  v_method := COALESCE(NULLIF(TRIM(COALESCE(p_payment_method, '')), ''), 'cash');
  IF v_method NOT IN ('cash', 'bank_transfer', 'card') THEN
    RAISE EXCEPTION 'Phương thức chi tiền không hợp lệ';
  END IF;

  INSERT INTO public.branch_expenses (
    branch_id, expense_type, amount, order_id, description, created_by, expense_date
  )
  VALUES (
    p_branch_id, p_expense_type, p_amount, p_order_id, TRIM(p_description), p_actor_id, COALESCE(p_expense_date, CURRENT_DATE)
  )
  RETURNING id INTO v_expense_id;

  INSERT INTO public.cashflow_transactions (
    branch_id, direction, category, payment_method, amount, order_id, note, tx_date, created_by
  )
  VALUES (
    p_branch_id, 'out', 'operating_expense', v_method, p_amount, p_order_id, TRIM(p_description), COALESCE(p_expense_date, CURRENT_DATE), p_actor_id
  );

  INSERT INTO public.audit_logs (branch_id, actor_id, action, table_name, record_id, new_data, reason)
  VALUES (
    p_branch_id,
    p_actor_id,
    'RECORD_OPERATING_EXPENSE',
    'branch_expenses',
    v_expense_id,
    jsonb_build_object('expense_type', p_expense_type, 'amount', p_amount, 'payment_method', v_method),
    TRIM(p_description)
  );

  RETURN v_expense_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- H. Nhập hàng loạt tồn kho theo lô (chế độ 'add' nhập thêm hoặc 'overwrite' kiểm kê ghi đè)
DROP FUNCTION IF EXISTS public.bulk_import_tile_lots(UUID, TEXT, JSONB, UUID, TEXT);
CREATE OR REPLACE FUNCTION public.bulk_import_tile_lots(
  p_branch_id UUID,
  p_mode TEXT,
  p_rows JSONB,
  p_actor_id UUID,
  p_note TEXT DEFAULT NULL,
  p_tx_type TEXT DEFAULT NULL
)
RETURNS INTEGER AS $$
DECLARE
  v_actor RECORD;
  v_row JSONB;
  v_product_id UUID;
  v_lot_code TEXT;
  v_shade_tone TEXT;
  v_qty INTEGER;
  v_lot RECORD;
  v_new_qty INTEGER;
  v_delta INTEGER;
  v_add_tx_type TEXT;
  v_tx_type TEXT;
  v_count INTEGER := 0;
BEGIN
  IF auth.uid() IS NOT NULL AND p_actor_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Không khớp danh tính người nhập kho';
  END IF;

  SELECT * INTO v_actor
  FROM public.user_profiles
  WHERE id = p_actor_id
    AND branch_id = p_branch_id
    AND is_active = true
    AND role IN ('warehouse', 'branch_manager');

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Chỉ Thủ kho hoặc Trưởng chi nhánh mới được nhập tồn kho lô';
  END IF;

  IF p_mode NOT IN ('add', 'overwrite') THEN
    RAISE EXCEPTION 'Chế độ nhập kho không hợp lệ (chỉ hỗ trợ add hoặc overwrite)';
  END IF;

  v_add_tx_type := COALESCE(NULLIF(TRIM(COALESCE(p_tx_type, '')), ''), 'import_purchase');
  IF v_add_tx_type NOT IN ('import_purchase', 'import_transfer') THEN
    RAISE EXCEPTION 'Loại giao dịch nhập kho không hợp lệ (chỉ hỗ trợ import_purchase hoặc import_transfer)';
  END IF;

  IF p_rows IS NULL OR jsonb_typeof(p_rows) <> 'array' OR jsonb_array_length(p_rows) = 0 THEN
    RAISE EXCEPTION 'Danh sách lô gạch cần nhập đang trống';
  END IF;

  FOR v_row IN SELECT * FROM jsonb_array_elements(p_rows) LOOP
    v_product_id := NULL;
    IF NULLIF(TRIM(COALESCE(v_row->>'product_id', '')), '') IS NOT NULL THEN
      SELECT id INTO v_product_id
      FROM public.products
      WHERE id = (v_row->>'product_id')::UUID;
    ELSIF NULLIF(TRIM(COALESCE(v_row->>'sku', '')), '') IS NOT NULL THEN
      SELECT id INTO v_product_id
      FROM public.products
      WHERE UPPER(sku) = UPPER(TRIM(v_row->>'sku'));
    END IF;

    IF v_product_id IS NULL THEN
      RAISE EXCEPTION 'Không tìm thấy sản phẩm tương ứng (SKU: %)', COALESCE(v_row->>'sku', v_row->>'product_id', '?');
    END IF;

    v_lot_code := UPPER(TRIM(COALESCE(v_row->>'lot_code', '')));
    IF v_lot_code = '' THEN
      RAISE EXCEPTION 'Thiếu mã lô (lot_code)';
    END IF;

    v_shade_tone := NULLIF(TRIM(COALESCE(v_row->>'shade_tone', '')), '');
    v_qty := COALESCE((v_row->>'qty')::INTEGER, (v_row->>'qty_on_hand')::INTEGER);

    IF v_qty IS NULL OR v_qty < 0 THEN
      RAISE EXCEPTION 'Số lượng lô % không hợp lệ', v_lot_code;
    END IF;

    IF p_mode = 'add' AND v_qty = 0 THEN
      RAISE EXCEPTION 'Số lượng nhập thêm của lô % phải lớn hơn 0', v_lot_code;
    END IF;

    SELECT * INTO v_lot
    FROM public.tile_lots
    WHERE branch_id = p_branch_id
      AND product_id = v_product_id
      AND lot_code = v_lot_code
    FOR UPDATE;

    IF NOT FOUND THEN
      INSERT INTO public.tile_lots (branch_id, product_id, lot_code, shade_tone, qty_on_hand, qty_reserved)
      VALUES (p_branch_id, v_product_id, v_lot_code, v_shade_tone, v_qty, 0)
      RETURNING * INTO v_lot;

      v_delta := v_qty;
      v_tx_type := CASE WHEN p_mode = 'add' THEN v_add_tx_type ELSE 'stocktake_adjust' END;
    ELSE
      IF p_mode = 'add' THEN
        v_new_qty := v_lot.qty_on_hand + v_qty;
        v_delta := v_qty;
        v_tx_type := v_add_tx_type;
      ELSE
        v_new_qty := v_qty;
        IF v_new_qty < v_lot.qty_reserved THEN
          RAISE EXCEPTION 'Số lượng tồn mới (%) nhỏ hơn số đang giữ đơn (%) cho lô %',
            v_new_qty, v_lot.qty_reserved, v_lot_code;
        END IF;
        v_delta := v_qty - v_lot.qty_on_hand;
        v_tx_type := 'stocktake_adjust';
      END IF;

      UPDATE public.tile_lots
      SET qty_on_hand = v_new_qty,
          shade_tone = COALESCE(v_shade_tone, shade_tone)
      WHERE id = v_lot.id;
    END IF;

    INSERT INTO public.inventory_transactions (
      branch_id, product_id, lot_id, tx_type, qty_boxes, performed_by, note
    )
    VALUES (
      p_branch_id,
      v_product_id,
      v_lot.id,
      v_tx_type,
      v_delta,
      p_actor_id,
      COALESCE(
        NULLIF(TRIM(COALESCE(p_note, '')), ''),
        CASE
          WHEN p_mode = 'add' THEN 'Import nhập thêm lô ' || v_lot_code
          ELSE 'Import kiểm kê ghi đè lô ' || v_lot_code
        END
      )
    );

    v_count := v_count + 1;
  END LOOP;

  INSERT INTO public.audit_logs (branch_id, actor_id, action, table_name, new_data, reason)
  VALUES (
    p_branch_id,
    p_actor_id,
    'BULK_IMPORT_TILE_LOTS',
    'tile_lots',
    jsonb_build_object('mode', p_mode, 'tx_type', v_add_tx_type, 'imported_count', v_count),
    COALESCE(NULLIF(TRIM(COALESCE(p_note, '')), ''), 'Import hàng loạt tồn kho lô (' || p_mode || ')')
  );

  RETURN v_count;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- I. Bổ sung sản phẩm mua thêm vào đơn hàng (nguyên tử: giữ kho hoặc xuất bù công nợ tùy trạng thái đơn)
CREATE OR REPLACE FUNCTION public.add_order_addon_item(
  p_order_id UUID,
  p_product_id UUID,
  p_lot_id UUID,
  p_qty_boxes INTEGER,
  p_actor_id UUID
)
RETURNS VOID AS $$
DECLARE
  v_actor_id UUID;
  v_actor RECORD;
  v_order RECORD;
  v_product RECORD;
  v_lot RECORD;
  v_customer_type customer_type := 'homeowner';
  v_unit_price NUMERIC(15, 2);
  v_line_total NUMERIC(15, 2);
  v_extra_weight NUMERIC(10, 2);
BEGIN
  v_actor_id := COALESCE(p_actor_id, auth.uid());
  IF auth.uid() IS NOT NULL AND v_actor_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Không khớp danh tính người bổ sung đơn hàng';
  END IF;

  SELECT * INTO v_actor
  FROM public.user_profiles
  WHERE id = v_actor_id AND is_active = true;

  IF NOT FOUND OR v_actor.role NOT IN ('sales', 'branch_manager') THEN
    RAISE EXCEPTION 'Bạn không có quyền bổ sung gạch vào đơn hàng';
  END IF;

  IF p_qty_boxes IS NULL OR p_qty_boxes <= 0 THEN
    RAISE EXCEPTION 'Số lượng thùng mua thêm phải lớn hơn 0';
  END IF;

  SELECT * INTO v_order
  FROM public.orders
  WHERE id = p_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Không tìm thấy đơn hàng';
  END IF;

  IF v_order.branch_id IS DISTINCT FROM v_actor.branch_id THEN
    RAISE EXCEPTION 'Đơn hàng không thuộc chi nhánh của bạn';
  END IF;

  IF v_actor.role = 'sales' AND v_order.sales_id IS DISTINCT FROM v_actor_id THEN
    RAISE EXCEPTION 'NVKD chỉ được bổ sung vào đơn hàng do mình phụ trách';
  END IF;

  IF v_order.status::text = 'cancelled' THEN
    RAISE EXCEPTION 'Không thể bổ sung gạch vào đơn hàng đã hủy';
  END IF;

  IF v_actor.role = 'sales' AND v_order.status::text NOT IN ('draft_ai', 'pending_warehouse') THEN
    RAISE EXCEPTION 'Đơn hàng đã xuất kho; NVKD vui lòng tạo đơn hàng bổ sung mới hoặc nhờ Trưởng chi nhánh xử lý';
  END IF;

  SELECT * INTO v_product
  FROM public.products
  WHERE id = p_product_id AND is_active = true;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Sản phẩm không tồn tại hoặc đã ngưng kinh doanh';
  END IF;

  SELECT * INTO v_lot
  FROM public.tile_lots
  WHERE id = p_lot_id
    AND branch_id = v_order.branch_id
    AND product_id = p_product_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Không tìm thấy lô gạch hợp lệ tại chi nhánh';
  END IF;

  IF (v_lot.qty_on_hand - v_lot.qty_reserved) < p_qty_boxes THEN
    RAISE EXCEPTION 'Tồn kho khả dụng lô % chỉ còn % thùng, không đủ bổ sung % thùng',
      v_lot.lot_code, GREATEST(0, v_lot.qty_on_hand - v_lot.qty_reserved), p_qty_boxes;
  END IF;

  IF v_order.customer_id IS NOT NULL THEN
    SELECT customer_type INTO v_customer_type
    FROM public.customers
    WHERE id = v_order.customer_id;
    v_customer_type := COALESCE(v_customer_type, 'homeowner');
  END IF;

  v_unit_price := CASE
    WHEN v_order.invoice_type = 'store' OR v_customer_type IN ('contractor', 'designer', 'project') THEN v_product.contractor_price
    ELSE v_product.retail_price
  END;
  v_line_total := ROUND(p_qty_boxes * v_unit_price, 0);
  v_extra_weight := p_qty_boxes * COALESCE(v_product.weight_kg_per_box, 0);

  IF v_order.status::text IN ('draft_ai', 'pending_warehouse') THEN
    UPDATE public.tile_lots
    SET qty_reserved = qty_reserved + p_qty_boxes
    WHERE id = p_lot_id;
  ELSE
    UPDATE public.tile_lots
    SET qty_on_hand = qty_on_hand - p_qty_boxes
    WHERE id = p_lot_id;

    INSERT INTO public.inventory_transactions (
      branch_id, order_id, product_id, lot_id, tx_type, qty_boxes, performed_by, note
    )
    VALUES (
      v_order.branch_id,
      p_order_id,
      p_product_id,
      p_lot_id,
      'export_sale',
      -p_qty_boxes,
      v_actor_id,
      'Khách mua thêm vào đơn ' || v_order.order_code
    );

    IF v_order.customer_id IS NOT NULL AND v_line_total > 0 THEN
      PERFORM set_config('app.allow_debt_mutation', '1', true);
      UPDATE public.customers
      SET debt_balance = COALESCE(debt_balance, 0) + v_line_total
      WHERE id = v_order.customer_id;
      PERFORM set_config('app.allow_debt_mutation', '0', true);
    END IF;
  END IF;

  INSERT INTO public.order_items (
    order_id, product_id, lot_id, qty_boxes, unit_price, line_total, item_type
  )
  VALUES (
    p_order_id, p_product_id, p_lot_id, p_qty_boxes, v_unit_price, v_line_total, 'addon'
  );

  UPDATE public.orders
  SET total_amount = COALESCE(total_amount, 0) + v_line_total,
      total_weight_kg = COALESCE(total_weight_kg, 0) + v_extra_weight,
      updated_at = now()
  WHERE id = p_order_id;

  INSERT INTO public.audit_logs (branch_id, actor_id, action, table_name, record_id, new_data, reason)
  VALUES (
    v_order.branch_id,
    v_actor_id,
    'ADD_ORDER_ADDON',
    'orders',
    p_order_id,
    jsonb_build_object(
      'product_id', p_product_id,
      'lot_id', p_lot_id,
      'qty_boxes', p_qty_boxes,
      'unit_price', v_unit_price,
      'line_total', v_line_total
    ),
    'Bổ sung +' || p_qty_boxes || ' thùng ' || v_product.sku || ' vào đơn ' || v_order.order_code
  );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- J. Thủ kho / Trưởng CN kiểm kê điều chỉnh tồn lô (hỗ trợ hạch toán bể vỡ theo giá vốn bảo mật)
CREATE OR REPLACE FUNCTION public.warehouse_stocktake_adjust(
  p_branch_id UUID,
  p_lot_id UUID,
  p_actual_qty INTEGER,
  p_is_breakage BOOLEAN,
  p_actor_id UUID,
  p_reason TEXT DEFAULT 'Kiểm kê thực tế'
)
RETURNS VOID AS $$
DECLARE
  v_actor_id UUID;
  v_actor RECORD;
  v_lot RECORD;
  v_diff INTEGER;
  v_is_breakage BOOLEAN;
  v_tx_type TEXT;
  v_broken_boxes INTEGER := 0;
  v_cost_price NUMERIC(15, 2) := 0;
  v_expense_amount NUMERIC(15, 2) := 0;
  v_clean_reason TEXT;
BEGIN
  v_actor_id := COALESCE(p_actor_id, auth.uid());
  IF auth.uid() IS NOT NULL AND v_actor_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Không khớp danh tính người kiểm kê';
  END IF;

  SELECT * INTO v_actor
  FROM public.user_profiles
  WHERE id = v_actor_id
    AND branch_id = p_branch_id
    AND is_active = true
    AND role IN ('warehouse', 'branch_manager');

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Chỉ Thủ kho hoặc Trưởng chi nhánh mới được kiểm kê điều chỉnh tồn kho';
  END IF;

  IF p_actual_qty IS NULL OR p_actual_qty < 0 THEN
    RAISE EXCEPTION 'Số lượng kiểm kê thực tế không được âm';
  END IF;

  SELECT * INTO v_lot
  FROM public.tile_lots
  WHERE id = p_lot_id AND branch_id = p_branch_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Không tìm thấy lô gạch tại chi nhánh';
  END IF;

  IF p_actual_qty < v_lot.qty_reserved THEN
    RAISE EXCEPTION 'Tồn thực tế (%) không thể thấp hơn số lượng đang giữ cho đơn (% thùng)',
      p_actual_qty, v_lot.qty_reserved;
  END IF;

  v_diff := p_actual_qty - v_lot.qty_on_hand;
  v_is_breakage := COALESCE(p_is_breakage, false) AND v_diff < 0;
  v_tx_type := CASE WHEN v_is_breakage THEN 'breakage_out' ELSE 'stocktake_adjust' END;
  v_clean_reason := COALESCE(
    NULLIF(TRIM(COALESCE(p_reason, '')), ''),
    CASE
      WHEN v_is_breakage THEN 'Hao hụt bể vỡ tại kho lô ' || v_lot.lot_code
      ELSE 'Kiểm kê thực tế lô ' || v_lot.lot_code
    END
  );

  UPDATE public.tile_lots
  SET qty_on_hand = p_actual_qty
  WHERE id = p_lot_id;

  INSERT INTO public.inventory_transactions (
    branch_id, product_id, lot_id, tx_type, qty_boxes, performed_by, note
  )
  VALUES (
    p_branch_id,
    v_lot.product_id,
    v_lot.id,
    v_tx_type,
    v_diff,
    v_actor_id,
    v_clean_reason
  );

  IF v_is_breakage THEN
    v_broken_boxes := ABS(v_diff);
    SELECT COALESCE(cost_price, 0) INTO v_cost_price
    FROM public.product_costs
    WHERE product_id = v_lot.product_id;

    v_expense_amount := COALESCE(v_cost_price, 0) * v_broken_boxes;

    INSERT INTO public.branch_expenses (
      branch_id, expense_type, amount, order_id, description, created_by
    )
    VALUES (
      p_branch_id,
      'breakage',
      v_expense_amount,
      NULL,
      'Bể vỡ tại kho ' || v_broken_boxes || ' thùng (' || v_lot.lot_code || '): ' || v_clean_reason,
      v_actor_id
    );
  END IF;

  INSERT INTO public.audit_logs (branch_id, actor_id, action, table_name, record_id, new_data, reason)
  VALUES (
    p_branch_id,
    v_actor_id,
    CASE WHEN v_is_breakage THEN 'WAREHOUSE_STOCKTAKE_BREAKAGE' ELSE 'WAREHOUSE_STOCKTAKE_ADJUST' END,
    'tile_lots',
    v_lot.id,
    jsonb_build_object(
      'lot_code', v_lot.lot_code,
      'previous_qty', v_lot.qty_on_hand,
      'actual_qty', p_actual_qty,
      'diff', v_diff,
      'is_breakage', v_is_breakage,
      'expense_amount', v_expense_amount
    ),
    v_clean_reason
  );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- K. Trưởng chi nhánh tự tạo, chọn hoặc cập nhật mã chi nhánh ngay trên web
CREATE OR REPLACE FUNCTION public.setup_or_update_branch(
  p_actor_id UUID,
  p_branch_id UUID DEFAULT NULL,
  p_code TEXT DEFAULT '',
  p_name TEXT DEFAULT '',
  p_address TEXT DEFAULT NULL,
  p_phone TEXT DEFAULT NULL,
  p_monthly_target NUMERIC DEFAULT 0
)
RETURNS UUID AS $$
DECLARE
  v_actor RECORD;
  v_code TEXT;
  v_name TEXT;
  v_target NUMERIC(15, 2);
  v_branch_id UUID;
BEGIN
  IF auth.uid() IS NOT NULL AND p_actor_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Không khớp danh tính người dùng';
  END IF;

  SELECT * INTO v_actor
  FROM public.user_profiles
  WHERE id = p_actor_id AND role = 'branch_manager' AND is_active = true;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Chỉ Trưởng chi nhánh mới được thiết lập hoặc chỉnh sửa mã chi nhánh';
  END IF;

  v_code := UPPER(TRIM(COALESCE(p_code, '')));
  v_name := TRIM(COALESCE(p_name, ''));
  v_target := GREATEST(0, COALESCE(p_monthly_target, 0));

  IF p_branch_id IS NOT NULL AND v_code = '' AND v_name = '' THEN
    SELECT id, code, name, COALESCE(monthly_target, 0)
    INTO v_branch_id, v_code, v_name, v_target
    FROM public.branches
    WHERE id = p_branch_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Không tìm thấy chi nhánh đã chọn';
    END IF;
  ELSIF p_branch_id IS NOT NULL THEN
    IF v_code = '' OR v_name = '' THEN
      RAISE EXCEPTION 'Vui lòng nhập đầy đủ Mã chi nhánh và Tên chi nhánh';
    END IF;

    IF EXISTS (SELECT 1 FROM public.branches WHERE code = v_code AND id <> p_branch_id) THEN
      RAISE EXCEPTION 'Mã chi nhánh % đã được chi nhánh khác sử dụng', v_code;
    END IF;

    UPDATE public.branches
    SET code = v_code,
        name = v_name,
        address = NULLIF(TRIM(COALESCE(p_address, '')), ''),
        phone = NULLIF(TRIM(COALESCE(p_phone, '')), ''),
        monthly_target = v_target
    WHERE id = p_branch_id
    RETURNING id INTO v_branch_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Không tìm thấy chi nhánh cần cập nhật';
    END IF;
  ELSE
    IF v_code = '' OR v_name = '' THEN
      RAISE EXCEPTION 'Vui lòng nhập đầy đủ Mã chi nhánh và Tên chi nhánh';
    END IF;

    INSERT INTO public.branches (code, name, address, phone, monthly_target)
    VALUES (
      v_code,
      v_name,
      NULLIF(TRIM(COALESCE(p_address, '')), ''),
      NULLIF(TRIM(COALESCE(p_phone, '')), ''),
      v_target
    )
    ON CONFLICT (code) DO UPDATE
    SET name = EXCLUDED.name,
        address = COALESCE(EXCLUDED.address, public.branches.address),
        phone = COALESCE(EXCLUDED.phone, public.branches.phone),
        monthly_target = CASE
          WHEN EXCLUDED.monthly_target > 0 THEN EXCLUDED.monthly_target
          ELSE public.branches.monthly_target
        END
    RETURNING id INTO v_branch_id;
  END IF;

  UPDATE public.user_profiles
  SET branch_id = v_branch_id,
      updated_at = now()
  WHERE id = p_actor_id;

  INSERT INTO public.audit_logs (branch_id, actor_id, action, table_name, record_id, new_data, reason)
  VALUES (
    v_branch_id,
    p_actor_id,
    'SETUP_OR_UPDATE_BRANCH',
    'branches',
    v_branch_id,
    jsonb_build_object('code', v_code, 'name', v_name, 'monthly_target', v_target),
    'Trưởng chi nhánh cập nhật mã chi nhánh trực tiếp trên web'
  );

  RETURN v_branch_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- L. Xóa hoặc ngừng kinh doanh mã gạch (an toàn khóa ngoại nếu đã có đơn hàng lịch sử)
CREATE OR REPLACE FUNCTION public.delete_or_archive_tile_product(
  p_product_id UUID,
  p_actor_id UUID
)
RETURNS TEXT AS $$
DECLARE
  v_actor RECORD;
  v_prod RECORD;
  v_has_history BOOLEAN := false;
BEGIN
  IF auth.uid() IS NOT NULL AND p_actor_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Không khớp danh tính người thao tác';
  END IF;

  SELECT * INTO v_actor
  FROM public.user_profiles
  WHERE id = p_actor_id AND role = 'branch_manager' AND is_active = true;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Chỉ Trưởng chi nhánh mới được xóa mã gạch';
  END IF;

  SELECT * INTO v_prod
  FROM public.products
  WHERE id = p_product_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Không tìm thấy mã gạch cần xóa';
  END IF;

  SELECT (
    EXISTS (SELECT 1 FROM public.tile_lots WHERE product_id = p_product_id)
    OR EXISTS (SELECT 1 FROM public.order_items WHERE product_id = p_product_id)
    OR EXISTS (SELECT 1 FROM public.inventory_transactions WHERE product_id = p_product_id)
    OR EXISTS (SELECT 1 FROM public.return_records WHERE product_id = p_product_id)
    OR EXISTS (SELECT 1 FROM public.adjustment_requests WHERE product_id = p_product_id)
  ) INTO v_has_history;

  IF v_has_history THEN
    UPDATE public.products
    SET is_active = false
    WHERE id = p_product_id;

    INSERT INTO public.audit_logs (branch_id, actor_id, action, table_name, record_id, new_data, reason)
    VALUES (
      v_actor.branch_id,
      p_actor_id,
      'ARCHIVE_PRODUCT',
      'products',
      p_product_id,
      jsonb_build_object('sku', v_prod.sku, 'is_active', false),
      'Chuyển mã gạch ' || v_prod.sku || ' sang Ngừng bán (đã có lịch sử đơn/kho)'
    );

    RETURN 'archived';
  END IF;

  DELETE FROM public.products WHERE id = p_product_id;

  INSERT INTO public.audit_logs (branch_id, actor_id, action, table_name, record_id, old_data, reason)
  VALUES (
    v_actor.branch_id,
    p_actor_id,
    'DELETE_PRODUCT',
    'products',
    p_product_id,
    jsonb_build_object('sku', v_prod.sku, 'name', v_prod.name),
    'Xóa vĩnh viễn mã gạch ' || v_prod.sku
  );

  RETURN 'deleted';
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- M. Trưởng chi nhánh thêm mới / kích hoạt / cấp quyền trước nhân sự theo Email Google
CREATE OR REPLACE FUNCTION public.add_or_invite_branch_staff(
  p_branch_id UUID,
  p_actor_id UUID,
  p_email TEXT,
  p_full_name TEXT,
  p_role user_role DEFAULT 'sales',
  p_phone TEXT DEFAULT NULL,
  p_monthly_sales_target NUMERIC DEFAULT 0,
  p_vehicle_plate TEXT DEFAULT NULL,
  p_vehicle_capacity_kg NUMERIC DEFAULT 1500,
  p_invitation_id UUID DEFAULT NULL
)
RETURNS JSONB AS $$
DECLARE
  v_actor RECORD;
  v_existing RECORD;
  v_auth_user RECORD;
  v_email TEXT;
  v_full_name TEXT;
  v_phone TEXT;
  v_target NUMERIC(15, 2);
  v_plate TEXT;
  v_capacity NUMERIC(10, 2);
  v_inv_id UUID;
BEGIN
  IF auth.uid() IS NOT NULL AND p_actor_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Không khớp danh tính người thao tác';
  END IF;

  SELECT * INTO v_actor
  FROM public.user_profiles
  WHERE id = p_actor_id AND role = 'branch_manager' AND is_active = true;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Chỉ Trưởng chi nhánh mới được thêm hoặc cấp quyền nhân sự';
  END IF;

  IF p_branch_id IS NULL OR v_actor.branch_id IS DISTINCT FROM p_branch_id THEN
    RAISE EXCEPTION 'Không đúng chi nhánh đang quản lý';
  END IF;

  v_email := LOWER(TRIM(COALESCE(p_email, '')));
  v_full_name := TRIM(COALESCE(p_full_name, ''));
  v_phone := NULLIF(TRIM(COALESCE(p_phone, '')), '');

  IF v_full_name = '' THEN
    RAISE EXCEPTION 'Vui lòng nhập họ và tên nhân sự';
  END IF;

  IF v_email = '' OR position('@' IN v_email) <= 1 THEN
    RAISE EXCEPTION 'Vui lòng nhập địa chỉ email Google hợp lệ';
  END IF;

  IF p_role IS NULL OR p_role = 'pending' THEN
    RAISE EXCEPTION 'Vui lòng chọn vai trò chính thức cho nhân sự';
  END IF;

  v_target := CASE
    WHEN p_role IN ('sales', 'branch_manager') THEN GREATEST(0, COALESCE(p_monthly_sales_target, 0))
    ELSE 0
  END;
  v_plate := CASE
    WHEN p_role = 'driver' THEN NULLIF(TRIM(COALESCE(p_vehicle_plate, '')), '')
    ELSE NULL
  END;
  v_capacity := CASE
    WHEN p_role = 'driver' THEN COALESCE(NULLIF(GREATEST(0, COALESCE(p_vehicle_capacity_kg, 0)), 0), 1500)
    ELSE 1500
  END;

  -- 1. Kiểm tra xem email này đã có tài khoản user_profiles chưa
  SELECT * INTO v_existing
  FROM public.user_profiles
  WHERE LOWER(TRIM(email)) = v_email
  LIMIT 1
  FOR UPDATE;

  IF FOUND THEN
    IF v_existing.id = p_actor_id THEN
      RAISE EXCEPTION 'Email này là tài khoản Trưởng chi nhánh đang đăng nhập của bạn.';
    END IF;

    IF v_existing.branch_id = p_branch_id AND v_existing.role <> 'pending' AND v_existing.is_active = true THEN
      RAISE EXCEPTION 'Nhân sự với email này đang hoạt động trong chi nhánh. Vui lòng dùng nút Chỉnh sửa để cập nhật.';
    END IF;

    UPDATE public.user_profiles
    SET branch_id = p_branch_id,
        full_name = v_full_name,
        phone = v_phone,
        role = p_role,
        monthly_sales_target = v_target,
        vehicle_plate = v_plate,
        vehicle_capacity_kg = v_capacity,
        is_active = true,
        updated_at = now()
    WHERE id = v_existing.id;

    DELETE FROM public.staff_invitations WHERE LOWER(TRIM(email)) = v_email;

    INSERT INTO public.audit_logs (branch_id, actor_id, action, table_name, record_id, new_data, reason)
    VALUES (
      p_branch_id,
      p_actor_id,
      'ADD_ACTIVATE_STAFF',
      'user_profiles',
      v_existing.id,
      jsonb_build_object('email', v_email, 'full_name', v_full_name, 'role', p_role),
      'Trưởng chi nhánh thêm & kích hoạt tài khoản nhân sự ' || v_email
    );

    RETURN jsonb_build_object('status', 'activated', 'id', v_existing.id, 'email', v_email);
  END IF;

  -- 2. Kiểm tra trường hợp auth.users tồn tại nhưng chưa có dòng user_profiles
  SELECT id, raw_user_meta_data INTO v_auth_user
  FROM auth.users
  WHERE LOWER(TRIM(email)) = v_email
  LIMIT 1;

  IF FOUND THEN
    INSERT INTO public.user_profiles (
      id, branch_id, full_name, email, avatar_url, phone, role,
      monthly_sales_target, vehicle_plate, vehicle_capacity_kg, is_active
    )
    VALUES (
      v_auth_user.id,
      p_branch_id,
      v_full_name,
      v_email,
      v_auth_user.raw_user_meta_data->>'avatar_url',
      v_phone,
      p_role,
      v_target,
      v_plate,
      v_capacity,
      true
    );

    DELETE FROM public.staff_invitations WHERE LOWER(TRIM(email)) = v_email;

    INSERT INTO public.audit_logs (branch_id, actor_id, action, table_name, record_id, new_data, reason)
    VALUES (
      p_branch_id,
      p_actor_id,
      'ADD_ACTIVATE_STAFF',
      'user_profiles',
      v_auth_user.id,
      jsonb_build_object('email', v_email, 'full_name', v_full_name, 'role', p_role),
      'Trưởng chi nhánh thêm & kích hoạt tài khoản nhân sự ' || v_email
    );

    RETURN jsonb_build_object('status', 'activated', 'id', v_auth_user.id, 'email', v_email);
  END IF;

  -- 3. Chưa từng đăng nhập Google -> lưu lời mời / cấp quyền trước
  IF p_invitation_id IS NOT NULL THEN
    IF EXISTS (
      SELECT 1 FROM public.staff_invitations
      WHERE LOWER(TRIM(email)) = v_email AND id <> p_invitation_id
    ) THEN
      RAISE EXCEPTION 'Email này đã được gán cho một nhân sự chờ kích hoạt khác.';
    END IF;

    UPDATE public.staff_invitations
    SET email = v_email,
        full_name = v_full_name,
        phone = v_phone,
        role = p_role,
        monthly_sales_target = v_target,
        vehicle_plate = v_plate,
        vehicle_capacity_kg = v_capacity,
        updated_at = now()
    WHERE id = p_invitation_id AND branch_id = p_branch_id
    RETURNING id INTO v_inv_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Không tìm thấy thông tin nhân sự chờ đăng nhập cần cập nhật.';
    END IF;

    INSERT INTO public.audit_logs (branch_id, actor_id, action, table_name, record_id, new_data, reason)
    VALUES (
      p_branch_id,
      p_actor_id,
      'UPDATE_STAFF_INVITATION',
      'staff_invitations',
      v_inv_id,
      jsonb_build_object('email', v_email, 'full_name', v_full_name, 'role', p_role),
      'Cập nhật thông tin cấp quyền trước cho ' || v_email
    );

    RETURN jsonb_build_object('status', 'updated_invitation', 'id', v_inv_id, 'email', v_email);
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.staff_invitations
    WHERE LOWER(TRIM(email)) = v_email
  ) THEN
    RAISE EXCEPTION 'Email này đã có trong danh sách chờ đăng nhập Google. Vui lòng bấm Sửa trên thẻ tương ứng.';
  END IF;

  INSERT INTO public.staff_invitations (
    branch_id, email, full_name, phone, role,
    monthly_sales_target, vehicle_plate, vehicle_capacity_kg, invited_by
  )
  VALUES (
    p_branch_id, v_email, v_full_name, v_phone, p_role,
    v_target, v_plate, v_capacity, p_actor_id
  )
  RETURNING id INTO v_inv_id;

  INSERT INTO public.audit_logs (branch_id, actor_id, action, table_name, record_id, new_data, reason)
  VALUES (
    p_branch_id,
    p_actor_id,
    'INVITE_BRANCH_STAFF',
    'staff_invitations',
    v_inv_id,
    jsonb_build_object('email', v_email, 'full_name', v_full_name, 'role', p_role),
    'Thêm mới nhân sự (cấp quyền trước khi đăng nhập Google): ' || v_email
  );

  RETURN jsonb_build_object('status', 'invited', 'id', v_inv_id, 'email', v_email);
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

CREATE OR REPLACE FUNCTION public.delete_staff_invitation(
  p_invitation_id UUID,
  p_actor_id UUID
)
RETURNS VOID AS $$
DECLARE
  v_actor RECORD;
  v_email TEXT;
BEGIN
  IF auth.uid() IS NOT NULL AND p_actor_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Không khớp danh tính người thao tác';
  END IF;

  SELECT * INTO v_actor
  FROM public.user_profiles
  WHERE id = p_actor_id AND role = 'branch_manager' AND is_active = true;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Chỉ Trưởng chi nhánh mới được thu hồi lời mời nhân sự';
  END IF;

  DELETE FROM public.staff_invitations
  WHERE id = p_invitation_id AND branch_id = v_actor.branch_id
  RETURNING email INTO v_email;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Không tìm thấy lời mời nhân sự cần xóa';
  END IF;

  INSERT INTO public.audit_logs (branch_id, actor_id, action, table_name, record_id, old_data, reason)
  VALUES (
    v_actor.branch_id,
    p_actor_id,
    'DELETE_STAFF_INVITATION',
    'staff_invitations',
    p_invitation_id,
    jsonb_build_object('email', v_email),
    'Thu hồi quyền đăng nhập cấp trước của ' || v_email
  );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

CREATE OR REPLACE FUNCTION public.claim_my_staff_invitation()
RETURNS BOOLEAN AS $$
DECLARE
  v_uid UUID;
  v_auth_user RECORD;
  v_invite RECORD;
  v_existing RECORD;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RETURN false;
  END IF;

  SELECT id, email, raw_user_meta_data INTO v_auth_user
  FROM auth.users
  WHERE id = v_uid;

  IF NOT FOUND OR v_auth_user.email IS NULL THEN
    RETURN false;
  END IF;

  SELECT * INTO v_invite
  FROM public.staff_invitations
  WHERE LOWER(TRIM(email)) = LOWER(TRIM(v_auth_user.email))
  LIMIT 1
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN false;
  END IF;

  SELECT * INTO v_existing
  FROM public.user_profiles
  WHERE id = v_uid
  FOR UPDATE;

  IF FOUND AND v_existing.role <> 'pending' AND v_existing.branch_id IS NOT NULL THEN
    RETURN false;
  END IF;

  INSERT INTO public.user_profiles (
    id, branch_id, full_name, email, avatar_url, phone, role,
    monthly_sales_target, vehicle_plate, vehicle_capacity_kg, is_active
  )
  VALUES (
    v_uid,
    v_invite.branch_id,
    COALESCE(
      NULLIF(TRIM(v_invite.full_name), ''),
      v_auth_user.raw_user_meta_data->>'full_name',
      v_auth_user.raw_user_meta_data->>'name',
      split_part(v_auth_user.email, '@', 1)
    ),
    LOWER(TRIM(v_auth_user.email)),
    v_auth_user.raw_user_meta_data->>'avatar_url',
    v_invite.phone,
    v_invite.role,
    COALESCE(v_invite.monthly_sales_target, 0),
    v_invite.vehicle_plate,
    COALESCE(v_invite.vehicle_capacity_kg, 1500),
    true
  )
  ON CONFLICT (id) DO UPDATE SET
    branch_id = EXCLUDED.branch_id,
    full_name = COALESCE(NULLIF(TRIM(EXCLUDED.full_name), ''), public.user_profiles.full_name),
    phone = COALESCE(EXCLUDED.phone, public.user_profiles.phone),
    role = EXCLUDED.role,
    monthly_sales_target = EXCLUDED.monthly_sales_target,
    vehicle_plate = EXCLUDED.vehicle_plate,
    vehicle_capacity_kg = EXCLUDED.vehicle_capacity_kg,
    is_active = true,
    updated_at = now();

  DELETE FROM public.staff_invitations WHERE id = v_invite.id;

  INSERT INTO public.audit_logs (branch_id, actor_id, action, table_name, record_id, new_data, reason)
  VALUES (
    v_invite.branch_id,
    v_uid,
    'CLAIM_STAFF_INVITATION',
    'user_profiles',
    v_uid,
    jsonb_build_object('email', LOWER(TRIM(v_auth_user.email)), 'role', v_invite.role),
    'Nhân sự nhận quyền tự động khi đăng nhập Google lần đầu'
  );

  RETURN true;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- N. Thiết lập chỉ tiêu doanh số từng tháng cho Chi nhánh & NVKD (Trưởng chi nhánh)
CREATE OR REPLACE FUNCTION public.upsert_monthly_sales_targets(
  p_branch_id UUID,
  p_actor_id UUID,
  p_target_month TEXT,
  p_branch_target NUMERIC DEFAULT 0,
  p_sales_targets JSONB DEFAULT '[]'::JSONB
)
RETURNS INTEGER AS $$
DECLARE
  v_actor RECORD;
  v_item JSONB;
  v_sales_id UUID;
  v_amount NUMERIC(15, 2);
  v_branch_amount NUMERIC(15, 2);
  v_current_ym TEXT;
  v_count INTEGER := 0;
BEGIN
  IF auth.uid() IS NOT NULL AND p_actor_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Không khớp danh tính người thiết lập chỉ tiêu';
  END IF;

  SELECT * INTO v_actor
  FROM public.user_profiles
  WHERE id = p_actor_id AND role = 'branch_manager' AND is_active = true AND branch_id = p_branch_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Chỉ Trưởng chi nhánh mới được đặt chỉ tiêu doanh số theo tháng';
  END IF;

  IF COALESCE(p_target_month, '') !~ '^\d{4}-\d{2}$' THEN
    RAISE EXCEPTION 'Định dạng tháng chỉ tiêu phải là YYYY-MM';
  END IF;

  v_branch_amount := GREATEST(0, COALESCE(p_branch_target, 0));
  v_current_ym := to_char(now() AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM');

  DELETE FROM public.monthly_sales_targets
  WHERE branch_id = p_branch_id
    AND target_month = p_target_month
    AND sales_id IS NULL;

  INSERT INTO public.monthly_sales_targets (branch_id, target_month, sales_id, target_amount, updated_by, updated_at)
  VALUES (p_branch_id, p_target_month, NULL, v_branch_amount, p_actor_id, now());

  IF p_target_month = v_current_ym THEN
    UPDATE public.branches
    SET monthly_target = v_branch_amount
    WHERE id = p_branch_id;
  END IF;

  IF p_sales_targets IS NOT NULL AND jsonb_typeof(p_sales_targets) = 'array' THEN
    FOR v_item IN SELECT * FROM jsonb_array_elements(p_sales_targets)
    LOOP
      v_sales_id := (v_item->>'sales_id')::UUID;
      v_amount := GREATEST(0, COALESCE((v_item->>'target_amount')::NUMERIC, 0));
      IF v_sales_id IS NOT NULL THEN
        DELETE FROM public.monthly_sales_targets
        WHERE branch_id = p_branch_id
          AND target_month = p_target_month
          AND sales_id = v_sales_id;

        INSERT INTO public.monthly_sales_targets (branch_id, target_month, sales_id, target_amount, updated_by, updated_at)
        VALUES (p_branch_id, p_target_month, v_sales_id, v_amount, p_actor_id, now());

        IF p_target_month = v_current_ym THEN
          UPDATE public.user_profiles
          SET monthly_sales_target = v_amount,
              updated_at = now()
          WHERE id = v_sales_id AND branch_id = p_branch_id;
        END IF;

        v_count := v_count + 1;
      END IF;
    END LOOP;
  END IF;

  INSERT INTO public.audit_logs (branch_id, actor_id, action, table_name, new_data, reason)
  VALUES (
    p_branch_id,
    p_actor_id,
    'UPSERT_MONTHLY_TARGETS',
    'monthly_sales_targets',
    jsonb_build_object('target_month', p_target_month, 'branch_target', v_branch_amount, 'sales_count', v_count),
    'Cập nhật chỉ tiêu tháng ' || p_target_month || ' cho chi nhánh và NVKD'
  );

  RETURN v_count + 1;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- O. Kế toán / Trưởng CN duyệt hoặc từ chối Đề nghị chi của nhân sự
CREATE OR REPLACE FUNCTION public.review_expense_request(
  p_request_id UUID,
  p_actor_id UUID,
  p_approved BOOLEAN,
  p_review_note TEXT DEFAULT NULL
)
RETURNS VOID AS $$
DECLARE
  v_actor RECORD;
  v_req RECORD;
  v_method TEXT;
  v_expense_id UUID;
BEGIN
  IF auth.uid() IS NOT NULL AND p_actor_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Không khớp danh tính người duyệt chi';
  END IF;

  SELECT * INTO v_actor
  FROM public.user_profiles
  WHERE id = p_actor_id
    AND role::text IN ('accountant', 'branch_manager')
    AND is_active = true;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Chỉ Kế toán hoặc Trưởng chi nhánh mới được duyệt yêu cầu chi';
  END IF;

  SELECT * INTO v_req
  FROM public.expense_requests
  WHERE id = p_request_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Không tìm thấy yêu cầu chi cần xử lý';
  END IF;

  IF v_req.branch_id IS DISTINCT FROM v_actor.branch_id THEN
    RAISE EXCEPTION 'Yêu cầu chi không thuộc chi nhánh của bạn';
  END IF;

  IF v_req.status <> 'pending' THEN
    RAISE EXCEPTION 'Yêu cầu chi này đã được xử lý trước đó';
  END IF;

  UPDATE public.expense_requests
  SET status = CASE WHEN p_approved THEN 'approved' ELSE 'rejected' END,
      reviewed_by = p_actor_id,
      review_note = NULLIF(TRIM(COALESCE(p_review_note, '')), ''),
      reviewed_at = now()
  WHERE id = p_request_id;

  IF p_approved THEN
    v_method := CASE WHEN v_req.payment_method = 'bank_transfer' THEN 'bank_transfer' ELSE 'cash' END;

    INSERT INTO public.branch_expenses (
      branch_id, expense_type, amount, description, created_by, expense_date
    )
    VALUES (
      v_req.branch_id,
      v_req.expense_type,
      v_req.amount,
      '[Duyệt chi nhân sự] ' || v_req.description,
      COALESCE(v_req.requested_by, p_actor_id),
      v_req.expense_date
    )
    RETURNING id INTO v_expense_id;

    INSERT INTO public.cashflow_transactions (
      branch_id, direction, category, payment_method, amount, note, tx_date, created_by
    )
    VALUES (
      v_req.branch_id,
      'out',
      'operating_expense',
      v_method,
      v_req.amount,
      '[Chi đề xuất] ' || v_req.description,
      v_req.expense_date,
      p_actor_id
    );
  END IF;

  INSERT INTO public.audit_logs (branch_id, actor_id, action, table_name, record_id, new_data, reason)
  VALUES (
    v_req.branch_id,
    p_actor_id,
    CASE WHEN p_approved THEN 'APPROVE_EXPENSE_REQUEST' ELSE 'REJECT_EXPENSE_REQUEST' END,
    'expense_requests',
    p_request_id,
    jsonb_build_object('approved', p_approved, 'amount', v_req.amount, 'expense_id', v_expense_id),
    COALESCE(NULLIF(TRIM(COALESCE(p_review_note, '')), ''), CASE WHEN p_approved THEN 'Duyệt chi yêu cầu nhân sự' ELSE 'Từ chối yêu cầu chi nhân sự' END)
  );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- P. Xóa hoặc ngừng giao dịch Cửa hàng (Kế toán & Trưởng CN)
CREATE OR REPLACE FUNCTION public.delete_branch_customer(
  p_customer_id UUID,
  p_actor_id UUID
)
RETURNS TEXT AS $$
DECLARE
  v_actor RECORD;
  v_cust RECORD;
  v_has_history BOOLEAN := false;
BEGIN
  IF auth.uid() IS NOT NULL AND p_actor_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Không khớp danh tính người thao tác';
  END IF;

  SELECT * INTO v_actor
  FROM public.user_profiles
  WHERE id = p_actor_id
    AND role::text IN ('accountant', 'branch_manager')
    AND is_active = true;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Chỉ Kế toán hoặc Trưởng chi nhánh mới được xóa cửa hàng';
  END IF;

  SELECT * INTO v_cust
  FROM public.customers
  WHERE id = p_customer_id AND branch_id = v_actor.branch_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Không tìm thấy cửa hàng cần xóa';
  END IF;

  IF COALESCE(v_cust.debt_balance, 0) > 0 THEN
    RAISE EXCEPTION 'Cửa hàng "%" đang còn công nợ, không thể xóa.', v_cust.name;
  END IF;

  SELECT (
    EXISTS (SELECT 1 FROM public.orders WHERE customer_id = p_customer_id)
    OR EXISTS (SELECT 1 FROM public.cashflow_transactions WHERE customer_id = p_customer_id)
  ) INTO v_has_history;

  IF v_has_history THEN
    UPDATE public.customers
    SET is_active = false
    WHERE id = p_customer_id;

    INSERT INTO public.audit_logs (branch_id, actor_id, action, table_name, record_id, new_data, reason)
    VALUES (
      v_actor.branch_id,
      p_actor_id,
      'ARCHIVE_CUSTOMER',
      'customers',
      p_customer_id,
      jsonb_build_object('name', v_cust.name, 'is_active', false),
      'Lưu trữ cửa hàng ' || v_cust.name || ' (đã có đơn hàng lịch sử)'
    );

    RETURN 'archived';
  END IF;

  DELETE FROM public.customers WHERE id = p_customer_id;

  INSERT INTO public.audit_logs (branch_id, actor_id, action, table_name, record_id, old_data, reason)
  VALUES (
    v_actor.branch_id,
    p_actor_id,
    'DELETE_CUSTOMER',
    'customers',
    p_customer_id,
    jsonb_build_object('name', v_cust.name, 'phone', v_cust.phone),
    'Xóa cửa hàng ' || v_cust.name
  );

  RETURN 'deleted';
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- Phân quyền EXECUTE cho RPCs
REVOKE ALL ON FUNCTION public.create_branch_order(UUID, UUID, UUID, TEXT, TEXT, TEXT, TEXT, TEXT, NUMERIC, TEXT, TEXT, JSONB, UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_branch_order(UUID, UUID, UUID, TEXT, TEXT, TEXT, TEXT, TEXT, NUMERIC, TEXT, TEXT, JSONB, UUID, TEXT) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.cancel_branch_order(UUID, UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.cancel_branch_order(UUID, UUID, TEXT) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.confirm_warehouse_export(UUID, UUID, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.confirm_warehouse_export(UUID, UUID, UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.driver_accept_order(UUID, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.driver_accept_order(UUID, UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.driver_confirm_delivery(UUID, UUID, TEXT, NUMERIC, NUMERIC, INTEGER, TEXT, NUMERIC, TEXT, BOOLEAN, TEXT, TEXT, TIMESTAMPTZ) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.driver_confirm_delivery(UUID, UUID, TEXT, NUMERIC, NUMERIC, INTEGER, TEXT, NUMERIC, TEXT, BOOLEAN, TEXT, TEXT, TIMESTAMPTZ) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.approve_adjustment_request(UUID, UUID, BOOLEAN) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.approve_adjustment_request(UUID, UUID, BOOLEAN) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.record_breakage_and_replace(UUID, UUID, UUID, UUID, INTEGER, UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_breakage_and_replace(UUID, UUID, UUID, UUID, INTEGER, UUID, TEXT) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.process_return_80_percent(UUID, UUID, UUID, UUID, INTEGER, NUMERIC, UUID, TEXT, NUMERIC) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.process_return_80_percent(UUID, UUID, UUID, UUID, INTEGER, NUMERIC, UUID, TEXT, NUMERIC) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.collect_customer_debt(UUID, UUID, UUID, NUMERIC, TEXT, UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.collect_customer_debt(UUID, UUID, UUID, NUMERIC, TEXT, UUID, TEXT) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.record_operating_expense(UUID, TEXT, NUMERIC, TEXT, UUID, TEXT, DATE, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_operating_expense(UUID, TEXT, NUMERIC, TEXT, UUID, TEXT, DATE, UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.bulk_import_tile_lots(UUID, TEXT, JSONB, UUID, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.bulk_import_tile_lots(UUID, TEXT, JSONB, UUID, TEXT, TEXT) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.add_order_addon_item(UUID, UUID, UUID, INTEGER, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.add_order_addon_item(UUID, UUID, UUID, INTEGER, UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.warehouse_stocktake_adjust(UUID, UUID, INTEGER, BOOLEAN, UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.warehouse_stocktake_adjust(UUID, UUID, INTEGER, BOOLEAN, UUID, TEXT) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.setup_or_update_branch(UUID, UUID, TEXT, TEXT, TEXT, TEXT, NUMERIC) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.setup_or_update_branch(UUID, UUID, TEXT, TEXT, TEXT, TEXT, NUMERIC) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.delete_or_archive_tile_product(UUID, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.delete_or_archive_tile_product(UUID, UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.add_or_invite_branch_staff(UUID, UUID, TEXT, TEXT, user_role, TEXT, NUMERIC, TEXT, NUMERIC, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.add_or_invite_branch_staff(UUID, UUID, TEXT, TEXT, user_role, TEXT, NUMERIC, TEXT, NUMERIC, UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.delete_staff_invitation(UUID, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.delete_staff_invitation(UUID, UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.claim_my_staff_invitation() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.claim_my_staff_invitation() TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.upsert_monthly_sales_targets(UUID, UUID, TEXT, NUMERIC, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.upsert_monthly_sales_targets(UUID, UUID, TEXT, NUMERIC, JSONB) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.review_expense_request(UUID, UUID, BOOLEAN, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.review_expense_request(UUID, UUID, BOOLEAN, TEXT) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.delete_branch_customer(UUID, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.delete_branch_customer(UUID, UUID) TO authenticated, service_role;

-- ============================================================================
-- 18. ROW LEVEL SECURITY (RLS) - MA TRẬN PHÂN QUYỀN TẠI TẦNG DATABASE
-- ============================================================================
ALTER TABLE branches ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE staff_invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE products ENABLE ROW LEVEL SECURITY;
ALTER TABLE product_costs ENABLE ROW LEVEL SECURITY;
ALTER TABLE tile_lots ENABLE ROW LEVEL SECURITY;
ALTER TABLE customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE inventory_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE delivery_pods ENABLE ROW LEVEL SECURITY;
ALTER TABLE branch_expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE return_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE adjustment_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE monthly_sales_targets ENABLE ROW LEVEL SECURITY;
ALTER TABLE tax_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE expense_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE cashflow_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;

-- Dọn sạch toàn bộ policy cũ trước khi tạo mới (đảm bảo idempotent & không sót policy rộng)
DROP POLICY IF EXISTS "Active users read branches" ON branches;
DROP POLICY IF EXISTS "Manager updates own branch" ON branches;

DROP POLICY IF EXISTS "Users read own profile or manager reads all" ON user_profiles;
DROP POLICY IF EXISTS "Manager updates user roles" ON user_profiles;
DROP POLICY IF EXISTS "Users read own profile" ON user_profiles;
DROP POLICY IF EXISTS "Manager reads branch and pending profiles" ON user_profiles;
DROP POLICY IF EXISTS "Warehouse reads active branch drivers" ON user_profiles;
DROP POLICY IF EXISTS "Manager updates branch and pending profiles" ON user_profiles;
DROP POLICY IF EXISTS "Manager manages branch staff_invitations" ON staff_invitations;

DROP POLICY IF EXISTS "Active users read products" ON products;
DROP POLICY IF EXISTS "Manager manages products" ON products;

DROP POLICY IF EXISTS "Only Manager accesses product_costs" ON product_costs;

DROP POLICY IF EXISTS "Active users read tile_lots" ON tile_lots;
DROP POLICY IF EXISTS "Warehouse & Manager update tile_lots" ON tile_lots;

DROP POLICY IF EXISTS "Manager manages branch customers" ON customers;
DROP POLICY IF EXISTS "Sales reads branch customers" ON customers;
DROP POLICY IF EXISTS "Sales inserts own branch customers" ON customers;
DROP POLICY IF EXISTS "Sales updates own branch customers" ON customers;

DROP POLICY IF EXISTS "Sales & Manager manage orders" ON orders;
DROP POLICY IF EXISTS "Warehouse & Driver read orders" ON orders;
DROP POLICY IF EXISTS "Manager manages branch orders" ON orders;
DROP POLICY IF EXISTS "Sales reads own branch orders" ON orders;
DROP POLICY IF EXISTS "Sales creates own branch orders" ON orders;
DROP POLICY IF EXISTS "Sales updates own pre-export orders" ON orders;
DROP POLICY IF EXISTS "Warehouse reads branch orders" ON orders;
DROP POLICY IF EXISTS "Driver reads assigned branch orders" ON orders;

DROP POLICY IF EXISTS "Sales & Manager manage order_items" ON order_items;
DROP POLICY IF EXISTS "Warehouse & Driver read order_items" ON order_items;
DROP POLICY IF EXISTS "Manager manages branch order_items" ON order_items;
DROP POLICY IF EXISTS "Sales manages own order_items" ON order_items;
DROP POLICY IF EXISTS "Sales reads own order_items" ON order_items;
DROP POLICY IF EXISTS "Sales inserts pre-export order_items" ON order_items;
DROP POLICY IF EXISTS "Sales updates pre-export order_items" ON order_items;
DROP POLICY IF EXISTS "Sales deletes pre-export order_items" ON order_items;
DROP POLICY IF EXISTS "Warehouse reads branch order_items" ON order_items;
DROP POLICY IF EXISTS "Driver reads assigned order_items" ON order_items;

DROP POLICY IF EXISTS "Manager accesses branch inventory_transactions" ON inventory_transactions;
DROP POLICY IF EXISTS "Warehouse & Sales read branch inventory_transactions" ON inventory_transactions;
DROP POLICY IF EXISTS "Warehouse inserts branch inventory_transactions" ON inventory_transactions;

DROP POLICY IF EXISTS "Driver & Manager manage PODs" ON delivery_pods;
DROP POLICY IF EXISTS "Sales & Warehouse read PODs" ON delivery_pods;
DROP POLICY IF EXISTS "Manager manages branch PODs" ON delivery_pods;
DROP POLICY IF EXISTS "Driver manages assigned PODs" ON delivery_pods;
DROP POLICY IF EXISTS "Driver reads assigned PODs" ON delivery_pods;
DROP POLICY IF EXISTS "Sales reads own order PODs" ON delivery_pods;
DROP POLICY IF EXISTS "Warehouse reads branch PODs" ON delivery_pods;

DROP POLICY IF EXISTS "Only Manager accesses branch_expenses" ON branch_expenses;
DROP POLICY IF EXISTS "Only Manager accesses cashflow" ON cashflow_transactions;
DROP POLICY IF EXISTS "Manager & Sales read return_records" ON return_records;
DROP POLICY IF EXISTS "Manager manages branch return_records" ON return_records;
DROP POLICY IF EXISTS "Sales reads branch return_records" ON return_records;

DROP POLICY IF EXISTS "Manager manages branch adjustment_requests" ON adjustment_requests;
DROP POLICY IF EXISTS "Sales reads own branch adjustment_requests" ON adjustment_requests;
DROP POLICY IF EXISTS "Sales inserts pending adjustment_requests" ON adjustment_requests;
DROP POLICY IF EXISTS "Warehouse reads branch adjustment_requests" ON adjustment_requests;

DROP POLICY IF EXISTS "Manager reads branch audit_logs" ON audit_logs;
DROP POLICY IF EXISTS "Active users insert own branch audit_logs" ON audit_logs;
DROP POLICY IF EXISTS "Accountant & Manager manage branch customers" ON customers;
DROP POLICY IF EXISTS "Accountant reads branch orders" ON orders;
DROP POLICY IF EXISTS "Accountant reads branch order_items" ON order_items;
DROP POLICY IF EXISTS "Sales reads branch orders" ON orders;
DROP POLICY IF EXISTS "Sales reads branch order_items" ON order_items;
DROP POLICY IF EXISTS "Sales manages branch PODs" ON delivery_pods;
DROP POLICY IF EXISTS "Sales approves branch adjustment_requests" ON adjustment_requests;
DROP POLICY IF EXISTS "Active users read branch monthly targets" ON monthly_sales_targets;
DROP POLICY IF EXISTS "Manager manages monthly targets" ON monthly_sales_targets;
DROP POLICY IF EXISTS "Accountant & Manager manage tax_records" ON tax_records;
DROP POLICY IF EXISTS "Staff reads own expense_requests" ON expense_requests;
DROP POLICY IF EXISTS "Staff creates pending expense_requests" ON expense_requests;
DROP POLICY IF EXISTS "Accountant & Manager manage branch expense_requests" ON expense_requests;
DROP POLICY IF EXISTS "Accountant reads branch expenses" ON branch_expenses;
DROP POLICY IF EXISTS "Accountant reads branch cashflow" ON cashflow_transactions;
DROP POLICY IF EXISTS "Accountant reads branch audit_logs" ON audit_logs;
DROP POLICY IF EXISTS "Accountant reads branch return_records" ON return_records;
DROP POLICY IF EXISTS "Accountant reads branch profiles" ON user_profiles;
DROP POLICY IF EXISTS "Accountant reads branch adjustment_requests" ON adjustment_requests;
DROP POLICY IF EXISTS "Sales & Accountant read branch PODs" ON delivery_pods;

-- 18.1 branches
DROP POLICY IF EXISTS "Manager inserts branches" ON branches;

CREATE POLICY "Active users read branches"
  ON branches FOR SELECT TO authenticated
  USING (
    public.current_user_role() = 'branch_manager'
    OR (public.current_user_role() <> 'pending' AND id = public.current_user_branch_id())
  );

CREATE POLICY "Manager inserts branches"
  ON branches FOR INSERT TO authenticated
  WITH CHECK (public.current_user_role() = 'branch_manager');

CREATE POLICY "Manager updates own branch"
  ON branches FOR UPDATE TO authenticated
  USING (public.current_user_role() = 'branch_manager' AND (id = public.current_user_branch_id() OR public.current_user_branch_id() IS NULL))
  WITH CHECK (public.current_user_role() = 'branch_manager');

-- 18.2 user_profiles
CREATE POLICY "Users read own profile"
  ON user_profiles FOR SELECT TO authenticated
  USING (id = auth.uid());

CREATE POLICY "Manager reads branch and pending profiles"
  ON user_profiles FOR SELECT TO authenticated
  USING (
    public.current_user_role() = 'branch_manager'
    AND (branch_id = public.current_user_branch_id() OR branch_id IS NULL)
  );

CREATE POLICY "Accountant reads branch profiles"
  ON user_profiles FOR SELECT TO authenticated
  USING (
    public.current_user_role()::text = 'accountant'
    AND branch_id = public.current_user_branch_id()
  );

CREATE POLICY "Warehouse reads active branch drivers"
  ON user_profiles FOR SELECT TO authenticated
  USING (
    public.current_user_role() = 'warehouse'
    AND branch_id = public.current_user_branch_id()
    AND role::text IN ('driver', 'sales', 'branch_manager')
    AND is_active = true
  );

CREATE POLICY "Manager updates branch and pending profiles"
  ON user_profiles FOR UPDATE TO authenticated
  USING (
    public.current_user_role() = 'branch_manager'
    AND (branch_id = public.current_user_branch_id() OR branch_id IS NULL)
  )
  WITH CHECK (
    public.current_user_role() = 'branch_manager'
    AND (branch_id = public.current_user_branch_id() OR branch_id IS NULL)
  );

-- 18.2b staff_invitations
CREATE POLICY "Manager manages branch staff_invitations"
  ON staff_invitations FOR ALL TO authenticated
  USING (
    public.current_user_role() = 'branch_manager'
    AND branch_id = public.current_user_branch_id()
  )
  WITH CHECK (
    public.current_user_role() = 'branch_manager'
    AND branch_id = public.current_user_branch_id()
  );

-- 18.3 products & product_costs (tách giá vốn chỉ cho Trưởng chi nhánh)
CREATE POLICY "Active users read products"
  ON products FOR SELECT TO authenticated
  USING (public.current_user_role() <> 'pending');

CREATE POLICY "Manager manages products"
  ON products FOR ALL TO authenticated
  USING (public.current_user_role() = 'branch_manager')
  WITH CHECK (public.current_user_role() = 'branch_manager');

CREATE POLICY "Only Manager accesses product_costs"
  ON product_costs FOR ALL TO authenticated
  USING (public.current_user_role() = 'branch_manager')
  WITH CHECK (public.current_user_role() = 'branch_manager');

-- 18.4 tile_lots
CREATE POLICY "Active users read tile_lots"
  ON tile_lots FOR SELECT TO authenticated
  USING (public.current_user_role() <> 'pending' AND branch_id = public.current_user_branch_id());

CREATE POLICY "Warehouse & Manager update tile_lots"
  ON tile_lots FOR ALL TO authenticated
  USING (public.current_user_role() IN ('branch_manager', 'warehouse') AND branch_id = public.current_user_branch_id())
  WITH CHECK (public.current_user_role() IN ('branch_manager', 'warehouse') AND branch_id = public.current_user_branch_id());

-- 18.5 customers
CREATE POLICY "Manager manages branch customers"
  ON customers FOR ALL TO authenticated
  USING (public.current_user_role()::text IN ('branch_manager', 'accountant') AND branch_id = public.current_user_branch_id())
  WITH CHECK (public.current_user_role()::text IN ('branch_manager', 'accountant') AND branch_id = public.current_user_branch_id());

CREATE POLICY "Sales reads branch customers"
  ON customers FOR SELECT TO authenticated
  USING (public.current_user_role() = 'sales' AND branch_id = public.current_user_branch_id());

CREATE POLICY "Sales inserts own branch customers"
  ON customers FOR INSERT TO authenticated
  WITH CHECK (
    public.current_user_role() = 'sales'
    AND branch_id = public.current_user_branch_id()
    AND (assigned_sales_id IS NULL OR assigned_sales_id = auth.uid())
    AND debt_balance = 0
  );

CREATE POLICY "Sales updates own branch customers"
  ON customers FOR UPDATE TO authenticated
  USING (
    public.current_user_role() = 'sales'
    AND branch_id = public.current_user_branch_id()
    AND (assigned_sales_id = auth.uid() OR assigned_sales_id IS NULL)
  )
  WITH CHECK (
    public.current_user_role() = 'sales'
    AND branch_id = public.current_user_branch_id()
    AND (assigned_sales_id = auth.uid() OR assigned_sales_id IS NULL)
  );

-- 18.6 orders & order_items
CREATE POLICY "Manager manages branch orders"
  ON orders FOR ALL TO authenticated
  USING (public.current_user_role() = 'branch_manager' AND branch_id = public.current_user_branch_id())
  WITH CHECK (public.current_user_role() = 'branch_manager' AND branch_id = public.current_user_branch_id());

CREATE POLICY "Sales reads branch orders"
  ON orders FOR SELECT TO authenticated
  USING (
    public.current_user_role()::text IN ('sales', 'accountant')
    AND branch_id = public.current_user_branch_id()
  );

CREATE POLICY "Sales creates own branch orders"
  ON orders FOR INSERT TO authenticated
  WITH CHECK (
    public.current_user_role() = 'sales'
    AND branch_id = public.current_user_branch_id()
    AND sales_id = auth.uid()
    AND status::text IN ('draft_ai', 'pending_warehouse')
  );

CREATE POLICY "Sales updates own pre-export orders"
  ON orders FOR UPDATE TO authenticated
  USING (
    public.current_user_role() = 'sales'
    AND branch_id = public.current_user_branch_id()
    AND sales_id = auth.uid()
    AND status::text IN ('draft_ai', 'pending_warehouse')
  )
  WITH CHECK (
    public.current_user_role() = 'sales'
    AND branch_id = public.current_user_branch_id()
    AND sales_id = auth.uid()
    AND status::text IN ('draft_ai', 'pending_warehouse', 'cancelled')
  );

CREATE POLICY "Warehouse reads branch orders"
  ON orders FOR SELECT TO authenticated
  USING (public.current_user_role() = 'warehouse' AND branch_id = public.current_user_branch_id());

CREATE POLICY "Driver reads assigned branch orders"
  ON orders FOR SELECT TO authenticated
  USING (
    public.current_user_role() = 'driver'
    AND branch_id = public.current_user_branch_id()
    AND (
      driver_id = auth.uid()
      OR (status::text = 'dispatched' AND driver_id IS NULL)
    )
  );

CREATE POLICY "Manager manages branch order_items"
  ON order_items FOR ALL TO authenticated
  USING (
    public.current_user_role() = 'branch_manager'
    AND EXISTS (
      SELECT 1 FROM public.orders o
      WHERE o.id = order_items.order_id AND o.branch_id = public.current_user_branch_id()
    )
  )
  WITH CHECK (
    public.current_user_role() = 'branch_manager'
    AND EXISTS (
      SELECT 1 FROM public.orders o
      WHERE o.id = order_items.order_id AND o.branch_id = public.current_user_branch_id()
    )
  );

CREATE POLICY "Sales reads branch order_items"
  ON order_items FOR SELECT TO authenticated
  USING (
    public.current_user_role()::text IN ('sales', 'accountant')
    AND EXISTS (
      SELECT 1 FROM public.orders o
      WHERE o.id = order_items.order_id
        AND o.branch_id = public.current_user_branch_id()
    )
  );

CREATE POLICY "Sales inserts pre-export order_items"
  ON order_items FOR INSERT TO authenticated
  WITH CHECK (
    public.current_user_role() = 'sales'
    AND EXISTS (
      SELECT 1 FROM public.orders o
      WHERE o.id = order_items.order_id
        AND o.branch_id = public.current_user_branch_id()
        AND o.sales_id = auth.uid()
        AND o.status::text IN ('draft_ai', 'pending_warehouse')
    )
  );

CREATE POLICY "Sales updates pre-export order_items"
  ON order_items FOR UPDATE TO authenticated
  USING (
    public.current_user_role() = 'sales'
    AND EXISTS (
      SELECT 1 FROM public.orders o
      WHERE o.id = order_items.order_id
        AND o.branch_id = public.current_user_branch_id()
        AND o.sales_id = auth.uid()
        AND o.status::text IN ('draft_ai', 'pending_warehouse')
    )
  )
  WITH CHECK (
    public.current_user_role() = 'sales'
    AND EXISTS (
      SELECT 1 FROM public.orders o
      WHERE o.id = order_items.order_id
        AND o.branch_id = public.current_user_branch_id()
        AND o.sales_id = auth.uid()
        AND o.status::text IN ('draft_ai', 'pending_warehouse')
    )
  );

CREATE POLICY "Sales deletes pre-export order_items"
  ON order_items FOR DELETE TO authenticated
  USING (
    public.current_user_role() = 'sales'
    AND EXISTS (
      SELECT 1 FROM public.orders o
      WHERE o.id = order_items.order_id
        AND o.branch_id = public.current_user_branch_id()
        AND o.sales_id = auth.uid()
        AND o.status::text IN ('draft_ai', 'pending_warehouse')
    )
  );

CREATE POLICY "Warehouse reads branch order_items"
  ON order_items FOR SELECT TO authenticated
  USING (
    public.current_user_role() = 'warehouse'
    AND EXISTS (
      SELECT 1 FROM public.orders o
      WHERE o.id = order_items.order_id AND o.branch_id = public.current_user_branch_id()
    )
  );

CREATE POLICY "Driver reads assigned order_items"
  ON order_items FOR SELECT TO authenticated
  USING (
    public.current_user_role() = 'driver'
    AND EXISTS (
      SELECT 1 FROM public.orders o
      WHERE o.id = order_items.order_id
        AND o.branch_id = public.current_user_branch_id()
        AND (
          o.driver_id = auth.uid()
          OR (o.status::text = 'dispatched' AND o.driver_id IS NULL)
        )
    )
  );

-- 18.7 inventory_transactions
CREATE POLICY "Manager accesses branch inventory_transactions"
  ON inventory_transactions FOR ALL TO authenticated
  USING (public.current_user_role() = 'branch_manager' AND branch_id = public.current_user_branch_id())
  WITH CHECK (public.current_user_role() = 'branch_manager' AND branch_id = public.current_user_branch_id());

CREATE POLICY "Warehouse & Sales read branch inventory_transactions"
  ON inventory_transactions FOR SELECT TO authenticated
  USING (public.current_user_role()::text IN ('warehouse', 'sales', 'accountant') AND branch_id = public.current_user_branch_id());

CREATE POLICY "Warehouse inserts branch inventory_transactions"
  ON inventory_transactions FOR INSERT TO authenticated
  WITH CHECK (
    public.current_user_role() = 'warehouse'
    AND branch_id = public.current_user_branch_id()
    AND performed_by = auth.uid()
  );

-- 18.8 delivery_pods
CREATE POLICY "Manager manages branch PODs"
  ON delivery_pods FOR ALL TO authenticated
  USING (
    public.current_user_role() = 'branch_manager'
    AND EXISTS (
      SELECT 1 FROM public.orders o
      WHERE o.id = delivery_pods.order_id AND o.branch_id = public.current_user_branch_id()
    )
  )
  WITH CHECK (
    public.current_user_role() = 'branch_manager'
    AND EXISTS (
      SELECT 1 FROM public.orders o
      WHERE o.id = delivery_pods.order_id AND o.branch_id = public.current_user_branch_id()
    )
  );

CREATE POLICY "Driver reads assigned PODs"
  ON delivery_pods FOR SELECT TO authenticated
  USING (
    public.current_user_role() = 'driver'
    AND EXISTS (
      SELECT 1 FROM public.orders o
      WHERE o.id = delivery_pods.order_id
        AND o.branch_id = public.current_user_branch_id()
        AND o.driver_id = auth.uid()
    )
  );

CREATE POLICY "Sales reads own order PODs"
  ON delivery_pods FOR SELECT TO authenticated
  USING (
    public.current_user_role()::text IN ('sales', 'accountant')
    AND EXISTS (
      SELECT 1 FROM public.orders o
      WHERE o.id = delivery_pods.order_id
        AND o.branch_id = public.current_user_branch_id()
    )
  );

CREATE POLICY "Warehouse reads branch PODs"
  ON delivery_pods FOR SELECT TO authenticated
  USING (
    public.current_user_role() = 'warehouse'
    AND EXISTS (
      SELECT 1 FROM public.orders o
      WHERE o.id = delivery_pods.order_id AND o.branch_id = public.current_user_branch_id()
    )
  );

-- 18.9 adjustment_requests
CREATE POLICY "Manager manages branch adjustment_requests"
  ON adjustment_requests FOR ALL TO authenticated
  USING (public.current_user_role()::text IN ('branch_manager', 'sales') AND branch_id = public.current_user_branch_id())
  WITH CHECK (public.current_user_role()::text IN ('branch_manager', 'sales') AND branch_id = public.current_user_branch_id());

CREATE POLICY "Warehouse reads branch adjustment_requests"
  ON adjustment_requests FOR SELECT TO authenticated
  USING (public.current_user_role()::text IN ('warehouse', 'accountant') AND branch_id = public.current_user_branch_id());

-- 18.9b monthly_sales_targets, tax_records & expense_requests
CREATE POLICY "Active users read branch monthly targets"
  ON monthly_sales_targets FOR SELECT TO authenticated
  USING (public.current_user_role()::text <> 'pending' AND branch_id = public.current_user_branch_id());

CREATE POLICY "Manager manages monthly targets"
  ON monthly_sales_targets FOR ALL TO authenticated
  USING (public.current_user_role() = 'branch_manager' AND branch_id = public.current_user_branch_id())
  WITH CHECK (public.current_user_role() = 'branch_manager' AND branch_id = public.current_user_branch_id());

CREATE POLICY "Accountant & Manager manage tax_records"
  ON tax_records FOR ALL TO authenticated
  USING (public.current_user_role()::text IN ('branch_manager', 'accountant') AND branch_id = public.current_user_branch_id())
  WITH CHECK (public.current_user_role()::text IN ('branch_manager', 'accountant') AND branch_id = public.current_user_branch_id());

CREATE POLICY "Staff reads own expense_requests"
  ON expense_requests FOR SELECT TO authenticated
  USING (
    public.current_user_role()::text <> 'pending'
    AND branch_id = public.current_user_branch_id()
    AND (
      requested_by = auth.uid()
      OR public.current_user_role()::text IN ('branch_manager', 'accountant')
    )
  );

CREATE POLICY "Staff creates pending expense_requests"
  ON expense_requests FOR INSERT TO authenticated
  WITH CHECK (
    public.current_user_role()::text <> 'pending'
    AND branch_id = public.current_user_branch_id()
    AND requested_by = auth.uid()
    AND status = 'pending'
  );

CREATE POLICY "Accountant & Manager manage branch expense_requests"
  ON expense_requests FOR UPDATE TO authenticated
  USING (public.current_user_role()::text IN ('branch_manager', 'accountant') AND branch_id = public.current_user_branch_id())
  WITH CHECK (public.current_user_role()::text IN ('branch_manager', 'accountant') AND branch_id = public.current_user_branch_id());

-- 18.10 Bảo mật tài chính & audit: Trưởng chi nhánh & Kế toán truy cập Chi phí vận hành, Dòng tiền & Audit
CREATE POLICY "Only Manager accesses branch_expenses"
  ON branch_expenses FOR ALL TO authenticated
  USING (public.current_user_role()::text IN ('branch_manager', 'accountant') AND branch_id = public.current_user_branch_id())
  WITH CHECK (public.current_user_role()::text IN ('branch_manager', 'accountant') AND branch_id = public.current_user_branch_id());

CREATE POLICY "Only Manager accesses cashflow"
  ON cashflow_transactions FOR ALL TO authenticated
  USING (public.current_user_role()::text IN ('branch_manager', 'accountant') AND branch_id = public.current_user_branch_id())
  WITH CHECK (public.current_user_role()::text IN ('branch_manager', 'accountant') AND branch_id = public.current_user_branch_id());

CREATE POLICY "Manager manages branch return_records"
  ON return_records FOR ALL TO authenticated
  USING (public.current_user_role() = 'branch_manager' AND branch_id = public.current_user_branch_id())
  WITH CHECK (public.current_user_role() = 'branch_manager' AND branch_id = public.current_user_branch_id());

CREATE POLICY "Sales reads branch return_records"
  ON return_records FOR SELECT TO authenticated
  USING (public.current_user_role()::text IN ('sales', 'accountant') AND branch_id = public.current_user_branch_id());

CREATE POLICY "Manager reads branch audit_logs"
  ON audit_logs FOR SELECT TO authenticated
  USING (public.current_user_role()::text IN ('branch_manager', 'accountant') AND branch_id = public.current_user_branch_id());

CREATE POLICY "Active users insert own branch audit_logs"
  ON audit_logs FOR INSERT TO authenticated
  WITH CHECK (
    public.current_user_role() <> 'pending'
    AND branch_id = public.current_user_branch_id()
    AND actor_id = auth.uid()
  );

-- ============================================================================
-- 19. STORAGE BUCKETS & POLICIES (Ảnh giao hàng POD & Ảnh gạch bể vỡ)
-- Lưu ý: Không chạy ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY
-- vì RLS đã bật sẵn bởi supabase_storage_admin.
-- ============================================================================
INSERT INTO storage.buckets (id, name, public)
VALUES ('pod-images', 'pod-images', true)
ON CONFLICT (id) DO UPDATE SET public = true;
INSERT INTO storage.buckets (id, name, public)
VALUES ('breakage-images', 'breakage-images', true)
ON CONFLICT (id) DO UPDATE SET public = true;

DROP POLICY IF EXISTS "Public read pod and breakage images" ON storage.objects;
DROP POLICY IF EXISTS "Drivers and managers upload pod images" ON storage.objects;
DROP POLICY IF EXISTS "Active staff upload breakage images" ON storage.objects;
DROP POLICY IF EXISTS "Owners and managers update or delete branch images" ON storage.objects;
DROP POLICY IF EXISTS "Owners and managers delete branch images" ON storage.objects;

CREATE POLICY "Public read pod and breakage images"
  ON storage.objects FOR SELECT
  USING (bucket_id IN ('pod-images', 'breakage-images'));

CREATE POLICY "Drivers and managers upload pod images"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'pod-images'
    AND public.current_user_role()::text IN ('driver', 'sales', 'branch_manager')
  );

CREATE POLICY "Active staff upload breakage images"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'breakage-images'
    AND public.current_user_role()::text IN ('driver', 'sales', 'warehouse', 'accountant', 'branch_manager')
  );

CREATE POLICY "Owners and managers update or delete branch images"
  ON storage.objects FOR UPDATE TO authenticated
  USING (
    bucket_id IN ('pod-images', 'breakage-images')
    AND (owner_id = auth.uid()::text OR public.current_user_role() = 'branch_manager')
  )
  WITH CHECK (
    bucket_id IN ('pod-images', 'breakage-images')
    AND (owner_id = auth.uid()::text OR public.current_user_role() = 'branch_manager')
  );

CREATE POLICY "Owners and managers delete branch images"
  ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id IN ('pod-images', 'breakage-images')
    AND (owner_id = auth.uid()::text OR public.current_user_role() = 'branch_manager')
  );
