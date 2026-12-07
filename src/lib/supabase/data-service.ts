import { createClient } from '@/lib/supabase/client';
import type {
  AdjustmentRequest,
  AdjustmentRequestStatus,
  AdjustmentRequestType,
  AuditLog,
  Branch,
  BranchExpense,
  BranchExpenseType,
  CashflowTransaction,
  CodPaymentMethod,
  Customer,
  CustomerType,
  DeliveryPodInput,
  ExpenseRequest,
  ExpenseRequestStatus,
  InventoryTransaction,
  InventoryTxType,
  InvoiceType,
  MonthlySalesTarget,
  Order,
  OrderItem,
  OrderStatus,
  PaymentMethod,
  ProductCategory,
  ProductGroupCode,
  ReturnRecord,
  StaffInvitation,
  TaxRecord,
  TaxStatus,
  TaxType,
  TileLot,
  TileProduct,
  UserProfile,
  UserRole,
} from '@/types/domain';

export interface BranchSnapshot {
  branch: Branch | null;
  staffList: UserProfile[];
  staffInvitations: StaffInvitation[];
  products: TileProduct[];
  lots: TileLot[];
  customers: Customer[];
  orders: Order[];
  inventoryTxs: InventoryTransaction[];
  adjustmentRequests: AdjustmentRequest[];
  expenses: BranchExpense[];
  returns: ReturnRecord[];
  cashflow: CashflowTransaction[];
  auditLogs: AuditLog[];
  monthlySalesTargets: MonthlySalesTarget[];
  taxRecords: TaxRecord[];
  expenseRequests: ExpenseRequest[];
}

export interface CreateOrderItemInput {
  product_id: string;
  lot_id: string;
  qty_boxes: number;
  unit_price?: number;
  item_type?: 'normal' | 'addon' | 'breakage_replacement';
}

export interface CreateOrderRpcInput {
  branchId: string;
  salesId: string;
  customerId?: string | null;
  customerName: string;
  customerPhone?: string | null;
  deliveryAddress?: string | null;
  source?: 'manual' | 'zalo_ai';
  zaloRawMessage?: string | null;
  invoiceType?: InvoiceType;
  depositAmount?: number;
  depositPaymentMethod?: PaymentMethod;
  notes?: string | null;
  items: CreateOrderItemInput[];
  actorId?: string | null;
}

export interface CreateOrderRpcResult {
  id: string;
  order_id: string;
  order_code: string;
  customer_id: string | null;
  total_amount: number;
  total_weight_kg: number;
}

export interface CreateAdjustmentRequestInput {
  branchId: string;
  orderId: string;
  productId: string;
  lotId: string;
  requestType: AdjustmentRequestType;
  qtyBoxes: number;
  unitPrice?: number;
  note?: string | null;
  requestedBy: string;
}

export interface CollectCustomerDebtInput {
  branchId: string;
  orderId?: string | null;
  customerId?: string | null;
  amount: number;
  paymentMethod: PaymentMethod;
  actorId: string;
  note?: string | null;
}

export interface RecordOperatingExpenseInput {
  branchId: string;
  expenseType: BranchExpenseType;
  amount: number;
  description: string;
  actorId: string;
  paymentMethod?: PaymentMethod;
  expenseDate?: string;
  orderId?: string | null;
}

export interface StaffProfilePatch {
  branch_id?: string | null;
  role?: UserRole;
  full_name?: string;
  phone?: string | null;
  monthly_sales_target?: number;
  vehicle_plate?: string | null;
  vehicle_capacity_kg?: number | null;
  is_active?: boolean;
}

export interface BulkProductUpsertInput {
  sku: string;
  name?: string;
  product_category?: ProductCategory;
  product_group?: ProductGroupCode;
  unit_label?: string;
  size_label?: string;
  material?: string;
  surface?: string;
  sqm_per_box?: number;
  pieces_per_box?: number;
  weight_kg_per_box?: number;
  retail_price?: number;
  contractor_price?: number;
  cost_price?: number;
  image_url?: string;
  external_ref_id?: string;
  is_active?: boolean;
}

export interface BulkCustomerUpsertInput {
  name: string;
  phone: string;
  address?: string | null;
  tax_code?: string | null;
  contact_name?: string | null;
  customer_type?: CustomerType;
  assigned_sales_id?: string | null;
  external_ref_id?: string | null;
  is_active?: boolean;
}

export interface BulkImportTileLotRowInput {
  product_id?: string;
  sku?: string;
  lot_code: string;
  shade_tone?: string;
  qty: number;
}

export interface AddOrderAddonItemInput {
  orderId: string;
  productId: string;
  lotId: string;
  qtyBoxes: number;
  actorId?: string | null;
}

export interface WarehouseStocktakeAdjustInput {
  branchId: string;
  lotId: string;
  actualQty: number;
  isBreakage: boolean;
  actorId: string;
  reason?: string | null;
}

interface SupabaseErrorLike {
  message?: string;
  details?: string | null;
  hint?: string | null;
  code?: string;
}

interface RawOrderItemRow {
  id: string;
  order_id?: string;
  product_id: string;
  lot_id: string | null;
  qty_boxes: number | string;
  unit_price: number | string;
  line_total: number | string;
  item_type?: string | null;
  created_at?: string;
}

interface RawDeliveryPodRow {
  id: string;
  order_id: string;
  driver_id?: string | null;
  driver_name_snapshot?: string | null;
  image_url: string;
  gps_lat?: number | string | null;
  gps_lng?: number | string | null;
  gps_accuracy_m?: number | string | null;
  location_text?: string | null;
  cod_collected_amount?: number | string | null;
  cod_payment_method?: string | null;
  has_breakage?: boolean | null;
  breakage_note?: string | null;
  breakage_image_url?: string | null;
  captured_at?: string | null;
  delivered_at?: string | null;
}

interface RawOrderRow {
  id: string;
  branch_id: string;
  order_code: string;
  customer_id?: string | null;
  customer_name?: string | null;
  customer_phone?: string | null;
  delivery_address?: string | null;
  sales_id?: string | null;
  driver_id?: string | null;
  status: OrderStatus;
  source?: string | null;
  invoice_type?: string | null;
  zalo_raw_message?: string | null;
  total_amount?: number | string | null;
  deposit_amount?: number | string | null;
  paid_amount?: number | string | null;
  total_weight_kg?: number | string | null;
  notes?: string | null;
  assigned_at?: string | null;
  picked_up_at?: string | null;
  created_at: string;
  updated_at?: string | null;
  order_items?: RawOrderItemRow[] | null;
  delivery_pods?: RawDeliveryPodRow[] | null;
}

/**
 * Chuyển đổi lỗi Supabase/Postgres sang thông báo tiếng Việt dễ hiểu cho nhân sự chi nhánh.
 */
export function formatSupabaseError(error: unknown, fallbackMessage: string): string {
  if (!error) return fallbackMessage;

  const errObj = error as SupabaseErrorLike;
  const rawMessage =
    typeof error === 'string'
      ? error
      : errObj?.message || (error instanceof Error ? error.message : '');

  if (!rawMessage) return fallbackMessage;

  const lower = rawMessage.toLowerCase();

  // Giữ nguyên thông báo tiếng Việt đã được thiết kế sẵn trong SQL RPC
  if (/[àáảãạăắằẳẵặâấầẩẫậđèéẻẽẹêếềểễệìíỉĩịòóỏõọôốồổỗộơớờởỡợùúủũụưứừửữựỳýỷỹỵ]/i.test(rawMessage)) {
    return rawMessage;
  }

  if (lower.includes('jwt') || lower.includes('not authenticated') || errObj?.code === 'PGRST301') {
    return 'Phiên đăng nhập đã hết hạn hoặc chưa xác thực. Vui lòng đăng nhập lại.';
  }

  if (
    lower.includes('row-level security') ||
    lower.includes('permission denied') ||
    errObj?.code === '42501'
  ) {
    return 'Bạn không có quyền thực hiện thao tác này trên dữ liệu chi nhánh.';
  }

  if (lower.includes('duplicate key') || errObj?.code === '23505') {
    return 'Dữ liệu bị trùng lặp (mã SKU, mã lô, mã đơn hoặc số điện thoại đã tồn tại).';
  }

  if (lower.includes('foreign key') || errObj?.code === '23503') {
    return 'Không thể lưu do dữ liệu liên kết (sản phẩm, lô hoặc khách hàng) không tồn tại.';
  }

  if (lower.includes('check constraint') || errObj?.code === '23514') {
    return 'Giá trị nhập không hợp lệ (kiểm tra số lượng, đơn giá hoặc trạng thái).';
  }

  if (lower.includes('bucket not found')) {
    return 'Chưa tìm thấy kho lưu trữ ảnh trên Supabase Storage. Vui lòng kiểm tra cấu hình bucket.';
  }

  if (lower.includes('failed to fetch') || lower.includes('networkerror') || lower.includes('fetch failed')) {
    return 'Mất kết nối tới máy chủ Supabase. Vui lòng kiểm tra mạng và thử lại.';
  }

  return `${fallbackMessage}: ${rawMessage}`;
}

function throwIfError(error: unknown, fallbackMessage: string): void {
  if (error) {
    throw new Error(formatSupabaseError(error, fallbackMessage));
  }
}

function mapUserProfileRow(row: Record<string, unknown>): UserProfile {
  return {
    id: String(row.id),
    branch_id: row.branch_id ? String(row.branch_id) : '',
    full_name: String(row.full_name ?? ''),
    email: String(row.email ?? ''),
    avatar_url: row.avatar_url ? String(row.avatar_url) : undefined,
    phone: row.phone ? String(row.phone) : undefined,
    role: (row.role as UserRole) || 'pending',
    monthly_sales_target: Number(row.monthly_sales_target ?? 0),
    vehicle_plate: row.vehicle_plate ? String(row.vehicle_plate) : undefined,
    vehicle_capacity_kg:
      row.vehicle_capacity_kg !== null && row.vehicle_capacity_kg !== undefined
        ? Number(row.vehicle_capacity_kg)
        : 1500,
    is_active: row.is_active !== undefined && row.is_active !== null ? Boolean(row.is_active) : true,
    created_at: row.created_at ? String(row.created_at) : undefined,
    updated_at: row.updated_at ? String(row.updated_at) : undefined,
  };
}

function mapStaffInvitationRow(row: Record<string, unknown>): StaffInvitation {
  const rawRole = String(row.role ?? 'sales');
  const role: Exclude<UserRole, 'pending'> =
    rawRole === 'branch_manager' ||
    rawRole === 'accountant' ||
    rawRole === 'sales' ||
    rawRole === 'warehouse' ||
    rawRole === 'driver'
      ? rawRole
      : 'sales';

  return {
    id: String(row.id),
    branch_id: String(row.branch_id),
    email: String(row.email ?? ''),
    full_name: String(row.full_name ?? ''),
    phone: row.phone ? String(row.phone) : undefined,
    role,
    monthly_sales_target: Number(row.monthly_sales_target ?? 0),
    vehicle_plate: row.vehicle_plate ? String(row.vehicle_plate) : undefined,
    vehicle_capacity_kg:
      row.vehicle_capacity_kg !== null && row.vehicle_capacity_kg !== undefined
        ? Number(row.vehicle_capacity_kg)
        : 1500,
    invited_by: row.invited_by ? String(row.invited_by) : undefined,
    created_at: row.created_at ? String(row.created_at) : undefined,
    updated_at: row.updated_at ? String(row.updated_at) : undefined,
  };
}

