'use client';

import { useMemo, useState } from 'react';
import {
  AdjustmentRequest,
  ARCHITECTURAL_GROUPS,
  AuditLog,
  Branch,
  BranchExpense,
  BranchExpenseType,
  CashflowTransaction,
  Customer,
  EXPENSE_TYPE_LABELS,
  MonthlySalesTarget,
  Order,
  PaymentMethod,
  PRODUCT_CATEGORY_LABELS,
  ROLE_LABELS,
  ROLE_PERMISSIONS,
  ReturnRecord,
  TileLot,
  TileProduct,
  UserProfile,
} from '@/types/domain';
import { formatVND } from '@/lib/demo-data';
import {
  exportBranchReportWorkbook,
  resolvePeriodTargetForBranch,
  resolvePeriodTargetForStaff,
} from '@/lib/report-exporter';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Banknote,
  BarChart3,
  Check,
  CheckCircle2,
  ClipboardCheck,
  FileSpreadsheet,
  Landmark,
  Network,
  PlusCircle,
  Shield,
  Target,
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
  branch?: Branch | null;
  staffList: UserProfile[];
  products: TileProduct[];
  lots?: TileLot[];
  orders: Order[];
  expenses: BranchExpense[];
  returns: ReturnRecord[];
  cashflow: CashflowTransaction[];
  auditLogs: AuditLog[];
  customers?: Customer[];
  adjustmentRequests?: AdjustmentRequest[];
  monthlySalesTargets?: MonthlySalesTarget[];
  onReviewAdjustmentRequest?: (
    requestId: string,
    approved: boolean
  ) => Promise<void> | void;
  onRecordExpense?: (
    input: RecordOperatingExpensePayload
  ) => Promise<void> | void;
  onSaveMonthlyTargets?: (input: {
    targetMonth: string;
    branchTarget: number;
    salesTargets: Array<{ sales_id: string; target_amount: number }>;
  }) => Promise<void> | void;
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
    case 'bank_transfer':
    default:
      return 'Chuyển khoản';
  }
}

