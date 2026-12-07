export type UserRole =
  | 'branch_manager'
  | 'accountant'
  | 'sales'
  | 'warehouse'
  | 'driver'
  | 'pending';

export type ProductCategory = 'architectural_tile' | 'sanitary_ware';

export type ArchitecturalTileGroup = 'I' | 'II' | 'III' | 'IV' | 'V';

export type ProductGroupCode = ArchitecturalTileGroup | 'TBVS';

export type InvoiceType = 'store' | 'consumer';

export type OrderStatus =
  | 'draft_ai'
  | 'pending_warehouse'
  | 'dispatched'
  | 'in_transit'
  | 'delivered'
  | 'cancelled';

export type CustomerType = 'homeowner' | 'contractor' | 'designer' | 'project';

export type PaymentMethod = 'cash' | 'bank_transfer' | 'card';

export type CodPaymentMethod = 'none' | PaymentMethod;

export interface Branch {
  id: string;
  code: string;
  name: string;
  address?: string;
  phone?: string;
  monthly_target: number;
  external_ref_id?: string;
  sync_status?: 'pending' | 'synced' | 'failed';
  created_at?: string;
}

export interface UserProfile {
  id: string;
  branch_id: string;
  full_name: string;
  email: string;
  avatar_url?: string;
  phone?: string;
  role: UserRole;
  monthly_sales_target: number;
  vehicle_plate?: string;
  vehicle_capacity_kg?: number;
  is_active?: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface StaffInvitation {
  id: string;
  branch_id: string;
  email: string;
  full_name: string;
  phone?: string;
  role: Exclude<UserRole, 'pending'>;
  monthly_sales_target: number;
  vehicle_plate?: string;
  vehicle_capacity_kg?: number;
  invited_by?: string;
  created_at?: string;
  updated_at?: string;
}

export interface TileProduct {
  id: string;
  sku: string;
  name: string;
  product_category?: ProductCategory;
  product_group?: ProductGroupCode;
  unit_label?: string;
  size_label: string;
  material: string;
  surface: string;
  sqm_per_box: number;
  pieces_per_box: number;
  weight_kg_per_box: number;
  retail_price: number;
  contractor_price: number;
  cost_price?: number; // Chỉ Trưởng chi nhánh được thấy (từ product_costs)
  image_url?: string;
  external_ref_id?: string;
  is_active?: boolean;
  created_at?: string;
}

export interface TileLot {
  id: string;
  branch_id: string;
  product_id: string;
  lot_code: string;
  shade_tone: string;
  qty_on_hand: number;
  qty_reserved: number;
  created_at?: string;
}

export interface Customer {
  id: string;
  branch_id: string;
  name: string;
  phone: string;
  address?: string;
  tax_code?: string;
  contact_name?: string;
  customer_type: CustomerType;
  assigned_sales_id?: string;
  debt_balance: number;
  external_ref_id?: string;
  is_active?: boolean;
  created_at: string;
}

export interface OrderItem {
  id: string;
  order_id?: string;
  product_id: string;
  lot_id: string;
  qty_boxes: number;
  unit_price: number;
  line_total: number;
  item_type: 'normal' | 'addon' | 'breakage_replacement';
  created_at?: string;
}

export interface DeliveryPod {
  id: string;
  order_id: string;
  driver_id?: string;
  driver_name_snapshot: string;
  image_url: string;
  gps_lat?: number | null;
  gps_lng?: number | null;
  gps_accuracy_m?: number | null;
  location_text?: string;
  cod_collected_amount: number;
  cod_payment_method: CodPaymentMethod;
  has_breakage: boolean;
  breakage_note?: string;
  breakage_image_url?: string;
  captured_at: string;
  delivered_at: string;
}

export interface DeliveryPodInput {
  orderId: string;
  driverId: string;
  imageUrl: string;
  gpsLat?: number | null;
  gpsLng?: number | null;
  gpsAccuracyM?: number | null;
  locationText?: string | null;
  codCollectedAmount?: number;
  codPaymentMethod?: CodPaymentMethod;
  hasBreakage?: boolean;
  breakageNote?: string | null;
  breakageImageUrl?: string | null;
  capturedAt?: string;
}

export interface Order {
  id: string;
  branch_id: string;
  order_code: string;
  customer_id?: string;
  customer_name: string;
  customer_phone: string;
  delivery_address: string;
  sales_id: string;
  sales_name: string;
  driver_id?: string;
  driver_name?: string;
  status: OrderStatus;
  source: 'manual' | 'zalo_ai';
  invoice_type?: InvoiceType;
  zalo_raw_message?: string;
  total_amount: number;
  deposit_amount: number;
  paid_amount: number;
  total_weight_kg: number;
  notes?: string;
  items: OrderItem[];
  assigned_at?: string;
  picked_up_at?: string;
  pod_image_url?: string;
  pod_has_breakage?: boolean;
  pod_breakage_note?: string;
  pod_breakage_image_url?: string;
  pod_gps_lat?: number | null;
  pod_gps_lng?: number | null;
  pod_gps_accuracy_m?: number | null;
  pod_location_text?: string;
  pod_driver_name_snapshot?: string;
  pod_cod_collected_amount?: number;
  pod_cod_payment_method?: CodPaymentMethod;
  pod_captured_at?: string;
  delivered_at?: string;
  created_at: string;
  updated_at?: string;
}

export type AdjustmentRequestType = 'breakage_replace' | 'return_80';

export type AdjustmentRequestStatus = 'pending' | 'approved' | 'rejected';

export interface AdjustmentRequest {
  id: string;
  branch_id: string;
  order_id: string;
  order_code?: string;
  product_id: string;
  product_sku?: string;
  product_name?: string;
  lot_id: string;
  lot_code?: string;
  request_type: AdjustmentRequestType;
  qty_boxes: number;
  unit_price: number;
  note?: string;
  status: AdjustmentRequestStatus;
  requested_by?: string;
  requested_by_name?: string;
  reviewed_by?: string;
  reviewed_by_name?: string;
  reviewed_at?: string;
  created_at: string;
}

export type BranchExpenseType =
  | 'breakage'
  | 'delivery_fuel'
  | 'loading_labor'
  | 'utilities'
  | 'commission'
  | 'other';

export interface BranchExpense {
  id: string;
  branch_id: string;
  expense_type: BranchExpenseType;
  amount: number;
  order_id?: string;
  description: string;
  created_by?: string;
  expense_date: string;
  created_at?: string;
}

export interface ReturnRecord {
  id: string;
  branch_id: string;
  order_id: string;
  order_code: string;
  product_id: string;
  lot_id: string;
  qty_boxes: number;
  original_value: number;
  refund_amount_80: number;
  profit_fee_20: number;
  processed_by?: string;
  note: string;
  created_at: string;
}

export interface CashflowTransaction {
  id: string;
  branch_id: string;
  direction: 'in' | 'out';
  category: string;
  payment_method: PaymentMethod;
  amount: number;
  order_id?: string;
  customer_id?: string;
  collected_by?: string;
  note: string;
  tx_date: string;
  created_by?: string;
  created_at?: string;
}

export interface MonthlySalesTarget {
  id: string;
  branch_id: string;
  target_month: string; // 'YYYY-MM'
  sales_id?: string; // undefined = chỉ tiêu toàn chi nhánh
  target_amount: number;
  updated_by?: string;
  created_at?: string;
  updated_at?: string;
}

export type TaxType = 'vat_out' | 'vat_in' | 'cit' | 'license' | 'other';

export type TaxStatus = 'draft' | 'declared' | 'paid';

export interface TaxRecord {
  id: string;
  branch_id: string;
  period_key: string;
  tax_type: TaxType;
  tax_rate: number;
  taxable_amount: number;
  tax_amount: number;
  status: TaxStatus;
  reference_code?: string;
  note?: string;
  due_date?: string;
  paid_at?: string;
  created_by?: string;
  created_at?: string;
  updated_at?: string;
}

export type ExpenseRequestStatus = 'pending' | 'approved' | 'rejected';

export interface ExpenseRequest {
  id: string;
  branch_id: string;
  expense_type: BranchExpenseType;
  amount: number;
  payment_method: Exclude<PaymentMethod, 'card'>;
  expense_date: string;
  description: string;
  status: ExpenseRequestStatus;
  requested_by?: string;
  requested_by_name?: string;
  reviewed_by?: string;
  reviewed_by_name?: string;
  review_note?: string;
  reviewed_at?: string;
  created_at: string;
}

export interface AuditLog {
  id: string;
  branch_id?: string;
  actor_id?: string;
  actor_name: string;
  action: string;
  table_name?: string;
  record_id?: string;
  reason: string;
  created_at: string;
}

export type InventoryTxType =
  | 'export_sale'
  | 'import_purchase'
  | 'import_transfer'
  | 'export_transfer'
  | 'breakage_out'
  | 'return_in'
  | 'stocktake_adjust';

export interface InventoryTransaction {
  id: string;
  branch_id?: string;
  order_id?: string;
  order_code?: string;
  product_id?: string;
  lot_id?: string;
  product_sku: string;
  lot_code: string;
  tx_type: InventoryTxType;
  qty_change: number;
  performed_by: string;
  performed_by_id?: string;
  note: string;
  created_at: string;
}

export const ROLE_LABELS: Record<UserRole, string> = {
  branch_manager: 'Trưởng chi nhánh',
  accountant: 'Kế toán',
  sales: 'Nhân viên kinh doanh',
  warehouse: 'Thủ kho',
  driver: 'Tài xế giao hàng',
  pending: 'Chờ duyệt quyền',
};

export const PRODUCT_CATEGORY_LABELS: Record<ProductCategory, string> = {
  architectural_tile: 'Gạch kiến trúc',
  sanitary_ware: 'Thiết bị vệ sinh',
};

export const ARCHITECTURAL_GROUPS: ArchitecturalTileGroup[] = ['I', 'II', 'III', 'IV', 'V'];

export const INVOICE_TYPE_LABELS: Record<InvoiceType, string> = {
  store: 'Hóa đơn Cửa hàng',
  consumer: 'Hóa đơn Người tiêu dùng',
};

export const TAX_TYPE_LABELS: Record<TaxType, string> = {
  vat_out: 'Thuế GTGT đầu ra',
  vat_in: 'Thuế GTGT đầu vào',
  cit: 'Thuế TNDN',
  license: 'Lệ phí môn bài',
  other: 'Thuế & phí khác',
};

export const TAX_STATUS_LABELS: Record<TaxStatus, string> = {
  draft: 'Nháp',
  declared: 'Đã kê khai',
  paid: 'Đã nộp NSNN',
};

export const EXPENSE_REQUEST_STATUS_LABELS: Record<ExpenseRequestStatus, string> = {
  pending: 'Chờ Kế toán duyệt',
  approved: 'Đã duyệt chi',
  rejected: 'Từ chối',
};

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  draft_ai: 'Nháp Zalo AI',
  pending_warehouse: 'Chờ xuất kho',
  dispatched: 'Chờ tài xế nhận',
  in_transit: 'Đang giao hàng',
  delivered: 'Đã giao hàng',
  cancelled: 'Đã hủy',
};