function isMissingDatabaseArtifact(error: unknown, keywords: string[] = []): boolean {
  if (!error || typeof error !== 'object') return false;
  const errObj = error as SupabaseErrorLike;
  const code = String(errObj.code || '');
  const msg = String(errObj.message || '').toLowerCase();
  if (code === '42P01' || code === '42883' || code === 'PGRST202' || code === 'PGRST205') {
    return true;
  }
  if (msg.includes('does not exist') || msg.includes('schema cache')) {
    return true;
  }
  return keywords.some((kw) => msg.includes(kw.toLowerCase()));
}

function mapBranchRow(row: Record<string, unknown>): Branch {
  return {
    id: String(row.id),
    code: String(row.code ?? ''),
    name: String(row.name ?? ''),
    address: row.address ? String(row.address) : undefined,
    phone: row.phone ? String(row.phone) : undefined,
    monthly_target: Number(row.monthly_target ?? 0),
    external_ref_id: row.external_ref_id ? String(row.external_ref_id) : undefined,
    sync_status: (row.sync_status as Branch['sync_status']) ?? undefined,
    created_at: row.created_at ? String(row.created_at) : undefined,
  };
}

function mapProductRow(row: Record<string, unknown>, costPrice?: number): TileProduct {
  const category: ProductCategory =
    row.product_category === 'sanitary_ware' ? 'sanitary_ware' : 'architectural_tile';
  const rawGroup = String(row.product_group || (category === 'sanitary_ware' ? 'TBVS' : 'I'));
  const group: ProductGroupCode =
    rawGroup === 'I' ||
    rawGroup === 'II' ||
    rawGroup === 'III' ||
    rawGroup === 'IV' ||
    rawGroup === 'V' ||
    rawGroup === 'TBVS'
      ? rawGroup
      : category === 'sanitary_ware'
        ? 'TBVS'
        : 'I';

  return {
    id: String(row.id),
    sku: String(row.sku ?? ''),
    name: String(row.name ?? ''),
    product_category: category,
    product_group: group,
    unit_label: row.unit_label
      ? String(row.unit_label)
      : category === 'sanitary_ware'
        ? 'Bộ'
        : 'Thùng',
    size_label: String(row.size_label ?? ''),
    material: String(row.material ?? 'Porcelain'),
    surface: String(row.surface ?? ''),
    sqm_per_box: Number(row.sqm_per_box ?? 1.44),
    pieces_per_box: Number(row.pieces_per_box ?? 4),
    weight_kg_per_box: Number(row.weight_kg_per_box ?? 0),
    retail_price: Number(row.retail_price ?? 0),
    contractor_price: Number(row.contractor_price ?? 0),
    cost_price: costPrice,
    image_url: row.image_url ? String(row.image_url) : undefined,
    external_ref_id: row.external_ref_id ? String(row.external_ref_id) : undefined,
    is_active: row.is_active !== undefined && row.is_active !== null ? Boolean(row.is_active) : true,
    created_at: row.created_at ? String(row.created_at) : undefined,
  };
}

function mapMonthlySalesTargetRow(row: Record<string, unknown>): MonthlySalesTarget {
  return {
    id: String(row.id),
    branch_id: String(row.branch_id),
    target_month: String(row.target_month ?? ''),
    sales_id: row.sales_id ? String(row.sales_id) : undefined,
    target_amount: Number(row.target_amount ?? 0),
    updated_by: row.updated_by ? String(row.updated_by) : undefined,
    created_at: row.created_at ? String(row.created_at) : undefined,
    updated_at: row.updated_at ? String(row.updated_at) : undefined,
  };
}

function mapTaxRecordRow(row: Record<string, unknown>): TaxRecord {
  const rawType = String(row.tax_type ?? 'vat_out');
  const tax_type: TaxType =
    rawType === 'vat_in' || rawType === 'cit' || rawType === 'license' || rawType === 'other'
      ? rawType
      : 'vat_out';
  const rawStatus = String(row.status ?? 'declared');
  const status: TaxStatus =
    rawStatus === 'draft' || rawStatus === 'paid' ? rawStatus : 'declared';

  return {
    id: String(row.id),
    branch_id: String(row.branch_id),
    period_key: String(row.period_key ?? ''),
    tax_type,
    tax_rate: Number(row.tax_rate ?? 0),
    taxable_amount: Number(row.taxable_amount ?? 0),
    tax_amount: Number(row.tax_amount ?? 0),
    status,
    reference_code: row.reference_code ? String(row.reference_code) : undefined,
    note: row.note ? String(row.note) : undefined,
    due_date: row.due_date ? String(row.due_date) : undefined,
    paid_at: row.paid_at ? String(row.paid_at) : undefined,
    created_by: row.created_by ? String(row.created_by) : undefined,
    created_at: row.created_at ? String(row.created_at) : undefined,
    updated_at: row.updated_at ? String(row.updated_at) : undefined,
  };
}

function mapExpenseRequestRow(
  row: Record<string, unknown>,
  staffMap: Map<string, UserProfile>
): ExpenseRequest {
  const rawStatus = String(row.status ?? 'pending');
  const status: ExpenseRequestStatus =
    rawStatus === 'approved' || rawStatus === 'rejected' ? rawStatus : 'pending';
  const requestedBy = row.requested_by ? String(row.requested_by) : undefined;
  const reviewedBy = row.reviewed_by ? String(row.reviewed_by) : undefined;

  return {
    id: String(row.id),
    branch_id: String(row.branch_id),
    expense_type: (row.expense_type as BranchExpenseType) || 'other',
    amount: Number(row.amount ?? 0),
    payment_method: row.payment_method === 'bank_transfer' ? 'bank_transfer' : 'cash',
    expense_date: String(row.expense_date ?? ''),
    description: String(row.description ?? ''),
    status,
    requested_by: requestedBy,
    requested_by_name: requestedBy ? staffMap.get(requestedBy)?.full_name || 'Nhân sự chi nhánh' : undefined,
    reviewed_by: reviewedBy,
    reviewed_by_name: reviewedBy ? staffMap.get(reviewedBy)?.full_name || 'Kế toán' : undefined,
    review_note: row.review_note ? String(row.review_note) : undefined,
    reviewed_at: row.reviewed_at ? String(row.reviewed_at) : undefined,
    created_at: String(row.created_at ?? new Date().toISOString()),
  };
}

function mapTileLotRow(row: Record<string, unknown>): TileLot {
  return {
    id: String(row.id),
    branch_id: String(row.branch_id),
    product_id: String(row.product_id),
    lot_code: String(row.lot_code ?? ''),
    shade_tone: row.shade_tone ? String(row.shade_tone) : '',
    qty_on_hand: Number(row.qty_on_hand ?? 0),
    qty_reserved: Number(row.qty_reserved ?? 0),
    created_at: row.created_at ? String(row.created_at) : undefined,
  };
}

function mapCustomerRow(row: Record<string, unknown>): Customer {
  return {
    id: String(row.id),
    branch_id: String(row.branch_id),
    name: String(row.name ?? ''),
    phone: String(row.phone ?? ''),
    address: row.address ? String(row.address) : undefined,
    tax_code: row.tax_code ? String(row.tax_code) : undefined,
    contact_name: row.contact_name ? String(row.contact_name) : undefined,
    customer_type: (row.customer_type as CustomerType) || 'contractor',
    assigned_sales_id: row.assigned_sales_id ? String(row.assigned_sales_id) : undefined,
    debt_balance: Number(row.debt_balance ?? 0),
    external_ref_id: row.external_ref_id ? String(row.external_ref_id) : undefined,
    is_active: row.is_active !== undefined && row.is_active !== null ? Boolean(row.is_active) : true,
    created_at: String(row.created_at ?? new Date().toISOString()),
  };
}

function pickLatestPod(pods?: RawDeliveryPodRow[] | null): RawDeliveryPodRow | undefined {
  if (!pods || pods.length === 0) return undefined;
  if (pods.length === 1) return pods[0];
  return [...pods].sort((a, b) => {
    const tA = new Date(a.delivered_at || a.captured_at || 0).getTime();
    const tB = new Date(b.delivered_at || b.captured_at || 0).getTime();
    return tB - tA;
  })[0];
}

function mapOrderRow(row: RawOrderRow, staffMap: Map<string, UserProfile>): Order {
  const latestPod = pickLatestPod(row.delivery_pods);
  const salesId = row.sales_id ? String(row.sales_id) : '';
  const driverId = row.driver_id ? String(row.driver_id) : undefined;

  const salesName = salesId
    ? staffMap.get(salesId)?.full_name || 'NVKD chi nhánh'
    : '';
  const driverName = driverId
    ? staffMap.get(driverId)?.full_name ||
      (latestPod?.driver_name_snapshot ? String(latestPod.driver_name_snapshot) : undefined) ||
      'Tài xế chi nhánh'
    : latestPod?.driver_name_snapshot
      ? String(latestPod.driver_name_snapshot)
      : undefined;

  const items: OrderItem[] = (row.order_items || []).map((item) => ({
    id: String(item.id),
    order_id: item.order_id ? String(item.order_id) : row.id,
    product_id: String(item.product_id),
    lot_id: item.lot_id ? String(item.lot_id) : '',
    qty_boxes: Number(item.qty_boxes ?? 0),
    unit_price: Number(item.unit_price ?? 0),
    line_total: Number(item.line_total ?? 0),
    item_type:
      item.item_type === 'addon' || item.item_type === 'breakage_replacement'
        ? item.item_type
        : 'normal',
    created_at: item.created_at ? String(item.created_at) : undefined,
  }));

  const parseNullableNumber = (val: number | string | null | undefined): number | null | undefined => {
    if (val === undefined) return undefined;
    if (val === null) return null;
    const num = Number(val);
    return Number.isNaN(num) ? null : num;
  };

  return {
    id: String(row.id),
    branch_id: String(row.branch_id),
    order_code: String(row.order_code ?? ''),
    customer_id: row.customer_id ? String(row.customer_id) : undefined,
    customer_name: String(row.customer_name ?? ''),
    customer_phone: String(row.customer_phone ?? ''),
    delivery_address: String(row.delivery_address ?? ''),
    sales_id: salesId,
    sales_name: salesName,
    driver_id: driverId,
    driver_name: driverName,
    status: row.status,
    source: row.source === 'zalo_ai' ? 'zalo_ai' : 'manual',
    invoice_type: row.invoice_type === 'consumer' ? 'consumer' : 'store',
    zalo_raw_message: row.zalo_raw_message ? String(row.zalo_raw_message) : undefined,
    total_amount: Number(row.total_amount ?? 0),
    deposit_amount: Number(row.deposit_amount ?? 0),
    paid_amount: Number(row.paid_amount ?? 0),
    total_weight_kg: Number(row.total_weight_kg ?? 0),
    notes: row.notes ? String(row.notes) : undefined,
    assigned_at: row.assigned_at ? String(row.assigned_at) : undefined,
    picked_up_at: row.picked_up_at ? String(row.picked_up_at) : undefined,
    items,
    pod_image_url: latestPod?.image_url ? String(latestPod.image_url) : undefined,
    pod_has_breakage:
      latestPod?.has_breakage !== undefined && latestPod?.has_breakage !== null
        ? Boolean(latestPod.has_breakage)
        : undefined,
    pod_breakage_note: latestPod?.breakage_note ? String(latestPod.breakage_note) : undefined,
    pod_breakage_image_url: latestPod?.breakage_image_url
      ? String(latestPod.breakage_image_url)
      : undefined,
    pod_gps_lat: latestPod ? parseNullableNumber(latestPod.gps_lat) : undefined,
    pod_gps_lng: latestPod ? parseNullableNumber(latestPod.gps_lng) : undefined,
    pod_gps_accuracy_m: latestPod ? parseNullableNumber(latestPod.gps_accuracy_m) : undefined,
    pod_location_text: latestPod?.location_text ? String(latestPod.location_text) : undefined,
    pod_driver_name_snapshot: latestPod?.driver_name_snapshot
      ? String(latestPod.driver_name_snapshot)
      : undefined,
    pod_cod_collected_amount:
      latestPod && latestPod.cod_collected_amount !== undefined && latestPod.cod_collected_amount !== null
        ? Number(latestPod.cod_collected_amount)
        : undefined,
    pod_cod_payment_method: latestPod?.cod_payment_method
      ? (latestPod.cod_payment_method as CodPaymentMethod)
      : undefined,
    pod_captured_at: latestPod?.captured_at ? String(latestPod.captured_at) : undefined,
    delivered_at: latestPod?.delivered_at ? String(latestPod.delivered_at) : undefined,
    created_at: String(row.created_at),
    updated_at: row.updated_at ? String(row.updated_at) : undefined,
  };
}

