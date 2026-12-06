'use client';

import { useMemo, useState } from 'react';
import {
  AdjustmentRequest,
  AuditLog,
  BranchExpense,
  BranchExpenseType,
  CashflowTransaction,
  Customer,
  EXPENSE_TYPE_LABELS,
  Order,
  PaymentMethod,
  ROLE_LABELS,
  ROLE_PERMISSIONS,
  ReturnRecord,
  TileProduct,
  UserProfile,
} from '@/types/domain';
import { formatVND } from '@/lib/demo-data';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Banknote,
  Check,
  CheckCircle2,
  ClipboardCheck,
  CreditCard,
  Landmark,
  Network,
  PlusCircle,
  Shield,
  TrendingUp,
  Users,
  Wallet,
  X,
} from 'lucide-react';

export interface RecordOperatingExpensePayload {
  expenseType: BranchExpenseType;
  amount: number;
  description: string;
  paymentMethod: PaymentMethod;
  expenseDate: string;
}

interface ManagerReportWorkspaceProps {
  staffList: UserProfile[];
  products: TileProduct[];
  orders: Order[];
  expenses: BranchExpense[];
  returns: ReturnRecord[];
  cashflow: CashflowTransaction[];
  auditLogs: AuditLog[];
  customers?: Customer[];
  adjustmentRequests?: AdjustmentRequest[];
  onReviewAdjustmentRequest?: (
    requestId: string,
    approved: boolean
  ) => Promise<void> | void;
  onRecordExpense?: (
    input: RecordOperatingExpensePayload
  ) => Promise<void> | void;
  onOpenDebtTab?: () => void;
}

const OPERATING_EXPENSE_TYPES: Exclude<BranchExpenseType, 'breakage'>[] = [
  'delivery_fuel',
  'loading_labor',
  'utilities',
  'commission',
  'other',
];

const PAYMENT_METHOD_OPTIONS: {
  value: PaymentMethod;
  label: string;
  icon: typeof Banknote;
}[] = [
  { value: 'cash', label: 'Tiền mặt', icon: Banknote },
  { value: 'bank_transfer', label: 'Chuyển khoản', icon: Landmark },
  { value: 'card', label: 'Thẻ', icon: CreditCard },
];

const DEBT_ELIGIBLE_STATUSES = new Set<Order['status']>([
  'dispatched',
  'in_transit',
  'delivered',
]);

function getLocalTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function extractYearMonth(
  dateStr: string
): { year: string; month: string } | null {
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (dateOnly) {
    return { year: dateOnly[1], month: String(Number(dateOnly[2])) };
  }
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return null;
  return { year: String(d.getFullYear()), month: String(d.getMonth() + 1) };
}

function getPaymentMethodLabel(method: PaymentMethod): string {
  switch (method) {
    case 'cash':
      return 'Tiền mặt';
    case 'card':
      return 'Thẻ';
    case 'bank_transfer':
    default:
      return 'Chuyển khoản';
  }
}