export const CUSTOMER_TYPE_LABELS: Record<CustomerType, string> = {
  homeowner: 'Người tiêu dùng',
  contractor: 'Cửa hàng',
  designer: 'Cửa hàng / Đối tác',
  project: 'Cửa hàng / Dự án',
};

export const EXPENSE_TYPE_LABELS: Record<BranchExpenseType, string> = {
  breakage: 'Hao hụt bể vỡ',
  delivery_fuel: 'Dầu xe giao hàng',
  loading_labor: 'Công bốc xếp',
  utilities: 'Điện nước / Kho bãi',
  commission: 'Hoa hồng giới thiệu',
  other: 'Chi phí khác',
};

export interface PermissionMatrix {
  canUseZaloAI: boolean;
  canCreateEditOrders: boolean;
  canApproveReturnsAndBreakage: boolean;
  canWarehouseExportImport: boolean;
  canViewInventory: boolean;
  canDeliverAndUploadPOD: boolean;
  canViewCostAndProfit: boolean;
  canViewExecutiveReport: boolean;
  canManageUsers: boolean;
  canViewDebts: boolean;
  canManageStaff: boolean;
  canImportCatalog: boolean;
  canManageStoresAndTax: boolean;
  canApproveExpenseRequests: boolean;
  canCreateExpenseRequest: boolean;
}