function mapAdjustmentRequestRow(
  row: Record<string, unknown>,
  ordersMap?: Map<string, Order>,
  productsMap?: Map<string, TileProduct>,
  lotsMap?: Map<string, TileLot>,
  staffMap?: Map<string, UserProfile>
): AdjustmentRequest {
  const orderId = String(row.order_id);
  const productId = String(row.product_id);
  const lotId = String(row.lot_id);
  const requestedBy = row.requested_by ? String(row.requested_by) : undefined;
  const reviewedBy = row.reviewed_by ? String(row.reviewed_by) : undefined;

  const order = ordersMap?.get(orderId);
  const product = productsMap?.get(productId);
  const lot = lotsMap?.get(lotId);

  return {
    id: String(row.id),
    branch_id: String(row.branch_id),
    order_id: orderId,
    order_code: order?.order_code,
    product_id: productId,
    product_sku: product?.sku,
    product_name: product?.name,
    lot_id: lotId,
    lot_code: lot?.lot_code,
    request_type: row.request_type as AdjustmentRequestType,
    qty_boxes: Number(row.qty_boxes ?? 0),
    unit_price: Number(row.unit_price ?? 0),
    note: row.note ? String(row.note) : undefined,
    status: (row.status as AdjustmentRequestStatus) || 'pending',
    requested_by: requestedBy,
    requested_by_name: requestedBy ? staffMap?.get(requestedBy)?.full_name : undefined,
    reviewed_by: reviewedBy,
    reviewed_by_name: reviewedBy ? staffMap?.get(reviewedBy)?.full_name : undefined,
    reviewed_at: row.reviewed_at ? String(row.reviewed_at) : undefined,
    created_at: String(row.created_at ?? new Date().toISOString()),
  };
}

/**
 * Lấy hồ sơ người dùng hiện tại từ user_profiles.
 */
export async function fetchCurrentUserProfile(userId: string): Promise<UserProfile | null> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from('user_profiles')
    .select('*')
    .eq('id', userId)
    .maybeSingle();

  throwIfError(error, 'Không thể tải thông tin tài khoản');

  const initial = data ? mapUserProfileRow(data as Record<string, unknown>) : null;
  if (!initial || initial.role === 'pending' || !initial.branch_id) {
    try {
      const { data: claimed, error: claimErr } = await supabase.rpc('claim_my_staff_invitation');
      if (!claimErr && claimed === true) {
        const { data: refreshed, error: refetchErr } = await supabase
          .from('user_profiles')
          .select('*')
          .eq('id', userId)
          .maybeSingle();
        throwIfError(refetchErr, 'Không thể tải lại thông tin tài khoản');
        return refreshed ? mapUserProfileRow(refreshed as Record<string, unknown>) : initial;
      }
    } catch {
      // Bỏ qua nếu RPC claim_my_staff_invitation chưa được cài trên DB cũ
    }
  }

  return initial;
}

/**
 * Tải toàn bộ snapshot vận hành của chi nhánh theo đúng phân quyền RLS từng vai trò.
 * TUYỆT ĐỐI chỉ truy vấn product_costs khi role === 'branch_manager'.
 */
export async function fetchBranchSnapshot(
  branchId: string,
  role: UserRole
): Promise<BranchSnapshot> {
  if (!branchId || role === 'pending') {
    return {
      branch: null,
      staffList: [],
      staffInvitations: [],
      products: [],
      lots: [],
      customers: [],
      orders: [],
      inventoryTxs: [],
      adjustmentRequests: [],
      expenses: [],
      returns: [],
      cashflow: [],
      auditLogs: [],
      monthlySalesTargets: [],
      taxRecords: [],
      expenseRequests: [],
    };
  }

  const supabase = createClient();
  const isManager = role === 'branch_manager';
  const isAccountant = role === 'accountant';
  const canViewBranchAccounting = isManager || isAccountant;
  const canReadCustomersAndReturns = canViewBranchAccounting || role === 'sales';
  const canReadWarehouseLogs = canViewBranchAccounting || role === 'sales' || role === 'warehouse';

  const staffQuery = isManager
    ? supabase
        .from('user_profiles')
        .select('*')
        .or(`branch_id.eq.${branchId},and(role.eq.pending,branch_id.is.null)`)
        .order('created_at', { ascending: false })
    : supabase.from('user_profiles').select('*').eq('branch_id', branchId);

  const [
    branchRes,
    staffRes,
    staffInvitationsRes,
    productsRes,
    productCostsRes,
    lotsRes,
    customersRes,
    ordersRes,
    inventoryRes,
    adjustmentRes,
    expensesRes,
    returnsRes,
    cashflowRes,
    auditRes,
    targetsRes,
    taxRes,
    expenseReqRes,
  ] = await Promise.all([
    supabase.from('branches').select('*').eq('id', branchId).maybeSingle(),
    staffQuery,
    isManager
      ? supabase
          .from('staff_invitations')
          .select('*')
          .eq('branch_id', branchId)
          .order('created_at', { ascending: false })
      : Promise.resolve({ data: [], error: null }),
    supabase.from('products').select('*').order('sku', { ascending: true }),
    isManager
      ? supabase.from('product_costs').select('product_id, cost_price')
      : Promise.resolve({ data: null, error: null }),
    supabase.from('tile_lots').select('*').eq('branch_id', branchId).order('lot_code', { ascending: true }),
    canReadCustomersAndReturns
      ? supabase.from('customers').select('*').eq('branch_id', branchId).order('created_at', { ascending: false })
      : Promise.resolve({ data: [], error: null }),
    supabase
      .from('orders')
      .select('*, order_items(*), delivery_pods(*)')
      .eq('branch_id', branchId)
      .order('created_at', { ascending: false }),
    canReadWarehouseLogs
      ? supabase
          .from('inventory_transactions')
          .select('*')
          .eq('branch_id', branchId)
          .order('created_at', { ascending: false })
          .limit(200)
      : Promise.resolve({ data: [], error: null }),
    canReadWarehouseLogs
      ? supabase
          .from('adjustment_requests')
          .select('*')
          .eq('branch_id', branchId)
          .order('created_at', { ascending: false })
      : Promise.resolve({ data: [], error: null }),
    canViewBranchAccounting
      ? supabase
          .from('branch_expenses')
          .select('*')
          .eq('branch_id', branchId)
          .order('expense_date', { ascending: false })
          .order('created_at', { ascending: false })
      : Promise.resolve({ data: [], error: null }),
    canReadCustomersAndReturns
      ? supabase
          .from('return_records')
          .select('*')
          .eq('branch_id', branchId)
          .order('created_at', { ascending: false })
      : Promise.resolve({ data: [], error: null }),
    canViewBranchAccounting
      ? supabase
          .from('cashflow_transactions')
          .select('*')
          .eq('branch_id', branchId)
          .order('tx_date', { ascending: false })
          .order('created_at', { ascending: false })
      : Promise.resolve({ data: [], error: null }),
    canViewBranchAccounting
      ? supabase
          .from('audit_logs')
          .select('*')
          .eq('branch_id', branchId)
          .order('created_at', { ascending: false })
          .limit(100)
      : Promise.resolve({ data: [], error: null }),
    supabase
      .from('monthly_sales_targets')
      .select('*')
      .eq('branch_id', branchId)
      .order('target_month', { ascending: false }),
    canViewBranchAccounting
      ? supabase
          .from('tax_records')
          .select('*')
          .eq('branch_id', branchId)
          .order('period_key', { ascending: false })
          .order('created_at', { ascending: false })
      : Promise.resolve({ data: [], error: null }),
    supabase
      .from('expense_requests')
      .select('*')
      .eq('branch_id', branchId)
      .order('created_at', { ascending: false }),
  ]);

  throwIfError(branchRes.error, 'Không thể tải thông tin chi nhánh');
  throwIfError(staffRes.error, 'Không thể tải danh sách nhân sự');
  if (isManager && staffInvitationsRes.error && !isMissingDatabaseArtifact(staffInvitationsRes.error, ['staff_invitations'])) {
    throwIfError(staffInvitationsRes.error, 'Không thể tải danh sách nhân sự chờ đăng nhập');
  }
  throwIfError(productsRes.error, 'Không thể tải danh mục gạch');
  if (isManager) {
    throwIfError(productCostsRes.error, 'Không thể tải bảng giá vốn');
  }
  throwIfError(lotsRes.error, 'Không thể tải tồn kho theo lô');
  throwIfError(customersRes.error, 'Không thể tải danh sách khách hàng');
  throwIfError(ordersRes.error, 'Không thể tải danh sách đơn hàng');
  throwIfError(inventoryRes.error, 'Không thể tải thẻ kho');
  throwIfError(adjustmentRes.error, 'Không thể tải phiếu yêu cầu điều chỉnh');
  throwIfError(expensesRes.error, 'Không thể tải chi phí vận hành');
  throwIfError(returnsRes.error, 'Không thể tải lịch sử hoàn hàng');
  throwIfError(cashflowRes.error, 'Không thể tải sổ dòng tiền');
  throwIfError(auditRes.error, 'Không thể tải nhật ký kiểm toán');
  if (targetsRes.error && !isMissingDatabaseArtifact(targetsRes.error, ['monthly_sales_targets'])) {
    throwIfError(targetsRes.error, 'Không thể tải chỉ tiêu doanh số tháng');
  }
  if (canViewBranchAccounting && taxRes.error && !isMissingDatabaseArtifact(taxRes.error, ['tax_records'])) {
    throwIfError(taxRes.error, 'Không thể tải sổ thuế chi nhánh');
  }
  if (expenseReqRes.error && !isMissingDatabaseArtifact(expenseReqRes.error, ['expense_requests'])) {
    throwIfError(expenseReqRes.error, 'Không thể tải đề nghị chi của nhân sự');
  }

  const branch = branchRes.data
    ? mapBranchRow(branchRes.data as Record<string, unknown>)
    : null;

  const staffList = ((staffRes.data || []) as Record<string, unknown>[]).map(mapUserProfileRow);
  const staffMap = new Map<string, UserProfile>(staffList.map((s) => [s.id, s]));
  const staffInvitations: StaffInvitation[] =
    isManager && !staffInvitationsRes.error
      ? ((staffInvitationsRes.data || []) as Record<string, unknown>[]).map(mapStaffInvitationRow)
      : [];

  const costMap = new Map<string, number>();
  if (isManager && productCostsRes.data) {
    for (const c of productCostsRes.data as Array<{ product_id: string; cost_price: number | string }>) {
      costMap.set(String(c.product_id), Number(c.cost_price ?? 0));
    }
  }

  const products = ((productsRes.data || []) as Record<string, unknown>[]).map((p) => {
    const id = String(p.id);
    const costPrice = isManager ? costMap.get(id) ?? 0 : undefined;
    return mapProductRow(p, costPrice);
  });
  const productsMap = new Map<string, TileProduct>(products.map((p) => [p.id, p]));

  const lots = ((lotsRes.data || []) as Record<string, unknown>[]).map(mapTileLotRow);
  const lotsMap = new Map<string, TileLot>(lots.map((l) => [l.id, l]));

  const customers = ((customersRes.data || []) as Record<string, unknown>[]).map(mapCustomerRow);

  const orders = ((ordersRes.data || []) as RawOrderRow[]).map((o) => mapOrderRow(o, staffMap));
  const ordersMap = new Map<string, Order>(orders.map((o) => [o.id, o]));

  const inventoryTxs: InventoryTransaction[] = (
    (inventoryRes.data || []) as Record<string, unknown>[]
  ).map((tx) => {
    const productId = String(tx.product_id);
    const lotId = String(tx.lot_id);
    const orderId = tx.order_id ? String(tx.order_id) : undefined;
    const performedById = tx.performed_by ? String(tx.performed_by) : undefined;
    const prod = productsMap.get(productId);
    const lot = lotsMap.get(lotId);
    const ord = orderId ? ordersMap.get(orderId) : undefined;

    return {
      id: String(tx.id),
      branch_id: tx.branch_id ? String(tx.branch_id) : branchId,
      order_id: orderId,
      order_code: ord?.order_code,
      product_id: productId,
      lot_id: lotId,
      product_sku: prod?.sku || productId.slice(0, 8),
      lot_code: lot?.lot_code || lotId.slice(0, 8),
      tx_type: tx.tx_type as InventoryTxType,
      qty_change: Number(tx.qty_boxes ?? 0),
      performed_by: performedById
        ? staffMap.get(performedById)?.full_name || 'Nhân sự chi nhánh'
        : 'Hệ thống',
      performed_by_id: performedById,
      note: tx.note ? String(tx.note) : '',
      created_at: String(tx.created_at),
    };
  });

  const adjustmentRequests = (
    (adjustmentRes.data || []) as Record<string, unknown>[]
  ).map((req) => mapAdjustmentRequestRow(req, ordersMap, productsMap, lotsMap, staffMap));

  const expenses: BranchExpense[] = ((expensesRes.data || []) as Record<string, unknown>[]).map(
    (e) => ({
      id: String(e.id),
      branch_id: String(e.branch_id),
      expense_type: e.expense_type as BranchExpenseType,
      amount: Number(e.amount ?? 0),
      order_id: e.order_id ? String(e.order_id) : undefined,
      description: String(e.description ?? ''),
      created_by: e.created_by ? String(e.created_by) : undefined,
      expense_date: String(e.expense_date ?? ''),
      created_at: e.created_at ? String(e.created_at) : undefined,
    })
  );

  const returns: ReturnRecord[] = ((returnsRes.data || []) as Record<string, unknown>[]).map((r) => {
    const orderId = String(r.order_id);
    const ord = ordersMap.get(orderId);
    return {
      id: String(r.id),
      branch_id: String(r.branch_id),
      order_id: orderId,
      order_code: ord?.order_code || orderId.slice(0, 8),
      product_id: String(r.product_id),
      lot_id: String(r.lot_id),
      qty_boxes: Number(r.qty_boxes ?? 0),
      original_value: Number(r.original_value ?? 0),
      refund_amount_80: Number(r.refund_amount_80 ?? 0),
      profit_fee_20: Number(r.profit_fee_20 ?? 0),
      processed_by: r.processed_by ? String(r.processed_by) : undefined,
      note: r.note ? String(r.note) : '',
      created_at: String(r.created_at),
    };
  });

  const cashflow: CashflowTransaction[] = (
    (cashflowRes.data || []) as Record<string, unknown>[]
  ).map((c) => ({
    id: String(c.id),
    branch_id: String(c.branch_id),
    direction: c.direction === 'out' ? 'out' : 'in',
    category: String(c.category ?? ''),
    payment_method: (c.payment_method as PaymentMethod) || 'bank_transfer',
    amount: Number(c.amount ?? 0),
    order_id: c.order_id ? String(c.order_id) : undefined,
    customer_id: c.customer_id ? String(c.customer_id) : undefined,
    collected_by: c.collected_by ? String(c.collected_by) : undefined,
    note: c.note ? String(c.note) : '',
    tx_date: String(c.tx_date ?? ''),
    created_by: c.created_by ? String(c.created_by) : undefined,
    created_at: c.created_at ? String(c.created_at) : undefined,
  }));

  const auditLogs: AuditLog[] = ((auditRes.data || []) as Record<string, unknown>[]).map((a) => {
    const actorId = a.actor_id ? String(a.actor_id) : undefined;
    return {
      id: String(a.id),
      branch_id: a.branch_id ? String(a.branch_id) : undefined,
      actor_id: actorId,
      actor_name: actorId ? staffMap.get(actorId)?.full_name || 'Nhân sự chi nhánh' : 'Hệ thống',
      action: String(a.action ?? ''),
      table_name: a.table_name ? String(a.table_name) : undefined,
      record_id: a.record_id ? String(a.record_id) : undefined,
      reason: a.reason ? String(a.reason) : '',
      created_at: String(a.created_at),
    };
  });

  const monthlySalesTargets: MonthlySalesTarget[] = !targetsRes.error
    ? ((targetsRes.data || []) as Record<string, unknown>[]).map(mapMonthlySalesTargetRow)
    : [];
  const taxRecords: TaxRecord[] =
    canViewBranchAccounting && !taxRes.error
      ? ((taxRes.data || []) as Record<string, unknown>[]).map(mapTaxRecordRow)
      : [];
  const expenseRequests: ExpenseRequest[] = !expenseReqRes.error
    ? ((expenseReqRes.data || []) as Record<string, unknown>[]).map((r) =>
        mapExpenseRequestRow(r, staffMap)
      )
    : [];

  return {
    branch,
    staffList,
    staffInvitations,
    products,
    lots,
    customers,
    orders,
    inventoryTxs,
    adjustmentRequests,
    expenses,
    returns,
    cashflow,
    auditLogs,
    monthlySalesTargets,
    taxRecords,
    expenseRequests,
  };
}

