'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  Customer,
  ORDER_STATUS_LABELS,
  Order,
  PaymentMethod,
  UserProfile,
} from '@/types/domain';
import { formatVND } from '@/lib/demo-data';
import {
  AlertCircle,
  Banknote,
  Building2,
  CalendarClock,
  CheckCircle2,
  Filter,
  Landmark,
  Phone,
  Receipt,
  Search,
  UserCheck,
  Users,
  Wallet,
  X,
} from 'lucide-react';

export interface CollectDebtPayload {
  orderId?: string | null;
  customerId?: string | null;
  amount: number;
  paymentMethod: PaymentMethod;
  note: string;
}

interface DebtWorkspaceProps {
  currentUser: UserProfile;
  orders: Order[];
  customers: Customer[];
  staffList: UserProfile[];
  onCollectDebt: (input: CollectDebtPayload) => Promise<void> | void;
}

type AgingBucket = 'all' | '0_7' | '8_30' | 'over_30';
type DebtViewTab = 'orders' | 'customers';

interface DebtTarget {
  mode: 'order' | 'customer';
  orderId: string | null;
  customerId: string | null;
  title: string;
  subtitle: string;
  customerPhone?: string;
  totalAmount?: number;
  paidAmount?: number;
  maxAmount: number;
}

interface EnrichedUnpaidOrder {
  order: Order;
  remaining: number;
  ageDays: number;
  bucket: Exclude<AgingBucket, 'all'>;
  anchorDateIso: string;
}

interface SalesDebtSummary {
  salesId: string;
  salesName: string;
  unpaidOrderCount: number;
  totalOrderDebt: number;
  debtOver7: number;
  debtOver30: number;
}

const DEBT_ELIGIBLE_STATUSES = new Set<Order['status']>([
  'dispatched',
  'in_transit',
  'delivered',
]);

const PAYMENT_METHOD_OPTIONS: {
  value: Exclude<PaymentMethod, 'card'>;
  label: string;
  icon: typeof Banknote;
}[] = [
  { value: 'bank_transfer', label: 'Chuyển khoản', icon: Landmark },
  { value: 'cash', label: 'Tiền mặt', icon: Banknote },
];

const AGING_FILTER_OPTIONS: { key: AgingBucket; label: string }[] = [
  { key: 'all', label: 'Tất cả tuổi nợ' },
  { key: '0_7', label: '<= 7 ngày' },
  { key: '8_30', label: '8-30 ngày' },
  { key: 'over_30', label: '> 30 ngày' },
];

function sanitizeTelHref(phone?: string): string {
  if (!phone) return '';
  return phone.replace(/[^\d+]/g, '');
}

function getOrderAgeDays(order: Order, referenceMs: number): number {
  const anchorIso = order.assigned_at || order.created_at;
  const parsed = new Date(anchorIso).getTime();
  if (Number.isNaN(parsed)) return 0;
  return Math.max(0, Math.floor((referenceMs - parsed) / 86_400_000));
}

function getAgingBucket(ageDays: number): Exclude<AgingBucket, 'all'> {
  if (ageDays <= 7) return '0_7';
  if (ageDays <= 30) return '8_30';
  return 'over_30';
}

function getAgingBadgeClasses(bucket: Exclude<AgingBucket, 'all'>): string {
  switch (bucket) {
    case '0_7':
      return 'bg-emerald-50 text-emerald-800 border-emerald-200';
    case '8_30':
      return 'bg-amber-50 text-amber-800 border-amber-300';
    case 'over_30':
      return 'bg-red-50 text-red-800 border-red-300';
  }
}

function getOrderStatusClasses(status: Order['status']): string {
  switch (status) {
    case 'delivered':
      return 'bg-emerald-50 text-emerald-800 border-emerald-200';
    case 'in_transit':
      return 'bg-blue-50 text-blue-800 border-blue-200';
    case 'dispatched':
      return 'bg-amber-50 text-amber-800 border-amber-200';
    default:
      return 'bg-slate-100 text-slate-700 border-slate-200';
  }
}

