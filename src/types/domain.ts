export type UserRole = 'branch_manager' | 'sales' | 'warehouse' | 'driver' | 'pending';

export type OrderStatus =
  | 'draft_ai'
  | 'pending_warehouse'
  | 'dispatched'
  | 'delivered'
  | 'cancelled';

export interface UserProfile {
  id: string;
  branch_id: string;
  full_name: string;
  email: string;
  avatar_url?: string;
  role: UserRole;
  monthly_sales_target: number;
}

export interface TileProduct {
  id: string;
  sku: string;
  name: string;
  size_label: string;
  material: string;
  surface: string;
  sqm_per_box: number;
  pieces_per_box: number;
  weight_kg_per_box: number;
  retail_price: number;
  contractor_price: number;
  cost_price?: number; // Chỉ Trưởng chi nhánh được thấy
}

export interface TileLot {
  id: string;
  branch_id: string;
  product_id: string;
  lot_code: string;
  shade_tone: string;
  qty_on_hand: number;
  qty_reserved: number;
}

export interface OrderItem {
  id: string;
  product_id: string;
  lot_id: string;
  qty_boxes: number;
  unit_price: number;
  line_total: number;
  item_type: 'normal' | 'addon' | 'breakage_replacement';
}

export interface Order {
  id: string;
  branch_id: string;
  order_code: string;
  customer_name: string;
  customer_phone: string;
  delivery_address: string;
  sales_id: string;
  sales_name: string;
  driver_id?: string;
  driver_name?: string;
  status: OrderStatus;
  source: 'manual' | 'zalo_ai';
  zalo_raw_message?: string;
  total_amount: number;
  deposit_amount: number;
  paid_amount: number;
  total_weight_kg: number;
  notes?: string;
  items: OrderItem[];
  pod_image_url?: string;
  pod_has_breakage?: boolean;
  pod_breakage_note?: string;
  delivered_at?: string;
  created_at: string;
}

export interface BranchExpense {
  id: string;
  branch_id: string;
  expense_type: 'breakage' | 'delivery_fuel' | 'loading_labor' | 'utilities' | 'commission' | 'other';
  amount: number;
  order_id?: string;
  description: string;
  expense_date: string;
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
  note: string;
  created_at: string;
}

export interface CashflowTransaction {
  id: string;
  branch_id: string;
  direction: 'in' | 'out';
  category: string;
  payment_method: 'cash' | 'bank_transfer' | 'card';
  amount: number;
  order_id?: string;
  note: string;
  tx_date: string;
}

export interface AuditLog {
  id: string;
  actor_name: string;
  action: string;
  reason: string;
  created_at: string;
}

export interface InventoryTransaction {
  id: string;
  order_code?: string;
  product_sku: string;
  lot_code: string;
  tx_type: 'export_sale' | 'import_purchase' | 'import_transfer' | 'breakage_out' | 'return_in' | 'stocktake_adjust';
  qty_change: number;
  performed_by: string;
  note: string;
  created_at: string;
}

export const ROLE_LABELS: Record<UserRole, string> = {
  branch_manager: 'Trưởng chi nhánh',
  sales: 'Nhân viên kinh doanh',
  warehouse: 'Thủ kho',
  driver: 'Tài xế giao hàng',
  pending: 'Chờ duyệt quyền',
};

export interface PermissionMatrix {
  canUseZaloAI: boolean;
  canCreateEditOrders: boolean;
  canApproveReturnsAndBreakage: boolean;
  canWarehouseExportImport: boolean;
  canDeliverAndUploadPOD: boolean;
  canViewCostAndProfit: boolean;
  canViewExecutiveReport: boolean;
  canManageUsers: boolean;
}

export const ROLE_PERMISSIONS: Record<UserRole, PermissionMatrix> = {
  branch_manager: {
    canUseZaloAI: true,
    canCreateEditOrders: true,
    canApproveReturnsAndBreakage: true,
    canWarehouseExportImport: true,
    canDeliverAndUploadPOD: false,
    canViewCostAndProfit: true,
    canViewExecutiveReport: true,
    canManageUsers: true,
  },
  sales: {
    canUseZaloAI: true,
    canCreateEditOrders: true,
    canApproveReturnsAndBreakage: false,
    canWarehouseExportImport: false,
    canDeliverAndUploadPOD: false,
    canViewCostAndProfit: false,
    canViewExecutiveReport: false,
    canManageUsers: false,
  },
  warehouse: {
    canUseZaloAI: false,
    canCreateEditOrders: false,
    canApproveReturnsAndBreakage: false,
    canWarehouseExportImport: true,
    canDeliverAndUploadPOD: false,
    canViewCostAndProfit: false,
    canViewExecutiveReport: false,
    canManageUsers: false,
  },
  driver: {
    canUseZaloAI: false,
    canCreateEditOrders: false,
    canApproveReturnsAndBreakage: false,
    canWarehouseExportImport: false,
    canDeliverAndUploadPOD: true,
    canViewCostAndProfit: false,
    canViewExecutiveReport: false,
    canManageUsers: false,
  },
  pending: {
    canUseZaloAI: false,
    canCreateEditOrders: false,
    canApproveReturnsAndBreakage: false,
    canWarehouseExportImport: false,
    canDeliverAndUploadPOD: false,
    canViewCostAndProfit: false,
    canViewExecutiveReport: false,
    canManageUsers: false,
  },
};