/**
 * Tạo đơn hàng mới nguyên tử: giữ tồn kho theo lô, tự gắn khách hàng & ghi nhận tiền cọc.
 */
export async function createOrderRpc(input: CreateOrderRpcInput): Promise<CreateOrderRpcResult> {
  if (!input.items || input.items.length === 0) {
    throw new Error('Đơn hàng phải có ít nhất 1 dòng gạch.');
  }

  const supabase = createClient();
  const baseRpcParams = {
    p_branch_id: input.branchId,
    p_sales_id: input.salesId,
    p_customer_id: input.customerId ?? null,
    p_customer_name: input.customerName.trim(),
    p_customer_phone: input.customerPhone?.trim() || null,
    p_delivery_address: input.deliveryAddress?.trim() || null,
    p_source: input.source ?? 'manual',
    p_zalo_raw_message: input.zaloRawMessage ?? null,
    p_deposit_amount: Math.max(0, Number(input.depositAmount ?? 0)),
    p_deposit_payment_method: input.depositPaymentMethod ?? 'bank_transfer',
    p_notes: input.notes ?? null,
    p_items: input.items.map((item) => ({
      product_id: item.product_id,
      lot_id: item.lot_id,
      qty_boxes: Math.trunc(item.qty_boxes),
      unit_price: item.unit_price ?? 0,
      item_type: item.item_type ?? 'normal',
    })),
    p_actor_id: input.actorId ?? null,
  };

  let { data, error } = await supabase.rpc('create_branch_order', {
    ...baseRpcParams,
    p_invoice_type: input.invoiceType ?? 'store',
  });

  if (error && isMissingDatabaseArtifact(error, ['create_branch_order', 'p_invoice_type'])) {
    const retry = await supabase.rpc('create_branch_order', baseRpcParams);
    data = retry.data;
    error = retry.error;
  }

  throwIfError(error, 'Không thể tạo đơn hàng mới');
  return data as CreateOrderRpcResult;
}

/**
 * Thủ kho xác nhận xuất kho & chỉ định tài xế giao hàng (hoặc để null cho tài xế tự nhận đơn).
 */
export async function exportOrderRpc(
  orderId: string,
  actorId: string,
  driverId: string | null = null
): Promise<void> {
  const normalizedDriverId = driverId?.trim() || null;

  const supabase = createClient();
  const { error } = await supabase.rpc('confirm_warehouse_export', {
    p_order_id: orderId,
    p_actor_id: actorId,
    p_driver_id: normalizedDriverId,
  });

  throwIfError(error, 'Không thể xác nhận xuất kho');
}

/**
 * Tài xế bấm nhận đơn đi giao (dispatched -> in_transit).
 */
export async function driverAcceptOrderRpc(orderId: string, driverId: string): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.rpc('driver_accept_order', {
    p_order_id: orderId,
    p_driver_id: driverId,
  });

  throwIfError(error, 'Không thể nhận đơn đi giao');
}

/**
 * Tài xế xác nhận đã giao hàng, lưu ảnh POD có GPS và ghi nhận thu hộ COD (nếu có).
 */
export async function driverConfirmDeliveryRpc(input: DeliveryPodInput): Promise<string> {
  if (!input.imageUrl.trim()) {
    throw new Error('Vui lòng chụp ảnh POD xác nhận giao hàng.');
  }

  const supabase = createClient();
  const { data, error } = await supabase.rpc('driver_confirm_delivery', {
    p_order_id: input.orderId,
    p_driver_id: input.driverId,
    p_image_url: input.imageUrl,
    p_gps_lat: input.gpsLat ?? null,
    p_gps_lng: input.gpsLng ?? null,
    p_gps_accuracy_m:
      input.gpsAccuracyM !== undefined && input.gpsAccuracyM !== null
        ? Math.round(input.gpsAccuracyM)
        : null,
    p_location_text: input.locationText ?? null,
    p_cod_collected_amount: Math.max(0, Number(input.codCollectedAmount ?? 0)),
    p_cod_payment_method: input.codPaymentMethod ?? 'none',
    p_has_breakage: Boolean(input.hasBreakage),
    p_breakage_note: input.breakageNote ?? null,
    p_breakage_image_url: input.breakageImageUrl ?? null,
    p_captured_at: input.capturedAt ?? new Date().toISOString(),
  });

  throwIfError(error, 'Không thể xác nhận hoàn thành giao hàng POD');
  return String(data);
}

/**
 * Gửi phiếu yêu cầu xuất bù bể vỡ hoặc hoàn hàng 80% để Trưởng chi nhánh duyệt.
 */
export async function createAdjustmentRequest(
  input: CreateAdjustmentRequestInput
): Promise<AdjustmentRequest> {
  if (!Number.isFinite(input.qtyBoxes) || input.qtyBoxes <= 0) {
    throw new Error('Số lượng thùng điều chỉnh phải lớn hơn 0.');
  }

  const supabase = createClient();
  const { data, error } = await supabase
    .from('adjustment_requests')
    .insert({
      branch_id: input.branchId,
      order_id: input.orderId,
      product_id: input.productId,
      lot_id: input.lotId,
      request_type: input.requestType,
      qty_boxes: Math.trunc(input.qtyBoxes),
      unit_price: Math.max(0, Number(input.unitPrice ?? 0)),
      note: input.note?.trim() || null,
      status: 'pending',
      requested_by: input.requestedBy,
    })
    .select('*')
    .single();

  throwIfError(error, 'Không thể gửi phiếu yêu cầu điều chỉnh');
  return mapAdjustmentRequestRow(data as Record<string, unknown>);
}

/**
 * Trưởng chi nhánh duyệt hoặc từ chối phiếu yêu cầu Bể vỡ / Hoàn hàng 80%.
 */