export default function ManagerReportWorkspace({
  staffList,
  products,
  orders,
  expenses,
  returns,
  cashflow,
  auditLogs,
  customers = [],
  adjustmentRequests = [],
  onReviewAdjustmentRequest,
  onRecordExpense,
  onOpenDebtTab,
}: ManagerReportWorkspaceProps) {
  const [nowMs] = useState(() => Date.now());
  const [initialTodayIso] = useState(() => getLocalTodayIso());
  const [selectedYear, setSelectedYear] = useState<string>(() =>
    String(new Date().getFullYear())
  );
  const [selectedMonth, setSelectedMonth] = useState<string>('all');
  const [selectedSalesId, setSelectedSalesId] = useState<string>('all');

  // Trạng thái duyệt phiếu Bể vỡ / Hoàn hàng 80%
  const [reviewingId, setReviewingId] = useState<string | null>(null);
  const [reviewError, setReviewError] = useState<string | null>(null);

  // Form ghi nhận chi phí vận hành ngoài đơn
  const [expenseType, setExpenseType] = useState<
    Exclude<BranchExpenseType, 'breakage'>
  >('delivery_fuel');
  const [expenseAmountInput, setExpenseAmountInput] = useState<string>('');
  const [expenseMethod, setExpenseMethod] = useState<PaymentMethod>('cash');
  const [expenseDate, setExpenseDate] = useState<string>(initialTodayIso);
  const [expenseDescription, setExpenseDescription] = useState<string>('');
  const [savingExpense, setSavingExpense] = useState(false);
  const [expenseError, setExpenseError] = useState<string | null>(null);
  const [expenseSuccess, setExpenseSuccess] = useState<string | null>(null);

  const salesStaff = useMemo(
    () => staffList.filter((s) => s.role === 'sales'),
    [staffList]
  );
  const productsById = useMemo(
    () => new Map(products.map((p) => [p.id, p])),
    [products]
  );
  const ordersById = useMemo(
    () => new Map(orders.map((o) => [o.id, o])),
    [orders]
  );
  const staffById = useMemo(
    () => new Map(staffList.map((s) => [s.id, s])),
    [staffList]
  );

  const availableYears = useMemo(() => {
    const yearSet = new Set<string>([selectedYear, '2026', '2025']);
    const pushYear = (dStr?: string) => {
      if (!dStr) return;
      const ym = extractYearMonth(dStr);
      if (ym) yearSet.add(ym.year);
    };
    orders.forEach((o) => pushYear(o.created_at));
    expenses.forEach((e) => pushYear(e.expense_date));
    returns.forEach((r) => pushYear(r.created_at));
    cashflow.forEach((c) => pushYear(c.tx_date));
    return Array.from(yearSet).sort((a, b) => Number(b) - Number(a));
  }, [orders, expenses, returns, cashflow, selectedYear]);

  const metrics = useMemo(() => {
    const matchPeriod = (isoDate: string) => {
      const ym = extractYearMonth(isoDate);
      if (!ym) return false;
      if (ym.year !== selectedYear) return false;
      if (selectedMonth !== 'all' && ym.month !== selectedMonth) return false;
      return true;
    };

    const filteredOrders = orders.filter((o) => {
      if (!matchPeriod(o.created_at)) return false;
      if (selectedSalesId !== 'all' && o.sales_id !== selectedSalesId) return false;
      return true;
    });

    const filteredReturns = returns.filter((r) => {
      if (!matchPeriod(r.created_at)) return false;
      if (selectedSalesId !== 'all') {
        return ordersById.get(r.order_id)?.sales_id === selectedSalesId;
      }
      return true;
    });

    const filteredExpenses = expenses.filter((e) => matchPeriod(e.expense_date));
    const filteredCashflow = cashflow.filter((c) => matchPeriod(c.tx_date));

    // 1. Doanh số tổng (Booked)
    const bookedSales = filteredOrders
      .filter((o) => o.status !== 'cancelled')
      .reduce((sum, o) => sum + o.total_amount, 0);

    // 2. Doanh số đã đạt (Realized = Đã giao thành công - Giá trị hoàn hàng)
    const deliveredGross = filteredOrders
      .filter((o) => o.status === 'delivered')
      .reduce((sum, o) => sum + o.total_amount, 0);

    const returnedValue = filteredReturns.reduce(
      (sum, r) => sum + r.original_value,
      0
    );
    const realizedSales = Math.max(0, deliveredGross - returnedValue);

    // Chỉ tiêu (Target)
    const targetSales =
      selectedSalesId === 'all'
        ? salesStaff.reduce((s, st) => s + st.monthly_sales_target, 0) *
          (selectedMonth === 'all' ? 12 : 1)
        : (salesStaff.find((s) => s.id === selectedSalesId)?.monthly_sales_target ||
            0) * (selectedMonth === 'all' ? 12 : 1);

    const targetPct =
      targetSales > 0 ? Math.round((realizedSales / targetSales) * 100) : 0;

    // 3. Dòng tiền (Cashflow)
    const cashIn = filteredCashflow
      .filter((c) => c.direction === 'in')
      .reduce((s, c) => s + c.amount, 0);
    const cashOut = filteredCashflow
      .filter((c) => c.direction === 'out')
      .reduce((s, c) => s + c.amount, 0);
    const netCashflow = cashIn - cashOut;

    // 4. Lợi nhuận ròng chi nhánh (P&L) - chỉ dùng cost_price trong ManagerReportWorkspace
    const cogs = filteredOrders
      .filter((o) => o.status === 'delivered')
      .reduce((sum, o) => {
        const orderCost = o.items.reduce((isum, item) => {
          const p = productsById.get(item.product_id);
          return isum + (p?.cost_price || 0) * item.qty_boxes;
        }, 0);
        return sum + orderCost;
      }, 0);

    const returnProfit20 = filteredReturns.reduce(
      (s, r) => s + r.profit_fee_20,
      0
    );
    const breakageExpense = filteredExpenses
      .filter((e) => e.expense_type === 'breakage')
      .reduce((s, e) => s + e.amount, 0);
    const otherExpenses = filteredExpenses
      .filter((e) => e.expense_type !== 'breakage')
      .reduce((s, e) => s + e.amount, 0);

    const netProfit =
      realizedSales - cogs + returnProfit20 - breakageExpense - otherExpenses;

    const salesBreakdown = salesStaff.map((st) => {
      const stOrders = orders.filter(
        (o) => o.sales_id === st.id && matchPeriod(o.created_at) && o.status !== 'cancelled'
      );
      const booked = stOrders.reduce((s, o) => s + o.total_amount, 0);
      const realized = stOrders
        .filter((o) => o.status === 'delivered')
        .reduce((s, o) => s + o.total_amount, 0);
      const tgt = st.monthly_sales_target * (selectedMonth === 'all' ? 12 : 1);
      const pct = tgt > 0 ? Math.round((realized / tgt) * 100) : 0;
      return {
        staff: st,
        booked,
        realized,
        pct,
      };
    });

    return {
      bookedSales,
      realizedSales,
      targetSales,
      targetPct,
      cashIn,
      cashOut,
      netCashflow,
      returnProfit20,
      breakageExpense,
      otherExpenses,
      netProfit,
      filteredCashflow,
      filteredExpenses,
      filteredReturns,
      salesBreakdown,
    };
  }, [
    orders,
    returns,
    expenses,
    cashflow,
    productsById,
    ordersById,
    salesStaff,
    selectedYear,
    selectedMonth,
    selectedSalesId,
  ]);

  // Tổng hợp công nợ toàn chi nhánh & từng NVKD
  const debtSummary = useMemo(() => {
    let totalOrderDebt = 0;
    let unpaidCount = 0;
    let overdueOver7 = 0;
    let overdueOver30 = 0;

    const bySales = new Map<
      string,
      {
        salesId: string;
        salesName: string;
        unpaidCount: number;
        totalDebt: number;
        overdueOver30: number;
      }
    >();

    for (const st of salesStaff) {
      bySales.set(st.id, {
        salesId: st.id,
        salesName: st.full_name,
        unpaidCount: 0,
        totalDebt: 0,
        overdueOver30: 0,
      });
    }

    for (const ord of orders) {
      if (!DEBT_ELIGIBLE_STATUSES.has(ord.status)) continue;
      const remaining = Math.max(
        0,
        (ord.total_amount || 0) - (ord.paid_amount || 0)
      );
      if (remaining <= 0) continue;

      const anchorIso = ord.assigned_at || ord.created_at;
      const parsed = new Date(anchorIso).getTime();
      const ageDays = Number.isNaN(parsed)
        ? 0
        : Math.max(0, Math.floor((nowMs - parsed) / 86_400_000));

      totalOrderDebt += remaining;
      unpaidCount += 1;
      if (ageDays > 7) overdueOver7 += remaining;
      if (ageDays > 30) overdueOver30 += remaining;

      const sid = ord.sales_id || 'unassigned';
      const sName =
        ord.sales_name ||
        (ord.sales_id ? staffById.get(ord.sales_id)?.full_name : undefined) ||
        'Chưa gán NVKD';
      const current = bySales.get(sid) || {
        salesId: sid,
        salesName: sName,
        unpaidCount: 0,
        totalDebt: 0,
        overdueOver30: 0,
      };
      current.unpaidCount += 1;
      current.totalDebt += remaining;
      if (ageDays > 30) current.overdueOver30 += remaining;
      bySales.set(sid, current);
    }

    const totalCustomerDebt = customers.reduce(
      (sum, c) => sum + Math.max(0, c.debt_balance || 0),
      0
    );

    const perSalesRows = Array.from(bySales.values()).sort(
      (a, b) =>
        b.totalDebt - a.totalDebt || a.salesName.localeCompare(b.salesName, 'vi')
    );

    return {
      totalOrderDebt,
      totalCustomerDebt,
      unpaidCount,
      overdueOver7,
      overdueOver30,
      perSalesRows,
    };
  }, [orders, customers, salesStaff, staffById, nowMs]);

  const pendingAdjustments = useMemo(
    () => adjustmentRequests.filter((r) => r.status === 'pending'),
    [adjustmentRequests]
  );

  const reviewedAdjustments = useMemo(
    () => adjustmentRequests.filter((r) => r.status !== 'pending').slice(0, 4),
    [adjustmentRequests]
  );

  const handleReviewRequest = async (requestId: string, approved: boolean) => {
    if (!onReviewAdjustmentRequest) return;
    setReviewError(null);
    setReviewingId(requestId);
    try {
      await onReviewAdjustmentRequest(requestId, approved);
    } catch (err) {
      setReviewError(
        err instanceof Error ? err.message : 'Không thể xử lý phiếu yêu cầu.'
      );
    } finally {
      setReviewingId(null);
    }
  };

  const handleSubmitExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onRecordExpense) return;
    setExpenseError(null);
    setExpenseSuccess(null);

    const amount = Number(expenseAmountInput);
    const roundedAmount = Math.round(amount);
    if (!Number.isFinite(amount) || roundedAmount < 1) {
      setExpenseError('Số tiền chi phí phải lớn hơn 0.');
      return;
    }

    if (!expenseDescription.trim()) {
      setExpenseError('Vui lòng nhập nội dung chi phí vận hành.');
      return;
    }

    setSavingExpense(true);
    try {
      await onRecordExpense({
        expenseType,
        amount: roundedAmount,
        description: expenseDescription.trim(),
        paymentMethod: expenseMethod,
        expenseDate: expenseDate || initialTodayIso,
      });
      setExpenseAmountInput('');
      setExpenseDescription('');
      setExpenseSuccess('Đã ghi nhận chi phí vận hành vào sổ chi nhánh.');
    } catch (err) {
      setExpenseError(
        err instanceof Error ? err.message : 'Không thể lưu chi phí vận hành.'
      );
    } finally {
      setSavingExpense(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Bộ lọc dành riêng cho Trưởng chi nhánh */}
      <div className="bg-slate-900 text-white rounded-xl border border-slate-800 p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold">
            Báo cáo Doanh số, Dòng tiền & Lợi nhuận
          </h2>
          <p className="text-xs text-slate-300 mt-0.5">
            Dữ liệu tổng hợp theo tháng, năm, từng NVKD và phê duyệt vận hành
          </p>
        </div>

        <div className="flex flex-wrap gap-2.5">
          <select
            value={selectedYear}
            onChange={(e) => setSelectedYear(e.target.value)}
            aria-label="Chọn năm báo cáo"
            className="min-h-[44px] rounded-xl bg-slate-800 border border-slate-700 px-3 text-sm text-white cursor-pointer"
          >
            {availableYears.map((yr) => (
              <option key={yr} value={yr}>
                Năm {yr}
              </option>
            ))}
          </select>

          <select
            value={selectedMonth}
            onChange={(e) => setSelectedMonth(e.target.value)}
            aria-label="Chọn tháng báo cáo"
            className="min-h-[44px] rounded-xl bg-slate-800 border border-slate-700 px-3 text-sm text-white cursor-pointer"
          >
            <option value="all">Cả năm {selectedYear}</option>
            {Array.from({ length: 12 }, (_, idx) => String(12 - idx)).map(
              (m) => (
                <option key={m} value={m}>
                  Tháng {m}/{selectedYear}
                </option>
              )
            )}
          </select>

          <select
            value={selectedSalesId}
            onChange={(e) => setSelectedSalesId(e.target.value)}
            aria-label="Chọn nhân viên kinh doanh"
            className="min-h-[44px] rounded-xl bg-slate-800 border border-slate-700 px-3 text-sm text-white cursor-pointer"
          >
            <option value="all">Tổng toàn chi nhánh</option>
            {salesStaff.map((s) => (
              <option key={s.id} value={s.id}>
                NVKD: {s.full_name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* 4 Thẻ KPI chính */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="text-xs font-medium text-slate-500">Doanh số Tổng</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
            {formatVND(metrics.bookedSales)}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            Tổng đơn hàng đã xác nhận
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">
              Doanh số Đã đạt
            </span>
            <span className="text-xs font-bold font-mono tabular-nums px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
              {metrics.targetPct}% KPI
            </span>
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-emerald-700 mt-1">
            {formatVND(metrics.realizedSales)}
          </div>
          <div className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
            Chỉ tiêu: {formatVND(metrics.targetSales)}
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">
              Dòng tiền Thuần
            </span>
            <Wallet className="w-4 h-4 text-slate-500" aria-hidden="true" />
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
            {formatVND(metrics.netCashflow)}
          </div>
          <div className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
            Thu {formatVND(metrics.cashIn)} / Chi {formatVND(metrics.cashOut)}
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">
              Lợi nhuận Ròng
            </span>
            <TrendingUp
              className="w-4 h-4 text-emerald-600"
              aria-hidden="true"
            />
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
            {formatVND(metrics.netProfit)}
          </div>
          <div className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
            Hoàn 20%: +{formatVND(metrics.returnProfit20)} / Bể vỡ: -
            {formatVND(metrics.breakageExpense)}
          </div>
        </div>
      </div>

      {/* Hàng chờ duyệt Bể vỡ & Hoàn hàng 80% + Form Ghi nhận Chi phí vận hành */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Khối 1: Hàng chờ duyệt Bể vỡ & Hoàn hàng 80% */}
        <section
          aria-labelledby="manager-adjustment-queue-heading"
          className="lg:col-span-7 bg-white rounded-xl border border-slate-200 p-5 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ClipboardCheck
                className="w-5 h-5 text-amber-600 shrink-0"
                aria-hidden="true"
              />
              <div>
                <h3
                  id="manager-adjustment-queue-heading"
                  className="font-bold text-sm text-slate-900"
                >
                  Hàng chờ duyệt Bể vỡ & Hoàn hàng 80% ({pendingAdjustments.length})
                </h3>
                <p className="text-xs text-slate-500">
                  Trưởng chi nhánh kiểm tra trước khi cộng/trừ tồn kho và hạch toán tài chính
                </p>
              </div>
            </div>
          </div>

          {reviewError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-red-300 bg-red-50 p-3 text-xs text-red-800"
            >
              <AlertCircle
                className="w-4 h-4 shrink-0 mt-0.5 text-red-600"
                aria-hidden="true"
              />
              <span>{reviewError}</span>
            </div>
          )}

          {pendingAdjustments.length === 0 ? (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-500">
              Không có phiếu yêu cầu Bể vỡ hoặc Hoàn hàng 80% nào đang chờ duyệt.
            </div>
          ) : (
            <div className="space-y-3">
              {pendingAdjustments.map((req) => {
                const ord = ordersById.get(req.order_id);
                const prod = productsById.get(req.product_id);
                const isBreakage = req.request_type === 'breakage_replace';
                const estCost = (prod?.cost_price || 0) * req.qty_boxes;
                const origVal = req.qty_boxes * (req.unit_price || prod?.retail_price || 0);
                const refund80 = Math.round(origVal * 0.8);
                const profit20 = origVal - refund80;
                const isBusy = reviewingId === req.id;

                return (
                  <article
                    key={req.id}
                    className={`rounded-xl border p-4 space-y-3 ${
                      isBreakage
                        ? 'border-red-200 bg-red-50/30'
                        : 'border-blue-200 bg-blue-50/30'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-bold font-mono tabular-nums text-sm text-slate-900">
                            {req.order_code || ord?.order_code || 'Đơn hàng'}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded border text-xs font-semibold ${
                              isBreakage
                                ? 'bg-red-50 border-red-300 text-red-800'
                                : 'bg-blue-50 border-blue-300 text-blue-800'
                            }`}
                          >
                            {isBreakage ? 'Xuất bù bể vỡ' : 'Hoàn hàng 80%'}
                          </span>
                        </div>
                        <div className="text-xs text-slate-700 font-mono tabular-nums">
                          {req.product_sku || prod?.sku || 'SKU'} | Lô{' '}
                          {req.lot_code || 'N/A'} |{' '}
                          <strong>{req.qty_boxes} thùng</strong>
                        </div>
                        <div className="text-xs text-slate-500">
                          NVKD đề xuất: {req.requested_by_name || ord?.sales_name || 'NVKD'}
                          {req.note ? ` | Lý do: ${req.note}` : ''}
                        </div>
                      </div>
                    </div>

                    <div className="rounded-lg border border-slate-200 bg-white p-2.5 text-xs text-slate-700 font-mono tabular-nums">
                      {isBreakage ? (
                        <span>
                          Khi duyệt: Trừ {req.qty_boxes} thùng khỏi tồn khả dụng và ghi nhận chi phí bể vỡ theo giá vốn ({formatVND(estCost)}).
                        </span>
                      ) : (
                        <span>
                          Khi duyệt: Nhập lại +{req.qty_boxes} thùng vào kho, trừ nợ/hoàn 80% ({formatVND(refund80)}) và ghi nhận 20% lợi nhuận ({formatVND(profit20)}).
                        </span>
                      )}
                    </div>

                    {onReviewAdjustmentRequest && (
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleReviewRequest(req.id, true)}
                          className="flex-1 min-h-[44px] px-4 rounded-lg bg-[#059669] hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                          <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
                          <span>{isBusy ? 'Đang xử lý...' : 'Duyệt phiếu'}</span>
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleReviewRequest(req.id, false)}
                          className="min-h-[44px] px-4 rounded-lg border border-red-300 bg-white hover:bg-red-50 text-red-700 text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                          <X className="w-4 h-4 shrink-0" aria-hidden="true" />
                          <span>Từ chối</span>
                        </button>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}

          {reviewedAdjustments.length > 0 && (
            <div className="pt-2 border-t border-slate-200 space-y-1.5">
              <div className="text-xs font-semibold text-slate-600">
                Phiếu đã xử lý gần đây
              </div>
              {reviewedAdjustments.map((req) => (
                <div
                  key={req.id}
                  className="text-xs flex items-center justify-between gap-2 text-slate-600 py-1"
                >
                  <span className="truncate font-mono tabular-nums">
                    {req.order_code || ordersById.get(req.order_id)?.order_code || 'Đơn'} |{' '}
                    {req.request_type === 'breakage_replace' ? 'Bù bể vỡ' : 'Hoàn 80%'}{' '}
                    ({req.qty_boxes} thùng)
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded border font-medium shrink-0 ${
                      req.status === 'approved'
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                        : 'bg-red-50 border-red-200 text-red-700'
                    }`}
                  >
                    {req.status === 'approved' ? 'Đã duyệt' : 'Từ chối'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Khối 2: Form Ghi nhận Chi phí vận hành ngoài đơn */}
        <section
          aria-labelledby="record-expense-heading"
          className="lg:col-span-5 bg-white rounded-xl border border-slate-200 p-5 space-y-4"
        >
          <div className="flex items-center gap-2">
            <PlusCircle
              className="w-5 h-5 text-slate-700 shrink-0"
              aria-hidden="true"
            />
            <div>
              <h3 id="record-expense-heading" className="font-bold text-sm text-slate-900">
                Ghi nhận Chi phí vận hành
              </h3>
              <p className="text-xs text-slate-500">
                Nhập dầu xe, công bốc xếp, điện nước kho, hoa hồng ngoài đơn
              </p>
            </div>
          </div>

          {expenseError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-red-300 bg-red-50 p-3 text-xs text-red-800"
            >
              <AlertCircle
                className="w-4 h-4 shrink-0 mt-0.5 text-red-600"
                aria-hidden="true"
              />
              <span>{expenseError}</span>
            </div>
          )}

          {expenseSuccess && (
            <div
              role="status"
              className="flex items-start gap-2 rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-xs text-emerald-800"
            >
              <CheckCircle2
                className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600"
                aria-hidden="true"
              />
              <span>{expenseSuccess}</span>
            </div>
          )}

          <form onSubmit={handleSubmitExpense} className="space-y-3">
            <div>
              <label
                htmlFor="expense-type-select"
                className="block text-xs font-medium text-slate-700"
              >
                Loại chi phí
              </label>
              <select
                id="expense-type-select"
                value={expenseType}
                disabled={savingExpense}
                onChange={(e) =>
                  setExpenseType(
                    e.target.value as Exclude<BranchExpenseType, 'breakage'>
                  )
                }
                className="w-full min-h-[44px] mt-1 rounded-lg border border-slate-300 px-3 text-sm bg-white cursor-pointer"
              >
                {OPERATING_EXPENSE_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {EXPENSE_TYPE_LABELS[t]}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="expense-amount-input"
                  className="block text-xs font-medium text-slate-700"
                >
                  Số tiền (VNĐ)
                </label>
                <input
                  id="expense-amount-input"
                  type="number"
                  min={1000}
                  step={1000}
                  required
                  disabled={savingExpense}
                  value={expenseAmountInput}
                  onChange={(e) => {
                    setExpenseAmountInput(e.target.value);
                    if (expenseSuccess) setExpenseSuccess(null);
                  }}
                  placeholder="500000"
                  className="w-full min-h-[44px] mt-1 rounded-lg border border-slate-300 px-3 text-sm font-mono tabular-nums"
                />
              </div>

              <div>
                <label
                  htmlFor="expense-date-input"
                  className="block text-xs font-medium text-slate-700"
                >
                  Ngày chi
                </label>
                <input
                  id="expense-date-input"
                  type="date"
                  required
                  disabled={savingExpense}
                  value={expenseDate}
                  onChange={(e) => setExpenseDate(e.target.value)}
                  className="w-full min-h-[44px] mt-1 rounded-lg border border-slate-300 px-3 text-sm font-mono tabular-nums"
                />
              </div>
            </div>

            <div>
              <span className="block text-xs font-medium text-slate-700">
                Nguồn tiền chi
              </span>
              <div className="grid grid-cols-3 gap-2 mt-1">
                {PAYMENT_METHOD_OPTIONS.map((opt) => {
                  const Icon = opt.icon;
                  const active = expenseMethod === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      aria-pressed={active}
                      disabled={savingExpense}
                      onClick={() => setExpenseMethod(opt.value)}
                      className={`min-h-[44px] px-2 rounded-lg border text-xs font-medium inline-flex items-center justify-center gap-1 cursor-pointer ${
                        active
                          ? 'bg-slate-900 border-slate-900 text-white'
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

            <div>
              <label
                htmlFor="expense-description-input"
                className="block text-xs font-medium text-slate-700"
              >
                Nội dung chi phí *
              </label>
              <input
                id="expense-description-input"
                type="text"
                required
                disabled={savingExpense}
                value={expenseDescription}
                onChange={(e) => {
                  setExpenseDescription(e.target.value);
                  if (expenseSuccess) setExpenseSuccess(null);
                }}
                placeholder="VD: Đổ dầu xe tải 51C-123.45 giao hàng Thủ Đức"
                className="w-full min-h-[44px] mt-1 rounded-lg border border-slate-300 px-3 text-sm"
              />
            </div>

            <button
              type="submit"
              disabled={savingExpense || !onRecordExpense}
              className="w-full min-h-[44px] rounded-lg bg-slate-900 hover:bg-slate-800 disabled:bg-slate-300 disabled:text-slate-600 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:cursor-not-allowed"
            >
              <PlusCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{savingExpense ? 'Đang lưu chi phí...' : 'Ghi nhận chi phí'}</span>
            </button>
          </form>
        </section>
      </div>

      {/* Tóm tắt Công nợ toàn chi nhánh & từng NVKD */}
      <section
        aria-labelledby="manager-debt-summary-heading"
        className="bg-white rounded-xl border border-slate-200 overflow-hidden"
      >
        <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3
              id="manager-debt-summary-heading"
              className="font-bold text-sm text-slate-900 flex items-center gap-2"
            >
              <Wallet className="w-4 h-4 text-slate-700 shrink-0" aria-hidden="true" />
              <span>Tóm tắt Công nợ Toàn chi nhánh & Từng NVKD</span>
            </h3>
            <p className="text-xs text-slate-500 mt-0.5 font-mono tabular-nums">
              Tổng nợ đơn: {formatVND(debtSummary.totalOrderDebt)} ({debtSummary.unpaidCount} đơn) | Quá hạn &gt; 30 ngày: {formatVND(debtSummary.overdueOver30)}
              {debtSummary.totalCustomerDebt > 0
                ? ` | Tổng sổ KH: ${formatVND(debtSummary.totalCustomerDebt)}`
                : ''}
            </p>
          </div>
          {onOpenDebtTab && (
            <button
              type="button"
              onClick={onOpenDebtTab}
              className="min-h-[44px] px-4 rounded-lg bg-[#059669] hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <span>Mở Danh mục Công nợ & Thu nợ</span>
              <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
            </button>
          )}
        </div>

        {/* Mobile Cards */}
        <div className="md:hidden divide-y divide-slate-200">
          {debtSummary.perSalesRows.map((row) => (
            <div key={row.salesId} className="p-4 flex items-center justify-between gap-3 text-xs">
              <div>
                <div className="font-semibold text-sm text-slate-900">{row.salesName}</div>
                <div className="text-slate-500 font-mono tabular-nums">
                  {row.unpaidCount} đơn chưa thu đủ
                </div>
              </div>
              <div className="text-right font-mono tabular-nums">
                <div className="font-bold text-slate-900">{formatVND(row.totalDebt)}</div>
                <div className="text-red-700">&gt;30 ngày: {formatVND(row.overdueOver30)}</div>
              </div>
            </div>
          ))}
        </div>

        {/* Desktop Table */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-sm text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                <th className="px-4 py-2.5">Nhân viên kinh doanh</th>
                <th className="px-4 py-2.5 text-right">Số đơn còn nợ</th>
                <th className="px-4 py-2.5 text-right">Tổng dư nợ</th>
                <th className="px-4 py-2.5 text-right">Quá hạn &gt; 30 ngày</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {debtSummary.perSalesRows.map((row) => (
                <tr key={row.salesId}>
                  <td className="px-4 py-2.5 font-medium text-slate-900">{row.salesName}</td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700">
                    {row.unpaidCount}
                  </td>
                  <td className="px-4 py-2.5 text-right font-bold font-mono tabular-nums text-slate-900">
                    {formatVND(row.totalDebt)}
                  </td>
                  <td className="px-4 py-2.5 text-right font-semibold font-mono tabular-nums text-red-700">
                    {formatVND(row.overdueOver30)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Bảng Doanh số theo từng NVKD & Sổ Dòng tiền */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-6 bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex items-center gap-2">
            <Users className="w-4 h-4 text-slate-700" aria-hidden="true" />
            <h3 className="font-bold text-sm text-slate-900">
              Doanh số theo từng nhân viên
            </h3>
          </div>

          {/* Mobile Cards */}
          <div className="md:hidden divide-y divide-slate-200">
            {metrics.salesBreakdown.map(({ staff, booked, realized, pct }) => (
              <div key={staff.id} className="p-4 space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-sm text-slate-900">
                    {staff.full_name}
                  </span>
                  <span className="px-2 py-0.5 rounded border border-emerald-200 bg-emerald-50 text-emerald-800 font-bold font-mono tabular-nums">
                    {pct}% KPI
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2 font-mono tabular-nums">
                  <div>
                    <span className="text-slate-500">Tổng đặt: </span>
                    <span className="font-medium text-slate-900">{formatVND(booked)}</span>
                  </div>
                  <div>
                    <span className="text-slate-500">Đã đạt: </span>
                    <span className="font-semibold text-emerald-700">
                      {formatVND(realized)}
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Desktop Table */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-sm text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="px-4 py-2.5">Nhân viên</th>
                  <th className="px-4 py-2.5 text-right">Doanh số tổng</th>
                  <th className="px-4 py-2.5 text-right">Đã đạt</th>
                  <th className="px-4 py-2.5 text-right">KPI</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {metrics.salesBreakdown.map(({ staff, booked, realized, pct }) => (
                  <tr key={staff.id}>
                    <td className="px-4 py-3 font-medium text-slate-900">
                      {staff.full_name}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums">
                      {formatVND(booked)}
                    </td>
                    <td className="px-4 py-3 text-right font-semibold font-mono tabular-nums text-emerald-700">
                      {formatVND(realized)}
                    </td>
                    <td className="px-4 py-3 text-right font-bold font-mono tabular-nums">
                      {pct}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="lg:col-span-6 bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex items-center gap-2">
            <Wallet className="w-5 h-5 text-blue-600 shrink-0" aria-hidden="true" />
            <h3 className="font-bold text-sm text-slate-900">
              Sổ Dòng tiền Chi nhánh (Thu / Chi thực tế)
            </h3>
          </div>
          <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto">
            {metrics.filteredCashflow.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                Chưa có giao dịch dòng tiền trong kỳ báo cáo.
              </div>
            ) : (
              metrics.filteredCashflow.map((cf) => (
                <div
                  key={cf.id}
                  className="px-4 py-3 flex items-center justify-between gap-3 text-sm"
                >
                  <div className="min-w-0">
                    <div className="font-medium text-slate-800 truncate">{cf.note}</div>
                    <div className="text-xs text-slate-500 font-mono tabular-nums">
                      {cf.tx_date} ({getPaymentMethodLabel(cf.payment_method)})
                    </div>
                  </div>
                  <span
                    className={`font-bold font-mono tabular-nums shrink-0 ${
                      cf.direction === 'in' ? 'text-emerald-700' : 'text-red-600'
                    }`}
                  >
                    {cf.direction === 'in' ? '+' : '-'}
                    {formatVND(cf.amount)}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Chi phí vận hành + Hoàn hàng 80% + Đấu nối Hệ thống Tổng & Audit Log */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
          <h3 className="font-bold text-sm text-slate-900 flex items-center gap-2">
            <AlertTriangle
              className="w-5 h-5 text-red-600 shrink-0"
              aria-hidden="true"
            />
            <span>Chi phí vận hành & Hoàn hàng 80%</span>
          </h3>
          <div className="space-y-2 text-xs max-h-64 overflow-y-auto">
            {metrics.filteredExpenses.length === 0 &&
            metrics.filteredReturns.length === 0 ? (
              <div className="p-4 text-center text-slate-500">
                Chưa có khoản chi phí hoặc hoàn hàng nào trong kỳ.
              </div>
            ) : (
              <>
                {metrics.filteredExpenses.map((e) => (
                  <div
                    key={e.id}
                    className="p-2.5 rounded-lg bg-red-50/60 border border-red-100 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <span className="inline-block mr-1.5 px-1.5 py-0.5 rounded bg-white border border-red-200 text-red-800 font-medium">
                        {EXPENSE_TYPE_LABELS[e.expense_type]}
                      </span>
                      <span className="text-slate-700">{e.description}</span>
                    </div>
                    <span className="font-bold font-mono tabular-nums text-red-700 shrink-0">
                      -{formatVND(e.amount)}
                    </span>
                  </div>
                ))}
                {metrics.filteredReturns.map((r) => (
                  <div
                    key={r.id}
                    className="p-2.5 rounded-lg bg-emerald-50/70 border border-emerald-200 flex items-center justify-between gap-3"
                  >
                    <span className="text-slate-700">
                      Hoàn {r.qty_boxes} thùng ({r.order_code}) | Lợi nhuận 20% giữ lại
                    </span>
                    <span className="font-bold font-mono tabular-nums text-emerald-700 shrink-0">
                      +{formatVND(r.profit_fee_20)}
                    </span>
                  </div>
                ))}
              </>
            )}
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
          <h3 className="font-bold text-sm text-slate-900 flex items-center gap-2">
            <Network className="w-5 h-5 text-indigo-600 shrink-0" aria-hidden="true" />
            <span>Đấu nối Hệ thống Tổng & Audit Log</span>
          </h3>
          <div className="p-3 rounded-lg bg-indigo-50 border border-indigo-200 text-xs text-indigo-900 space-y-1">
            <div>
              Định danh chi nhánh: <strong>Kho Thủ Đức (UUID Ready)</strong>
            </div>
            <div>
              Đồng bộ Master Data & ERP Tổng: <strong>Supabase REST / RPC Realtime</strong>
            </div>
          </div>
          <div className="space-y-1.5 max-h-40 overflow-y-auto">
            {auditLogs.map((log) => (
              <div
                key={log.id}
                className="text-xs text-slate-600 border-b border-slate-100 pb-1.5"
              >
                <strong>{log.actor_name}</strong> [{log.action}]: {log.reason}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Ma trận phân quyền RBAC trực quan */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex items-center gap-2">
          <Shield className="w-5 h-5 text-slate-700 shrink-0" aria-hidden="true" />
          <h3 className="font-bold text-sm text-slate-900">
            Ma trận Phân quyền Chi nhánh (Đang thực thi qua Supabase RLS)
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-center border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                <th className="px-4 py-2.5 text-left">Vai trò</th>
                <th className="px-3 py-2.5">AI Zalo & Lên đơn</th>
                <th className="px-3 py-2.5">Duyệt Hoàn/Vỡ</th>
                <th className="px-3 py-2.5">Xuất/Nhập kho</th>
                <th className="px-3 py-2.5">Giao hàng POD</th>
                <th className="px-3 py-2.5">Xem Giá vốn & Báo cáo Tổng</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(['branch_manager', 'sales', 'warehouse', 'driver'] as const).map(
                (role) => {
                  const p = ROLE_PERMISSIONS[role];
                  const renderPerm = (allowed: boolean, label: string) =>
                    allowed ? (
                      <span
                        className="inline-flex items-center justify-center w-6 h-6 rounded-md bg-emerald-50 text-emerald-700"
                        aria-label={`${label}: Có quyền`}
                      >
                        <Check className="w-3.5 h-3.5" aria-hidden="true" />
                      </span>
                    ) : (
                      <span
                        className="inline-flex items-center justify-center w-6 h-6 rounded-md bg-slate-100 text-slate-400"
                        aria-label={`${label}: Không có quyền`}
                      >
                        <X className="w-3.5 h-3.5" aria-hidden="true" />
                      </span>
                    );
                  return (
                    <tr key={role}>
                      <td className="px-4 py-2.5 text-left font-semibold text-slate-900">
                        {ROLE_LABELS[role]}
                      </td>
                      <td>{renderPerm(p.canUseZaloAI, 'AI Zalo')}</td>
                      <td>
                        {renderPerm(p.canApproveReturnsAndBreakage, 'Duyệt Hoàn/Vỡ')}
                      </td>
                      <td>
                        {renderPerm(p.canWarehouseExportImport, 'Xuất/Nhập kho')}
                      </td>
                      <td>{renderPerm(p.canDeliverAndUploadPOD, 'Giao hàng POD')}</td>
                      <td>
                        {renderPerm(p.canViewExecutiveReport, 'Báo cáo Tổng')}
                      </td>
                    </tr>
                  );
                }
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