function formatDateShort(isoString?: string): string {
  if (!isoString) return 'Chưa rõ';
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return 'Chưa rõ';
  return new Intl.DateTimeFormat('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(d);
}

interface CollectDebtModalProps {
  target: DebtTarget;
  onClose: () => void;
  onSubmit: (input: CollectDebtPayload) => Promise<void> | void;
}

function CollectDebtModal({ target, onClose, onSubmit }: CollectDebtModalProps) {
  const [amountInput, setAmountInput] = useState<string>(String(target.maxAmount));
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('bank_transfer');
  const [note, setNote] = useState<string>(
    target.mode === 'order'
      ? `Thu nợ ${target.title}`
      : `Thu công nợ khách hàng ${target.title}`
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose, submitting]);

  const parsedAmount = Number(amountInput);
  const roundedAmount = Math.round(parsedAmount);
  const isValidAmount =
    amountInput.trim() !== '' &&
    Number.isFinite(parsedAmount) &&
    roundedAmount >= 1 &&
    roundedAmount <= target.maxAmount;

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!isValidAmount) {
      setError(
        `Số tiền thu nợ phải lớn hơn 0 và không vượt quá ${formatVND(target.maxAmount)}.`
      );
      return;
    }

    setSubmitting(true);
    try {
      await onSubmit({
        orderId: target.orderId,
        customerId: target.customerId,
        amount: roundedAmount,
        paymentMethod,
        note: note.trim() || `Thu nợ ${target.title}`,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể ghi nhận thu công nợ.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={() => {
        if (!submitting) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="collect-debt-modal-title"
        onClick={(e) => e.stopPropagation()}
        className="bg-white w-full sm:max-w-lg rounded-t-xl sm:rounded-xl border border-slate-200 max-h-[92vh] flex flex-col overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h3
              id="collect-debt-modal-title"
              className="text-base font-bold text-slate-900 truncate"
            >
              Ghi nhận thu công nợ
            </h3>
            <p className="text-xs text-slate-600 truncate mt-0.5">
              {target.title} | {target.subtitle}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Đóng hộp thoại thu nợ"
            className="min-h-[44px] min-w-[44px] rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 flex items-center justify-center cursor-pointer disabled:opacity-50"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleConfirm} className="p-5 space-y-4 overflow-y-auto">
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 space-y-1.5 text-xs">
            {target.totalAmount !== undefined && target.paidAmount !== undefined && (
              <div className="flex items-center justify-between text-slate-600">
                <span>Tổng đơn / Đã thu:</span>
                <span className="font-mono tabular-nums text-slate-800">
                  {formatVND(target.totalAmount)} / {formatVND(target.paidAmount)}
                </span>
              </div>
            )}
            <div className="flex items-center justify-between">
              <span className="font-medium text-slate-700">Dư nợ còn lại tối đa:</span>
              <span className="font-mono tabular-nums text-sm font-bold text-red-700">
                {formatVND(target.maxAmount)}
              </span>
            </div>
            {target.customerPhone && (
              <div className="flex items-center justify-between text-slate-600">
                <span>Số điện thoại:</span>
                <span className="font-mono tabular-nums">{target.customerPhone}</span>
              </div>
            )}
          </div>

          {error && (
            <div
              role="alert"
              className="flex items-start gap-2 p-3 rounded-lg bg-red-50 border border-red-300 text-red-800 text-xs"
            >
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-red-600" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-slate-700">
              Phương thức thanh toán
            </span>
            <div className="grid grid-cols-2 gap-2">
              {PAYMENT_METHOD_OPTIONS.map((opt) => {
                const Icon = opt.icon;
                const active = paymentMethod === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={active}
                    disabled={submitting}
                    onClick={() => setPaymentMethod(opt.value)}
                    className={`min-h-[44px] px-2.5 rounded-lg border text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#31C3E3] border-[#31C3E3] text-slate-950'
                        : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="collect-debt-amount"
              className="block text-xs font-medium text-slate-700"
            >
              Số tiền thực thu đợt này (VNĐ)
            </label>
            <input
              id="collect-debt-amount"
              type="number"
              min={1}
              max={target.maxAmount}
              step={1}
              required
              disabled={submitting}
              value={amountInput}
              onChange={(e) => {
                setAmountInput(e.target.value);
                if (error) setError(null);
              }}
              className="w-full min-h-[44px] px-3 rounded-lg border border-slate-300 bg-white text-sm font-semibold font-mono tabular-nums text-slate-900"
            />
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setAmountInput(String(Math.max(1, Math.round(target.maxAmount / 2))))}
                  className="min-h-[44px] px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer"
                >
                  Thu 50%
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setAmountInput(String(target.maxAmount))}
                  className="min-h-[44px] px-3 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-xs font-semibold text-emerald-800 cursor-pointer font-mono tabular-nums"
                >
                  Thu đủ {formatVND(target.maxAmount)}
                </button>
              </div>
              {isValidAmount && (
                <span className="text-xs text-slate-600 font-mono tabular-nums">
                  Còn lại: {formatVND(Math.max(0, target.maxAmount - Math.round(parsedAmount)))}
                </span>
              )}
            </div>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="collect-debt-note"
              className="block text-xs font-medium text-slate-700"
            >
              Ghi chú thu nợ (lưu sổ dòng tiền)
            </label>
            <input
              id="collect-debt-note"
              type="text"
              disabled={submitting}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="VD: Anh Minh chuyển khoản VCB đợt 2..."
              className="w-full min-h-[44px] px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900"
            />
          </div>

          <div className="pt-2 border-t border-slate-200 flex flex-col-reverse sm:flex-row justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="w-full sm:w-auto min-h-[44px] px-4 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-medium text-sm cursor-pointer disabled:opacity-50"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={submitting || !isValidAmount}
              className="w-full sm:w-auto min-h-[44px] px-5 rounded-lg bg-[#059669] hover:bg-emerald-700 disabled:bg-slate-300 disabled:text-slate-600 text-white font-semibold text-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:cursor-not-allowed"
            >
              <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{submitting ? 'Đang ghi nhận...' : 'Xác nhận thu nợ'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default function DebtWorkspace({
  currentUser,
  orders,
  customers,
  staffList,
  onCollectDebt,
}: DebtWorkspaceProps) {
  const [nowMs] = useState(() => Date.now());
  const [viewTab, setViewTab] = useState<DebtViewTab>('orders');
  const [selectedSalesId, setSelectedSalesId] = useState<string>('all');
  const [agingFilter, setAgingFilter] = useState<AgingBucket>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [collectTarget, setCollectTarget] = useState<DebtTarget | null>(null);

  const isManager =
    currentUser.role === 'branch_manager' || currentUser.role === 'accountant';

  const staffById = useMemo(
    () => new Map(staffList.map((s) => [s.id, s])),
    [staffList]
  );

  // Danh sách nhân viên có quyền kinh doanh để Trưởng CN lọc
  const salesOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const st of staffList) {
      if (st.role === 'sales' || st.role === 'branch_manager') {
        map.set(st.id, st.full_name);
      }
    }
    for (const ord of orders) {
      if (DEBT_ELIGIBLE_STATUSES.has(ord.status) && ord.sales_id && !map.has(ord.sales_id)) {
        map.set(ord.sales_id, ord.sales_name || staffById.get(ord.sales_id)?.full_name || 'NVKD chi nhánh');
      }
    }
    return Array.from(map.entries())
      .map(([id, fullName]) => ({ id, fullName }))
      .sort((a, b) => a.fullName.localeCompare(b.fullName, 'vi'));
  }, [staffList, orders, staffById]);

  // Các đơn đã xuất kho / đang giao / đã giao theo phạm vi vai trò
  const roleScopedExportedOrders = useMemo(() => {
    return orders.filter((ord) => {
      if (!DEBT_ELIGIBLE_STATUSES.has(ord.status)) return false;
      if (!isManager && ord.sales_id !== currentUser.id) return false;
      return true;
    });
  }, [orders, isManager, currentUser.id]);

  // Thống kê tổng hợp theo từng NVKD (chỉ dành cho Trưởng chi nhánh)
  const perSalesSummary = useMemo<SalesDebtSummary[]>(() => {
    if (!isManager) return [];
    const summaryMap = new Map<string, SalesDebtSummary>();

    for (const opt of salesOptions) {
      summaryMap.set(opt.id, {
        salesId: opt.id,
        salesName: opt.fullName,
        unpaidOrderCount: 0,
        totalOrderDebt: 0,
        debtOver7: 0,
        debtOver30: 0,
      });
    }

    for (const ord of roleScopedExportedOrders) {
      const remaining = Math.max(0, (ord.total_amount || 0) - (ord.paid_amount || 0));
      if (remaining <= 0) continue;

      const sid = ord.sales_id || 'unassigned';
      const sName =
        ord.sales_name ||
        (ord.sales_id ? staffById.get(ord.sales_id)?.full_name : undefined) ||
        'Chưa gắn NVKD';

      const current = summaryMap.get(sid) || {
        salesId: sid,
        salesName: sName,
        unpaidOrderCount: 0,
        totalOrderDebt: 0,
        debtOver7: 0,
        debtOver30: 0,
      };

      const ageDays = getOrderAgeDays(ord, nowMs);
      current.unpaidOrderCount += 1;
      current.totalOrderDebt += remaining;
      if (ageDays > 7) current.debtOver7 += remaining;
      if (ageDays > 30) current.debtOver30 += remaining;

      summaryMap.set(sid, current);
    }

    return Array.from(summaryMap.values()).sort(
      (a, b) => b.totalOrderDebt - a.totalOrderDebt || a.salesName.localeCompare(b.salesName, 'vi')
    );
  }, [isManager, salesOptions, roleScopedExportedOrders, staffById, nowMs]);

  // Đơn hàng lọc thêm theo dropdown NVKD (nếu là Trưởng CN)
  const salesFilteredExportedOrders = useMemo(() => {
    if (!isManager || selectedSalesId === 'all') return roleScopedExportedOrders;
    return roleScopedExportedOrders.filter((ord) => ord.sales_id === selectedSalesId);
  }, [isManager, selectedSalesId, roleScopedExportedOrders]);

  const enrichedUnpaidOrders = useMemo<EnrichedUnpaidOrder[]>(() => {
    return salesFilteredExportedOrders
      .map((order) => {
        const remaining = Math.max(0, (order.total_amount || 0) - (order.paid_amount || 0));
        const ageDays = getOrderAgeDays(order, nowMs);
        return {
          order,
          remaining,
          ageDays,
          bucket: getAgingBucket(ageDays),
          anchorDateIso: order.assigned_at || order.created_at,
        };
      })
      .filter((entry) => entry.remaining > 0)
      .sort((a, b) => b.ageDays - a.ageDays || b.remaining - a.remaining);
  }, [salesFilteredExportedOrders, nowMs]);

  // Nhóm khách hàng có liên kết với đơn của từng NVKD để hỗ trợ lọc/scope chính xác
  const orderCustomerSalesMap = useMemo(() => {
    const map = new Map<string, Set<string>>();
    for (const ord of orders) {
      if (ord.customer_id && ord.sales_id) {
        const set = map.get(ord.customer_id) || new Set<string>();
        set.add(ord.sales_id);
        map.set(ord.customer_id, set);
      }
    }
    return map;
  }, [orders]);

  const unpaidOrdersByCustomerId = useMemo(() => {
    const map = new Map<string, EnrichedUnpaidOrder[]>();
    for (const item of enrichedUnpaidOrders) {
      if (item.order.customer_id) {
        const arr = map.get(item.order.customer_id) || [];
        arr.push(item);
        map.set(item.order.customer_id, arr);
      }
    }
    return map;
  }, [enrichedUnpaidOrders]);

  const scopedCustomersWithDebt = useMemo(() => {
    return customers
      .filter((c) => {
        if ((c.debt_balance || 0) <= 0) return false;
        const relatedSales = orderCustomerSalesMap.get(c.id);

        if (!isManager) {
          return (
            c.assigned_sales_id === currentUser.id ||
            Boolean(relatedSales?.has(currentUser.id))
          );
        }

        if (selectedSalesId !== 'all') {
          return (
            c.assigned_sales_id === selectedSalesId ||
            Boolean(relatedSales?.has(selectedSalesId))
          );
        }

        return true;
      })
      .sort((a, b) => b.debt_balance - a.debt_balance);
  }, [customers, isManager, currentUser.id, selectedSalesId, orderCustomerSalesMap]);

  // Số liệu tổng hợp tuổi nợ & tỷ lệ thu hồi
  const summaryStats = useMemo(() => {
    let totalDebt = 0;
    let bucket0_7Amount = 0;
    let bucket0_7Count = 0;
    let bucket8_30Amount = 0;
    let bucket8_30Count = 0;
    let bucketOver30Amount = 0;
    let bucketOver30Count = 0;

    for (const item of enrichedUnpaidOrders) {
      totalDebt += item.remaining;
      if (item.bucket === '0_7') {
        bucket0_7Amount += item.remaining;
        bucket0_7Count += 1;
      } else if (item.bucket === '8_30') {
        bucket8_30Amount += item.remaining;
        bucket8_30Count += 1;
      } else {
        bucketOver30Amount += item.remaining;
        bucketOver30Count += 1;
      }
    }

    const totalExportedValue = salesFilteredExportedOrders.reduce(
      (s, o) => s + (o.total_amount || 0),
      0
    );
    const totalCollectedValue = salesFilteredExportedOrders.reduce(
      (s, o) => s + Math.min(o.total_amount || 0, o.paid_amount || 0),
      0
    );
    const recoveryPct =
      totalExportedValue > 0 ? Math.round((totalCollectedValue / totalExportedValue) * 100) : 100;

    const totalCustomerBookDebt = scopedCustomersWithDebt.reduce(
      (s, c) => s + (c.debt_balance || 0),
      0
    );

    return {
      totalDebt,
      unpaidCount: enrichedUnpaidOrders.length,
      bucket0_7Amount,
      bucket0_7Count,
      bucket8_30Amount,
      bucket8_30Count,
      bucketOver30Amount,
      bucketOver30Count,
      recoveryPct,
      totalCustomerBookDebt,
    };
  }, [enrichedUnpaidOrders, salesFilteredExportedOrders, scopedCustomersWithDebt]);

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filteredUnpaidOrders = useMemo(() => {
    return enrichedUnpaidOrders.filter((entry) => {
      if (agingFilter !== 'all' && entry.bucket !== agingFilter) return false;
      if (!normalizedQuery) return true;
      const o = entry.order;
      return (
        o.order_code.toLowerCase().includes(normalizedQuery) ||
        o.customer_name.toLowerCase().includes(normalizedQuery) ||
        (o.customer_phone || '').toLowerCase().includes(normalizedQuery) ||
        (o.delivery_address || '').toLowerCase().includes(normalizedQuery)
      );
    });
  }, [enrichedUnpaidOrders, agingFilter, normalizedQuery]);

  const filteredCustomers = useMemo(() => {
    return scopedCustomersWithDebt.filter((c) => {
      if (!normalizedQuery) return true;
      return (
        c.name.toLowerCase().includes(normalizedQuery) ||
        (c.phone || '').toLowerCase().includes(normalizedQuery) ||
        (c.address || '').toLowerCase().includes(normalizedQuery)
      );
    });
  }, [scopedCustomersWithDebt, normalizedQuery]);

  const openOrderCollectModal = (entry: EnrichedUnpaidOrder) => {
    const ord = entry.order;
    setCollectTarget({
      mode: 'order',
      orderId: ord.id,
      customerId: ord.customer_id ?? null,
      title: ord.order_code,
      subtitle: ord.customer_name,
      customerPhone: ord.customer_phone,
      totalAmount: ord.total_amount,
      paidAmount: ord.paid_amount,
      maxAmount: entry.remaining,
    });
  };

  const openCustomerCollectModal = (customer: Customer) => {
    setCollectTarget({
      mode: 'customer',
      orderId: null,
      customerId: customer.id,
      title: customer.name,
      subtitle: customer.address ? `Cửa hàng — ${customer.address}` : 'Cửa hàng đối tác',
      customerPhone: customer.phone,
      maxAmount: customer.debt_balance,
    });
  };

  return (
    <div className="space-y-5">
      {/* Tiêu đề & Bộ lọc NVKD dành cho Trưởng chi nhánh */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-lg bg-[#31C3E3] text-slate-950 flex items-center justify-center shrink-0">
            <Wallet className="w-5 h-5" aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900">
              {isManager ? 'Quản lý Công nợ Toàn chi nhánh' : 'Danh mục Công nợ của tôi'}
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              {isManager
                ? 'Theo dõi tuổi nợ theo từng NVKD, lọc công nợ quá hạn và ghi nhận thu hồi nợ.'
                : 'Theo dõi các đơn hàng đã xuất kho còn dư nợ và thu tiền khách hàng phụ trách.'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold font-mono tabular-nums">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Tỷ lệ thu hồi: {summaryStats.recoveryPct}%</span>
          </span>

          {isManager && (
            <div className="flex items-center gap-2 w-full sm:w-auto">
              <label htmlFor="debt-sales-filter" className="sr-only">
                Lọc công nợ theo nhân viên kinh doanh
              </label>
              <div className="relative flex-1 sm:w-60">
                <Filter
                  className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <select
                  id="debt-sales-filter"
                  value={selectedSalesId}
                  onChange={(e) => setSelectedSalesId(e.target.value)}
                  className="w-full min-h-[44px] pl-9 pr-3 rounded-lg border border-slate-300 bg-white text-sm font-medium text-slate-900 cursor-pointer"
                >
                  <option value="all">Tất cả NVKD</option>
                  {salesOptions.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.fullName}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* 4 Thẻ thống kê & Phân nhóm tuổi nợ */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Tổng dư nợ đơn hàng</span>
            <Receipt className="w-4 h-4 text-slate-400" aria-hidden="true" />
          </div>
          <div className="text-xl font-bold text-slate-900 mt-1 font-mono tabular-nums">
            {formatVND(summaryStats.totalDebt)}
          </div>
          <div className="text-xs text-slate-600 mt-1 font-mono tabular-nums">
            {summaryStats.unpaidCount} đơn chưa thu đủ
            {summaryStats.totalCustomerBookDebt > 0
              ? ` | Sổ KH: ${formatVND(summaryStats.totalCustomerBookDebt)}`
              : ''}
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            setViewTab('orders');
            setAgingFilter(agingFilter === '0_7' ? 'all' : '0_7');
          }}
          className={`text-left rounded-xl border p-4 transition-colors cursor-pointer ${
            agingFilter === '0_7'
              ? 'bg-emerald-50 border-emerald-400'
              : 'bg-white border-slate-200 hover:bg-slate-50'
          }`}
        >
          <div className="flex items-center justify-between text-xs text-emerald-800 font-medium">
            <span>Tuổi nợ &lt;= 7 ngày</span>
            <CalendarClock className="w-4 h-4 text-emerald-600" aria-hidden="true" />
          </div>
          <div className="text-xl font-bold text-emerald-700 mt-1 font-mono tabular-nums">
            {formatVND(summaryStats.bucket0_7Amount)}
          </div>
          <div className="text-xs text-slate-600 mt-1 font-mono tabular-nums">
            {summaryStats.bucket0_7Count} đơn mới xuất
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setViewTab('orders');
            setAgingFilter(agingFilter === '8_30' ? 'all' : '8_30');
          }}
          className={`text-left rounded-xl border p-4 transition-colors cursor-pointer ${
            agingFilter === '8_30'
              ? 'bg-amber-50 border-amber-400'
              : 'bg-white border-slate-200 hover:bg-slate-50'
          }`}
        >
          <div className="flex items-center justify-between text-xs text-amber-800 font-medium">
            <span>Tuổi nợ 8-30 ngày</span>
            <CalendarClock className="w-4 h-4 text-amber-600" aria-hidden="true" />
          </div>
          <div className="text-xl font-bold text-amber-700 mt-1 font-mono tabular-nums">
            {formatVND(summaryStats.bucket8_30Amount)}
          </div>
          <div className="text-xs text-slate-600 mt-1 font-mono tabular-nums">
            {summaryStats.bucket8_30Count} đơn cần nhắc thu
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setViewTab('orders');
            setAgingFilter(agingFilter === 'over_30' ? 'all' : 'over_30');
          }}
          className={`text-left rounded-xl border p-4 transition-colors cursor-pointer ${
            agingFilter === 'over_30'
              ? 'bg-red-50 border-red-400'
              : summaryStats.bucketOver30Amount > 0
                ? 'bg-white border-red-300 hover:bg-red-50/40'
                : 'bg-white border-slate-200 hover:bg-slate-50'
          }`}
        >
          <div className="flex items-center justify-between text-xs text-red-800 font-medium">
            <span>Quá hạn &gt; 30 ngày</span>
            <CalendarClock className="w-4 h-4 text-red-600" aria-hidden="true" />
          </div>
          <div className="text-xl font-bold text-red-700 mt-1 font-mono tabular-nums">
            {formatVND(summaryStats.bucketOver30Amount)}
          </div>
          <div className="text-xs text-slate-600 mt-1 font-mono tabular-nums">
            {summaryStats.bucketOver30Count} đơn ưu tiên xử lý
          </div>
        </button>
      </div>

      {/* Bảng tổng hợp theo từng NVKD (chỉ hiển thị cho Trưởng chi nhánh) */}
      {isManager && perSalesSummary.length > 0 && (
        <section
          aria-labelledby="debt-by-sales-heading"
          className="bg-white rounded-xl border border-slate-200 overflow-hidden"
        >
          <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-slate-700" aria-hidden="true" />
              <h3 id="debt-by-sales-heading" className="font-bold text-sm text-slate-900">
                Tổng hợp Công nợ theo từng NVKD
              </h3>
            </div>
            {selectedSalesId !== 'all' && (
              <button
                type="button"
                onClick={() => setSelectedSalesId('all')}
                className="min-h-[44px] px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer"
              >
                Xem tất cả NVKD
              </button>
            )}
          </div>

          {/* Mobile Cards */}
          <div className="md:hidden divide-y divide-slate-200">
            {perSalesSummary.map((row) => {
              const isSelected = selectedSalesId === row.salesId;
              return (
                <div key={row.salesId} className="p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="font-semibold text-sm text-slate-900">{row.salesName}</div>
                    <span className="px-2 py-0.5 rounded border border-slate-200 bg-slate-50 text-xs font-mono tabular-nums text-slate-700">
                      {row.unpaidOrderCount} đơn
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-xs">
                    <div>
                      <div className="text-slate-500">Tổng nợ</div>
                      <div className="font-bold font-mono tabular-nums text-slate-900">
                        {formatVND(row.totalOrderDebt)}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500">&gt; 7 ngày</div>
                      <div className="font-semibold font-mono tabular-nums text-amber-700">
                        {formatVND(row.debtOver7)}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500">&gt; 30 ngày</div>
                      <div className="font-semibold font-mono tabular-nums text-red-700">
                        {formatVND(row.debtOver30)}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedSalesId(isSelected ? 'all' : row.salesId)
                    }
                    className={`w-full min-h-[44px] rounded-lg border text-xs font-semibold cursor-pointer ${
                      isSelected
                        ? 'bg-slate-900 border-slate-900 text-white'
                        : 'bg-white border-slate-300 text-slate-800 hover:bg-slate-50'
                    }`}
                  >
                    {isSelected ? 'Đang lọc theo NVKD này (Bấm để bỏ)' : 'Lọc đơn của NVKD này'}
                  </button>
                </div>
              );
            })}
          </div>

          {/* Desktop Table */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-sm text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="px-4 py-3">Nhân viên kinh doanh</th>
                  <th className="px-4 py-3 text-right">Đơn còn nợ</th>
                  <th className="px-4 py-3 text-right">Tổng dư nợ quản lý</th>
                  <th className="px-4 py-3 text-right">Nợ &gt; 7 ngày</th>
                  <th className="px-4 py-3 text-right">Nợ &gt; 30 ngày</th>
                  <th className="px-4 py-3 text-right">Lọc nhanh</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {perSalesSummary.map((row) => {
                  const isSelected = selectedSalesId === row.salesId;
                  return (
                    <tr
                      key={row.salesId}
                      className={isSelected ? 'bg-slate-50' : 'hover:bg-slate-50/60'}
                    >
                      <td className="px-4 py-3 font-medium text-slate-900">{row.salesName}</td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-700">
                        {row.unpaidOrderCount}
                      </td>
                      <td className="px-4 py-3 text-right font-bold font-mono tabular-nums text-slate-900">
                        {formatVND(row.totalOrderDebt)}
                      </td>
                      <td className="px-4 py-3 text-right font-semibold font-mono tabular-nums text-amber-700">
                        {formatVND(row.debtOver7)}
                      </td>
                      <td className="px-4 py-3 text-right font-semibold font-mono tabular-nums text-red-700">
                        {formatVND(row.debtOver30)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedSalesId(isSelected ? 'all' : row.salesId)
                          }
                          className={`min-h-[44px] px-3 rounded-lg border text-xs font-semibold cursor-pointer ${
                            isSelected
                              ? 'bg-slate-900 border-slate-900 text-white'
                              : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          {isSelected ? 'Đang chọn' : 'Xem đơn'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Thanh chuyển Tab + Tìm kiếm + Lọc tuổi nợ */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div role="tablist" aria-label="Chế độ xem công nợ" className="flex flex-wrap gap-2">
            <button
              type="button"
              role="tab"
              aria-selected={viewTab === 'orders'}
              onClick={() => setViewTab('orders')}
              className={`min-h-[44px] px-4 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                viewTab === 'orders'
                  ? 'bg-[#334155] text-white'
                  : 'bg-white border border-slate-300 text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Receipt className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Đơn hàng còn nợ ({filteredUnpaidOrders.length})</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewTab === 'customers'}
              onClick={() => setViewTab('customers')}
              className={`min-h-[44px] px-4 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                viewTab === 'customers'
                  ? 'bg-[#334155] text-white'
                  : 'bg-white border border-slate-300 text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Building2 className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Khách hàng có dư nợ ({filteredCustomers.length})</span>
            </button>
          </div>

          <div className="relative w-full md:w-80">
            <Search
              className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm mã đơn, tên khách, SĐT..."
              aria-label="Tìm công nợ theo mã đơn, tên khách hoặc số điện thoại"
              className="w-full min-h-[44px] pl-9 pr-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900"
            />
          </div>
        </div>

        {viewTab === 'orders' && (
          <div className="flex flex-wrap gap-2 pt-1">
            {AGING_FILTER_OPTIONS.map((opt) => {
              const active = agingFilter === opt.key;
              return (
                <button
                  key={opt.key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setAgingFilter(opt.key)}
                  className={`min-h-[44px] px-3 rounded-lg border text-xs font-medium cursor-pointer ${
                    active
                      ? 'bg-slate-900 border-slate-900 text-white'
                      : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* TAB 1: DANH SÁCH ĐƠN HÀNG CÒN NỢ */}
      {viewTab === 'orders' && (
        <section aria-label="Danh sách đơn hàng còn công nợ" className="space-y-3">
          {filteredUnpaidOrders.length === 0 ? (
            <div className="bg-white rounded-xl border border-slate-200 p-8 text-center text-sm text-slate-500">
              Không có đơn hàng nào còn công nợ trong bộ lọc hiện tại.
            </div>
          ) : (
            <>
              {/* Mobile Card View */}
              <div className="md:hidden space-y-3">
                {filteredUnpaidOrders.map((entry) => {
                  const { order, remaining, ageDays, bucket, anchorDateIso } = entry;
                  const telHref = sanitizeTelHref(order.customer_phone);
                  return (
                    <article
                      key={order.id}
                      className="bg-white rounded-xl border border-slate-200 p-4 space-y-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-bold font-mono tabular-nums text-slate-900">
                              {order.order_code}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded border text-xs font-medium ${getOrderStatusClasses(
                                order.status
                              )}`}
                            >
                              {ORDER_STATUS_LABELS[order.status]}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded border text-xs font-medium font-mono tabular-nums ${getAgingBadgeClasses(
                                bucket
                              )}`}
                            >
                              {ageDays} ngày
                            </span>
                          </div>
                          <div className="font-semibold text-sm text-slate-900 mt-1">
                            {order.customer_name}
                          </div>
                          <div className="text-xs text-slate-500">
                            NVKD: {order.sales_name || 'Chưa rõ'} | Xuất: {formatDateShort(anchorDateIso)}
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-3 gap-2 rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs">
                        <div>
                          <div className="text-slate-500">Tổng đơn</div>
                          <div className="font-medium font-mono tabular-nums text-slate-800">
                            {formatVND(order.total_amount)}
                          </div>
                        </div>
                        <div>
                          <div className="text-slate-500">Đã thu</div>
                          <div className="font-medium font-mono tabular-nums text-emerald-700">
                            {formatVND(order.paid_amount)}
                          </div>
                        </div>
                        <div>
                          <div className="text-slate-500">Còn nợ</div>
                          <div className="font-bold font-mono tabular-nums text-red-700">
                            {formatVND(remaining)}
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {telHref && (
                          <a
                            href={`tel:${telHref}`}
                            className="min-h-[44px] px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 inline-flex items-center gap-1.5 font-mono tabular-nums"
                          >
                            <Phone className="w-3.5 h-3.5 text-emerald-700 shrink-0" aria-hidden="true" />
                            <span>{order.customer_phone}</span>
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() => openOrderCollectModal(entry)}
                          className="flex-1 min-h-[44px] px-4 rounded-lg bg-[#059669] hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <Banknote className="w-4 h-4 shrink-0" aria-hidden="true" />
                          <span>Thu nợ</span>
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>

              {/* Desktop Table View */}
              <div className="hidden md:block bg-white rounded-xl border border-slate-200 overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                        <th className="px-4 py-3">Mã đơn & Trạng thái</th>
                        <th className="px-4 py-3">Khách hàng</th>
                        <th className="px-4 py-3">NVKD phụ trách</th>
                        <th className="px-4 py-3">Tuổi nợ</th>
                        <th className="px-4 py-3 text-right">Tổng / Đã thu</th>
                        <th className="px-4 py-3 text-right">Còn nợ</th>
                        <th className="px-4 py-3 text-right">Thao tác</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredUnpaidOrders.map((entry) => {
                        const { order, remaining, ageDays, bucket, anchorDateIso } = entry;
                        return (
                          <tr key={order.id} className="hover:bg-slate-50/60">
                            <td className="px-4 py-3">
                              <div className="font-bold font-mono tabular-nums text-slate-900">
                                {order.order_code}
                              </div>
                              <span
                                className={`inline-block mt-1 px-2 py-0.5 rounded border text-xs font-medium ${getOrderStatusClasses(
                                  order.status
                                )}`}
                              >
                                {ORDER_STATUS_LABELS[order.status]}
                              </span>
                            </td>
                            <td className="px-4 py-3">
                              <div className="font-medium text-slate-900">{order.customer_name}</div>
                              <div className="text-xs text-slate-500 font-mono tabular-nums">
                                {order.customer_phone || 'Chưa có SĐT'}
                              </div>
                            </td>
                            <td className="px-4 py-3 text-slate-700">
                              {order.sales_name || 'Chưa rõ'}
                            </td>
                            <td className="px-4 py-3">
                              <span
                                className={`inline-block px-2 py-0.5 rounded border text-xs font-semibold font-mono tabular-nums ${getAgingBadgeClasses(
                                  bucket
                                )}`}
                              >
                                {ageDays} ngày
                              </span>
                              <div className="text-xs text-slate-500 mt-0.5 font-mono tabular-nums">
                                Từ {formatDateShort(anchorDateIso)}
                              </div>
                            </td>
                            <td className="px-4 py-3 text-right font-mono tabular-nums">
                              <div className="text-slate-900">{formatVND(order.total_amount)}</div>
                              <div className="text-xs text-emerald-700">
                                Đã thu: {formatVND(order.paid_amount)}
                              </div>
                            </td>
                            <td className="px-4 py-3 text-right font-bold font-mono tabular-nums text-red-700">
                              {formatVND(remaining)}
                            </td>
                            <td className="px-4 py-3 text-right">
                              <button
                                type="button"
                                onClick={() => openOrderCollectModal(entry)}
                                className="min-h-[44px] px-3.5 rounded-lg bg-[#059669] hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                              >
                                <Banknote className="w-4 h-4 shrink-0" aria-hidden="true" />
                                <span>Thu nợ</span>
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </section>
      )}

      {/* TAB 2: KHÁCH HÀNG CÓ DƯ NỢ */}
      {viewTab === 'customers' && (
        <section aria-label="Danh sách khách hàng còn dư nợ" className="space-y-3">
          {filteredCustomers.length === 0 ? (
            <div className="bg-white rounded-xl border border-slate-200 p-8 text-center text-sm text-slate-500">
              Không có khách hàng nào đang có dư nợ trên sổ công nợ.
            </div>
          ) : (
            <>
              {/* Mobile Card View */}
              <div className="md:hidden space-y-3">
                {filteredCustomers.map((customer) => {
                  const assignedSales = customer.assigned_sales_id
                    ? staffById.get(customer.assigned_sales_id)?.full_name
                    : undefined;
                  const relatedUnpaid = unpaidOrdersByCustomerId.get(customer.id) || [];
                  const canCollectDirect =
                    isManager || customer.assigned_sales_id === currentUser.id;
                  const telHref = sanitizeTelHref(customer.phone);

                  return (
                    <article
                      key={customer.id}
                      className="bg-white rounded-xl border border-slate-200 p-4 space-y-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-bold text-sm text-slate-900">{customer.name}</div>
                          <div className="flex flex-wrap items-center gap-1.5 mt-1">
                            <span className="px-2 py-0.5 rounded border border-[#99E2F3] bg-[#ECFBFE] text-xs text-[#0C4A6E] font-medium">
                              Cửa hàng
                            </span>
                            {assignedSales && (
                              <span className="text-xs text-slate-500 inline-flex items-center gap-1">
                                <UserCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                <span>{assignedSales}</span>
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="text-xs text-slate-500">Dư nợ</div>
                          <div className="text-base font-bold font-mono tabular-nums text-red-700">
                            {formatVND(customer.debt_balance)}
                          </div>
                        </div>
                      </div>

                      {customer.address && (
                        <div className="text-xs text-slate-600">{customer.address}</div>
                      )}

                      <div className="flex flex-wrap items-center gap-2">
                        {telHref && (
                          <a
                            href={`tel:${telHref}`}
                            className="min-h-[44px] px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 inline-flex items-center gap-1.5 font-mono tabular-nums"
                          >
                            <Phone className="w-3.5 h-3.5 text-emerald-700 shrink-0" aria-hidden="true" />
                            <span>{customer.phone}</span>
                          </a>
                        )}

                        {canCollectDirect ? (
                          <button
                            type="button"
                            onClick={() => openCustomerCollectModal(customer)}
                            className="flex-1 min-h-[44px] px-4 rounded-lg bg-[#059669] hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <Banknote className="w-4 h-4 shrink-0" aria-hidden="true" />
                            <span>Thu nợ khách</span>
                          </button>
                        ) : relatedUnpaid.length > 0 ? (
                          <button
                            type="button"
                            onClick={() => openOrderCollectModal(relatedUnpaid[0])}
                            className="flex-1 min-h-[44px] px-4 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <Receipt className="w-4 h-4 shrink-0" aria-hidden="true" />
                            <span>Thu qua đơn {relatedUnpaid[0].order.order_code}</span>
                          </button>
                        ) : (
                          <span className="text-xs text-slate-500">
                            Chỉ Trưởng CN hoặc NVKD phụ trách mới thu trực tiếp theo khách
                          </span>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>

              {/* Desktop Table View */}
              <div className="hidden md:block bg-white rounded-xl border border-slate-200 overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                        <th className="px-4 py-3">Cửa hàng / Đối tác</th>
                        <th className="px-4 py-3">Địa chỉ / MST</th>
                        <th className="px-4 py-3">NVKD phụ trách</th>
                        <th className="px-4 py-3 text-right">Đơn còn nợ</th>
                        <th className="px-4 py-3 text-right">Dư nợ hiện tại</th>
                        <th className="px-4 py-3 text-right">Thao tác</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredCustomers.map((customer) => {
                        const assignedSales = customer.assigned_sales_id
                          ? staffById.get(customer.assigned_sales_id)?.full_name
                          : undefined;
                        const relatedUnpaid = unpaidOrdersByCustomerId.get(customer.id) || [];
                        const canCollectDirect =
                          isManager || customer.assigned_sales_id === currentUser.id;

                        return (
                          <tr key={customer.id} className="hover:bg-slate-50/60">
                            <td className="px-4 py-3">
                              <div className="font-medium text-slate-900">{customer.name}</div>
                              <div className="text-xs text-slate-500 font-mono tabular-nums">
                                {customer.phone}
                              </div>
                            </td>
                            <td className="px-4 py-3 text-xs text-slate-600">
                              <div>{customer.address || 'Chưa cập nhật địa chỉ'}</div>
                              {customer.tax_code && (
                                <div className="font-mono text-slate-500">MST: {customer.tax_code}</div>
                              )}
                            </td>
                            <td className="px-4 py-3 text-slate-700">
                              {assignedSales || 'Chưa gán NVKD'}
                            </td>
                            <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-700">
                              {relatedUnpaid.length} đơn
                            </td>
                            <td className="px-4 py-3 text-right font-bold font-mono tabular-nums text-red-700">
                              {formatVND(customer.debt_balance)}
                            </td>
                            <td className="px-4 py-3 text-right">
                              {canCollectDirect ? (
                                <button
                                  type="button"
                                  onClick={() => openCustomerCollectModal(customer)}
                                  className="min-h-[44px] px-3.5 rounded-lg bg-[#059669] hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                                >
                                  <Banknote className="w-4 h-4 shrink-0" aria-hidden="true" />
                                  <span>Thu nợ khách</span>
                                </button>
                              ) : relatedUnpaid.length > 0 ? (
                                <button
                                  type="button"
                                  onClick={() => openOrderCollectModal(relatedUnpaid[0])}
                                  className="min-h-[44px] px-3.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                                >
                                  <Receipt className="w-4 h-4 shrink-0" aria-hidden="true" />
                                  <span>Thu qua đơn</span>
                                </button>
                              ) : (
                                <span className="text-xs text-slate-400">Không có quyền thu trực tiếp</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </section>
      )}

      {/* Modal Thu công nợ */}
      {collectTarget && (
        <CollectDebtModal
          target={collectTarget}
          onClose={() => setCollectTarget(null)}
          onSubmit={onCollectDebt}
        />
      )}
    </div>
  );
}