export async function approveAdjustmentRequestRpc(
  requestId: string,
  managerId: string,
  approved: boolean
): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.rpc('approve_adjustment_request', {
    p_request_id: requestId,
    p_manager_id: managerId,
    p_approved: approved,
  });

  throwIfError(error, approved ? 'Không thể duyệt phiếu yêu cầu' : 'Không thể từ chối phiếu yêu cầu');
}

/**
 * Ghi nhận thu công nợ khách hàng (NVKD thu đơn mình / Trưởng CN thu mọi đơn).
 */
export async function collectCustomerDebtRpc(input: CollectCustomerDebtInput): Promise<void> {
  if (!Number.isFinite(input.amount) || input.amount <= 0) {
    throw new Error('Số tiền thu nợ phải lớn hơn 0.');
  }

  const supabase = createClient();
  const { error } = await supabase.rpc('collect_customer_debt', {
    p_branch_id: input.branchId,
    p_order_id: input.orderId ?? null,
    p_customer_id: input.customerId ?? null,
    p_amount: input.amount,
    p_payment_method: input.paymentMethod,
    p_actor_id: input.actorId,
    p_note: input.note?.trim() || null,
  });

  throwIfError(error, 'Không thể ghi nhận thu công nợ khách hàng');
}

/**
 * Trưởng chi nhánh ghi nhận chi phí vận hành ngoài đơn (dầu xe, bốc xếp, điện nước, hoa hồng).
 */
export async function recordOperatingExpenseRpc(
  input: RecordOperatingExpenseInput
): Promise<string> {
  if (!Number.isFinite(input.amount) || input.amount <= 0) {
    throw new Error('Số tiền chi phí phải lớn hơn 0.');
  }
  if (!input.description.trim()) {
    throw new Error('Vui lòng nhập nội dung chi phí.');
  }

  const supabase = createClient();
  const { data, error } = await supabase.rpc('record_operating_expense', {
    p_branch_id: input.branchId,
    p_expense_type: input.expenseType,
    p_amount: input.amount,
    p_description: input.description.trim(),
    p_actor_id: input.actorId,
    p_payment_method: input.paymentMethod ?? 'cash',
    p_expense_date: input.expenseDate ?? new Date().toISOString().slice(0, 10),
    p_order_id: input.orderId ?? null,
  });

  throwIfError(error, 'Không thể lưu chi phí vận hành');
  return String(data);
}

/**
 * Trưởng chi nhánh cập nhật vai trò, chi nhánh, KPI, xe giao hàng hoặc trạng thái khóa nhân sự.
 */
export async function updateStaffProfile(
  staffId: string,
  patch: StaffProfilePatch
): Promise<UserProfile> {
  const payload: Record<string, unknown> = {
    updated_at: new Date().toISOString(),
  };

  if (patch.branch_id !== undefined) payload.branch_id = patch.branch_id;
  if (patch.role !== undefined) payload.role = patch.role;
  if (patch.full_name !== undefined) payload.full_name = patch.full_name.trim();
  if (patch.phone !== undefined) payload.phone = patch.phone ? patch.phone.trim() : null;
  if (patch.monthly_sales_target !== undefined) {
    payload.monthly_sales_target = Math.max(0, Number(patch.monthly_sales_target));
  }
  if (patch.vehicle_plate !== undefined) {
    payload.vehicle_plate = patch.vehicle_plate ? patch.vehicle_plate.trim() : null;
  }
  if (patch.vehicle_capacity_kg !== undefined) {
    payload.vehicle_capacity_kg =
      patch.vehicle_capacity_kg !== null ? Math.max(0, Number(patch.vehicle_capacity_kg)) : null;
  }
  if (patch.is_active !== undefined) payload.is_active = patch.is_active;

  const supabase = createClient();
  const { data, error } = await supabase
    .from('user_profiles')
    .update(payload)
    .eq('id', staffId)
    .select('*')
    .single();

  throwIfError(error, 'Không thể cập nhật hồ sơ nhân sự');
  return mapUserProfileRow(data as Record<string, unknown>);
}

function normalizeCustomerPhoneKey(rawPhone: string): string {
  const cleaned = rawPhone.replace(/[\s.\-()/]/g, '').trim();
  if (!cleaned) return '';
  if (cleaned.startsWith('+84')) {
    return `0${cleaned.slice(3)}`;
  }
  if (cleaned.startsWith('0084')) {
    return `0${cleaned.slice(4)}`;
  }
  if (cleaned.startsWith('84') && (cleaned.length === 11 || cleaned.length === 12)) {
    return `0${cleaned.slice(2)}`;
  }
  if (/^(?:2\d{9}|[35789]\d{8})$/.test(cleaned)) {
    return `0${cleaned}`;
  }
  return cleaned;
}

function mergeDefinedFields<T extends object>(prev: T | undefined, next: T): T {
  const merged = { ...(prev ?? {}) } as Record<string, unknown>;
  for (const [key, value] of Object.entries(next)) {
    if (value !== undefined) {
      merged[key] = value;
    }
  }
  return merged as T;
}

/**
 * Trưởng chi nhánh import hàng loạt danh mục gạch (chỉ cập nhật các trường thực sự có trong file, tách riêng cost_price sang bảng product_costs).
 */
export async function bulkUpsertProducts(rows: BulkProductUpsertInput[]): Promise<TileProduct[]> {
  if (!rows || rows.length === 0) {
    throw new Error('Danh sách sản phẩm cần nhập đang trống.');
  }

  // Khử trùng SKU trong cùng batch nhưng gộp các trường có mặt để tránh ghi đè thiếu dữ liệu
  const dedupedBySku = new Map<string, BulkProductUpsertInput>();
  for (const row of rows) {
    const normalizedSku = row.sku.trim().toUpperCase();
    if (!normalizedSku) continue;
    dedupedBySku.set(
      normalizedSku,
      mergeDefinedFields(dedupedBySku.get(normalizedSku), { ...row, sku: normalizedSku })
    );
  }

  const uniqueRows = Array.from(dedupedBySku.values());
  if (uniqueRows.length === 0) {
    throw new Error('Không có mã SKU hợp lệ để nhập.');
  }

  const supabase = createClient();
  const { data: existingProducts, error: existingProductsError } = await supabase
    .from('products')
    .select('*');
  throwIfError(existingProductsError, 'Không thể kiểm tra danh mục sản phẩm hiện có');

  const existingBySku = new Map<string, Record<string, unknown>>();
  for (const record of (existingProducts || []) as Record<string, unknown>[]) {
    const key = String(record.sku || '').trim().toUpperCase();
    if (key) {
      existingBySku.set(key, record);
    }
  }

  const insertRows: Array<{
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
    image_url: string | null;
    external_ref_id: string | null;
    is_active: boolean;
  }> = [];
  const updateTasks: Array<{
    existing: Record<string, unknown>;
    patch: Record<string, unknown>;
  }> = [];

  for (const row of uniqueRows) {
    const existing = existingBySku.get(row.sku);
    if (!existing) {
      const cleanName = row.name?.trim();
      if (!cleanName) {
        throw new Error(`Sản phẩm mới "${row.sku}" thiếu tên hàng hóa.`);
      }
      const retailPrice = row.retail_price !== undefined ? Number(row.retail_price) : 0;
      const contractorPrice =
        row.contractor_price !== undefined ? Number(row.contractor_price) : retailPrice;
      const category = row.product_category;
      const group = row.product_group;
      const isSanitary = category === 'sanitary_ware';
      const unitLabel = row.unit_label?.trim() || (isSanitary ? 'Bộ' : undefined);
      insertRows.push({
        sku: row.sku,
        name: cleanName,
        ...(category !== undefined ? { product_category: category } : {}),
        ...(group !== undefined ? { product_group: group } : {}),
        ...(unitLabel ? { unit_label: unitLabel } : {}),
        size_label: row.size_label?.trim() || 'Chưa rõ',
        material: row.material?.trim() || (isSanitary ? 'Sứ vệ sinh' : 'Porcelain'),
        surface: row.surface?.trim() || (isSanitary ? 'Men nano' : 'Bóng kiếng'),
        sqm_per_box: row.sqm_per_box !== undefined ? Number(row.sqm_per_box) : isSanitary ? 1 : 1.44,
        pieces_per_box:
          row.pieces_per_box !== undefined ? Math.trunc(Number(row.pieces_per_box)) : isSanitary ? 1 : 4,
        weight_kg_per_box:
          row.weight_kg_per_box !== undefined ? Number(row.weight_kg_per_box) : 28.5,
        retail_price: retailPrice,
        contractor_price: contractorPrice,
        image_url: row.image_url?.trim() || null,
        external_ref_id: row.external_ref_id?.trim() || null,
        is_active: row.is_active !== undefined ? row.is_active : true,
      });
      continue;
    }

    const patch: Record<string, unknown> = {};
    if (row.name !== undefined && row.name.trim() !== '') {
      patch.name = row.name.trim();
    }
    if (row.product_category !== undefined) {
      patch.product_category = row.product_category;
    }
    if (row.product_group !== undefined) {
      patch.product_group = row.product_group;
    }
    if (row.unit_label !== undefined && row.unit_label.trim() !== '') {
      patch.unit_label = row.unit_label.trim();
    }
    if (row.size_label !== undefined && row.size_label.trim() !== '') {
      patch.size_label = row.size_label.trim();
    }
    if (row.material !== undefined && row.material.trim() !== '') {
      patch.material = row.material.trim();
    }
    if (row.surface !== undefined && row.surface.trim() !== '') {
      patch.surface = row.surface.trim();
    }
    if (row.sqm_per_box !== undefined) {
      patch.sqm_per_box = Number(row.sqm_per_box);
    }
    if (row.pieces_per_box !== undefined) {
      patch.pieces_per_box = Math.trunc(Number(row.pieces_per_box));
    }
    if (row.weight_kg_per_box !== undefined) {
      patch.weight_kg_per_box = Number(row.weight_kg_per_box);
    }
    if (row.retail_price !== undefined) {
      patch.retail_price = Number(row.retail_price);
    }
    if (row.contractor_price !== undefined) {
      patch.contractor_price = Number(row.contractor_price);
    }
    if (row.image_url !== undefined && row.image_url.trim() !== '') {
      patch.image_url = row.image_url.trim();
    }
    if (row.external_ref_id !== undefined && row.external_ref_id.trim() !== '') {
      patch.external_ref_id = row.external_ref_id.trim();
    }
    if (row.is_active !== undefined) {
      patch.is_active = row.is_active;
    }

    updateTasks.push({ existing, patch });
  }

  const productRecords: Record<string, unknown>[] = [];

  if (insertRows.length > 0) {
    const { data: insertedProducts, error: insertError } = await supabase
      .from('products')
      .insert(insertRows)
      .select('*');
    throwIfError(insertError, 'Không thể thêm mới danh mục sản phẩm');
    productRecords.push(...((insertedProducts || []) as Record<string, unknown>[]));
  }

  for (const task of updateTasks) {
    if (Object.keys(task.patch).length === 0) {
      productRecords.push(task.existing);
      continue;
    }
    const { data: updatedProduct, error: updateError } = await supabase
      .from('products')
      .update(task.patch)
      .eq('id', String(task.existing.id))
      .select('*')
      .single();
    throwIfError(updateError, 'Không thể cập nhật thông tin sản phẩm');
    if (updatedProduct) {
      productRecords.push(updatedProduct as Record<string, unknown>);
    }
  }

  const skuToProductId = new Map<string, string>(
    productRecords.map((p) => [String(p.sku).toUpperCase(), String(p.id)])
  );

  const explicitCostRows: Array<{ product_id: string; cost_price: number; updated_at: string }> = [];
  const implicitProductIds: string[] = [];
  const nowIso = new Date().toISOString();

  for (const row of uniqueRows) {
    const productId = skuToProductId.get(row.sku);
    if (!productId) continue;

    if (row.cost_price !== undefined && row.cost_price !== null && !Number.isNaN(Number(row.cost_price))) {
      explicitCostRows.push({
        product_id: productId,
        cost_price: Math.max(0, Number(row.cost_price)),
        updated_at: nowIso,
      });
    } else {
      implicitProductIds.push(productId);
    }
  }

  if (explicitCostRows.length > 0) {
    const { error: costError } = await supabase
      .from('product_costs')
      .upsert(explicitCostRows, { onConflict: 'product_id' });
    throwIfError(costError, 'Không thể cập nhật bảng giá vốn sản phẩm');
  }

  const costLookup = new Map<string, number>(
    explicitCostRows.map((c) => [c.product_id, c.cost_price])
  );

  if (implicitProductIds.length > 0) {
    const { data: existingCosts, error: existingCostError } = await supabase
      .from('product_costs')
      .select('product_id, cost_price')
      .in('product_id', implicitProductIds);
    throwIfError(existingCostError, 'Không thể kiểm tra giá vốn hiện có');

    const existingSet = new Set<string>();
    for (const c of (existingCosts || []) as Array<{ product_id: string; cost_price: number | string }>) {
      const pid = String(c.product_id);
      existingSet.add(pid);
      costLookup.set(pid, Number(c.cost_price ?? 0));
    }

    const defaultCostRows = implicitProductIds
      .filter((id) => !existingSet.has(id))
      .map((id) => ({
        product_id: id,
        cost_price: 0,
        updated_at: nowIso,
      }));

    if (defaultCostRows.length > 0) {
      const { error: defaultCostError } = await supabase
        .from('product_costs')
        .upsert(defaultCostRows, { onConflict: 'product_id' });
      throwIfError(defaultCostError, 'Không thể khởi tạo giá vốn mặc định cho sản phẩm mới');
      for (const d of defaultCostRows) {
        costLookup.set(d.product_id, 0);
      }
    }
  }

  return productRecords.map((p) => {
    const id = String(p.id);
    return mapProductRow(p, costLookup.get(id));
  });
}