export const ROLE_PERMISSIONS: Record<UserRole, PermissionMatrix> = {
  branch_manager: {
    canUseZaloAI: true,
    canCreateEditOrders: true,
    canApproveReturnsAndBreakage: true,
    canWarehouseExportImport: true,
    canViewInventory: true,
    canDeliverAndUploadPOD: true,
    canViewCostAndProfit: true,
    canViewExecutiveReport: true,
    canManageUsers: true,
    canViewDebts: true,
    canManageStaff: true,
    canImportCatalog: true,
    canManageStoresAndTax: true,
    canApproveExpenseRequests: true,
    canCreateExpenseRequest: true,
  },
  accountant: {
    canUseZaloAI: false,
    canCreateEditOrders: false,
    canApproveReturnsAndBreakage: false,
    canWarehouseExportImport: false,
    canViewInventory: true,
    canDeliverAndUploadPOD: false,
    canViewCostAndProfit: false,
    canViewExecutiveReport: false,
    canManageUsers: false,
    canViewDebts: true,
    canManageStaff: false,
    canImportCatalog: false,
    canManageStoresAndTax: true,
    canApproveExpenseRequests: true,
    canCreateExpenseRequest: true,
  },
  sales: {
    canUseZaloAI: true,
    canCreateEditOrders: true,
    canApproveReturnsAndBreakage: true,
    canWarehouseExportImport: false,
    canViewInventory: true,
    canDeliverAndUploadPOD: true,
    canViewCostAndProfit: false,
    canViewExecutiveReport: false,
    canManageUsers: false,
    canViewDebts: true,
    canManageStaff: false,
    canImportCatalog: false,
    canManageStoresAndTax: false,
    canApproveExpenseRequests: false,
    canCreateExpenseRequest: true,
  },
  warehouse: {
    canUseZaloAI: false,
    canCreateEditOrders: false,
    canApproveReturnsAndBreakage: false,
    canWarehouseExportImport: true,
    canViewInventory: true,
    canDeliverAndUploadPOD: false,
    canViewCostAndProfit: false,
    canViewExecutiveReport: false,
    canManageUsers: false,
    canViewDebts: false,
    canManageStaff: false,
    canImportCatalog: false,
    canManageStoresAndTax: false,
    canApproveExpenseRequests: false,
    canCreateExpenseRequest: true,
  },
  driver: {
    canUseZaloAI: false,
    canCreateEditOrders: false,
    canApproveReturnsAndBreakage: false,
    canWarehouseExportImport: false,
    canViewInventory: false,
    canDeliverAndUploadPOD: true,
    canViewCostAndProfit: false,
    canViewExecutiveReport: false,
    canManageUsers: false,
    canViewDebts: false,
    canManageStaff: false,
    canImportCatalog: false,
    canManageStoresAndTax: false,
    canApproveExpenseRequests: false,
    canCreateExpenseRequest: true,
  },
  pending: {
    canUseZaloAI: false,
    canCreateEditOrders: false,
    canApproveReturnsAndBreakage: false,
    canWarehouseExportImport: false,
    canViewInventory: false,
    canDeliverAndUploadPOD: false,
    canViewCostAndProfit: false,
    canViewExecutiveReport: false,
    canManageUsers: false,
    canViewDebts: false,
    canManageStaff: false,
    canImportCatalog: false,
    canManageStoresAndTax: false,
    canApproveExpenseRequests: false,
    canCreateExpenseRequest: false,
  },
};