export default function ManagerReportWorkspace({
  branch = null,
  staffList,
  products,
  lots = [],
  orders,
  expenses,
  returns,
  cashflow,
  auditLogs,
  customers = [],
  adjustmentRequests = [],
  monthlySalesTargets = [],
  onReviewAdjustmentRequest,
  onRecordExpense,
  onSaveMonthlyTargets,
  onOpenDebtTab,
}: ManagerReportWorkspaceProps) {
  const [nowMs] = useState(() => Date.now());
  const [initialTodayIso] = useState(() => getLocalTodayIso());
  const [selectedYear, setSelectedYear] = useState<string>(() =>
    String(new Date().getFullYear())
  );
  const [selectedMonth, setSelectedMonth] = useState<string>(() =>
    String(new Date().getMonth() + 1)
  );
  const [selectedSalesId, setSelectedSalesId] = useState<string>('all');
  const [exportNotice, setExportNotice] = useState<string | null>(null);

  // Modal cài đặt chỉ tiêu tháng cho chi nhánh và từng NVKD
  const [targetModalOpen, setTargetModalOpen] = useState(false);
  const [targetModalMonth, setTargetModalMonth] = useState<string>(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  });
  const [branchTargetInput, setBranchTargetInput] = useState<string>('0');
  const [salesTargetInputs, setSalesTargetInputs] = useState<Record<string, string>>({});
  const [savingTargets, setSavingTargets] = useState(false);
  const [targetError, setTargetError] = useState<string | null>(null);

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

    const periodMode: 'month' | 'year' = selectedMonth === 'all' ? 'year' : 'month';
    const monthNum =
      selectedMonth === 'all' ? 1 : Math.max(1, Math.min(12, Number(selectedMonth) || 1));

    // Chỉ tiêu (Target theo tháng hoặc cộng dồn 12 tháng của năm)
    const selectedStaffObj = salesStaff.find((s) => s.id === selectedSalesId);
    const targetSales =
      selectedSalesId === 'all'
        ? resolvePeriodTargetForBranch(
            branch?.monthly_target || 0,
            salesStaff,
            periodMode,
            selectedYear,
            monthNum,
            monthlySalesTargets
          )
        : resolvePeriodTargetForStaff(
            selectedStaffObj,
            periodMode,
            selectedYear,
            monthNum,
            monthlySalesTargets
          );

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

    const salesBreakdown = salesStaff
      .map((st) => {
        const stOrders = orders.filter(
          (o) => o.sales_id === st.id && matchPeriod(o.created_at) && o.status !== 'cancelled'
        );
        const stReturns = returns.filter(
          (r) =>
            matchPeriod(r.created_at) &&
            ordersById.get(r.order_id)?.sales_id === st.id
        );
        const stReturnedVal = stReturns.reduce((s, r) => s + r.original_value, 0);
        const booked = stOrders.reduce((s, o) => s + o.total_amount, 0);
        const delivered = stOrders
          .filter((o) => o.status === 'delivered')
          .reduce((s, o) => s + o.total_amount, 0);
        const realized = Math.max(0, delivered - stReturnedVal);
        const target = resolvePeriodTargetForStaff(
          st,
          periodMode,
          selectedYear,
          monthNum,
          monthlySalesTargets
        );
        const pct = target > 0 ? Math.round((realized / target) * 100) : 0;
        return {
          staff: st,
          booked,
          realized,
          target,
          pct,
        };
      })
      .sort((a, b) => b.realized - a.realized);

    // Dữ liệu biểu đồ Chi nhánh (12 tháng nếu xem Theo Năm, hoặc 4 tuần nếu xem Theo Tháng)
    const branchChartSeries: Array<{
      key: string;
      label: string;
      booked: number;
      realized: number;
      target: number;
      clickableMonth?: string;
    }> = [];

    if (periodMode === 'year') {
      for (let m = 1; m <= 12; m += 1) {
        const mStr = String(m);
        const mOrders = orders.filter((o) => {
          if (o.status === 'cancelled') return false;
          if (selectedSalesId !== 'all' && o.sales_id !== selectedSalesId) return false;
          const ym = extractYearMonth(o.created_at);
          return ym?.year === selectedYear && ym.month === mStr;
        });
        const mReturns = returns.filter((r) => {
          const ym = extractYearMonth(r.created_at);
          if (ym?.year !== selectedYear || ym.month !== mStr) return false;
          if (selectedSalesId !== 'all') {
            return ordersById.get(r.order_id)?.sales_id === selectedSalesId;
          }
          return true;
        });
        const retVal = mReturns.reduce((s, r) => s + r.original_value, 0);
        const mBooked = mOrders.reduce((s, o) => s + o.total_amount, 0);
        const mDelivered = mOrders
          .filter((o) => o.status === 'delivered')
          .reduce((s, o) => s + o.total_amount, 0);
        const mTarget =
          selectedSalesId === 'all'
            ? resolvePeriodTargetForBranch(
                branch?.monthly_target || 0,
                salesStaff,
                'month',
                selectedYear,
                m,
                monthlySalesTargets
              )
            : resolvePeriodTargetForStaff(
                selectedStaffObj,
                'month',
                selectedYear,
                m,
                monthlySalesTargets
              );
        branchChartSeries.push({
          key: mStr,
          label: `T${m}`,
          booked: mBooked,
          realized: Math.max(0, mDelivered - retVal),
          target: mTarget,
          clickableMonth: mStr,
        });
      }
    } else {
      const weekBuckets = [
        { key: 'w1', label: 'Tuần 1 (1–7)', min: 1, max: 7 },
        { key: 'w2', label: 'Tuần 2 (8–14)', min: 8, max: 14 },
        { key: 'w3', label: 'Tuần 3 (15–21)', min: 15, max: 21 },
        { key: 'w4', label: 'Tuần 4 (22+)', min: 22, max: 31 },
      ];
      for (const wb of weekBuckets) {
        const wOrders = filteredOrders.filter((o) => {
          if (o.status === 'cancelled') return false;
          const d = new Date(o.created_at);
          const day = Number.isNaN(d.getTime()) ? 1 : d.getDate();
          return day >= wb.min && day <= wb.max;
        });
        const wBooked = wOrders.reduce((s, o) => s + o.total_amount, 0);
        const wDelivered = wOrders
          .filter((o) => o.status === 'delivered')
          .reduce((s, o) => s + o.total_amount, 0);
        branchChartSeries.push({
          key: wb.key,
          label: wb.label,
          booked: wBooked,
          realized: wDelivered,
          target: Math.round(targetSales / 4),
        });
      }
    }

    // Doanh số theo Nhóm hàng (I..V & Thiết bị vệ sinh) từ đơn đã giao trong kỳ
    const groupRev = new Map<string, number>();
    for (const g of ARCHITECTURAL_GROUPS) groupRev.set(`tile_${g}`, 0);
    groupRev.set('sanitary_ware', 0);

    for (const ord of filteredOrders) {
      if (ord.status !== 'delivered') continue;
      for (const item of ord.items) {
        const prod = productsById.get(item.product_id);
        const key =
          prod?.product_category === 'sanitary_ware'
            ? 'sanitary_ware'
            : `tile_${prod?.product_group || 'I'}`;
        groupRev.set(key, (groupRev.get(key) || 0) + item.line_total);
      }
    }

    const categoryBreakdown = [
      ...ARCHITECTURAL_GROUPS.map((g) => ({
        key: `tile_${g}`,
        label: `Gạch Nhóm ${g}`,
        amount: groupRev.get(`tile_${g}`) || 0,
      })),
      {
        key: 'sanitary_ware',
        label: PRODUCT_CATEGORY_LABELS.sanitary_ware,
        amount: groupRev.get('sanitary_ware') || 0,
      },
    ];

    return {
      periodMode,
      monthNum,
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
      branchChartSeries,
      categoryBreakdown,
    };
  }, [
    branch,
    monthlySalesTargets,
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

  const populateModalForMonth = (monthKey: string) => {
    setTargetModalMonth(monthKey);
    const branchRec = monthlySalesTargets.find(
      (t) => t.target_month === monthKey && !t.sales_id
    );
    const fallbackBranch =
      branch?.monthly_target ||
      salesStaff.reduce((sum, st) => sum + (st.monthly_sales_target || 0), 0);
    setBranchTargetInput(String(branchRec ? branchRec.target_amount : fallbackBranch));

    const nextMap: Record<string, string> = {};
    for (const st of salesStaff) {
      const repRec = monthlySalesTargets.find(
        (t) => t.target_month === monthKey && t.sales_id === st.id
      );
      nextMap[st.id] = String(repRec ? repRec.target_amount : st.monthly_sales_target || 0);
    }
    setSalesTargetInputs(nextMap);
    setTargetError(null);
  };

  const openTargetModal = () => {
    const activeMonthKey = `${selectedYear}-${String(
      selectedMonth === 'all' ? new Date().getMonth() + 1 : Number(selectedMonth)
    ).padStart(2, '0')}`;
    populateModalForMonth(activeMonthKey);
    setTargetModalOpen(true);
  };

  const handleSaveTargetsSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSaveMonthlyTargets) return;
    setTargetError(null);

    const parsedBranchTarget = Math.max(0, Math.round(Number(branchTargetInput) || 0));
    const salesTargets = salesStaff.map((st) => ({
      sales_id: st.id,
      target_amount: Math.max(0, Math.round(Number(salesTargetInputs[st.id]) || 0)),
    }));

    setSavingTargets(true);
    try {
      await onSaveMonthlyTargets({
        targetMonth: targetModalMonth,
        branchTarget: parsedBranchTarget,
        salesTargets,
      });
      setTargetModalOpen(false);
    } catch (err) {
      setTargetError(
        err instanceof Error ? err.message : 'Không thể lưu chỉ tiêu doanh số tháng.'
      );
    } finally {
      setSavingTargets(false);
    }
  };

  const handleExportExcel = () => {
    const filename = exportBranchReportWorkbook({
      branchName: branch?.name || 'Chi nhánh Kho Gạch',
      branchCode: branch?.code,
      periodMode: metrics.periodMode,
      selectedYear,
      selectedMonth:
        metrics.periodMode === 'month'
          ? selectedMonth
          : String(new Date().getMonth() + 1),
      staffList,
      products,
      lots,
      orders,
      returns,
      expenses,
      cashflow,
      monthlySalesTargets,
      defaultBranchTarget: branch?.monthly_target || 0,
    });
    setExportNotice(`Đã xuất báo cáo 3 sheet: ${filename}`);
  };

  const maxBranchChartValue = Math.max(
    1,
    ...metrics.branchChartSeries.map((b) => Math.max(b.booked, b.realized, b.target))
  );
  const maxSalesRepChartValue = Math.max(
    1,
    ...metrics.salesBreakdown.map((s) => Math.max(s.booked, s.realized, s.target))
  );
  const maxCategoryValue = Math.max(
    1,
    ...metrics.categoryBreakdown.map((c) => c.amount)
  );

  return (
    <div className="space-y-6">
      {/* Bộ lọc & Xuất báo cáo dành riêng cho Trưởng chi nhánh */}
      <div className="bg-white rounded-xl border-2 border-[#31C3E3]/50 p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#31C3E3] text-slate-950 flex items-center justify-center shrink-0">
              <BarChart3 className="w-5 h-5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900">
                Báo cáo Doanh số, Dòng tiền & Lợi nhuận
              </h2>
              <p className="text-xs text-slate-600 mt-0.5">
                Phân tích theo tháng/năm, từng NVKD, nhóm hàng I–V / TBVS và xuất báo cáo Excel 3 sheet
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onSaveMonthlyTargets && (
              <button
                type="button"
                onClick={openTargetModal}
                className="min-h-[44px] px-3.5 rounded-xl border border-[#31C3E3] bg-[#ECFBFE] hover:bg-[#D4F4FC] text-[#0C4A6E] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Target className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Cài đặt Chỉ tiêu Tháng</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleExportExcel}
              className="min-h-[44px] px-4 rounded-xl bg-[#31C3E3] hover:bg-[#22B3D3] text-slate-950 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <FileSpreadsheet className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Xuất Excel Báo cáo (3 sheet)</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100">
          <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-xl">
            <button
              type="button"
              aria-pressed={metrics.periodMode === 'month'}
              onClick={() => {
                if (selectedMonth === 'all') {
                  setSelectedMonth(String(new Date().getMonth() + 1));
                }
              }}
              className={`min-h-[38px] px-3.5 rounded-lg text-xs font-semibold cursor-pointer ${
                metrics.periodMode === 'month'
                  ? 'bg-[#31C3E3] text-slate-950 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Theo Tháng
            </button>
            <button
              type="button"
              aria-pressed={metrics.periodMode === 'year'}
              onClick={() => setSelectedMonth('all')}
              className={`min-h-[38px] px-3.5 rounded-lg text-xs font-semibold cursor-pointer ${
                metrics.periodMode === 'year'
                  ? 'bg-[#31C3E3] text-slate-950 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Theo Năm
            </button>
          </div>

          <div className="flex flex-wrap gap-2">
            <select
              value={selectedYear}
              onChange={(e) => setSelectedYear(e.target.value)}
              aria-label="Chọn năm báo cáo"
              className="min-h-[44px] rounded-xl bg-white border border-slate-300 px-3 text-sm text-slate-900 cursor-pointer"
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
              className="min-h-[44px] rounded-xl bg-white border border-slate-300 px-3 text-sm text-slate-900 cursor-pointer"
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
              className="min-h-[44px] rounded-xl bg-white border border-slate-300 px-3 text-sm text-slate-900 cursor-pointer"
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

        {exportNotice && (
          <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
            <div className="flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" aria-hidden="true" />
              <span>{exportNotice}</span>
            </div>
            <button
              type="button"
              onClick={() => setExportNotice(null)}
              className="text-emerald-700 hover:text-emerald-900 font-semibold cursor-pointer"
            >
              Đóng
            </button>
          </div>
        )}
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

      {/* Biểu đồ Doanh số Chi nhánh & NVKD (lựa chọn Tháng / Năm) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Biểu đồ Doanh số Chi nhánh */}
        <section
          aria-labelledby="branch-sales-chart-heading"
          className="lg:col-span-7 bg-white rounded-xl border border-slate-200 p-5 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3
                id="branch-sales-chart-heading"
                className="font-bold text-sm text-slate-900 flex items-center gap-2"
              >
                <BarChart3 className="w-4 h-4 text-[#0E7490] shrink-0" aria-hidden="true" />
                <span>
                  Biểu đồ Doanh số Chi nhánh (
                  {metrics.periodMode === 'year'
                    ? `Năm ${selectedYear}`
                    : `Tháng ${selectedMonth}/${selectedYear}`}
                  )
                </span>
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                {metrics.periodMode === 'year'
                  ? 'Bấm vào cột tháng bất kỳ để xem chi tiết tháng đó'
                  : 'Phân bổ theo từng tuần trong tháng và cơ cấu nhóm hàng'}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-[11px] font-medium text-slate-600">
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

          {/* Biểu đồ cột trực quan */}
          <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-4">
            <div
              className={`grid gap-2 items-end h-52 ${
                metrics.periodMode === 'year' ? 'grid-cols-12' : 'grid-cols-4'
              }`}
            >
              {metrics.branchChartSeries.map((point) => {
                const bookedH = Math.max(
                  point.booked > 0 ? 6 : 2,
                  Math.round((point.booked / maxBranchChartValue) * 100)
                );
                const realizedH = Math.max(
                  point.realized > 0 ? 6 : 0,
                  Math.round((point.realized / maxBranchChartValue) * 100)
                );
                const targetPctPoint =
                  point.target > 0
                    ? Math.round((point.realized / point.target) * 100)
                    : 0;
                const labelText = `${point.label}: Đã đạt ${formatVND(
                  point.realized
                )} / Tổng đặt ${formatVND(point.booked)} (Chỉ tiêu: ${formatVND(
                  point.target
                )} — ${targetPctPoint}%)`;

                const barContent = (
                  <div className="flex flex-col items-center justify-end h-full w-full group">
                    <div className="w-full flex items-end justify-center gap-1 h-40">
                      <div
                        className="w-2.5 sm:w-3.5 rounded-t bg-slate-300 transition-all duration-200"
                        style={{ height: `${bookedH}%` }}
                      />
                      <div
                        className="w-2.5 sm:w-3.5 rounded-t bg-[#31C3E3] group-hover:bg-[#1BAFD0] transition-all duration-200"
                        style={{ height: `${realizedH}%` }}
                      />
                    </div>
                    <div className="mt-2 text-[11px] font-semibold text-slate-700 truncate max-w-full">
                      {point.label}
                    </div>
                    <div className="text-[10px] font-mono tabular-nums text-slate-500">
                      {point.realized >= 1_000_000
                        ? `${(point.realized / 1_000_000).toFixed(0)}tr`
                        : point.realized > 0
                          ? `${Math.round(point.realized / 1_000)}k`
                          : '0'}
                    </div>
                  </div>
                );

                return point.clickableMonth ? (
                  <button
                    key={point.key}
                    type="button"
                    title={labelText}
                    onClick={() => setSelectedMonth(point.clickableMonth!)}
                    className="h-full flex flex-col justify-end rounded-lg hover:bg-white/80 p-0.5 cursor-pointer"
                  >
                    {barContent}
                  </button>
                ) : (
                  <div key={point.key} title={labelText} className="h-full flex flex-col justify-end p-0.5">
                    {barContent}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Cơ cấu Doanh số theo Nhóm hàng Gạch I..V & TBVS */}
          <div className="space-y-2 pt-1">
            <div className="text-xs font-semibold text-slate-700">
              Cơ cấu doanh số đã giao theo Nhóm hàng (I–V & TBVS)
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2">
              {metrics.categoryBreakdown.map((cat) => {
                const wPct =
                  cat.amount > 0
                    ? Math.max(4, Math.round((cat.amount / maxCategoryValue) * 100))
                    : 0;
                return (
                  <div key={cat.key} className="space-y-1 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-slate-700">{cat.label}</span>
                      <span className="font-mono tabular-nums font-semibold text-slate-900">
                        {formatVND(cat.amount)}
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#31C3E3] transition-all duration-200"
                        style={{ width: `${wPct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* Biểu đồ Doanh số theo NVKD */}
        <section
          aria-labelledby="nvkd-sales-chart-heading"
          className="lg:col-span-5 bg-white rounded-xl border border-slate-200 p-5 space-y-4"
        >
          <div>
            <h3
              id="nvkd-sales-chart-heading"
              className="font-bold text-sm text-slate-900 flex items-center gap-2"
            >
              <Users className="w-4 h-4 text-[#0E7490] shrink-0" aria-hidden="true" />
              <span>Biểu đồ Doanh số NVKD so với Chỉ tiêu</span>
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              {metrics.periodMode === 'year'
                ? `Cộng dồn chỉ tiêu 12 tháng năm ${selectedYear}`
                : `Chỉ tiêu Tháng ${selectedMonth}/${selectedYear}`}
            </p>
          </div>

          {metrics.salesBreakdown.length === 0 ? (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-500">
              Chưa có nhân viên kinh doanh nào trong chi nhánh.
            </div>
          ) : (
            <div className="space-y-3.5 max-h-80 overflow-y-auto pr-1">
              {metrics.salesBreakdown.map(({ staff, booked, realized, target, pct }) => {
                const realizedW = Math.min(
                  100,
                  Math.round((realized / maxSalesRepChartValue) * 100)
                );
                const bookedW = Math.min(
                  100,
                  Math.round((booked / maxSalesRepChartValue) * 100)
                );
                const targetW = Math.min(
                  100,
                  Math.round((target / maxSalesRepChartValue) * 100)
                );
                const isFocused = selectedSalesId === staff.id;

                return (
                  <button
                    key={staff.id}
                    type="button"
                    onClick={() =>
                      setSelectedSalesId(isFocused ? 'all' : staff.id)
                    }
                    className={`w-full text-left rounded-xl border p-3 space-y-2 transition-colors cursor-pointer ${
                      isFocused
                        ? 'border-[#31C3E3] bg-[#ECFBFE]/70'
                        : 'border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-slate-900 truncate">
                        {staff.full_name}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded border font-bold font-mono tabular-nums shrink-0 ${
                          pct >= 100
                            ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                            : 'bg-[#ECFBFE] border-[#99E2F3] text-[#0C4A6E]'
                        }`}
                      >
                        {pct}% KPI
                      </span>
                    </div>

                    <div className="relative h-3.5 w-full rounded-full bg-slate-100 overflow-hidden">
                      <div
                        className="absolute inset-y-0 left-0 rounded-full bg-slate-300/80"
                        style={{ width: `${bookedW}%` }}
                      />
                      <div
                        className="absolute inset-y-0 left-0 rounded-full bg-[#31C3E3]"
                        style={{ width: `${realizedW}%` }}
                      />
                      {targetW > 0 && (
                        <div
                          title={`Chỉ tiêu: ${formatVND(target)}`}
                          className="absolute inset-y-0 w-0.5 bg-slate-900/70"
                          style={{ left: `${Math.min(99, targetW)}%` }}
                        />
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-slate-600">
                      <span>
                        Đã đạt: <strong className="text-slate-900">{formatVND(realized)}</strong>
                      </span>
                      <span>
                        Chỉ tiêu: <strong>{formatVND(target)}</strong>
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>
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
                        : 'border-[#99E2F3] bg-[#ECFBFE]/50'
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
                                : 'bg-[#ECFBFE] border-[#99E2F3] text-[#0E7490]'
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
              <div className="grid grid-cols-2 gap-2 mt-1">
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
              className="w-full min-h-[44px] rounded-lg bg-[#31C3E3] hover:bg-[#22B3D3] disabled:bg-slate-200 disabled:text-slate-500 text-slate-950 text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:cursor-not-allowed"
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
            <Wallet className="w-5 h-5 text-[#0E7490] shrink-0" aria-hidden="true" />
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
                <th className="px-3 py-2.5">Xem tồn / Xuất nhập kho</th>
                <th className="px-3 py-2.5">Giao hàng POD</th>
                <th className="px-3 py-2.5">Cửa hàng, Thuế & Duyệt chi</th>
                <th className="px-3 py-2.5">Giá vốn & Báo cáo Tổng</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(['branch_manager', 'sales', 'warehouse', 'driver', 'accountant'] as const).map(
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
                        {p.canWarehouseExportImport ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 font-semibold">
                            Xuất/Nhập
                          </span>
                        ) : p.canViewInventory ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#ECFBFE] border border-[#99E2F3] text-[#0E7490] font-semibold">
                            Chỉ xem tồn
                          </span>
                        ) : (
                          renderPerm(false, 'Kho')
                        )}
                      </td>
                      <td>{renderPerm(p.canDeliverAndUploadPOD, 'Giao hàng POD')}</td>
                      <td>
                        {renderPerm(p.canManageStoresAndTax, 'Kế toán & Cửa hàng')}
                      </td>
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

      {/* Modal Cài đặt Chỉ tiêu Doanh số Tháng */}
      {targetModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/40 flex items-center justify-center p-4"
          onClick={() => {
            if (!savingTargets) setTargetModalOpen(false);
          }}
        >
          <form
            role="dialog"
            aria-modal="true"
            aria-labelledby="monthly-target-modal-title"
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSaveTargetsSubmit}
            className="bg-white rounded-2xl max-w-lg w-full max-h-[90vh] overflow-y-auto p-5 space-y-4 border border-slate-300"
          >
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200">
              <div>
                <h3 id="monthly-target-modal-title" className="font-bold text-slate-900">
                  Cài đặt Chỉ tiêu Doanh số Tháng
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Đặt chỉ tiêu cho Chi nhánh và từng NVKD theo từng tháng riêng biệt
                </p>
              </div>
              <button
                type="button"
                onClick={() => setTargetModalOpen(false)}
                disabled={savingTargets}
                className="min-h-[44px] px-3 rounded-lg text-xs font-medium text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                Đóng
              </button>
            </div>

            {targetError && (
              <div role="alert" className="rounded-lg border border-red-300 bg-red-50 p-3 text-xs text-red-800">
                {targetError}
              </div>
            )}

            <div>
              <label htmlFor="target-month-picker" className="block text-xs font-medium text-slate-700">
                Tháng áp dụng
              </label>
              <input
                id="target-month-picker"
                type="month"
                value={targetModalMonth}
                onChange={(e) => populateModalForMonth(e.target.value)}
                disabled={savingTargets}
                className="w-full min-h-[44px] mt-1 rounded-lg border border-slate-300 px-3 text-sm font-mono"
              />
            </div>

            <div className="rounded-xl border border-[#99E2F3] bg-[#ECFBFE]/60 p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="branch-target-input" className="text-xs font-semibold text-[#0C4A6E]">
                  Chỉ tiêu toàn Chi nhánh tháng {targetModalMonth} (VNĐ)
                </label>
                <button
                  type="button"
                  onClick={() => {
                    const total = salesStaff.reduce(
                      (sum, s) => sum + (Number(salesTargetInputs[s.id]) || 0),
                      0
                    );
                    setBranchTargetInput(String(total));
                  }}
                  className="text-[11px] font-semibold text-[#0E7490] hover:underline cursor-pointer"
                >
                  Cộng tổng từ NVKD
                </button>
              </div>
              <input
                id="branch-target-input"
                type="number"
                min={0}
                step={100000}
                value={branchTargetInput}
                onChange={(e) => setBranchTargetInput(e.target.value)}
                disabled={savingTargets}
                className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 text-sm font-mono tabular-nums"
              />
            </div>

            <div className="space-y-2">
              <div className="text-xs font-semibold text-slate-700">
                Chỉ tiêu từng Nhân viên Kinh doanh ({salesStaff.length})
              </div>
              {salesStaff.length === 0 ? (
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-500">
                  Chưa có tài khoản NVKD trong chi nhánh.
                </div>
              ) : (
                <div className="space-y-2">
                  {salesStaff.map((st) => (
                    <div
                      key={st.id}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-lg border border-slate-200 p-2.5"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-900 truncate">
                          {st.full_name}
                        </div>
                        <div className="text-[11px] text-slate-500 font-mono truncate">
                          {st.email || st.phone || 'NVKD'}
                        </div>
                      </div>
                      <input
                        type="number"
                        min={0}
                        step={100000}
                        aria-label={`Chỉ tiêu cho ${st.full_name}`}
                        value={salesTargetInputs[st.id] ?? '0'}
                        onChange={(e) =>
                          setSalesTargetInputs((prev) => ({
                            ...prev,
                            [st.id]: e.target.value,
                          }))
                        }
                        disabled={savingTargets}
                        className="w-full sm:w-44 min-h-[44px] rounded-lg border border-slate-300 px-3 text-sm font-mono tabular-nums text-right"
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setTargetModalOpen(false)}
                disabled={savingTargets}
                className="min-h-[44px] px-4 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={savingTargets}
                className="min-h-[44px] px-5 rounded-lg bg-[#31C3E3] hover:bg-[#22B3D3] disabled:bg-slate-200 text-slate-950 text-xs font-semibold cursor-pointer"
              >
                {savingTargets ? 'Đang lưu...' : 'Lưu chỉ tiêu tháng'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