/**
 * Nhập hàng loạt khách hàng / nhà thầu theo khóa duy nhất (branch_id, phone).
 * Cập nhật có chọn lọc các trường được cung cấp (không ghi đè null lên địa chỉ / người phụ trách / mã tham chiếu) và chỉ gán debt_balance = 0 khi tạo mới.
 */
export async function bulkUpsertCustomers(
  branchId: string,
  rows: BulkCustomerUpsertInput[]
): Promise<Customer[]> {
  if (!rows || rows.length === 0) {
    throw new Error('Danh sách khách hàng cần nhập đang trống.');
  }

  const dedupedByPhone = new Map<string, BulkCustomerUpsertInput>();
  for (const row of rows) {
    const normalizedPhone = normalizeCustomerPhoneKey(row.phone);
    if (!normalizedPhone) continue;
    dedupedByPhone.set(
      normalizedPhone,
      mergeDefinedFields(dedupedByPhone.get(normalizedPhone), { ...row, phone: normalizedPhone })
    );
  }

  const uniqueRows = Array.from(dedupedByPhone.values());
  if (uniqueRows.length === 0) {
    throw new Error('Không có số điện thoại khách hàng hợp lệ để nhập.');
  }

  const supabase = createClient();
  const { data: existingCustomers, error: existingError } = await supabase
    .from('customers')
    .select('*')
    .eq('branch_id', branchId);
  throwIfError(existingError, 'Không thể kiểm tra danh sách khách hàng hiện có');

  const existingByPhone = new Map<string, Record<string, unknown>>();
  for (const record of (existingCustomers || []) as Record<string, unknown>[]) {
    const rawPhone = String(record.phone || '').replace(/\s+/g, '').trim();
    const normPhone = normalizeCustomerPhoneKey(rawPhone);
    if (normPhone) existingByPhone.set(normPhone, record);
    if (rawPhone) existingByPhone.set(rawPhone, record);
  }

  const insertPayloads: Array<{
    branch_id: string;
    name: string;
    phone: string;
    address: string | null;
    tax_code: string | null;
    contact_name: string | null;
    customer_type: CustomerType;
    assigned_sales_id: string | null;
    external_ref_id: string | null;
    is_active: boolean;
    debt_balance: number;
  }> = [];
  const updateTasks: Array<{
    existing: Record<string, unknown>;
    patch: Record<string, unknown>;
  }> = [];

  for (const row of uniqueRows) {
    const existing = existingByPhone.get(row.phone);
    if (!existing) {
      insertPayloads.push({
        branch_id: branchId,
        name: row.name.trim(),
        phone: row.phone,
        address: row.address?.trim() || null,
        tax_code: row.tax_code?.trim() || null,
        contact_name: row.contact_name?.trim() || null,
        customer_type: row.customer_type || 'homeowner',
        assigned_sales_id: row.assigned_sales_id ?? null,
        external_ref_id: row.external_ref_id?.trim() || null,
        is_active: row.is_active ?? true,
        debt_balance: 0,
      });
      continue;
    }

    const patch: Record<string, unknown> = {};
    if (row.name !== undefined && row.name.trim() !== '') {
      patch.name = row.name.trim();
    }
    if (row.address !== undefined && row.address !== null && row.address.trim() !== '') {
      patch.address = row.address.trim();
    }
    if (row.tax_code !== undefined && row.tax_code !== null && row.tax_code.trim() !== '') {
      patch.tax_code = row.tax_code.trim();
    }
    if (row.contact_name !== undefined && row.contact_name !== null && row.contact_name.trim() !== '') {
      patch.contact_name = row.contact_name.trim();
    }
    if (row.customer_type !== undefined) {
      patch.customer_type = row.customer_type;
    }
    if (row.assigned_sales_id !== undefined && row.assigned_sales_id !== null) {
      patch.assigned_sales_id = row.assigned_sales_id;
    }
    if (
      row.external_ref_id !== undefined &&
      row.external_ref_id !== null &&
      row.external_ref_id.trim() !== ''
    ) {
      patch.external_ref_id = row.external_ref_id.trim();
    }
    if (row.is_active !== undefined) {
      patch.is_active = row.is_active;
    }

    updateTasks.push({ existing, patch });
  }

  const resultRows: Record<string, unknown>[] = [];

  if (insertPayloads.length > 0) {
    const { data: insertedCustomers, error: insertError } = await supabase
      .from('customers')
      .insert(insertPayloads)
      .select('*');
    throwIfError(insertError, 'Không thể thêm mới danh sách khách hàng');
    resultRows.push(...((insertedCustomers || []) as Record<string, unknown>[]));
  }

  for (const task of updateTasks) {
    if (Object.keys(task.patch).length === 0) {
      resultRows.push(task.existing);
      continue;
    }
    const { data: updatedCustomer, error: updateError } = await supabase
      .from('customers')
      .update(task.patch)
      .eq('id', String(task.existing.id))
      .select('*')
      .single();
    throwIfError(updateError, 'Không thể cập nhật thông tin khách hàng');
    if (updatedCustomer) {
      resultRows.push(updatedCustomer as Record<string, unknown>);
    }
  }

  return resultRows.map(mapCustomerRow);
}

/**
 * Nhập hàng loạt tồn kho theo lô (add: cộng thêm nhập kho; overwrite: ghi đè kiểm kê).
 */
export async function bulkImportTileLotsRpc(
  branchId: string,
  mode: 'add' | 'overwrite',
  rows: BulkImportTileLotRowInput[],
  actorId: string,
  note?: string | null,
  txType?: 'import_purchase' | 'import_transfer'
): Promise<number> {
  if (!rows || rows.length === 0) {
    throw new Error('Danh sách lô gạch cần nhập đang trống.');
  }

  const supabase = createClient();
  const { data, error } = await supabase.rpc('bulk_import_tile_lots', {
    p_branch_id: branchId,
    p_mode: mode,
    p_rows: rows.map((row) => ({
      product_id: row.product_id ?? null,
      sku: row.sku?.trim().toUpperCase() ?? null,
      lot_code: row.lot_code.trim().toUpperCase(),
      shade_tone: row.shade_tone?.trim() || null,
      qty: Math.trunc(Number(row.qty)),
    })),
    p_actor_id: actorId,
    p_note: note?.trim() || null,
    p_tx_type: txType ?? null,
  });

  throwIfError(error, 'Không thể nhập tồn kho lô gạch');
  return Number(data ?? 0);
}

/**
 * Bổ sung sản phẩm mua thêm vào đơn hàng nguyên tử qua RPC add_order_addon_item.
 */
export async function addOrderAddonItemRpc(input: AddOrderAddonItemInput): Promise<void> {
  const qtyBoxes = Math.trunc(Number(input.qtyBoxes));
  if (!Number.isFinite(qtyBoxes) || qtyBoxes <= 0) {
    throw new Error('Số lượng thùng mua thêm phải lớn hơn 0.');
  }

  const supabase = createClient();
  const { error } = await supabase.rpc('add_order_addon_item', {
    p_order_id: input.orderId,
    p_product_id: input.productId,
    p_lot_id: input.lotId,
    p_qty_boxes: qtyBoxes,
    p_actor_id: input.actorId ?? null,
  });

  throwIfError(error, 'Không thể bổ sung gạch vào đơn hàng');
}

/**
 * Hủy đơn hàng chưa xuất kho và tự động giải phóng tồn kho giữ chỗ (qty_reserved) qua RPC.
 */
export async function cancelBranchOrderRpc(
  orderId: string,
  actorId: string,
  reason?: string | null
): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.rpc('cancel_branch_order', {
    p_order_id: orderId,
    p_actor_id: actorId,
    p_reason: reason?.trim() || null,
  });

  throwIfError(error, 'Không thể hủy đơn hàng');
}

/**
 * Kiểm kê điều chỉnh tồn lô (hỗ trợ ghi nhận hao hụt bể vỡ tại kho và hạch toán giá vốn qua RPC).
 */
export async function warehouseStocktakeAdjustRpc(
  input: WarehouseStocktakeAdjustInput
): Promise<void> {
  const actualQty = Math.trunc(Number(input.actualQty));
  if (!Number.isFinite(actualQty) || actualQty < 0) {
    throw new Error('Số lượng kiểm kê thực tế không được âm.');
  }

  const supabase = createClient();
  const { error } = await supabase.rpc('warehouse_stocktake_adjust', {
    p_branch_id: input.branchId,
    p_lot_id: input.lotId,
    p_actual_qty: actualQty,
    p_is_breakage: Boolean(input.isBreakage),
    p_actor_id: input.actorId,
    p_reason: input.reason?.trim() || 'Kiểm kê thực tế',
  });

  throwIfError(error, 'Không thể cập nhật kiểm kê tồn kho lô');
}

async function uploadImageToBucket(
  bucket: 'pod-images' | 'breakage-images',
  orderId: string,
  file: Blob | File,
  branchId?: string
): Promise<string> {
  if (!file || file.size <= 0) {
    throw new Error('Tệp ảnh tải lên không hợp lệ hoặc bị rỗng.');
  }

  const mime = file.type || 'image/jpeg';
  const ext = mime.includes('png') ? 'png' : mime.includes('webp') ? 'webp' : 'jpg';
  const safeBranch = (branchId || 'branch').replace(/[^a-zA-Z0-9_-]/g, '');
  const safeOrder = orderId.replace(/[^a-zA-Z0-9_-]/g, '');
  const uniqueSuffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const storagePath = `${safeBranch}/${safeOrder}/${uniqueSuffix}.${ext}`;

  const supabase = createClient();
  const { error: uploadError } = await supabase.storage
    .from(bucket)
    .upload(storagePath, file, {
      contentType: mime,
      upsert: false,
    });

  throwIfError(uploadError, 'Không thể tải ảnh lên Supabase Storage');

  // Dùng signed URL (1 năm) làm ưu tiên để ảnh luôn hiển thị kể cả khi bucket chưa bật public; fallback sang publicUrl
  const { data: signedData } = await supabase.storage
    .from(bucket)
    .createSignedUrl(storagePath, 60 * 60 * 24 * 365);
  if (signedData?.signedUrl) {
    return signedData.signedUrl;
  }

  const { data: publicData } = supabase.storage.from(bucket).getPublicUrl(storagePath);
  if (!publicData?.publicUrl) {
    throw new Error('Không lấy được đường dẫn ảnh công khai sau khi tải lên.');
  }

  return publicData.publicUrl;
}

