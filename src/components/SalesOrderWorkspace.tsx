'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  AdjustmentRequest,
  ARCHITECTURAL_GROUPS,
  Customer,
  CustomerType,
  INVOICE_TYPE_LABELS,
  InvoiceType,
  MonthlySalesTarget,
  ORDER_STATUS_LABELS,
  Order,
  OrderStatus,
  PaymentMethod,
  PRODUCT_CATEGORY_LABELS,
  ReturnRecord,
  ROLE_PERMISSIONS,
  TileLot,
  TileProduct,
  UserProfile,
} from '@/types/domain';
import { formatVND } from '@/lib/demo-data';
import { resolvePeriodTargetForStaff } from '@/lib/report-exporter';
import { parseZaloMessageLocally } from '@/lib/zalo-ai-parser';
import {
  AlertCircle,
  AlertTriangle,
  Ban,
  Banknote,
  BarChart3,
  Building2,
  Calculator,
  Check,
  CheckCircle2,
  Clock,
  Edit3,
  FileText,
  Landmark,
  PackagePlus,
  Plus,
  Printer,
  QrCode,
  RotateCcw,
  Search,
  Sparkles,
  Store,
  Target,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';

export interface CreateSalesOrderPayload {
  customerId?: string | null;
  customerType: CustomerType;
  invoiceType: InvoiceType;
  customerName: string;
  customerPhone: string;
  deliveryAddress: string;
  source: 'manual' | 'zalo_ai';
  zaloRawMessage?: string;
  depositAmount: number;
  depositPaymentMethod: Exclude<PaymentMethod, 'card'>;
  notes?: string;
  items: Array<{
    product_id: string;
    lot_id: string;
    qty_boxes: number;
    unit_price: number;
  }>;
}

export interface CreateAdjustmentRequestPayload {
  orderId: string;
  productId: string;
  lotId: string;
  requestType: 'breakage_replace' | 'return_80';
  qtyBoxes: number;
  unitPrice: number;
  note: string;
}

interface SalesOrderWorkspaceProps {
  currentUser: UserProfile;
  products: TileProduct[];
  lots: TileLot[];
  orders: Order[];
  returns?: ReturnRecord[];
  customers?: Customer[];
  adjustmentRequests?: AdjustmentRequest[];
  monthlySalesTargets?: MonthlySalesTarget[];
  onCreateOrder: (newOrder: CreateSalesOrderPayload) => Promise<void> | void;
  onCancelOrder?: (orderId: string, reason?: string) => Promise<void> | void;
  onCreateAdjustmentRequest?: (
    input: CreateAdjustmentRequestPayload
  ) => Promise<void> | void;
  onReviewAdjustmentRequest?: (
    requestId: string,
    approved: boolean
  ) => Promise<void> | void;
  onAddExtraToOrder?: (
    orderId: string,
    productId: string,
    lotId: string,
    qtyBoxes: number
  ) => Promise<void> | void;
  onRecordBreakage?: (
    orderId: string,
    productId: string,
    lotId: string,
    qtyBoxes: number,
    note: string
  ) => Promise<void> | void;
  onProcessReturn80?: (
    orderId: string,
    productId: string,
    lotId: string,
    qtyBoxes: number,
    note: string,
    feePercent?: number
  ) => Promise<void> | void;
  onOpenPrintSheet?: (order: Order) => void;
  onOpenQrScanner?: () => void;
  qrSelection?: { productId: string; lotId: string; seq: number } | null;
  onQrSelectionConsumed?: () => void;
}

interface OrderLineDraft {
  key: string;
  productId: string;
  lotId: string;
  qtyBoxes: number;
}

const SAMPLE_ZALO_MESSAGES = [
  'Anh Minh đặt 45m2 gạch 60x60 vân đá xám giao công trình 88 Nguyễn Thị Thập Q7, SĐT 0909888777',
  'Chị Hương lấy 25 thùng gạch giả gỗ 40x80 giao 12 Lê Văn Lương Nhà Bè, 0918222333',
];

const DEPOSIT_METHOD_OPTIONS: {
  value: Exclude<PaymentMethod, 'card'>;
  label: string;
  icon: typeof Banknote;
}[] = [
  { value: 'bank_transfer', label: 'Chuyển khoản', icon: Landmark },
  { value: 'cash', label: 'Tiền mặt', icon: Banknote },
];

function getProductSelectLabel(p: TileProduct): string {
  const catPrefix =
    p.product_category === 'sanitary_ware' || p.product_group === 'TBVS'
      ? 'TBVS'
      : `Nhóm ${p.product_group || 'I'}`;
  return `[${catPrefix} | ${p.sku}] ${p.name}`;
}

function normalizePhone(phone?: string): string {
  return (phone || '').replace(/\s+/g, '').trim();
}

function getOrderStatusClasses(status: OrderStatus): string {
  switch (status) {
    case 'delivered':
      return 'bg-emerald-50 text-emerald-800 border-emerald-200';
    case 'in_transit':
      return 'bg-blue-50 text-blue-800 border-blue-200';
    case 'dispatched':
      return 'bg-indigo-50 text-indigo-800 border-indigo-200';
    case 'pending_warehouse':
      return 'bg-amber-50 text-amber-800 border-amber-200';
    case 'cancelled':
      return 'bg-red-50 text-red-800 border-red-200';
    case 'draft_ai':
    default:
      return 'bg-slate-100 text-slate-700 border-slate-200';
  }
}

function getAdjustmentStatusClasses(status: AdjustmentRequest['status']): string {
  switch (status) {
    case 'approved':
      return 'bg-emerald-50 text-emerald-800 border-emerald-200';
    case 'rejected':
      return 'bg-red-50 text-red-800 border-red-200';
    case 'pending':
    default:
      return 'bg-amber-50 text-amber-800 border-amber-300';
  }
}

function getAdjustmentStatusLabel(status: AdjustmentRequest['status']): string {
  switch (status) {
    case 'approved':
      return 'Đã duyệt';
    case 'rejected':
      return 'Đã từ chối';
    case 'pending':
    default:
      return 'Chờ Trưởng CN duyệt';
  }
}

function pickBestLotForProduct(productLots: TileLot[]): TileLot | undefined {
  return (
    productLots.find((l) => l.qty_on_hand - l.qty_reserved > 0) ||
    productLots[0]
  );
}

function extractSalesYearMonth(
  dateStr?: string
): { year: string; month: string } | null {
  if (!dateStr) return null;
  const dateOnly = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/.exec(dateStr.trim());
  if (dateOnly) {
    return { year: dateOnly[1], month: String(Number(dateOnly[2])) };
  }
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return null;
  return { year: String(d.getFullYear()), month: String(d.getMonth() + 1) };
}

export default function SalesOrderWorkspace({
  currentUser,
  products,
  lots,
  orders,
  returns = [],
  customers = [],
  adjustmentRequests = [],
  monthlySalesTargets = [],
  onCreateOrder,
  onCancelOrder,
  onCreateAdjustmentRequest,
  onReviewAdjustmentRequest,
  onAddExtraToOrder,
  onRecordBreakage,
  onProcessReturn80,
  onOpenPrintSheet,
  onOpenQrScanner,
  qrSelection,
  onQrSelectionConsumed,
}: SalesOrderWorkspaceProps) {
  const [salesView, setSalesView] = useState<'orders' | 'my_kpi'>('orders');
  const [kpiYear, setKpiYear] = useState<string>(() =>
    String(new Date().getFullYear())
  );
  const [kpiMonth, setKpiMonth] = useState<string>(() =>
    String(new Date().getMonth() + 1)
  );
  const [cancelTargetOrder, setCancelTargetOrder] = useState<Order | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [cancellingOrder, setCancellingOrder] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);

  const [zaloText, setZaloText] = useState('');
  const [parsing, setParsing] = useState(false);
  const [aiNote, setAiNote] = useState<string | null>(null);
  const [lastQrSeq, setLastQrSeq] = useState(0);

  // Cửa hàng / khách hàng & loại hóa đơn
  const [customerSearch, setCustomerSearch] = useState('');
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(null);
  const [invoiceType, setInvoiceType] = useState<InvoiceType>('store');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [deliveryAddress, setDeliveryAddress] = useState('');

  // Danh sách dòng gạch trong đơn mới
  const [orderLines, setOrderLines] = useState<OrderLineDraft[]>([
    { key: 'line-1', productId: '', lotId: '', qtyBoxes: 10 },
  ]);
  const [lineSearches, setLineSearches] = useState<Record<string, string>>({});
  const [lineSeq, setLineSeq] = useState(2);

  if (qrSelection && qrSelection.seq !== lastQrSeq) {
    setLastQrSeq(qrSelection.seq);
    setOrderLines((prev) => {
      const first = prev[0];
      if (first && !first.productId) {
        return [
          { ...first, productId: qrSelection.productId, lotId: qrSelection.lotId },
          ...prev.slice(1),
        ];
      }
      const alreadyExists = prev.some(
        (line) => line.productId === qrSelection.productId && line.lotId === qrSelection.lotId
      );
      if (alreadyExists) {
        return prev;
      }
      return [
        {
          key: `line-qr-${qrSelection.seq}`,
          productId: qrSelection.productId,
          lotId: qrSelection.lotId,
          qtyBoxes: 10,
        },
        ...prev,
      ];
    });
  }

  useEffect(() => {
    if (qrSelection) {
      onQrSelectionConsumed?.();
    }
  }, [qrSelection, onQrSelectionConsumed]);

  const [depositAmount, setDepositAmount] = useState(0);
  const [depositPaymentMethod, setDepositPaymentMethod] =
    useState<Exclude<PaymentMethod, 'card'>>('bank_transfer');
  const [reviewingReqId, setReviewingReqId] = useState<string | null>(null);
  const [reviewReqError, setReviewReqError] = useState<string | null>(null);
  const [orderNotes, setOrderNotes] = useState('');
  const [orderSource, setOrderSource] = useState<'manual' | 'zalo_ai'>('manual');
  const [submittingOrder, setSubmittingOrder] = useState(false);
  const [orderError, setOrderError] = useState<string | null>(null);

  // Bộ tính m² -> thùng
  const [calcSqm, setCalcSqm] = useState(30);
  const [wastagePct, setWastagePct] = useState(5);

  // Tìm kiếm & lọc danh sách đơn
  const [orderSearch, setOrderSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | OrderStatus>('all');

  // Modal xử lý phát sinh (Mua thêm / Bể vỡ / Hoàn hàng 80%)
  const [editingOrder, setEditingOrder] = useState<Order | null>(null);
  const [editAction, setEditAction] = useState<'addon' | 'breakage' | 'return80'>('addon');
  const [selectedItemId, setSelectedItemId] = useState<string>('');
  const [actionQty, setActionQty] = useState(2);
  const [returnFeePercent, setReturnFeePercent] = useState(20);
  const [actionNote, setActionNote] = useState('');
  const [submittingAction, setSubmittingAction] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const isManager = currentUser.role === 'branch_manager';
  const canApproveAdjustments =
    isManager || ROLE_PERMISSIONS[currentUser.role]?.canApproveReturnsAndBreakage;
  const contractorPricing = invoiceType === 'store';

  const productsById = useMemo(
    () => new Map(products.map((p) => [p.id, p])),
    [products]
  );
  const activeProducts = useMemo(
    () => products.filter((p) => p.is_active !== false),
    [products]
  );
  const lotsById = useMemo(() => new Map(lots.map((l) => [l.id, l])), [lots]);
  const customersById = useMemo(
    () => new Map(customers.map((c) => [c.id, c])),
    [customers]
  );

  const selectedCustomer = selectedCustomerId
    ? customersById.get(selectedCustomerId) || null
    : null;

  useEffect(() => {
    if (!editingOrder) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submittingAction) {
        setEditingOrder(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [editingOrder, submittingAction]);

  // Chuẩn hóa dòng gạch với fallback tự động khi danh mục mới được tải
  const resolvedLines = useMemo(() => {
    return orderLines.map((line) => {
      const matchedProduct = productsById.get(line.productId);
      const product =
        matchedProduct && matchedProduct.is_active !== false
          ? matchedProduct
          : activeProducts[0];
      const productLots = product
        ? lots.filter((l) => l.product_id === product.id)
        : [];
      const lot =
        productLots.find((l) => l.id === line.lotId) || pickBestLotForProduct(productLots);
      const unitPrice = product
        ? contractorPricing
          ? product.contractor_price
          : product.retail_price
        : 0;
        const isTile = !product || product.product_category !== 'sanitary_ware';
        const qtyBoxes = Math.max(1, Math.trunc(line.qtyBoxes || 1));
        const lineTotal = qtyBoxes * unitPrice;
        const lineSqm = product && isTile ? qtyBoxes * product.sqm_per_box : 0;
        const lineWeightKg = product ? qtyBoxes * product.weight_kg_per_box : 0;
      const availableBoxes = lot
        ? Math.max(0, lot.qty_on_hand - lot.qty_reserved)
        : 0;

      return {
        key: line.key,
        product,
        productLots,
        lot,
        qtyBoxes,
        unitPrice,
        lineTotal,
        lineSqm,
        lineWeightKg,
        availableBoxes,
      };
    });
  }, [orderLines, productsById, activeProducts, lots, contractorPricing]);

  const orderTotals = useMemo(() => {
    let totalAmount = 0;
    let totalSqm = 0;
    let totalWeightKg = 0;
    const lotDemand = new Map<string, number>();

    for (const row of resolvedLines) {
      totalAmount += row.lineTotal;
      totalSqm += row.lineSqm;
      totalWeightKg += row.lineWeightKg;
      if (row.lot) {
        lotDemand.set(row.lot.id, (lotDemand.get(row.lot.id) || 0) + row.qtyBoxes);
      }
    }

    const stockConflicts: string[] = [];
    for (const [lotId, needed] of lotDemand.entries()) {
      const lot = lotsById.get(lotId);
      if (!lot) continue;
      const prod = productsById.get(lot.product_id);
      const unitLabel = prod?.unit_label || (prod?.product_category === 'sanitary_ware' ? 'bộ' : 'thùng');
      const available = Math.max(0, lot.qty_on_hand - lot.qty_reserved);
      if (needed > available) {
        stockConflicts.push(
          `Lô ${lot.lot_code} chỉ còn ${available} ${unitLabel} khả dụng (cần ${needed} ${unitLabel}).`
        );
      }
    }

    return {
      totalAmount,
      totalSqm,
      totalWeightKg,
      stockConflicts,
    };
  }, [resolvedLines, lotsById, productsById]);

  const kpiAvailableYears = useMemo(() => {
    const years = new Set<string>([kpiYear, '2026', '2025']);
    for (const ord of orders) {
      if (ord.sales_id !== currentUser.id) continue;
      const ym = extractSalesYearMonth(ord.created_at);
      if (ym) years.add(ym.year);
    }
    for (const t of monthlySalesTargets) {
      if (t.sales_id === currentUser.id) {
        const ym = extractSalesYearMonth(t.target_month);
        if (ym) years.add(ym.year);
      }
    }
    return Array.from(years).sort((a, b) => Number(b) - Number(a));
  }, [orders, monthlySalesTargets, currentUser.id, kpiYear]);

  const personalKpiStats = useMemo(() => {
    const periodMode: 'month' | 'year' = kpiMonth === 'all' ? 'year' : 'month';
    const monthNum =
      kpiMonth === 'all' ? 1 : Math.max(1, Math.min(12, Number(kpiMonth) || 1));

    const myOrdersAll = orders.filter((o) => o.sales_id === currentUser.id);
    const myOrderIds = new Set(myOrdersAll.map((o) => o.id));
    const ordersByIdLocal = new Map(myOrdersAll.map((o) => [o.id, o]));

    const matchSelectedPeriod = (dateStr?: string) => {
      const ym = extractSalesYearMonth(dateStr);
      if (!ym) return false;
      if (ym.year !== kpiYear) return false;
      if (periodMode === 'month' && ym.month !== kpiMonth) return false;
      return true;
    };

    const periodOrders = myOrdersAll.filter(
      (o) => o.status !== 'cancelled' && matchSelectedPeriod(o.created_at)
    );
    const periodReturns = returns.filter(
      (r) => myOrderIds.has(r.order_id) && matchSelectedPeriod(r.created_at)
    );

    const bookedSales = periodOrders.reduce((s, o) => s + o.total_amount, 0);
    const deliveredGross = periodOrders
      .filter((o) => o.status === 'delivered')
      .reduce((s, o) => s + o.total_amount, 0);
    const returnedTotal = periodReturns.reduce((s, r) => s + r.original_value, 0);
    const realizedSales = Math.max(0, deliveredGross - returnedTotal);

    const targetSales = resolvePeriodTargetForStaff(
      currentUser,
      periodMode,
      kpiYear,
      monthNum,
      monthlySalesTargets
    );
    const targetPct =
      targetSales > 0 ? Math.round((realizedSales / targetSales) * 100) : 0;

    type GroupKey = 'I' | 'II' | 'III' | 'IV' | 'V' | 'TBVS';
    const groupMap = new Map<
      GroupKey,
      {
        key: GroupKey;
        label: string;
        bookedQty: number;
        realizedQty: number;
        bookedAmount: number;
        realizedAmount: number;
      }
    >();

    for (const g of ARCHITECTURAL_GROUPS) {
      groupMap.set(g, {
        key: g,
        label: `Gạch kiến trúc — Nhóm ${g}`,
        bookedQty: 0,
        realizedQty: 0,
        bookedAmount: 0,
        realizedAmount: 0,
      });
    }
    groupMap.set('TBVS', {
      key: 'TBVS',
      label: PRODUCT_CATEGORY_LABELS.sanitary_ware,
      bookedQty: 0,
      realizedQty: 0,
      bookedAmount: 0,
      realizedAmount: 0,
    });

    const getGroupForProduct = (prod?: TileProduct): GroupKey => {
      if (prod?.product_category === 'sanitary_ware' || prod?.product_group === 'TBVS') {
        return 'TBVS';
      }
      if (
        prod?.product_group === 'I' ||
        prod?.product_group === 'II' ||
        prod?.product_group === 'III' ||
        prod?.product_group === 'IV' ||
        prod?.product_group === 'V'
      ) {
        return prod.product_group;
      }
      return 'I';
    };

    for (const ord of periodOrders) {
      for (const item of ord.items) {
        if (item.item_type === 'breakage_replacement') continue;
        const gk = getGroupForProduct(productsById.get(item.product_id));
        const entry = groupMap.get(gk)!;
        entry.bookedQty += item.qty_boxes;
        entry.bookedAmount += item.line_total;
        if (ord.status === 'delivered') {
          entry.realizedQty += item.qty_boxes;
          entry.realizedAmount += item.line_total;
        }
      }
    }

    for (const ret of periodReturns) {
      const ord = ordersByIdLocal.get(ret.order_id);
      if (!ord || ord.status !== 'delivered') continue;
      const gk = getGroupForProduct(productsById.get(ret.product_id));
      const entry = groupMap.get(gk)!;
      entry.realizedQty = Math.max(0, entry.realizedQty - (ret.qty_boxes || 0));
      entry.realizedAmount = Math.max(0, entry.realizedAmount - (ret.original_value || 0));
    }

    const groupRows = Array.from(groupMap.values());

    // Chuỗi 12 tháng T1..T12 của năm đang chọn
    const monthlySeries = Array.from({ length: 12 }, (_, idx) => {
      const m = idx + 1;
      const mStr = String(m);
      const mOrders = myOrdersAll.filter((o) => {
        if (o.status === 'cancelled') return false;
        const ym = extractSalesYearMonth(o.created_at);
        return ym?.year === kpiYear && ym.month === mStr;
      });
      const mReturns = returns.filter((r) => {
        if (!myOrderIds.has(r.order_id)) return false;
        const ym = extractSalesYearMonth(r.created_at);
        return ym?.year === kpiYear && ym.month === mStr;
      });
      const booked = mOrders.reduce((s, o) => s + o.total_amount, 0);
      const deliv = mOrders
        .filter((o) => o.status === 'delivered')
        .reduce((s, o) => s + o.total_amount, 0);
      const retAmt = mReturns.reduce((s, r) => s + r.original_value, 0);
      const realized = Math.max(0, deliv - retAmt);
      const target = resolvePeriodTargetForStaff(
        currentUser,
        'month',
        kpiYear,
        m,
        monthlySalesTargets
      );
      const pct = target > 0 ? Math.round((realized / target) * 100) : 0;
      return {
        monthKey: mStr,
        label: `T${m}`,
        booked,
        realized,
        target,
        pct,
        orderCount: mOrders.length,
      };
    });

    return {
      periodMode,
      orderCount: periodOrders.length,
      bookedSales,
      realizedSales,
      targetSales,
      targetPct,
      groupRows,
      monthlySeries,
    };
  }, [
    orders,
    returns,
    currentUser,
    kpiYear,
    kpiMonth,
    monthlySalesTargets,
    productsById,
  ]);

  const matchingCustomers = useMemo(() => {
    const activeCustomers = customers.filter((c) => c.is_active !== false);
    if (activeCustomers.length === 0) return [];
    const q = customerSearch.trim().toLowerCase();
    const list = q
      ? activeCustomers.filter(
          (c) =>
            c.name.toLowerCase().includes(q) ||
            c.phone.toLowerCase().includes(q) ||
            (c.address || '').toLowerCase().includes(q)
        )
      : activeCustomers;
    return list.slice(0, 8);
  }, [customers, customerSearch]);

  const scopedOrders = useMemo(() => {
    if (canApproveAdjustments) return orders;
    return orders.filter((o) => o.sales_id === currentUser.id);
  }, [orders, canApproveAdjustments, currentUser.id]);

  const filteredOrders = useMemo(() => {
    const q = orderSearch.trim().toLowerCase();
    return scopedOrders.filter((o) => {
      if (statusFilter !== 'all' && o.status !== statusFilter) return false;
      if (!q) return true;
      return (
        o.order_code.toLowerCase().includes(q) ||
        o.customer_name.toLowerCase().includes(q) ||
        (o.customer_phone || '').toLowerCase().includes(q)
      );
    });
  }, [scopedOrders, statusFilter, orderSearch]);

  const ordersById = useMemo(
    () => new Map(orders.map((o) => [o.id, o])),
    [orders]
  );

  const visibleRequests = useMemo(() => {
    return adjustmentRequests.filter((req) => {
      if (canApproveAdjustments) return true;
      const linkedOrder = ordersById.get(req.order_id);
      return (
        req.requested_by === currentUser.id ||
        linkedOrder?.sales_id === currentUser.id
      );
    });
  }, [adjustmentRequests, canApproveAdjustments, ordersById, currentUser.id]);

  const pendingCountByOrderId = useMemo(() => {
    const map = new Map<string, number>();
    for (const req of visibleRequests) {
      if (req.status === 'pending') {
        map.set(req.order_id, (map.get(req.order_id) || 0) + 1);
      }
    }
    return map;
  }, [visibleRequests]);

  const handleSelectCustomer = (customer: Customer) => {
    setSelectedCustomerId(customer.id);
    setCustomerName(customer.name);
    setCustomerPhone(customer.phone);
    setDeliveryAddress(customer.address || '');
    setCustomerSearch('');
    setOrderError(null);
  };

  const handleClearSelectedCustomer = () => {
    setSelectedCustomerId(null);
    setCustomerName('');
    setCustomerPhone('');
    setDeliveryAddress('');
    setOrderError(null);
  };

  const handleUpdateLine = (
    key: string,
    patch: Partial<Pick<OrderLineDraft, 'productId' | 'lotId' | 'qtyBoxes'>>
  ) => {
    setOrderLines((prev) =>
      prev.map((line) => {
        if (line.key !== key) return line;
        if (patch.productId !== undefined && patch.productId !== line.productId) {
          const nextLot = pickBestLotForProduct(
            lots.filter((l) => l.product_id === patch.productId)
          );
          return {
            ...line,
            productId: patch.productId,
            lotId: nextLot?.id || '',
          };
        }
        return { ...line, ...patch };
      })
    );
  };

  const handleAddOrderLine = () => {
    const defaultProd = activeProducts[0];
    const defaultLot = defaultProd
      ? pickBestLotForProduct(lots.filter((l) => l.product_id === defaultProd.id))
      : undefined;
    setOrderLines((prev) => [
      ...prev,
      {
        key: `line-${lineSeq}`,
        productId: defaultProd?.id || '',
        lotId: defaultLot?.id || '',
        qtyBoxes: 5,
      },
    ]);
    setLineSeq((s) => s + 1);
  };

  const handleRemoveOrderLine = (key: string) => {
    setOrderLines((prev) => (prev.length <= 1 ? prev : prev.filter((l) => l.key !== key)));
  };

  const handleApplySqmCalc = () => {
    const firstProduct = resolvedLines[0]?.product;
    if (
      !firstProduct ||
      firstProduct.product_category === 'sanitary_ware' ||
      calcSqm <= 0
    ) {
      return;
    }
    const totalSqm = calcSqm * (1 + Math.max(0, wastagePct) / 100);
    const boxes = Math.max(1, Math.ceil(totalSqm / firstProduct.sqm_per_box));
    const targetKey = resolvedLines[0].key;
    handleUpdateLine(targetKey, { qtyBoxes: boxes });
  };

  const handleParseZalo = async () => {
    if (!zaloText.trim()) return;
    setParsing(true);
    setAiNote(null);
    setOrderError(null);
    try {
      const data = parseZaloMessageLocally(zaloText, activeProducts);
      const parsedPhone = normalizePhone(data.customerPhone);
      const matchedCustomer = parsedPhone
        ? customers.find((c) => normalizePhone(c.phone) === parsedPhone)
        : undefined;

      if (matchedCustomer) {
        setSelectedCustomerId(matchedCustomer.id);
        setCustomerName(matchedCustomer.name);
        setCustomerPhone(matchedCustomer.phone);
        setDeliveryAddress(data.deliveryAddress || matchedCustomer.address || '');
      } else {
        setSelectedCustomerId(null);
        setCustomerName(data.customerName || '');
        setCustomerPhone(data.customerPhone || '');
        setDeliveryAddress(data.deliveryAddress || '');
      }

      setOrderSource('zalo_ai');

      const firstItem = data.items?.[0];
      if (firstItem) {
        const matchingLot = pickBestLotForProduct(
          lots.filter((l) => l.product_id === firstItem.productId)
        );
        setOrderLines([
          {
            key: 'line-1',
            productId: firstItem.productId,
            lotId: matchingLot?.id || '',
            qtyBoxes: firstItem.qtyBoxes || 10,
          },
        ]);
        const tierLabel = matchedCustomer
          ? ` | Khớp cửa hàng ${matchedCustomer.name}`
          : '';
        setAiNote(
          `AI (NLP Tiếng Việt) đã trích xuất thành công${
            firstItem.confidenceNote ? `: ${firstItem.confidenceNote}` : '.'
          }${tierLabel}`
        );
      }
    } finally {
      setParsing(false);
    }
  };

  const handleSubmitOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setOrderError(null);

    if (!customerName.trim()) {
      setOrderError('Vui lòng nhập tên khách hàng hoặc chọn khách hàng có sẵn.');
      return;
    }

    const invalidLineIndex = resolvedLines.findIndex(
      (row) => !row.product || !row.lot || row.qtyBoxes <= 0
    );
    if (invalidLineIndex !== -1) {
      setOrderError(
        `Dòng gạch #${invalidLineIndex + 1} chưa có mã gạch, lô màu hoặc số lượng hợp lệ.`
      );
      return;
    }

    const validItems = resolvedLines.map((row) => ({
      product_id: row.product!.id,
      lot_id: row.lot!.id,
      qty_boxes: row.qtyBoxes,
      unit_price: row.unitPrice,
    }));

    if (validItems.length === 0) {
      setOrderError('Đơn hàng cần ít nhất 1 dòng gạch và lô màu hợp lệ.');
      return;
    }

    if (orderTotals.stockConflicts.length > 0) {
      setOrderError(orderTotals.stockConflicts[0]);
      return;
    }

    if (depositAmount < 0 || depositAmount > orderTotals.totalAmount) {
      setOrderError(
        `Tiền đặt cọc phải nằm trong khoảng 0 đ đến ${formatVND(orderTotals.totalAmount)}.`
      );
      return;
    }

    setSubmittingOrder(true);
    try {
      await onCreateOrder({
        customerId: selectedCustomerId,
        customerType: invoiceType === 'store' ? 'contractor' : 'homeowner',
        invoiceType,
        customerName: customerName.trim(),
        customerPhone: customerPhone.trim(),
        deliveryAddress: deliveryAddress.trim(),
        source: orderSource,
        zaloRawMessage: orderSource === 'zalo_ai' ? zaloText : undefined,
        depositAmount,
        depositPaymentMethod,
        notes:
          orderNotes.trim() ||
          (orderSource === 'zalo_ai' ? 'Lên đơn từ AI Zalo' : 'Lên đơn trực tiếp'),
        items: validItems,
      });

      setSelectedCustomerId(null);
      setInvoiceType('store');
      setCustomerName('');
      setCustomerPhone('');
      setDeliveryAddress('');
      setZaloText('');
      setDepositAmount(0);
      setOrderNotes('');
      setOrderSource('manual');
      setAiNote(null);
      setOrderLines([
        {
          key: 'line-1',
          productId: activeProducts[0]?.id || '',
          lotId: lots.find((l) => l.product_id === activeProducts[0]?.id)?.id || '',
          qtyBoxes: 10,
        },
      ]);
    } catch (err) {
      setOrderError(err instanceof Error ? err.message : 'Không thể tạo đơn hàng mới.');
    } finally {
      setSubmittingOrder(false);
    }
  };

  const openActionModal = (order: Order) => {
    const canAddon =
      Boolean(onAddExtraToOrder) &&
      (isManager || order.status === 'pending_warehouse' || order.status === 'draft_ai');
    setEditingOrder(order);
    setEditAction(canAddon ? 'addon' : 'breakage');
    setSelectedItemId(order.items[0]?.id || '');
    setActionQty(1);
    setActionNote('');
    setActionError(null);
  };

  const selectedOrderItem = editingOrder
    ? editingOrder.items.find((i) => i.id === selectedItemId) || editingOrder.items[0]
    : undefined;

  const canReturn80OnOrder = Boolean(
    editingOrder &&
      (editingOrder.status === 'dispatched' ||
        editingOrder.status === 'in_transit' ||
        editingOrder.status === 'delivered')
  );

  const canAddonOnOrder = Boolean(
    editingOrder &&
      onAddExtraToOrder &&
      (isManager ||
        editingOrder.status === 'pending_warehouse' ||
        editingOrder.status === 'draft_ai')
  );

  const handleConfirmEditAction = async () => {
    if (!editingOrder || !selectedOrderItem || actionQty <= 0) {
      setActionError('Vui lòng chọn dòng gạch và số lượng hợp lệ.');
      return;
    }

    if (editAction === 'return80' && !canReturn80OnOrder) {
      setActionError('Chỉ xử lý hoàn hàng 80% cho đơn hàng đã xuất kho hoặc đã giao.');
      return;
    }

    if (editAction === 'return80' && actionQty > selectedOrderItem.qty_boxes) {
      const itemProd = productsById.get(selectedOrderItem.product_id);
      const itemUnit =
        itemProd?.unit_label ||
        (itemProd?.product_category === 'sanitary_ware' ? 'bộ' : 'thùng');
      setActionError(
        `Số lượng hoàn hàng (${actionQty} ${itemUnit}) không thể vượt quá số lượng của dòng hàng (${selectedOrderItem.qty_boxes} ${itemUnit}).`
      );
      return;
    }

    if (editAction === 'addon' && !canAddonOnOrder) {
      setActionError(
        'Đơn hàng đã xuất kho. Vui lòng tạo đơn hàng bổ sung mới hoặc nhờ Trưởng chi nhánh xử lý.'
      );
      return;
    }

    setActionError(null);
    setSubmittingAction(true);

    try {
      const cleanNote =
        actionNote.trim() ||
        (editAction === 'breakage'
          ? 'Xuất bù bể vỡ cho khách'
          : 'Khách trả hàng dư nguyên thùng (hoàn 80%)');

      if (editAction === 'addon' && onAddExtraToOrder) {
        await onAddExtraToOrder(
          editingOrder.id,
          selectedOrderItem.product_id,
          selectedOrderItem.lot_id,
          actionQty
        );
      } else if (editAction === 'breakage') {
        if (canApproveAdjustments && onRecordBreakage) {
          await onRecordBreakage(
            editingOrder.id,
            selectedOrderItem.product_id,
            selectedOrderItem.lot_id,
            actionQty,
            cleanNote
          );
        } else if (onCreateAdjustmentRequest) {
          await onCreateAdjustmentRequest({
            orderId: editingOrder.id,
            productId: selectedOrderItem.product_id,
            lotId: selectedOrderItem.lot_id,
            requestType: 'breakage_replace',
            qtyBoxes: actionQty,
            unitPrice: selectedOrderItem.unit_price,
            note: cleanNote,
          });
        }
      } else if (editAction === 'return80') {
        const cleanFee = Math.min(100, Math.max(0, Number(returnFeePercent) || 0));
        if (canApproveAdjustments && onProcessReturn80) {
          await onProcessReturn80(
            editingOrder.id,
            selectedOrderItem.product_id,
            selectedOrderItem.lot_id,
            actionQty,
            cleanNote,
            cleanFee
          );
        } else if (onCreateAdjustmentRequest) {
          await onCreateAdjustmentRequest({
            orderId: editingOrder.id,
            productId: selectedOrderItem.product_id,
            lotId: selectedOrderItem.lot_id,
            requestType: 'return_80',
            qtyBoxes: actionQty,
            unitPrice: selectedOrderItem.unit_price,
            note: cleanNote,
          });
        }
      }

      setEditingOrder(null);
      setActionNote('');
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Không thể thực hiện yêu cầu phát sinh.'
      );
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleConfirmCancelOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cancelTargetOrder || !onCancelOrder) return;
    setCancelError(null);
    setCancellingOrder(true);
    try {
      await onCancelOrder(cancelTargetOrder.id, cancelReason.trim() || undefined);
      setCancelTargetOrder(null);
      setCancelReason('');
    } catch (err) {
      setCancelError(err instanceof Error ? err.message : 'Không thể hủy đơn hàng.');
    } finally {
      setCancellingOrder(false);
    }
  };

  const maxKpiChartVal = Math.max(
    1,
    ...personalKpiStats.monthlySeries.map((m) => Math.max(m.booked, m.realized, m.target))
  );
  const firstOrderProductIsSanitary =
    resolvedLines[0]?.product?.product_category === 'sanitary_ware';

  return (
    <div className="space-y-6">
      {/* Thanh chuyển phân hệ NVKD & Quét QR */}
      <div className="bg-white rounded-xl border border-slate-200 p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div role="tablist" aria-label="Chức năng bán hàng NVKD" className="flex flex-wrap gap-2">
          <button
            type="button"
            role="tab"
            aria-selected={salesView === 'orders'}
            onClick={() => setSalesView('orders')}
            className={`min-h-[44px] px-4 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
              salesView === 'orders'
                ? 'bg-[#31C3E3] text-slate-950'
                : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
          >
            <FileText className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Lên đơn & Quản lý đơn</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={salesView === 'my_kpi'}
            onClick={() => setSalesView('my_kpi')}
            className={`min-h-[44px] px-4 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
              salesView === 'my_kpi'
                ? 'bg-[#31C3E3] text-slate-950'
                : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
          >
            <BarChart3 className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>KPI Doanh số của tôi</span>
          </button>
        </div>

        {onOpenQrScanner && (
          <button
            type="button"
            onClick={onOpenQrScanner}
            className="min-h-[44px] px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <QrCode className="w-4 h-4 text-slate-700 shrink-0" aria-hidden="true" />
            <span>Quét QR lô hàng</span>
          </button>
        )}
      </div>

      {salesView === 'orders' ? (
        <>

      {/* Khu vực AI đọc tin nhắn Zalo + Form lên đơn */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Cột trái: Tạo nhanh từ Zalo & Tính m2 */}
        <div className="lg:col-span-5 bg-white rounded-xl border border-slate-200 p-5 space-y-4">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-slate-100 border border-slate-200 text-slate-700 flex items-center justify-center shrink-0">
              <Sparkles className="w-4 h-4" aria-hidden="true" />
            </div>
            <div>
              <h2 className="font-bold text-sm text-slate-900">Tạo nhanh từ tin nhắn Zalo</h2>
              <p className="text-xs text-slate-500">
                Dán tin nhắn khách để tự động điền đơn và khớp khách hàng
              </p>
            </div>
          </div>

          <textarea
            rows={4}
            value={zaloText}
            onChange={(e) => setZaloText(e.target.value)}
            placeholder="Ví dụ: Anh Tuấn lấy 45m2 gạch 60x60 vân đá giao 88 Nguyễn Thị Thập Q7, SĐT 0909888777..."
            aria-label="Nội dung tin nhắn Zalo của khách hàng"
            className="w-full rounded-xl border border-slate-300 p-3 text-sm text-slate-900"
          />

          <div className="flex flex-wrap gap-2">
            {SAMPLE_ZALO_MESSAGES.map((msg, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => setZaloText(msg)}
                className="min-h-[44px] text-xs px-3 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 font-medium cursor-pointer"
              >
                Mẫu Zalo #{idx + 1}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={handleParseZalo}
            disabled={parsing || !zaloText.trim()}
            className="w-full min-h-[44px] px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Sparkles className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
            <span>{parsing ? 'Đang phân tích...' : 'Phân tích tin nhắn & Điền đơn'}</span>
          </button>

          {aiNote && (
            <div
              role="status"
              className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-start gap-2"
            >
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{aiNote}</span>
            </div>
          )}

          {/* Công cụ tính m2 -> thùng */}
          <div className="border-t border-slate-200 pt-4 space-y-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
              <Calculator className="w-4 h-4 text-amber-600 shrink-0" aria-hidden="true" />
              <span>Tính nhanh m² sang Số thùng (kèm hao hụt)</span>
            </div>
            {firstOrderProductIsSanitary ? (
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
                Dòng hàng đầu tiên đang chọn là <strong>Thiết bị vệ sinh</strong> (bán theo{' '}
                {resolvedLines[0]?.product?.unit_label || 'Bộ'}, không quy đổi m²).
              </div>
            ) : (
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label htmlFor="calc-sqm" className="text-xs text-slate-500">
                    Diện tích (m²)
                  </label>
                  <input
                    id="calc-sqm"
                    type="number"
                    min={1}
                    value={calcSqm}
                    onChange={(e) => setCalcSqm(Number(e.target.value))}
                    className="w-full min-h-[44px] mt-1 rounded-lg border border-slate-300 px-2.5 text-sm font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label htmlFor="calc-wastage" className="text-xs text-slate-500">
                    Hao hụt (%)
                  </label>
                  <input
                    id="calc-wastage"
                    type="number"
                    min={0}
                    value={wastagePct}
                    onChange={(e) => setWastagePct(Number(e.target.value))}
                    className="w-full min-h-[44px] mt-1 rounded-lg border border-slate-300 px-2.5 text-sm font-mono tabular-nums"
                  />
                </div>
                <div className="flex items-end">
                  <button
                    type="button"
                    onClick={handleApplySqmCalc}
                    className="w-full min-h-[44px] px-2 rounded-lg bg-amber-500 hover:bg-amber-600 text-slate-950 font-semibold text-xs cursor-pointer"
                  >
                    Áp dụng
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Cột phải: Form Lên Đơn Hàng + Chọn Khách hàng & Giá thợ */}
        <form
          onSubmit={handleSubmitOrder}
          className="lg:col-span-7 bg-white rounded-xl border border-slate-200 p-5 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-bold text-sm text-slate-900 flex items-center gap-2">
              <Plus className="w-4 h-4 text-slate-700" aria-hidden="true" />
              <span>Lên đơn hàng mới</span>
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`text-xs px-2.5 py-1 rounded-md border font-semibold ${
                  contractorPricing
                    ? 'bg-[#ECFBFE] border-[#99E2F3] text-[#0C4A6E]'
                    : 'bg-slate-100 border-slate-200 text-slate-700'
                }`}
              >
                {contractorPricing ? 'Bảng giá Cửa hàng' : 'Bảng giá Người tiêu dùng'}
              </span>
              {orderSource === 'zalo_ai' && (
                <span className="text-xs px-2.5 py-1 rounded-md border border-amber-200 bg-amber-50 text-amber-800 font-medium">
                  Từ tin nhắn Zalo
                </span>
              )}
            </div>
          </div>

          {orderError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-red-300 bg-red-50 p-3 text-xs text-red-800"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" aria-hidden="true" />
              <span>{orderError}</span>
            </div>
          )}

          {/* Chọn Cửa hàng có sẵn */}
          {customers.length > 0 && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label
                  htmlFor="customer-quick-search"
                  className="text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5"
                >
                  <Building2 className="w-4 h-4 text-slate-600 shrink-0" aria-hidden="true" />
                  <span>Chọn Cửa hàng có sẵn</span>
                </label>
                {selectedCustomer && (
                  <button
                    type="button"
                    onClick={handleClearSelectedCustomer}
                    className="min-h-[44px] px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-medium text-slate-700 cursor-pointer"
                  >
                    Bỏ chọn / Nhập cửa hàng mới
                  </button>
                )}
              </div>

              {selectedCustomer ? (
                <div className="rounded-lg border border-[#31C3E3] bg-white px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <UserCheck className="w-4 h-4 text-[#0E7490] shrink-0" aria-hidden="true" />
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900 truncate">
                        {selectedCustomer.name}
                      </div>
                      <div className="text-slate-500 font-mono tabular-nums">
                        {selectedCustomer.phone}
                        {selectedCustomer.tax_code ? ` | MST: ${selectedCustomer.tax_code}` : ''}
                      </div>
                    </div>
                  </div>
                  {selectedCustomer.debt_balance > 0 && (
                    <span className="px-2 py-0.5 rounded border border-red-200 bg-red-50 text-red-700 font-mono tabular-nums font-semibold">
                      Nợ cũ: {formatVND(selectedCustomer.debt_balance)}
                    </span>
                  )}
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="relative">
                    <Search
                      className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                      aria-hidden="true"
                    />
                    <input
                      id="customer-quick-search"
                      type="search"
                      value={customerSearch}
                      onChange={(e) => setCustomerSearch(e.target.value)}
                      placeholder="Tìm tên cửa hàng, SĐT, địa chỉ..."
                      className="w-full min-h-[44px] pl-9 pr-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900"
                    />
                  </div>
                  {matchingCustomers.length > 0 && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-44 overflow-y-auto">
                      {matchingCustomers.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => handleSelectCustomer(c)}
                          className="min-h-[44px] px-3 py-2 rounded-lg border border-slate-200 bg-white hover:border-[#31C3E3] hover:bg-[#ECFBFE]/40 text-left flex items-center justify-between gap-2 cursor-pointer"
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-slate-900 truncate">
                              {c.name}
                            </div>
                            <div className="text-[11px] text-slate-500 font-mono tabular-nums truncate">
                              {c.phone}
                            </div>
                          </div>
                          <span className="text-[11px] px-2 py-0.5 rounded border border-[#99E2F3] bg-[#ECFBFE] text-[#0C4A6E] shrink-0 font-medium">
                            Cửa hàng
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Chọn loại hóa đơn (Cửa hàng vs Người tiêu dùng) */}
          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-slate-700">
              Loại hóa đơn & Bảng giá áp dụng
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                aria-pressed={invoiceType === 'store'}
                onClick={() => setInvoiceType('store')}
                className={`min-h-[44px] px-3 py-2 rounded-lg border text-left flex items-center gap-2.5 transition-colors cursor-pointer ${
                  invoiceType === 'store'
                    ? 'bg-[#31C3E3] border-[#31C3E3] text-slate-950'
                    : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                }`}
              >
                <Store className="w-4 h-4 shrink-0" aria-hidden="true" />
                <div>
                  <div className="text-xs font-semibold">{INVOICE_TYPE_LABELS.store}</div>
                  <div
                    className={`text-[11px] ${
                      invoiceType === 'store' ? 'text-slate-900' : 'text-slate-500'
                    }`}
                  >
                    Áp giá Cửa hàng / Đại lý (Khách trực tiếp)
                  </div>
                </div>
              </button>

              <button
                type="button"
                aria-pressed={invoiceType === 'consumer'}
                onClick={() => setInvoiceType('consumer')}
                className={`min-h-[44px] px-3 py-2 rounded-lg border text-left flex items-center gap-2.5 transition-colors cursor-pointer ${
                  invoiceType === 'consumer'
                    ? 'bg-[#31C3E3] border-[#31C3E3] text-slate-950'
                    : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                }`}
              >
                <FileText className="w-4 h-4 shrink-0" aria-hidden="true" />
                <div>
                  <div className="text-xs font-semibold">{INVOICE_TYPE_LABELS.consumer}</div>
                  <div
                    className={`text-[11px] ${
                      invoiceType === 'consumer' ? 'text-slate-900' : 'text-slate-500'
                    }`}
                  >
                    Áp giá bán lẻ tiêu dùng
                  </div>
                </div>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="order-customer-name" className="text-xs font-medium text-slate-600">
                Tên Cửa hàng / Khách mua *
              </label>
              <input
                id="order-customer-name"
                required
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="VD: Cửa hàng VLXD Minh Phát"
                className="w-full min-h-[44px] mt-1 rounded-xl border border-slate-300 px-3 text-sm"
              />
            </div>
            <div>
              <label htmlFor="order-customer-phone" className="text-xs font-medium text-slate-600">
                Số điện thoại
              </label>
              <input
                id="order-customer-phone"
                type="tel"
                value={customerPhone}
                onChange={(e) => {
                  const nextPhone = e.target.value;
                  setCustomerPhone(nextPhone);
                  if (
                    selectedCustomer &&
                    normalizePhone(nextPhone) !== normalizePhone(selectedCustomer.phone)
                  ) {
                    setSelectedCustomerId(null);
                  }
                }}
                placeholder="0909..."
                className="w-full min-h-[44px] mt-1 rounded-xl border border-slate-300 px-3 text-sm font-mono tabular-nums"
              />
            </div>
          </div>

          <div>
            <label htmlFor="order-delivery-address" className="text-xs font-medium text-slate-600">
              Địa chỉ công trình giao hàng
            </label>
            <input
              id="order-delivery-address"
              value={deliveryAddress}
              onChange={(e) => setDeliveryAddress(e.target.value)}
              placeholder="Số nhà, đường, phường, quận/TP..."
              className="w-full min-h-[44px] mt-1 rounded-xl border border-slate-300 px-3 text-sm"
            />
          </div>

          {/* Danh sách dòng gạch */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-700">
                Chi tiết sản phẩm trong đơn ({resolvedLines.length} mẫu)
              </span>
              <button
                type="button"
                onClick={handleAddOrderLine}
                className="min-h-[44px] px-3 rounded-lg border border-[#31C3E3] bg-[#ECFBFE] hover:bg-[#D4F4FC] text-xs font-semibold text-[#0C4A6E] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Thêm mẫu hàng vào đơn</span>
              </button>
            </div>

            {resolvedLines.map((row, idx) => (
              <div
                key={row.key}
                className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-700">
                    Mẫu #{idx + 1}
                    {row.product ? (
                      <span className="ml-2 font-mono tabular-nums text-[#0E7490]">
                        {formatVND(row.unitPrice)}/{row.product.unit_label || 'Thùng'}
                      </span>
                    ) : null}
                  </span>
                  {resolvedLines.length > 1 && (
                    <button
                      type="button"
                      onClick={() => handleRemoveOrderLine(row.key)}
                      aria-label={`Xóa dòng sản phẩm ${idx + 1}`}
                      className="min-h-[44px] min-w-[44px] rounded-lg border border-slate-200 bg-white hover:bg-red-50 text-red-600 flex items-center justify-center cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" aria-hidden="true" />
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label
                      htmlFor={`line-prod-${row.key}`}
                      className="text-xs font-medium text-slate-600"
                    >
                      Chọn Gạch kiến trúc / TBVS *
                    </label>
                    <div className="relative mt-1">
                      <Search
                        className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                        aria-hidden="true"
                      />
                      <input
                        type="search"
                        value={lineSearches[row.key] || ''}
                        onChange={(e) => {
                          const q = e.target.value;
                          setLineSearches((prev) => ({ ...prev, [row.key]: q }));
                          const term = q.trim().toLowerCase();
                          if (term) {
                            const matches = activeProducts.filter(
                              (p) =>
                                p.sku.toLowerCase().includes(term) ||
                                p.name.toLowerCase().includes(term) ||
                                (p.size_label || '').toLowerCase().includes(term) ||
                                (p.product_group || '').toLowerCase().includes(term)
                            );
                            if (matches.length > 0 && !matches.some((m) => m.id === row.product?.id)) {
                              handleUpdateLine(row.key, { productId: matches[0].id });
                            }
                          }
                        }}
                        placeholder="Tìm mã SKU, tên, nhóm, kích thước..."
                        aria-label="Tìm kiếm mẫu sản phẩm"
                        className="w-full min-h-[38px] pl-8 pr-3 rounded-t-xl border border-b-0 border-slate-300 bg-slate-50 text-xs text-slate-900 focus:bg-white focus:outline-none"
                      />
                    </div>
                    {(() => {
                      const term = (lineSearches[row.key] || '').trim().toLowerCase();
                      const filteredProducts = term
                        ? activeProducts.filter(
                            (p) =>
                              p.sku.toLowerCase().includes(term) ||
                              p.name.toLowerCase().includes(term) ||
                              (p.size_label || '').toLowerCase().includes(term) ||
                              (p.product_group || '').toLowerCase().includes(term)
                          )
                        : activeProducts;
                      return (
                        <select
                          id={`line-prod-${row.key}`}
                          value={row.product?.id || ''}
                          onChange={(e) =>
                            handleUpdateLine(row.key, { productId: e.target.value })
                          }
                          className="w-full min-h-[44px] rounded-b-xl border border-slate-300 px-3 text-sm bg-white"
                        >
                          {filteredProducts.length === 0 ? (
                            <option value="">Không tìm thấy mẫu phù hợp</option>
                          ) : (
                            filteredProducts.map((p) => {
                              const tierPrice = contractorPricing
                                ? p.contractor_price
                                : p.retail_price;
                              return (
                                <option key={p.id} value={p.id}>
                                  {getProductSelectLabel(p)} ({formatVND(tierPrice)}/{p.unit_label || 'Thùng'})
                                </option>
                              );
                            })
                          )}
                        </select>
                      );
                    })()}
                    {row.product && row.product.contractor_price === row.product.retail_price && (
                      <p className="text-[11px] text-amber-700 mt-1">
                        Lưu ý: Mẫu này đang có Giá Cửa hàng = Giá Người tiêu dùng (
                        {formatVND(row.product.retail_price)}). Có thể chỉnh giá riêng ở Kho → Danh mục hàng.
                      </p>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor={`line-lot-${row.key}`}
                      className="text-xs font-medium text-slate-600"
                    >
                      Chọn Lô / Kho hàng *
                    </label>
                    <select
                      id={`line-lot-${row.key}`}
                      value={row.lot?.id || ''}
                      onChange={(e) =>
                        handleUpdateLine(row.key, { lotId: e.target.value })
                      }
                      className="w-full min-h-[44px] mt-1 rounded-xl border border-slate-300 px-3 text-sm bg-white"
                    >
                      {row.productLots.length === 0 ? (
                        <option value="">Chưa có lô tồn kho</option>
                      ) : (
                        row.productLots.map((l) => (
                          <option key={l.id} value={l.id}>
                            {l.lot_code} ({l.shade_tone}) - Khả dụng:{' '}
                            {Math.max(0, l.qty_on_hand - l.qty_reserved)} {row.product?.unit_label || 'thùng'}
                          </option>
                        ))
                      )}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 items-end">
                  <div>
                    <label
                      htmlFor={`line-qty-${row.key}`}
                      className="text-xs font-medium text-slate-600"
                    >
                      Số lượng ({row.product?.unit_label || 'Thùng'})
                    </label>
                    <input
                      id={`line-qty-${row.key}`}
                      type="number"
                      min={1}
                      value={row.qtyBoxes}
                      onChange={(e) =>
                        handleUpdateLine(row.key, {
                          qtyBoxes: Math.max(1, Number(e.target.value)),
                        })
                      }
                      className="w-full min-h-[44px] mt-1 rounded-xl border border-slate-300 px-3 text-sm font-semibold font-mono tabular-nums bg-white"
                    />
                  </div>
                  <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-mono tabular-nums">
                    <div className="font-bold text-slate-900">
                      Tạm tính: {formatVND(row.lineTotal)}
                    </div>
                    <div className="text-slate-500">
                      {row.product?.product_category === 'sanitary_ware'
                        ? `${row.qtyBoxes} ${row.product?.unit_label || 'Bộ'} | ${row.lineWeightKg.toFixed(1)} kg`
                        : `${row.lineSqm.toFixed(2)} m² | ${row.lineWeightKg.toFixed(1)} kg`}
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {orderTotals.stockConflicts.length > 0 && (
            <div
              role="alert"
              className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 flex items-start gap-2"
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" aria-hidden="true" />
              <span>{orderTotals.stockConflicts[0]}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="order-deposit" className="text-xs font-medium text-slate-600">
                Khách đặt cọc (VNĐ)
              </label>
              <input
                id="order-deposit"
                type="number"
                min={0}
                max={orderTotals.totalAmount}
                step={1}
                value={depositAmount}
                onChange={(e) =>
                  setDepositAmount(Math.max(0, Number(e.target.value)))
                }
                className="w-full min-h-[44px] mt-1 rounded-xl border border-slate-300 px-3 text-sm font-mono tabular-nums"
              />
            </div>

            <div>
              <span className="block text-xs font-medium text-slate-600">
                Hình thức nhận cọc
              </span>
              <div className="grid grid-cols-2 gap-2 mt-1">
                {DEPOSIT_METHOD_OPTIONS.map((opt) => {
                  const Icon = opt.icon;
                  const active = depositPaymentMethod === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setDepositPaymentMethod(opt.value)}
                      className={`min-h-[44px] px-2 rounded-lg border text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                        active
                          ? 'bg-[#31C3E3] border-[#31C3E3] text-slate-950 font-semibold'
                          : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span className="truncate">{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
            <div>
              <label htmlFor="order-notes" className="text-xs font-medium text-slate-600">
                Ghi chú đơn hàng
              </label>
              <input
                id="order-notes"
                value={orderNotes}
                onChange={(e) => setOrderNotes(e.target.value)}
                placeholder="VD: Giao giờ hành chính, gọi trước 30 phút..."
                className="w-full min-h-[44px] mt-1 rounded-xl border border-slate-300 px-3 text-sm"
              />
            </div>

            <div className="bg-slate-50 rounded-xl p-3 border border-slate-200 flex flex-col justify-center">
              <span className="text-xs text-slate-500">
                Tổng thành tiền ({contractorPricing ? 'giá Cửa hàng' : 'giá Người tiêu dùng'})
              </span>
              <span className="text-base font-bold font-mono tabular-nums text-slate-900">
                {formatVND(orderTotals.totalAmount)}
              </span>
              <span className="text-xs font-mono tabular-nums text-slate-500">
                {orderTotals.totalSqm > 0
                  ? `${orderTotals.totalSqm.toFixed(2)} m² | ${orderTotals.totalWeightKg.toFixed(1)} kg`
                  : `${orderTotals.totalWeightKg.toFixed(1)} kg`}
              </span>
            </div>
          </div>

          <button
            type="submit"
            disabled={submittingOrder || orderTotals.stockConflicts.length > 0}
            className="w-full min-h-[44px] py-2.5 rounded-lg bg-[#31C3E3] hover:bg-[#22B2D3] disabled:bg-slate-300 disabled:text-slate-600 text-slate-950 font-semibold text-sm transition-colors duration-150 cursor-pointer disabled:cursor-not-allowed"
          >
            {submittingOrder ? 'Đang tạo đơn hàng...' : 'Tạo đơn hàng'}
          </button>
        </form>
      </div>

      {/* Trạng thái phiếu yêu cầu Bể vỡ / Hoàn hàng 80% đã gửi */}
      {visibleRequests.length > 0 && (
        <section
          aria-labelledby="sales-adjustment-requests-heading"
          className="bg-white rounded-xl border border-slate-200 p-4 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3
              id="sales-adjustment-requests-heading"
              className="font-bold text-sm text-slate-900 flex items-center gap-2"
            >
              <Clock className="w-4 h-4 text-amber-600 shrink-0" aria-hidden="true" />
              <span>Phiếu yêu cầu Bể vỡ & Hoàn hàng 80% ({visibleRequests.length})</span>
            </h3>
            <span className="text-xs text-slate-500">
              {canApproveAdjustments
                ? 'NVKD và Trưởng chi nhánh có thể duyệt hoặc từ chối trực tiếp phiếu hoàn / vỡ'
                : 'Phiếu đang chờ duyệt trước khi cập nhật tồn kho'}
            </span>
          </div>

          {reviewReqError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-red-300 bg-red-50 p-3 text-xs text-red-800"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" aria-hidden="true" />
              <span>{reviewReqError}</span>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {visibleRequests.slice(0, 8).map((req) => {
              const ord = ordersById.get(req.order_id);
              const prod = productsById.get(req.product_id);
              const lot = lotsById.get(req.lot_id);
              const isBusyReq = reviewingReqId === req.id;
              return (
                <div
                  key={req.id}
                  className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2 text-xs"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-bold font-mono tabular-nums text-slate-900">
                          {req.order_code || ord?.order_code || 'Đơn hàng'}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded border font-medium ${
                            req.request_type === 'breakage_replace'
                              ? 'bg-red-50 text-red-800 border-red-200'
                              : 'bg-blue-50 text-blue-800 border-blue-200'
                          }`}
                        >
                          {req.request_type === 'breakage_replace'
                            ? 'Xuất bù bể vỡ'
                            : 'Hoàn hàng 80%'}
                        </span>
                      </div>
                      <div className="text-slate-700 font-mono tabular-nums">
                        {req.product_sku || prod?.sku || 'SKU'} | Lô{' '}
                        {req.lot_code || lot?.lot_code || 'N/A'} | {req.qty_boxes}{' '}
                        {prod?.unit_label || 'thùng'}
                      </div>
                      {req.note && (
                        <div className="text-slate-600 truncate">{req.note}</div>
                      )}
                    </div>

                    <span
                      className={`px-2.5 py-1 rounded border font-semibold shrink-0 ${getAdjustmentStatusClasses(
                        req.status
                      )}`}
                    >
                      {getAdjustmentStatusLabel(req.status)}
                    </span>
                  </div>

                  {canApproveAdjustments &&
                    onReviewAdjustmentRequest &&
                    req.status === 'pending' && (
                      <div className="flex gap-2 pt-1">
                        <button
                          type="button"
                          disabled={isBusyReq}
                          onClick={async () => {
                            setReviewReqError(null);
                            setReviewingReqId(req.id);
                            try {
                              await onReviewAdjustmentRequest(req.id, true);
                            } catch (err) {
                              setReviewReqError(
                                err instanceof Error
                                  ? err.message
                                  : 'Không thể duyệt phiếu hoàn/vỡ.'
                              );
                            } finally {
                              setReviewingReqId(null);
                            }
                          }}
                          className="flex-1 min-h-[44px] px-3 rounded-lg bg-[#31C3E3] hover:bg-[#22B2D3] text-slate-950 font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                          <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          <span>{isBusyReq ? 'Đang duyệt...' : 'Duyệt Hoàn/Vỡ'}</span>
                        </button>
                        <button
                          type="button"
                          disabled={isBusyReq}
                          onClick={async () => {
                            setReviewReqError(null);
                            setReviewingReqId(req.id);
                            try {
                              await onReviewAdjustmentRequest(req.id, false);
                            } catch (err) {
                              setReviewReqError(
                                err instanceof Error
                                  ? err.message
                                  : 'Không thể từ chối phiếu hoàn/vỡ.'
                              );
                            } finally {
                              setReviewingReqId(null);
                            }
                          }}
                          className="min-h-[44px] px-3 rounded-lg border border-red-300 bg-white hover:bg-red-50 text-red-700 font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                          <X className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          <span>Từ chối</span>
                        </button>
                      </div>
                    )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Danh sách đơn hàng */}
      <section className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h3 className="font-bold text-slate-900 text-sm">
            Danh sách Đơn hàng ({filteredOrders.length})
          </h3>
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <input
              type="search"
              value={orderSearch}
              onChange={(e) => setOrderSearch(e.target.value)}
              placeholder="Tìm mã đơn, tên, SĐT..."
              aria-label="Tìm đơn hàng theo mã, tên hoặc số điện thoại"
              className="min-h-[44px] rounded-lg border border-slate-300 px-3 text-xs sm:w-56"
            />
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | OrderStatus)}
              aria-label="Lọc đơn hàng theo trạng thái"
              className="min-h-[44px] rounded-lg border border-slate-300 px-3 text-xs bg-white cursor-pointer"
            >
              <option value="all">Tất cả trạng thái</option>
              <option value="pending_warehouse">Chờ xuất kho</option>
              <option value="dispatched">Chờ tài xế nhận</option>
              <option value="in_transit">Đang giao hàng</option>
              <option value="delivered">Đã giao hàng</option>
              <option value="cancelled">Đã hủy</option>
            </select>
          </div>
        </div>

        {filteredOrders.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            Không có đơn hàng nào khớp bộ lọc hiện tại.
          </div>
        ) : (
          <>
            {/* Mobile Card View (< 768px) */}
            <div className="md:hidden divide-y divide-slate-200">
              {filteredOrders.map((ord) => {
                const firstItem = ord.items[0];
                const prod = productsById.get(firstItem?.product_id || '');
                const lot = lotsById.get(firstItem?.lot_id || '');
                const totalBoxes = ord.items.reduce((s, i) => s + i.qty_boxes, 0);
                const remaining = Math.max(0, ord.total_amount - ord.paid_amount);
                const pendingReqCount = pendingCountByOrderId.get(ord.id) || 0;

                return (
                  <article key={ord.id} className="p-4 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-bold font-mono tabular-nums text-slate-900">
                            {ord.order_code}
                          </span>
                          {ord.source === 'zalo_ai' && (
                            <span className="text-[11px] px-2 py-0.5 rounded border border-amber-200 bg-amber-50 text-amber-800 font-medium">
                              AI Zalo
                            </span>
                          )}
                          <span
                            className={`text-xs px-2 py-0.5 rounded border font-medium ${getOrderStatusClasses(
                              ord.status
                            )}`}
                          >
                            {ORDER_STATUS_LABELS[ord.status]}
                          </span>
                        </div>
                        <div className="font-semibold text-sm text-slate-900 mt-1">
                          {ord.customer_name}
                        </div>
                        <div className="text-xs text-slate-500 font-mono tabular-nums">
                          {ord.customer_phone || 'Chưa có SĐT'}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="font-bold text-sm font-mono tabular-nums text-slate-900">
                          {formatVND(ord.total_amount)}
                        </div>
                        {remaining > 0 && (
                          <div className="text-xs font-mono tabular-nums text-red-700">
                            Nợ: {formatVND(remaining)}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="text-xs text-slate-700 font-mono tabular-nums">
                      {prod?.sku || 'SKU'} (
                      {firstItem?.qty_boxes ?? totalBoxes}{' '}
                      {prod?.unit_label ||
                        (prod?.product_category === 'sanitary_ware' ? 'bộ' : 'thùng')}
                      ) | Lô {lot?.lot_code || 'N/A'}
                      {ord.items.length > 1 ? ` (+${ord.items.length - 1} mẫu khác)` : ''}
                    </div>

                    {pendingReqCount > 0 && (
                      <div className="text-xs px-2.5 py-1 rounded border border-amber-300 bg-amber-50 text-amber-900 font-medium">
                        {pendingReqCount} phiếu phát sinh đang chờ Trưởng CN duyệt
                      </div>
                    )}

                    <div className="flex flex-wrap gap-2 pt-1">
                      {onOpenPrintSheet && (
                        <button
                          type="button"
                          onClick={() => onOpenPrintSheet(ord)}
                          className="flex-1 min-h-[44px] px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <Printer className="w-4 h-4 shrink-0" aria-hidden="true" />
                          <span>Phiếu in / Zalo</span>
                        </button>
                      )}
                      {ord.status !== 'cancelled' && (
                        <button
                          type="button"
                          onClick={() => openActionModal(ord)}
                          className="flex-1 min-h-[44px] px-3 rounded-lg border border-slate-300 bg-slate-100 hover:bg-slate-200 text-slate-900 text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <Edit3 className="w-4 h-4 shrink-0" aria-hidden="true" />
                          <span>Xử lý phát sinh</span>
                        </button>
                      )}
                      {onCancelOrder &&
                        (ord.status === 'pending_warehouse' || ord.status === 'draft_ai') &&
                        (isManager || ord.sales_id === currentUser.id) && (
                          <button
                            type="button"
                            onClick={() => {
                              setCancelTargetOrder(ord);
                              setCancelReason('');
                              setCancelError(null);
                            }}
                            className="min-h-[44px] px-3 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 text-xs font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
                          >
                            <Ban className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            <span>Hủy đơn</span>
                          </button>
                        )}
                    </div>
                  </article>
                );
              })}
            </div>

            {/* Desktop Table View (>= 768px) */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-sm text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 text-xs font-semibold">
                    <th className="px-4 py-3">Mã đơn</th>
                    <th className="px-4 py-3">Khách hàng</th>
                    <th className="px-4 py-3">Gạch & Lô</th>
                    <th className="px-4 py-3 text-right">Tổng tiền</th>
                    <th className="px-4 py-3">Trạng thái</th>
                    <th className="px-4 py-3 text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredOrders.map((ord) => {
                    const firstItem = ord.items[0];
                    const prod = productsById.get(firstItem?.product_id || '');
                    const lot = lotsById.get(firstItem?.lot_id || '');
                    const totalBoxes = ord.items.reduce((s, i) => s + i.qty_boxes, 0);
                    const remaining = Math.max(0, ord.total_amount - ord.paid_amount);
                    const pendingReqCount = pendingCountByOrderId.get(ord.id) || 0;

                    return (
                      <tr key={ord.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3">
                          <div className="font-bold font-mono tabular-nums text-slate-900">
                            {ord.order_code}
                          </div>
                          {ord.source === 'zalo_ai' && (
                            <span className="inline-block mt-1 text-[11px] px-2 py-0.5 rounded border border-amber-200 bg-amber-50 text-amber-800 font-medium">
                              AI Zalo
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-medium text-slate-800">{ord.customer_name}</div>
                          <div className="text-xs text-slate-500 font-mono tabular-nums">
                            {ord.customer_phone || 'Chưa có SĐT'}
                          </div>
                        </td>
                        <td className="px-4 py-3 font-mono tabular-nums">
                          <div className="text-slate-800">
                            {prod?.sku || 'SKU'} (
                            {firstItem?.qty_boxes ?? totalBoxes}{' '}
                            {prod?.unit_label ||
                              (prod?.product_category === 'sanitary_ware' ? 'bộ' : 'thùng')}
                            )
                            {ord.items.length > 1 ? ` (+${ord.items.length - 1})` : ''}
                          </div>
                          <div className="text-xs text-slate-500">
                            Lô: {lot?.lot_code || 'N/A'}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums">
                          <div className="font-semibold text-slate-900">
                            {formatVND(ord.total_amount)}
                          </div>
                          {remaining > 0 && (
                            <div className="text-xs text-red-700">
                              Còn nợ: {formatVND(remaining)}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`inline-block text-xs px-2.5 py-1 rounded border font-medium ${getOrderStatusClasses(
                              ord.status
                            )}`}
                          >
                            {ORDER_STATUS_LABELS[ord.status]}
                          </span>
                          {pendingReqCount > 0 && (
                            <div className="mt-1 text-[11px] text-amber-800 font-medium">
                              {pendingReqCount} phiếu chờ duyệt
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex items-center justify-end gap-2">
                            {onOpenPrintSheet && (
                              <button
                                type="button"
                                onClick={() => onOpenPrintSheet(ord)}
                                className="min-h-[44px] px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                              >
                                <Printer className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                <span>Phiếu in / Zalo</span>
                              </button>
                            )}
                            {ord.status !== 'cancelled' && (
                              <button
                                type="button"
                                onClick={() => openActionModal(ord)}
                                className="min-h-[44px] px-3 rounded-lg border border-slate-300 bg-slate-100 hover:bg-slate-200 text-slate-900 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                              >
                                <Edit3 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                <span>Xử lý phát sinh</span>
                              </button>
                            )}
                            {onCancelOrder &&
                              (ord.status === 'pending_warehouse' || ord.status === 'draft_ai') &&
                              (isManager || ord.sales_id === currentUser.id) && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setCancelTargetOrder(ord);
                                    setCancelReason('');
                                    setCancelError(null);
                                  }}
                                  className="min-h-[44px] px-3 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <Ban className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                  <span>Hủy đơn</span>
                                </button>
                              )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>
        </>
      ) : (
        <div className="space-y-6">
          {/* Bộ lọc kỳ KPI cá nhân NVKD */}
          <div className="bg-white rounded-xl border-2 border-[#31C3E3]/50 p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#31C3E3] text-slate-950 flex items-center justify-center shrink-0">
                <Target className="w-5 h-5" aria-hidden="true" />
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  KPI Doanh số Cá nhân — {currentUser.full_name}
                </h2>
                <p className="text-xs text-slate-600 mt-0.5">
                  Theo dõi chỉ tiêu từng tháng trong năm và cơ cấu doanh số tách riêng theo Nhóm hàng I–V & TBVS
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl">
                <button
                  type="button"
                  aria-pressed={kpiMonth !== 'all'}
                  onClick={() => {
                    if (kpiMonth === 'all') {
                      setKpiMonth(String(new Date().getMonth() + 1));
                    }
                  }}
                  className={`min-h-[38px] px-3 rounded-lg text-xs font-semibold cursor-pointer ${
                    kpiMonth !== 'all'
                      ? 'bg-[#31C3E3] text-slate-950 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Theo Tháng
                </button>
                <button
                  type="button"
                  aria-pressed={kpiMonth === 'all'}
                  onClick={() => setKpiMonth('all')}
                  className={`min-h-[38px] px-3 rounded-lg text-xs font-semibold cursor-pointer ${
                    kpiMonth === 'all'
                      ? 'bg-[#31C3E3] text-slate-950 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Cả năm
                </button>
              </div>

              <select
                value={kpiYear}
                onChange={(e) => setKpiYear(e.target.value)}
                aria-label="Chọn năm xem KPI cá nhân"
                className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-xs font-medium text-slate-900 cursor-pointer"
              >
                {kpiAvailableYears.map((yr) => (
                  <option key={yr} value={yr}>
                    Năm {yr}
                  </option>
                ))}
              </select>

              <select
                value={kpiMonth}
                onChange={(e) => setKpiMonth(e.target.value)}
                aria-label="Chọn tháng xem KPI cá nhân"
                className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-xs font-medium text-slate-900 cursor-pointer"
              >
                <option value="all">Cả năm {kpiYear}</option>
                {Array.from({ length: 12 }, (_, idx) => String(idx + 1)).map((m) => (
                  <option key={m} value={m}>
                    Tháng {m}/{kpiYear}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* 4 Thẻ KPI Cá nhân */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white rounded-xl border border-slate-200 p-4">
              <div className="text-xs font-medium text-slate-500">
                Chỉ tiêu kỳ (
                {kpiMonth === 'all' ? `Năm ${kpiYear}` : `Tháng ${kpiMonth}/${kpiYear}`})
              </div>
              <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
                {formatVND(personalKpiStats.targetSales)}
              </div>
              <div className="text-xs text-slate-500 mt-1">
                Do Trưởng chi nhánh giao
              </div>
            </div>

            <div className="bg-white rounded-xl border border-slate-200 p-4">
              <div className="text-xs font-medium text-slate-500">Doanh số Đã đặt</div>
              <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
                {formatVND(personalKpiStats.bookedSales)}
              </div>
              <div className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
                {personalKpiStats.orderCount} đơn hàng không hủy
              </div>
            </div>

            <div className="bg-white rounded-xl border border-slate-200 p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-500">
                  Doanh số Đã đạt (thực tế)
                </span>
                <span
                  className={`text-xs font-bold font-mono tabular-nums px-2 py-0.5 rounded border ${
                    personalKpiStats.targetPct >= 100
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                      : 'bg-[#ECFBFE] border-[#99E2F3] text-[#0C4A6E]'
                  }`}
                >
                  {personalKpiStats.targetPct}% KPI
                </span>
              </div>
              <div className="text-2xl font-bold font-mono tabular-nums text-emerald-700 mt-1">
                {formatVND(personalKpiStats.realizedSales)}
              </div>
              <div className="h-2 rounded-full bg-slate-100 overflow-hidden mt-2">
                <div
                  className="h-full rounded-full bg-[#31C3E3] transition-all duration-200"
                  style={{ width: `${Math.min(100, personalKpiStats.targetPct)}%` }}
                />
              </div>
            </div>

            <div className="bg-white rounded-xl border border-slate-200 p-4">
              <div className="text-xs font-medium text-slate-500">
                {personalKpiStats.realizedSales >= personalKpiStats.targetSales
                  ? 'Vượt chỉ tiêu'
                  : 'Còn thiếu để đạt 100%'}
              </div>
              <div
                className={`text-2xl font-bold font-mono tabular-nums mt-1 ${
                  personalKpiStats.realizedSales >= personalKpiStats.targetSales
                    ? 'text-emerald-700'
                    : 'text-amber-700'
                }`}
              >
                {personalKpiStats.realizedSales >= personalKpiStats.targetSales ? '+' : ''}
                {formatVND(
                  Math.abs(personalKpiStats.realizedSales - personalKpiStats.targetSales)
                )}
              </div>
              <div className="text-xs text-slate-500 mt-1">
                Tính trên đơn đã giao trừ hoàn trả
              </div>
            </div>
          </div>

          {/* Biểu đồ KPI 12 tháng trong năm */}
          <section className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-bold text-sm text-slate-900">
                  Biểu đồ Doanh số các tháng Năm {kpiYear}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Bấm vào cột tháng bất kỳ để lọc chi tiết nhóm hàng của tháng đó
                </p>
              </div>
              <div className="flex items-center gap-3 text-[11px] font-medium text-slate-600">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-xs bg-[#31C3E3]" />
                  Đã đạt
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-xs bg-slate-300" />
                  Tổng đặt
                </span>
              </div>
            </div>

            <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-4">
              <div className="grid grid-cols-12 gap-1.5 sm:gap-2 items-end h-48">
                {personalKpiStats.monthlySeries.map((pt) => {
                  const bookedH = Math.max(
                    pt.booked > 0 ? 6 : 2,
                    Math.round((pt.booked / maxKpiChartVal) * 100)
                  );
                  const realizedH = Math.max(
                    pt.realized > 0 ? 6 : 0,
                    Math.round((pt.realized / maxKpiChartVal) * 100)
                  );
                  const activeM = kpiMonth === pt.monthKey;
                  return (
                    <button
                      key={pt.monthKey}
                      type="button"
                      title={`${pt.label}/${kpiYear}: Đã đạt ${formatVND(
                        pt.realized
                      )} / Đặt ${formatVND(pt.booked)} (Chỉ tiêu: ${formatVND(pt.target)} — ${pt.pct}%)`}
                      onClick={() => setKpiMonth(pt.monthKey)}
                      className={`h-full flex flex-col justify-end rounded-lg p-1 cursor-pointer transition-colors ${
                        activeM ? 'bg-[#ECFBFE] ring-1 ring-[#31C3E3]' : 'hover:bg-white'
                      }`}
                    >
                      <div className="w-full flex items-end justify-center gap-1 h-36">
                        <div
                          className="w-2 sm:w-3 rounded-t bg-slate-300"
                          style={{ height: `${bookedH}%` }}
                        />
                        <div
                          className="w-2 sm:w-3 rounded-t bg-[#31C3E3]"
                          style={{ height: `${realizedH}%` }}
                        />
                      </div>
                      <div className="mt-1.5 text-[11px] font-bold text-slate-800 text-center">
                        {pt.label}
                      </div>
                      <div className="text-[10px] font-mono tabular-nums text-slate-500 text-center">
                        {pt.pct}%
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </section>

          {/* Tách riêng doanh số theo từng Nhóm hàng I..V & TBVS */}
          <section className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            <div className="p-4 border-b border-slate-200">
              <h3 className="font-bold text-sm text-slate-900">
                Chi tiết Doanh số tách riêng theo Nhóm hàng (
                {kpiMonth === 'all' ? `Cả năm ${kpiYear}` : `Tháng ${kpiMonth}/${kpiYear}`})
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Phân tách Gạch kiến trúc (Nhóm I, II, III, IV, V) và Thiết bị vệ sinh
              </p>
            </div>

            {/* Mobile Cards */}
            <div className="md:hidden divide-y divide-slate-100">
              {personalKpiStats.groupRows.map((row) => {
                const sharePct =
                  personalKpiStats.realizedSales > 0
                    ? Math.round((row.realizedAmount / personalKpiStats.realizedSales) * 100)
                    : 0;
                return (
                  <div key={row.key} className="p-4 space-y-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-slate-900">{row.label}</span>
                      <span className="px-2 py-0.5 rounded border border-[#99E2F3] bg-[#ECFBFE] text-[#0C4A6E] font-mono font-bold">
                        {sharePct}%
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-2 font-mono tabular-nums">
                      <div>
                        <span className="text-slate-500">SL đặt / đạt: </span>
                        <strong className="text-slate-900">
                          {row.bookedQty} / {row.realizedQty}
                        </strong>
                      </div>
                      <div className="text-right">
                        <span className="text-slate-500">Đã đạt: </span>
                        <strong className="text-emerald-700">
                          {formatVND(row.realizedAmount)}
                        </strong>
                      </div>
                    </div>
                    <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#31C3E3]"
                        style={{ width: `${Math.min(100, sharePct)}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-sm text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                    <th className="py-3 px-4">Nhóm hàng</th>
                    <th className="py-3 px-4 text-right">SL Đã đặt</th>
                    <th className="py-3 px-4 text-right">SL Đã giao</th>
                    <th className="py-3 px-4 text-right">Doanh số đặt</th>
                    <th className="py-3 px-4 text-right">Doanh số đã đạt</th>
                    <th className="py-3 px-4 w-44">Tỷ trọng doanh số</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {personalKpiStats.groupRows.map((row) => {
                    const sharePct =
                      personalKpiStats.realizedSales > 0
                        ? Math.round((row.realizedAmount / personalKpiStats.realizedSales) * 100)
                        : 0;
                    return (
                      <tr key={row.key} className="hover:bg-slate-50">
                        <td className="py-3 px-4 font-semibold text-slate-900">
                          {row.label}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums">
                          {row.bookedQty}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold">
                          {row.realizedQty}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums">
                          {formatVND(row.bookedAmount)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-emerald-700">
                          {formatVND(row.realizedAmount)}
                        </td>
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-2">
                            <div className="flex-1 h-2 rounded-full bg-slate-100 overflow-hidden">
                              <div
                                className="h-full rounded-full bg-[#31C3E3]"
                                style={{ width: `${Math.min(100, sharePct)}%` }}
                              />
                            </div>
                            <span className="font-mono tabular-nums font-semibold text-slate-700 w-9 text-right">
                              {sharePct}%
                            </span>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  <tr className="bg-[#ECFBFE]/70 font-bold text-slate-900 border-t-2 border-[#99E2F3]">
                    <td className="py-3 px-4">TỔNG CỘNG CÁ NHÂN</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {personalKpiStats.groupRows.reduce((s, r) => s + r.bookedQty, 0)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {personalKpiStats.groupRows.reduce((s, r) => s + r.realizedQty, 0)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {formatVND(personalKpiStats.bookedSales)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-emerald-800">
                      {formatVND(personalKpiStats.realizedSales)}
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-[#0C4A6E]">
                      {personalKpiStats.targetPct}% KPI
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* Modal xử lý Mua thêm / Phiếu Bể vỡ / Phiếu Hoàn hàng 80% */}
      {editingOrder && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => {
            if (!submittingAction) setEditingOrder(null);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="sales-adjustment-modal-title"
            onClick={(e) => e.stopPropagation()}
            className="bg-white w-full sm:max-w-lg rounded-t-xl sm:rounded-xl border border-slate-200 max-h-[92vh] flex flex-col overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h3
                  id="sales-adjustment-modal-title"
                  className="font-bold text-base text-slate-900 truncate"
                >
                  Xử lý phát sinh: {editingOrder.order_code}
                </h3>
                <p className="text-xs text-slate-500 truncate mt-0.5">
                  {editingOrder.customer_name} | {ORDER_STATUS_LABELS[editingOrder.status]}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingOrder(null)}
                disabled={submittingAction}
                aria-label="Đóng hộp thoại xử lý phát sinh"
                className="min-h-[44px] min-w-[44px] rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 flex items-center justify-center cursor-pointer disabled:opacity-50"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="p-5 space-y-4 overflow-y-auto">
              {actionError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-lg border border-red-300 bg-red-50 p-3 text-xs text-red-800"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" aria-hidden="true" />
                  <span>{actionError}</span>
                </div>
              )}

              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  disabled={!canAddonOnOrder || submittingAction}
                  onClick={() => {
                    setEditAction('addon');
                    setActionError(null);
                  }}
                  className={`min-h-[44px] p-2.5 rounded-xl border text-xs font-semibold flex flex-col items-center justify-center gap-1 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                    editAction === 'addon'
                      ? 'border-amber-500 bg-amber-50 text-amber-900'
                      : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <PackagePlus className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Mua thêm</span>
                </button>
                <button
                  type="button"
                  disabled={submittingAction}
                  onClick={() => {
                    setEditAction('breakage');
                    setActionError(null);
                  }}
                  className={`min-h-[44px] p-2.5 rounded-xl border text-xs font-semibold flex flex-col items-center justify-center gap-1 cursor-pointer ${
                    editAction === 'breakage'
                      ? 'border-red-500 bg-red-50 text-red-900'
                      : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Phiếu Bể vỡ</span>
                </button>
                <button
                  type="button"
                  disabled={!canReturn80OnOrder || submittingAction}
                  onClick={() => {
                    setEditAction('return80');
                    setActionError(null);
                  }}
                  className={`min-h-[44px] p-2.5 rounded-xl border text-xs font-semibold flex flex-col items-center justify-center gap-1 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                    editAction === 'return80'
                      ? 'border-emerald-500 bg-emerald-50 text-emerald-900'
                      : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <RotateCcw className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Hoàn hàng</span>
                </button>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700">
                {editAction === 'addon' &&
                  'Khách mua thêm trước xuất kho: cộng thêm số thùng vào đơn hàng và giữ tồn kho theo lô tương ứng.'}
                {editAction === 'breakage' &&
                  (canApproveAdjustments
                    ? 'Xử lý & duyệt trực tiếp: xuất bù số lượng mới từ kho và tự động ghi nhận chi phí bể vỡ chi nhánh.'
                    : 'Gửi phiếu yêu cầu xuất bù bể vỡ chờ duyệt trước khi trừ tồn kho.')}
                {editAction === 'return80' &&
                  (canApproveAdjustments
                    ? `Xử lý & duyệt trực tiếp: nhập lại hàng vào kho, hoàn ${100 - returnFeePercent}% giá trị (ưu tiên trừ công nợ trước) và giữ ${returnFeePercent}% khấu hao vào lợi nhuận.`
                    : 'Gửi phiếu yêu cầu hoàn hàng chờ duyệt trước khi nhập kho.')}
              </div>

              {editingOrder.items.length > 0 && (
                <div>
                  <label
                    htmlFor="adjust-order-item"
                    className="text-xs font-medium text-slate-600"
                  >
                    Dòng gạch phát sinh
                  </label>
                  <select
                    id="adjust-order-item"
                    value={selectedOrderItem?.id || ''}
                    disabled={submittingAction}
                    onChange={(e) => setSelectedItemId(e.target.value)}
                    className="w-full min-h-[44px] mt-1 rounded-xl border border-slate-300 px-3 text-sm bg-white"
                  >
                    {editingOrder.items.map((item) => {
                      const prod = productsById.get(item.product_id);
                      const lot = lotsById.get(item.lot_id);
                      const itemUnit =
                        prod?.unit_label ||
                        (prod?.product_category === 'sanitary_ware' ? 'bộ' : 'thùng');
                      return (
                        <option key={item.id} value={item.id}>
                          {prod?.sku || 'SKU'} | Lô {lot?.lot_code || 'N/A'} ({item.qty_boxes}{' '}
                          {itemUnit} | {formatVND(item.unit_price)}/{itemUnit})
                        </option>
                      );
                    })}
                  </select>
                </div>
              )}

              <div className="space-y-3">
                <div>
                  <label htmlFor="adjust-qty" className="text-xs font-medium text-slate-600">
                    Số lượng (
                    {selectedOrderItem
                      ? productsById.get(selectedOrderItem.product_id)?.unit_label ||
                        (productsById.get(selectedOrderItem.product_id)?.product_category ===
                        'sanitary_ware'
                          ? 'Bộ'
                          : 'Thùng')
                      : 'Đơn vị'}
                    )
                  </label>
                  <input
                    id="adjust-qty"
                    type="number"
                    min={1}
                    disabled={submittingAction}
                    value={actionQty}
                    onChange={(e) => setActionQty(Math.max(1, Number(e.target.value)))}
                    className="w-full min-h-[44px] mt-1 rounded-xl border border-slate-300 px-3 text-sm font-mono tabular-nums"
                  />
                </div>
                {editAction === 'return80' && (
                  <div>
                    <label htmlFor="adjust-fee-pct" className="text-xs font-medium text-slate-600">
                      % Khấu hao hoàn hàng (0 - 100%)
                    </label>
                    <input
                      id="adjust-fee-pct"
                      type="number"
                      min={0}
                      max={100}
                      step={1}
                      disabled={submittingAction}
                      value={returnFeePercent}
                      onChange={(e) =>
                        setReturnFeePercent(Math.min(100, Math.max(0, Number(e.target.value) || 0)))
                      }
                      className="w-full min-h-[44px] mt-1 rounded-xl border border-slate-300 px-3 text-sm font-mono tabular-nums"
                    />
                    {selectedOrderItem && (
                      <p className="text-[11px] text-slate-600 mt-1 font-mono tabular-nums">
                        Hoàn khách {100 - returnFeePercent}%:{' '}
                        {formatVND(
                          Math.round(
                            actionQty *
                              selectedOrderItem.unit_price *
                              ((100 - returnFeePercent) / 100)
                          )
                        )}{' '}
                        · Khấu hao {returnFeePercent}%:{' '}
                        {formatVND(
                          Math.round(
                            actionQty * selectedOrderItem.unit_price * (returnFeePercent / 100)
                          )
                        )}
                      </p>
                    )}
                  </div>
                )}
                <div>
                  <label htmlFor="adjust-note" className="text-xs font-medium text-slate-600">
                    Lý do / Ghi chú (Lưu Audit Log)
                  </label>
                  <input
                    id="adjust-note"
                    disabled={submittingAction}
                    value={actionNote}
                    onChange={(e) => setActionNote(e.target.value)}
                    placeholder="Nhập lý do chi tiết..."
                    className="w-full min-h-[44px] mt-1 rounded-xl border border-slate-300 px-3 text-sm"
                  />
                </div>
              </div>

              <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setEditingOrder(null)}
                  disabled={submittingAction}
                  className="w-full sm:w-auto min-h-[44px] px-4 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-medium text-sm cursor-pointer disabled:opacity-50"
                >
                  Hủy
                </button>
                <button
                  type="button"
                  disabled={submittingAction || !selectedOrderItem}
                  onClick={handleConfirmEditAction}
                  className="w-full sm:w-auto min-h-[44px] px-5 rounded-lg bg-[#31C3E3] hover:bg-[#22B3D3] text-slate-950 font-semibold text-sm cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {submittingAction
                    ? 'Đang gửi...'
                    : !canApproveAdjustments && (editAction === 'breakage' || editAction === 'return80')
                      ? 'Gửi phiếu chờ duyệt'
                      : 'Xác nhận Duyệt & Thực hiện'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal Xác nhận Hủy đơn hàng chưa xuất kho */}
      {cancelTargetOrder && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/45 flex items-center justify-center p-4"
          onClick={() => {
            if (!cancellingOrder) setCancelTargetOrder(null);
          }}
        >
          <form
            role="dialog"
            aria-modal="true"
            aria-labelledby="cancel-order-modal-title"
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleConfirmCancelOrder}
            className="bg-white rounded-2xl max-w-md w-full p-5 space-y-4 border border-slate-300"
          >
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200">
              <h3 id="cancel-order-modal-title" className="font-bold text-slate-900">
                Hủy đơn hàng <span className="font-mono">{cancelTargetOrder.order_code}</span>
              </h3>
              <button
                type="button"
                onClick={() => setCancelTargetOrder(null)}
                disabled={cancellingOrder}
                className="min-h-[44px] px-3 rounded-lg text-xs font-medium text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                Đóng
              </button>
            </div>

            {cancelError && (
              <div role="alert" className="rounded-lg border border-red-300 bg-red-50 p-3 text-xs text-red-800">
                {cancelError}
              </div>
            )}

            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 space-y-1">
              <div>
                Khách hàng: <strong>{cancelTargetOrder.customer_name}</strong>
              </div>
              <div>
                Tổng tiền: <strong className="font-mono">{formatVND(cancelTargetOrder.total_amount)}</strong>
                {cancelTargetOrder.deposit_amount > 0
                  ? ` (Sẽ hoàn cọc ${formatVND(cancelTargetOrder.deposit_amount)} vào Sổ Dòng tiền)`
                  : ''}
              </div>
              <div>Hệ thống sẽ tự động nhả toàn bộ tồn kho đang giữ chỗ (reserved) của đơn này.</div>
            </div>

            <div>
              <label htmlFor="cancel-order-reason" className="block text-xs font-medium text-slate-700">
                Lý do hủy đơn (tùy chọn)
              </label>
              <input
                id="cancel-order-reason"
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                disabled={cancellingOrder}
                placeholder="VD: Khách đổi mẫu gạch khác / Hủy đơn nháp"
                className="w-full min-h-[44px] mt-1 rounded-lg border border-slate-300 px-3 text-sm"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setCancelTargetOrder(null)}
                disabled={cancellingOrder}
                className="min-h-[44px] px-4 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                Giữ lại đơn
              </button>
              <button
                type="submit"
                disabled={cancellingOrder}
                className="min-h-[44px] px-4 rounded-lg bg-red-600 hover:bg-red-700 disabled:bg-slate-200 text-white text-xs font-semibold cursor-pointer"
              >
                {cancellingOrder ? 'Đang hủy đơn...' : 'Xác nhận Hủy đơn'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