/**
 * Tải ảnh POD đã đóng dấu GPS/ngày giờ/tên tài xế lên bucket pod-images.
 */
export async function uploadPodImage(
  orderId: string,
  file: Blob | File,
  branchId?: string
): Promise<string> {
  return uploadImageToBucket('pod-images', orderId, file, branchId);
}

/**
 * Tải ảnh gạch bể vỡ lên bucket breakage-images.
 */
export async function uploadBreakageImage(
  orderId: string,
  file: Blob | File,
  branchId?: string
): Promise<string> {
  return uploadImageToBucket('breakage-images', orderId, file, branchId);
}

export async function fetchBranchesForManager(): Promise<Branch[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from('branches')
    .select('id, code, name, address, phone, monthly_target, external_ref_id, sync_status, created_at')
    .order('created_at', { ascending: true });

  throwIfError(error, 'Không thể tải danh sách chi nhánh');
  return (data || []).map((row) => ({
    id: String(row.id),
    code: String(row.code),
    name: String(row.name),
    address: row.address ? String(row.address) : undefined,
    phone: row.phone ? String(row.phone) : undefined,
    monthly_target: Number(row.monthly_target ?? 0),
    external_ref_id: row.external_ref_id ? String(row.external_ref_id) : undefined,
    sync_status: (row.sync_status as Branch['sync_status']) || 'pending',
    created_at: row.created_at ? String(row.created_at) : undefined,
  }));
}

export interface SetupOrUpdateBranchInput {
  actorId: string;
  branchId?: string | null;
  code?: string;
  name?: string;
  address?: string | null;
  phone?: string | null;
  monthlyTarget?: number;
}

export async function setupOrUpdateBranchRpc(
  input: SetupOrUpdateBranchInput
): Promise<string> {
  const supabase = createClient();
  const cleanCode = input.code?.trim().toUpperCase() || '';
  const cleanName = input.name?.trim() || '';
  const cleanAddress = input.address?.trim() || null;
  const cleanPhone = input.phone?.trim() || null;
  const cleanTarget = Math.max(0, Number(input.monthlyTarget ?? 0));

  const { data, error } = await supabase.rpc('setup_or_update_branch', {
    p_actor_id: input.actorId,
    p_branch_id: input.branchId ?? null,
    p_code: cleanCode,
    p_name: cleanName,
    p_address: cleanAddress,
    p_phone: cleanPhone,
    p_monthly_target: cleanTarget,
  });

  if (!error && data) {
    return String(data);
  }

  // Fallback nếu SQL chưa chạy bản cập nhật mới nhất (PGRST202)
  if (error && (error.code === 'PGRST202' || error.message?.includes('setup_or_update_branch'))) {
    let resolvedBranchId = input.branchId || '';

    if (resolvedBranchId && cleanCode && cleanName) {
      const { error: updErr } = await supabase
        .from('branches')
        .update({
          code: cleanCode,
          name: cleanName,
          address: cleanAddress,
          phone: cleanPhone,
          monthly_target: cleanTarget,
        })
        .eq('id', resolvedBranchId);
      throwIfError(updErr, 'Không thể cập nhật thông tin chi nhánh');
    } else if (!resolvedBranchId) {
      if (!cleanCode || !cleanName) {
        throw new Error('Vui lòng nhập đầy đủ Mã chi nhánh và Tên chi nhánh.');
      }
      const { data: upserted, error: upsertErr } = await supabase
        .from('branches')
        .upsert(
          {
            code: cleanCode,
            name: cleanName,
            address: cleanAddress,
            phone: cleanPhone,
            monthly_target: cleanTarget,
          },
          { onConflict: 'code' }
        )
        .select('id')
        .single();
      throwIfError(upsertErr, 'Không thể tạo chi nhánh mới');
      if (!upserted?.id) {
        throw new Error('Không nhận được mã chi nhánh mới sau khi tạo.');
      }
      resolvedBranchId = String(upserted.id);
    }

    const { error: profErr } = await supabase
      .from('user_profiles')
      .update({ branch_id: resolvedBranchId })
      .eq('id', input.actorId);
    throwIfError(profErr, 'Không thể gắn chi nhánh vào hồ sơ của bạn');
    return resolvedBranchId;
  }

  throwIfError(error, 'Không thể lưu thông tin chi nhánh');
  throw new Error('Không nhận được mã chi nhánh sau khi lưu.');
}

export interface SaveTileProductInput {
  branchId: string;
  actorId: string;
  productId?: string;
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
  cost_price?: number;
  is_active?: boolean;
  initialLotCode?: string;
  initialShadeTone?: string;
  initialQty?: number;
}

export async function saveTileProduct(input: SaveTileProductInput): Promise<TileProduct> {
  const cleanSku = input.sku.trim().toUpperCase();
  const cleanName = input.name.trim();
  const cleanSize = input.size_label.trim();
  if (!cleanSku || !cleanName || !cleanSize) {
    throw new Error('Vui lòng nhập đầy đủ Mã SKU, Tên hàng hóa và Kích thước / Quy cách.');
  }

  const category: ProductCategory =
    input.product_category === 'sanitary_ware' ? 'sanitary_ware' : 'architectural_tile';
  const group: ProductGroupCode =
    category === 'sanitary_ware'
      ? 'TBVS'
      : input.product_group && input.product_group !== 'TBVS'
        ? input.product_group
        : 'I';
  const unitLabel = input.unit_label?.trim() || (category === 'sanitary_ware' ? 'Bộ' : 'Thùng');

  let saved: TileProduct | undefined;

  if (input.productId) {
    const supabase = createClient();
    const { data: conflict } = await supabase
      .from('products')
      .select('id')
      .eq('sku', cleanSku)
      .neq('id', input.productId)
      .maybeSingle();

    if (conflict) {
      throw new Error(`Mã SKU "${cleanSku}" đã tồn tại ở sản phẩm khác.`);
    }

    const patch: Record<string, unknown> = {
      sku: cleanSku,
      name: cleanName,
      product_category: category,
      product_group: group,
      unit_label: unitLabel,
      size_label: cleanSize,
      material: input.material.trim() || (category === 'sanitary_ware' ? 'Sứ vệ sinh' : 'Porcelain'),
      surface: input.surface.trim() || (category === 'sanitary_ware' ? 'Men nano' : 'Bóng kiếng'),
      sqm_per_box: input.sqm_per_box,
      pieces_per_box: Math.max(1, Math.trunc(input.pieces_per_box)),
      weight_kg_per_box: input.weight_kg_per_box,
      retail_price: input.retail_price,
      contractor_price: input.contractor_price,
      ...(input.is_active !== undefined ? { is_active: input.is_active } : {}),
    };

    const { data: updatedRow, error: updErr } = await supabase
      .from('products')
      .update(patch)
      .eq('id', input.productId)
      .select('*')
      .single();

    throwIfError(updErr, 'Không thể cập nhật thông tin sản phẩm');

    const resolvedCost = input.cost_price;
    if (input.cost_price !== undefined) {
      const { error: costErr } = await supabase
        .from('product_costs')
        .upsert(
          [
            {
              product_id: input.productId,
              cost_price: Math.max(0, Number(input.cost_price) || 0),
              updated_at: new Date().toISOString(),
            },
          ],
          { onConflict: 'product_id' }
        );
      throwIfError(costErr, 'Không thể cập nhật giá vốn sản phẩm');
    }

    saved = mapProductRow(updatedRow as Record<string, unknown>, resolvedCost);
  } else {
    const savedProducts = await bulkUpsertProducts([
      {
        sku: cleanSku,
        name: cleanName,
        product_category: category,
        product_group: group,
        unit_label: unitLabel,
        size_label: cleanSize,
        material: input.material.trim() || (category === 'sanitary_ware' ? 'Sứ vệ sinh' : 'Porcelain'),
        surface: input.surface.trim() || (category === 'sanitary_ware' ? 'Men nano' : 'Bóng kiếng'),
        sqm_per_box: input.sqm_per_box,
        pieces_per_box: Math.max(1, Math.trunc(input.pieces_per_box)),
        weight_kg_per_box: input.weight_kg_per_box,
        retail_price: input.retail_price,
        contractor_price: input.contractor_price,
        ...(input.cost_price !== undefined ? { cost_price: input.cost_price } : {}),
        is_active: input.is_active ?? true,
      },
    ]);
    saved = savedProducts[0];
  }

  if (!saved) {
    throw new Error('Không nhận được dữ liệu mã gạch sau khi lưu.');
  }

  const cleanLot = input.initialLotCode?.trim().toUpperCase();
  if (cleanLot) {
    const qty = Math.max(0, Math.trunc(input.initialQty ?? 0));
    await bulkImportTileLotsRpc(
      input.branchId,
      qty > 0 ? 'add' : 'overwrite',
      [
        {
          product_id: saved.id,
          lot_code: cleanLot,
          shade_tone: input.initialShadeTone?.trim() || 'Tone S1 / Cal 01',
          qty,
        },
      ],
      input.actorId,
      `Khởi tạo lô ${cleanLot} khi lưu mã hàng ${cleanSku}`,
      'import_purchase'
    );
  }

  return saved;
}

export async function deleteOrArchiveProductRpc(
  productId: string,
  actorId: string
): Promise<'deleted' | 'archived'> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc('delete_or_archive_tile_product', {
    p_product_id: productId,
    p_actor_id: actorId,
  });

  if (!error && (data === 'deleted' || data === 'archived')) {
    return data;
  }

  // Fallback nếu SQL chưa chạy bản RPC mới
  if (error && (error.code === 'PGRST202' || error.message?.includes('delete_or_archive_tile_product'))) {
    const { error: delErr } = await supabase.from('products').delete().eq('id', productId);
    if (!delErr) return 'deleted';
    if (delErr.code === '23503') {
      const { error: archErr } = await supabase
        .from('products')
        .update({ is_active: false })
        .eq('id', productId);
      throwIfError(archErr, 'Không thể ngừng bán mã gạch này');
      return 'archived';
    }
    throwIfError(delErr, 'Không thể xóa mã gạch');
  }

  throwIfError(error, 'Không thể xóa mã gạch');
  return 'deleted';
}

export interface AddOrInviteStaffInput {
  branchId: string;
  actorId: string;
  email: string;
  full_name: string;
  role: Exclude<UserRole, 'pending'>;
  phone?: string | null;
  monthly_sales_target?: number;
  vehicle_plate?: string | null;
  vehicle_capacity_kg?: number | null;
  invitationId?: string;
}

export interface AddOrInviteStaffResult {
  status: 'activated' | 'invited' | 'updated_invitation';
  id: string;
  email: string;
}

export async function addOrInviteBranchStaff(
  input: AddOrInviteStaffInput
): Promise<AddOrInviteStaffResult> {
  const cleanEmail = input.email.trim().toLowerCase();
  const cleanName = input.full_name.trim();
  const cleanPhone = input.phone?.trim() || null;

  if (!cleanName) {
    throw new Error('Vui lòng nhập họ và tên nhân sự.');
  }
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    throw new Error('Vui lòng nhập địa chỉ email Google hợp lệ.');
  }

  const isTargetRole = input.role === 'sales' || input.role === 'branch_manager';
  const isDriverRole = input.role === 'driver';
  const cleanTarget = isTargetRole ? Math.max(0, Number(input.monthly_sales_target) || 0) : 0;
  const cleanPlate = isDriverRole ? input.vehicle_plate?.trim() || null : null;
  const cleanCapacity = isDriverRole
    ? Math.max(1, Number(input.vehicle_capacity_kg) || 1500)
    : 1500;

  const supabase = createClient();
  const { data, error } = await supabase.rpc('add_or_invite_branch_staff', {
    p_branch_id: input.branchId,
    p_actor_id: input.actorId,
    p_email: cleanEmail,
    p_full_name: cleanName,
    p_role: input.role,
    p_phone: cleanPhone,
    p_monthly_sales_target: cleanTarget,
    p_vehicle_plate: cleanPlate,
    p_vehicle_capacity_kg: cleanCapacity,
    p_invitation_id: input.invitationId || null,
  });

  if (!error && data && typeof data === 'object') {
    const resObj = data as Record<string, unknown>;
    const statusRaw = String(resObj.status || 'invited');
    const status: AddOrInviteStaffResult['status'] =
      statusRaw === 'activated' || statusRaw === 'updated_invitation' ? statusRaw : 'invited';
    return {
      status,
      id: String(resObj.id || ''),
      email: String(resObj.email || cleanEmail),
    };
  }

  // Fallback nếu SQL chưa cập nhật hàm RPC add_or_invite_branch_staff
  if (error && isMissingDatabaseArtifact(error, ['add_or_invite_branch_staff'])) {
    const { data: existingProfile } = await supabase
      .from('user_profiles')
      .select('*')
      .ilike('email', cleanEmail)
      .maybeSingle();

    if (existingProfile) {
      const existing = mapUserProfileRow(existingProfile as Record<string, unknown>);
      if (existing.id === input.actorId) {
        throw new Error('Email này là tài khoản Trưởng chi nhánh đang đăng nhập của bạn.');
      }
      if (
        existing.branch_id === input.branchId &&
        existing.role !== 'pending' &&
        existing.is_active !== false
      ) {
        throw new Error(
          'Nhân sự với email này đang hoạt động trong chi nhánh. Vui lòng bấm Chỉnh sửa để cập nhật.'
        );
      }

      const updated = await updateStaffProfile(existing.id, {
        branch_id: input.branchId,
        full_name: cleanName,
        phone: cleanPhone,
        role: input.role,
        monthly_sales_target: cleanTarget,
        vehicle_plate: cleanPlate,
        vehicle_capacity_kg: cleanCapacity,
        is_active: true,
      });

      return {
        status: 'activated',
        id: updated.id,
        email: updated.email,
      };
    }

    throw new Error(
      'Vui lòng cập nhật tệp supabase/schema.sql mới nhất trong Supabase SQL Editor để sử dụng tính năng thêm nhân sự trước khi đăng nhập Google.'
    );
  }

  throwIfError(error, 'Không thể thêm nhân sự mới');
  throw new Error('Không nhận được kết quả sau khi lưu nhân sự.');
}

export async function deleteStaffInvitation(
  invitationId: string,
  actorId: string
): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.rpc('delete_staff_invitation', {
    p_invitation_id: invitationId,
    p_actor_id: actorId,
  });

  if (!error) return;

  if (isMissingDatabaseArtifact(error, ['delete_staff_invitation'])) {
    const { error: delErr } = await supabase
      .from('staff_invitations')
      .delete()
      .eq('id', invitationId);
    throwIfError(delErr, 'Không thể thu hồi lời mời nhân sự');
    return;
  }

  throwIfError(error, 'Không thể thu hồi lời mời nhân sự');
}

export async function upsertMonthlySalesTargetsRpc(input: {
  branchId: string;
  actorId: string;
  targetMonth: string; // 'YYYY-MM'
  branchTarget: number;
  salesTargets: Array<{ sales_id: string; target_amount: number }>;
}): Promise<number> {
  if (!/^\d{4}-\d{2}$/.test(input.targetMonth)) {
    throw new Error('Tháng chỉ tiêu không đúng định dạng YYYY-MM.');
  }

  const supabase = createClient();
  const { data, error } = await supabase.rpc('upsert_monthly_sales_targets', {
    p_branch_id: input.branchId,
    p_actor_id: input.actorId,
    p_target_month: input.targetMonth,
    p_branch_target: Math.max(0, Math.round(input.branchTarget)),
    p_sales_targets: input.salesTargets.map((s) => ({
      sales_id: s.sales_id,
      target_amount: Math.max(0, Math.round(s.target_amount)),
    })),
  });

  throwIfError(error, 'Không thể lưu chỉ tiêu doanh số tháng');
  return Number(data ?? 0);
}

export interface SaveBranchCustomerInput {
  branchId: string;
  customerId?: string;
  name: string;
  phone: string;
  address?: string | null;
  tax_code?: string | null;
  contact_name?: string | null;
  assigned_sales_id?: string | null;
  is_active?: boolean;
}

export async function saveBranchCustomer(input: SaveBranchCustomerInput): Promise<Customer> {
  const cleanName = input.name.trim();
  const cleanPhone = normalizeCustomerPhoneKey(input.phone);
  if (!cleanName) {
    throw new Error('Vui lòng nhập tên cửa hàng.');
  }
  if (!cleanPhone) {
    throw new Error('Vui lòng nhập số điện thoại cửa hàng.');
  }

  const payload = {
    name: cleanName,
    phone: cleanPhone,
    address: input.address?.trim() || null,
    tax_code: input.tax_code?.trim() || null,
    contact_name: input.contact_name?.trim() || null,
    customer_type: 'contractor' as CustomerType,
    assigned_sales_id: input.assigned_sales_id || null,
    is_active: input.is_active ?? true,
  };

  const supabase = createClient();
  if (input.customerId) {
    const { data, error } = await supabase
      .from('customers')
      .update(payload)
      .eq('id', input.customerId)
      .eq('branch_id', input.branchId)
      .select('*')
      .single();
    throwIfError(error, 'Không thể cập nhật thông tin cửa hàng');
    return mapCustomerRow(data as Record<string, unknown>);
  }

  const { data, error } = await supabase
    .from('customers')
    .insert({
      branch_id: input.branchId,
      ...payload,
      debt_balance: 0,
    })
    .select('*')
    .single();
  throwIfError(error, 'Không thể thêm cửa hàng mới');
  return mapCustomerRow(data as Record<string, unknown>);
}

export async function deleteBranchCustomerRpc(
  customerId: string,
  actorId: string
): Promise<'deleted' | 'archived'> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc('delete_branch_customer', {
    p_customer_id: customerId,
    p_actor_id: actorId,
  });

  if (!error && (data === 'deleted' || data === 'archived')) {
    return data;
  }

  if (error && isMissingDatabaseArtifact(error, ['delete_branch_customer'])) {
    const { error: delErr } = await supabase.from('customers').delete().eq('id', customerId);
    if (!delErr) return 'deleted';
    if (delErr.code === '23503') {
      const { error: archErr } = await supabase
        .from('customers')
        .update({ is_active: false })
        .eq('id', customerId);
      throwIfError(archErr, 'Không thể lưu trữ cửa hàng này');
      return 'archived';
    }
    throwIfError(delErr, 'Không thể xóa cửa hàng');
  }

  throwIfError(error, 'Không thể xóa cửa hàng');
  return 'deleted';
}

export interface SaveTaxRecordInput {
  branchId: string;
  actorId: string;
  taxId?: string;
  period_key: string;
  tax_type: TaxType;
  tax_rate: number;
  taxable_amount: number;
  tax_amount: number;
  status: TaxStatus;
  reference_code?: string | null;
  note?: string | null;
  due_date?: string | null;
  paid_at?: string | null;
}

export async function saveTaxRecord(input: SaveTaxRecordInput): Promise<TaxRecord> {
  if (!input.period_key.trim()) {
    throw new Error('Vui lòng nhập kỳ kê khai thuế (VD: 2026-12 hoặc 2026-Q4).');
  }

  const payload = {
    period_key: input.period_key.trim(),
    tax_type: input.tax_type,
    tax_rate: Math.max(0, Number(input.tax_rate) || 0),
    taxable_amount: Math.max(0, Math.round(Number(input.taxable_amount) || 0)),
    tax_amount: Math.max(0, Math.round(Number(input.tax_amount) || 0)),
    status: input.status,
    reference_code: input.reference_code?.trim() || null,
    note: input.note?.trim() || null,
    due_date: input.due_date || null,
    paid_at: input.status === 'paid' ? input.paid_at || new Date().toISOString().slice(0, 10) : null,
    updated_at: new Date().toISOString(),
  };

  const supabase = createClient();
  if (input.taxId) {
    const { data, error } = await supabase
      .from('tax_records')
      .update(payload)
      .eq('id', input.taxId)
      .eq('branch_id', input.branchId)
      .select('*')
      .single();
    throwIfError(error, 'Không thể cập nhật tờ khai thuế');
    return mapTaxRecordRow(data as Record<string, unknown>);
  }

  const { data, error } = await supabase
    .from('tax_records')
    .insert({
      branch_id: input.branchId,
      created_by: input.actorId,
      ...payload,
    })
    .select('*')
    .single();
  throwIfError(error, 'Không thể lưu hồ sơ thuế mới');
  return mapTaxRecordRow(data as Record<string, unknown>);
}

export async function deleteTaxRecord(branchId: string, taxId: string): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase
    .from('tax_records')
    .delete()
    .eq('id', taxId)
    .eq('branch_id', branchId);
  throwIfError(error, 'Không thể xóa hồ sơ thuế');
}

export interface CreateExpenseRequestInput {
  branchId: string;
  actorId: string;
  expenseType: BranchExpenseType;
  amount: number;
  paymentMethod: 'cash' | 'bank_transfer';
  expenseDate: string;
  description: string;
}

export async function createExpenseRequest(
  input: CreateExpenseRequestInput
): Promise<ExpenseRequest> {
  const cleanDesc = input.description.trim();
  const rounded = Math.round(Number(input.amount) || 0);
  if (rounded <= 0) {
    throw new Error('Số tiền đề nghị chi phải lớn hơn 0.');
  }
  if (!cleanDesc) {
    throw new Error('Vui lòng nhập nội dung / lý do đề nghị chi.');
  }

  const supabase = createClient();
  const { data, error } = await supabase
    .from('expense_requests')
    .insert({
      branch_id: input.branchId,
      expense_type: input.expenseType,
      amount: rounded,
      payment_method: input.paymentMethod,
      expense_date: input.expenseDate || new Date().toISOString().slice(0, 10),
      description: cleanDesc,
      status: 'pending',
      requested_by: input.actorId,
    })
    .select('*')
    .single();

  throwIfError(error, 'Không thể gửi yêu cầu chi tới Kế toán');
  return mapExpenseRequestRow((data || {}) as Record<string, unknown>, new Map());
}

export async function reviewExpenseRequestRpc(
  requestId: string,
  actorId: string,
  approved: boolean,
  reviewNote?: string | null
): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.rpc('review_expense_request', {
    p_request_id: requestId,
    p_actor_id: actorId,
    p_approved: approved,
    p_review_note: reviewNote?.trim() || null,
  });

  throwIfError(error, approved ? 'Không thể duyệt yêu cầu chi' : 'Không thể từ chối yêu cầu chi');
}
