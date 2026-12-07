import * as XLSX from 'xlsx';
import {
  ARCHITECTURAL_GROUPS,
  type BranchExpense,
  type CashflowTransaction,
  EXPENSE_TYPE_LABELS,
  type MonthlySalesTarget,
  type Order,
  PRODUCT_CATEGORY_LABELS,
  type ReturnRecord,
  type TileLot,
  type TileProduct,
  type UserProfile,
} from '@/types/domain';

export interface BranchReportExportParams {
  branchName: string;
  branchCode?: string;
  periodMode: 'month' | 'year';
  selectedYear: string;
  selectedMonth: string; // '1'..'12' when periodMode === 'month'
  staffList: UserProfile[];
  products: TileProduct[];
  lots: TileLot[];
  orders: Order[];
  returns: ReturnRecord[];
  expenses: BranchExpense[];
  cashflow: CashflowTransaction[];
  monthlySalesTargets?: MonthlySalesTarget[];
  defaultBranchTarget?: number;
}

function parseYearMonthParts(dateStr?: string): { year: string; monthNum: number } | null {
  if (!dateStr) return null;
  const trimmed = dateStr.trim();
  const dateOnly = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/.exec(trimmed);
  if (dateOnly) {
    return { year: dateOnly[1], monthNum: Number(dateOnly[2]) };
  }
  const d = new Date(trimmed);
  if (Number.isNaN(d.getTime())) return null;
  return { year: String(d.getFullYear()), monthNum: d.getMonth() + 1 };
}

function formatMonthKey(year: string, monthNum: number): string {
  return `${year}-${String(monthNum).padStart(2, '0')}`;
}

export function resolvePeriodTargetForStaff(
  staff: UserProfile | undefined,
  periodMode: 'month' | 'year',
  year: string,
  monthNum: number,
  monthlyTargets: MonthlySalesTarget[]
): number {
  if (!staff) return 0;
  const byMonth = new Map<string, number>();
  for (const t of monthlyTargets) {
    if (t.sales_id === staff.id) {
      byMonth.set(t.target_month, t.target_amount);
    }
  }

  if (periodMode === 'month') {
    const key = formatMonthKey(year, monthNum);
    return byMonth.has(key) ? byMonth.get(key)! : staff.monthly_sales_target || 0;
  }

  let total = 0;
  for (let m = 1; m <= 12; m += 1) {
    const key = formatMonthKey(year, m);
    total += byMonth.has(key) ? byMonth.get(key)! : staff.monthly_sales_target || 0;
  }
  return total;
}

export function resolvePeriodTargetForBranch(
  branchDefaultMonthlyTarget: number,
  salesStaff: UserProfile[],
  periodMode: 'month' | 'year',
  year: string,
  monthNum: number,
  monthlyTargets: MonthlySalesTarget[]
): number {
  const byMonth = new Map<string, number>();
  for (const t of monthlyTargets) {
    if (!t.sales_id) {
      byMonth.set(t.target_month, t.target_amount);
    }
  }

  const fallbackMonthly =
    branchDefaultMonthlyTarget > 0
      ? branchDefaultMonthlyTarget
      : salesStaff.reduce((sum, st) => sum + (st.monthly_sales_target || 0), 0);

  if (periodMode === 'month') {
    const key = formatMonthKey(year, monthNum);
    return byMonth.has(key) ? byMonth.get(key)! : fallbackMonthly;
  }

  let total = 0;
  for (let m = 1; m <= 12; m += 1) {
    const key = formatMonthKey(year, m);
    total += byMonth.has(key) ? byMonth.get(key)! : fallbackMonthly;
  }
  return total;
}

function getPaymentMethodVn(method: string): string {
  switch (method) {
    case 'cash':
      return 'Tiền mặt';
    case 'bank_transfer':
      return 'Chuyển khoản';
    case 'card':
      return 'Thẻ';
    default:
      return method;
  }
}

function getProductGroupKey(prod: TileProduct | undefined): 'I' | 'II' | 'III' | 'IV' | 'V' | 'TBVS' {
  if (!prod) return 'I';
  if (prod.product_category === 'sanitary_ware' || prod.product_group === 'TBVS') {
    return 'TBVS';
  }
  if (
    prod.product_group === 'I' ||
    prod.product_group === 'II' ||
    prod.product_group === 'III' ||
    prod.product_group === 'IV' ||
    prod.product_group === 'V'
  ) {
    return prod.product_group;
  }
  return 'I';
}

export function collectSalesContributors(
  staffList: UserProfile[],
  orders: Order[],
  returns: ReturnRecord[]
): UserProfile[] {
  const byId = new Map<string, UserProfile>();
  const staffById = new Map(staffList.map((s) => [s.id, s]));

  for (const s of staffList) {
    if (s.role === 'sales' || s.role === 'branch_manager') {
      byId.set(s.id, s);
    }
  }

  const ordersById = new Map(orders.map((o) => [o.id, o]));
  const ensureContributor = (salesId?: string, salesName?: string, branchId?: string) => {
    const cleanId = salesId?.trim() || '__unassigned__';
    if (byId.has(cleanId)) return;
    const existing = cleanId !== '__unassigned__' ? staffById.get(cleanId) : undefined;
    if (existing) {
      byId.set(cleanId, existing);
      return;
    }
    byId.set(cleanId, {
      id: cleanId,
      branch_id: branchId || '',
      full_name:
        cleanId === '__unassigned__'
          ? 'Chưa gán người bán'
          : salesName?.trim() || 'Nhân sự chi nhánh',
      email: '',
      role: 'sales',
      monthly_sales_target: 0,
    });
  };

  for (const ord of orders) {
    if (ord.status === 'cancelled') continue;
    ensureContributor(ord.sales_id, ord.sales_name, ord.branch_id);
  }
  for (const ret of returns) {
    const linked = ordersById.get(ret.order_id);
    if (linked) {
      ensureContributor(linked.sales_id, linked.sales_name, linked.branch_id);
    }
  }

  return Array.from(byId.values());
}

export function buildBranchReportWorkbook(params: BranchReportExportParams): XLSX.WorkBook {
  const {
    branchName,
    branchCode,
    periodMode,
    selectedYear,
    selectedMonth,
    staffList,
    products,
    lots,
    orders,
    returns,
    expenses,
    cashflow,
    monthlySalesTargets = [],
    defaultBranchTarget = 0,
  } = params;

  const targetMonthNum = Math.max(1, Math.min(12, Number(selectedMonth) || 1));
  const periodLabel =
    periodMode === 'month'
      ? `Tháng ${String(targetMonthNum).padStart(2, '0')}/${selectedYear}`
      : `Cả năm ${selectedYear}`;

  const matchPeriod = (iso?: string): boolean => {
    const ym = parseYearMonthParts(iso);
    if (!ym) return false;
    if (ym.year !== selectedYear) return false;
    if (periodMode === 'month' && ym.monthNum !== targetMonthNum) return false;
    return true;
  };

  const productsById = new Map(products.map((p) => [p.id, p]));
  const ordersById = new Map(orders.map((o) => [o.id, o]));

  const periodOrders = orders.filter((o) => o.status !== 'cancelled' && matchPeriod(o.created_at));
  const periodReturns = returns.filter((r) => matchPeriod(r.created_at));
  const periodCashflow = cashflow.filter((c) => matchPeriod(c.tx_date));
  const periodExpenses = expenses.filter((e) => matchPeriod(e.expense_date));
  const salesStaff = collectSalesContributors(staffList, periodOrders, periodReturns);

  // --- SHEET 1: DOANH SỐ NVKD THEO NHÓM HÀNG ---
  type GroupKey = 'I' | 'II' | 'III' | 'IV' | 'V' | 'TBVS';
  const groupKeys: GroupKey[] = [...ARCHITECTURAL_GROUPS, 'TBVS'];

  const salesRows = salesStaff
    .map((staff) => {
      const stOrders = periodOrders.filter(
        (o) => (o.sales_id?.trim() || '__unassigned__') === staff.id
      );
      const groupTotals: Record<GroupKey, { qty: number; amount: number }> = {
        I: { qty: 0, amount: 0 },
        II: { qty: 0, amount: 0 },
        III: { qty: 0, amount: 0 },
        IV: { qty: 0, amount: 0 },
        V: { qty: 0, amount: 0 },
        TBVS: { qty: 0, amount: 0 },
      };

      let bookedAmount = 0;
      let deliveredAmount = 0;
      let totalQty = 0;

      for (const ord of stOrders) {
        bookedAmount += ord.total_amount || 0;
        if (ord.status === 'delivered') {
          deliveredAmount += ord.total_amount || 0;
        }
        for (const item of ord.items) {
          if (item.item_type === 'breakage_replacement') continue;
          const prod = productsById.get(item.product_id);
          const gk = getProductGroupKey(prod);
          groupTotals[gk].qty += item.qty_boxes;
          groupTotals[gk].amount += item.line_total;
          totalQty += item.qty_boxes;
        }
      }

      const returnedBySales = periodReturns
        .filter((r) => {
          const linked = ordersById.get(r.order_id);
          return (linked?.sales_id?.trim() || '__unassigned__') === staff.id;
        })
        .reduce((sum, r) => sum + (r.original_value || 0), 0);

      const realizedAmount = Math.max(0, deliveredAmount - returnedBySales);
      const targetAmount =
        staff.id === '__unassigned__'
          ? 0
          : resolvePeriodTargetForStaff(
              staff,
              periodMode,
              selectedYear,
              targetMonthNum,
              monthlySalesTargets
            );
      const kpiPct = targetAmount > 0 ? Math.round((realizedAmount / targetAmount) * 100) : 0;

      return {
        staff,
        targetAmount,
        orderCount: stOrders.length,
        totalQty,
        bookedAmount,
        realizedAmount,
        kpiPct,
        groupTotals,
      };
    })
    .sort(
      (a, b) =>
        b.realizedAmount - a.realizedAmount ||
        b.bookedAmount - a.bookedAmount ||
        a.staff.full_name.localeCompare(b.staff.full_name, 'vi')
    );

  const sheet1Header = [
    'Nhân sự (Trưởng CN / NVKD)',
    'Email',
    'Chỉ tiêu kỳ (VNĐ)',
    'Số đơn hàng',
    ...groupKeys.flatMap((g) => [
      g === 'TBVS' ? 'Thiết bị VS - SL' : `Nhóm ${g} - SL`,
      g === 'TBVS' ? 'Thiết bị VS - Doanh số (VNĐ)' : `Nhóm ${g} - Doanh số (VNĐ)`,
    ]),
    'Tổng SL hàng',
    'Tổng doanh số đặt (VNĐ)',
    'Doanh số đã đạt (VNĐ)',
    '% Đạt KPI',
  ];

  const sheet1Body = salesRows.map((row) => [
    row.staff.full_name,
    row.staff.email,
    row.targetAmount,
    row.orderCount,
    ...groupKeys.flatMap((g) => [row.groupTotals[g].qty, row.groupTotals[g].amount]),
    row.totalQty,
    row.bookedAmount,
    row.realizedAmount,
    `${row.kpiPct}%`,
  ]);

  const branchTarget = resolvePeriodTargetForBranch(
    defaultBranchTarget,
    salesStaff,
    periodMode,
    selectedYear,
    targetMonthNum,
    monthlySalesTargets
  );
  const totalBranchOrders = periodOrders.length;
  const totalBranchBooked = periodOrders.reduce((s, o) => s + (o.total_amount || 0), 0);
  const totalBranchDelivered = periodOrders
    .filter((o) => o.status === 'delivered')
    .reduce((s, o) => s + (o.total_amount || 0), 0);
  const totalBranchReturned = periodReturns.reduce((s, r) => s + (r.original_value || 0), 0);
  const totalBranchRealized = Math.max(0, totalBranchDelivered - totalBranchReturned);
  const branchKpiPct =
    branchTarget > 0 ? Math.round((totalBranchRealized / branchTarget) * 100) : 0;

  const branchGroupTotals: Record<GroupKey, { qty: number; amount: number }> = {
    I: { qty: 0, amount: 0 },
    II: { qty: 0, amount: 0 },
    III: { qty: 0, amount: 0 },
    IV: { qty: 0, amount: 0 },
    V: { qty: 0, amount: 0 },
    TBVS: { qty: 0, amount: 0 },
  };
  let branchTotalQty = 0;
  for (const ord of periodOrders) {
    for (const item of ord.items) {
      if (item.item_type === 'breakage_replacement') continue;
      const gk = getProductGroupKey(productsById.get(item.product_id));
      branchGroupTotals[gk].qty += item.qty_boxes;
      branchGroupTotals[gk].amount += item.line_total;
      branchTotalQty += item.qty_boxes;
    }
  }

  const sheet1TotalRow = [
    'TỔNG TOÀN CHI NHÁNH',
    branchCode || branchName,
    branchTarget,
    totalBranchOrders,
    ...groupKeys.flatMap((g) => [branchGroupTotals[g].qty, branchGroupTotals[g].amount]),
    branchTotalQty,
    totalBranchBooked,
    totalBranchRealized,
    `${branchKpiPct}%`,
  ];

  const ws1 = XLSX.utils.aoa_to_sheet([
    [`BÁO CÁO DOANH SỐ NVKD THEO NHÓM HÀNG — ${branchName} (${periodLabel})`],
    [],
    sheet1Header,
    ...sheet1Body,
    sheet1TotalRow,
  ]);

  // --- SHEET 2: DÒNG TIỀN CHI NHÁNH ---
  const cashIn = periodCashflow
    .filter((c) => c.direction === 'in')
    .reduce((s, c) => s + (c.amount || 0), 0);
  const cashOut = periodCashflow
    .filter((c) => c.direction === 'out')
    .reduce((s, c) => s + (c.amount || 0), 0);
  const netCashflow = cashIn - cashOut;
  const totalOperatingExpense = periodExpenses.reduce((s, e) => s + (e.amount || 0), 0);

  const sheet2Header = [
    'Ngày giao dịch',
    'Luồng tiền',
    'Phân loại',
    'Phương thức',
    'Số tiền (VNĐ)',
    'Mã đơn hàng',
    'Diễn giải / Ghi chú',
  ];

  const sheet2Rows = [...periodCashflow]
    .sort((a, b) => a.tx_date.localeCompare(b.tx_date))
    .map((cf) => [
      cf.tx_date,
      cf.direction === 'in' ? 'Thu vào (+)' : 'Chi ra (-)',
      cf.category,
      getPaymentMethodVn(cf.payment_method),
      cf.amount,
      cf.order_id ? ordersById.get(cf.order_id)?.order_code || '' : '',
      cf.note || '',
    ]);

  const sheet2ExpenseRows = periodExpenses.map((ex) => [
    ex.expense_date,
    EXPENSE_TYPE_LABELS[ex.expense_type],
    ex.description,
    ex.amount,
  ]);

  const ws2 = XLSX.utils.aoa_to_sheet([
    [`BÁO CÁO DÒNG TIỀN CHI NHÁNH — ${branchName} (${periodLabel})`],
    ['Tổng Thu (VNĐ)', cashIn, 'Tổng Chi (VNĐ)', cashOut, 'Dòng tiền thuần (VNĐ)', netCashflow],
    ['Tổng Chi phí vận hành kỳ (VNĐ)', totalOperatingExpense],
    [],
    sheet2Header,
    ...sheet2Rows,
    [],
    ['CHI TIẾT CHI PHÍ VẬN HÀNH TRONG KỲ'],
    ['Ngày chi', 'Loại chi phí', 'Nội dung chi', 'Số tiền (VNĐ)'],
    ...sheet2ExpenseRows,
  ]);

  // --- SHEET 3: SỐ LƯỢNG & GIÁ TRỊ HÀNG TỒN KHO - HÀNG ĐÃ BÁN RA ---
  const lotStockByProduct = new Map<
    string,
    { onHand: number; reserved: number }
  >();
  for (const l of lots) {
    const prev = lotStockByProduct.get(l.product_id) || { onHand: 0, reserved: 0 };
    lotStockByProduct.set(l.product_id, {
      onHand: prev.onHand + (l.qty_on_hand || 0),
      reserved: prev.reserved + (l.qty_reserved || 0),
    });
  }

  const soldByProduct = new Map<string, { qty: number; revenue: number }>();
  for (const ord of periodOrders) {
    if (ord.status !== 'delivered') continue;
    for (const item of ord.items) {
      if (item.item_type === 'breakage_replacement') continue;
      const prev = soldByProduct.get(item.product_id) || { qty: 0, revenue: 0 };
      soldByProduct.set(item.product_id, {
        qty: prev.qty + (item.qty_boxes || 0),
        revenue: prev.revenue + (item.line_total || 0),
      });
    }
  }
  for (const ret of periodReturns) {
    const prev = soldByProduct.get(ret.product_id) || { qty: 0, revenue: 0 };
    soldByProduct.set(ret.product_id, {
      qty: Math.max(0, prev.qty - (ret.qty_boxes || 0)),
      revenue: Math.max(0, prev.revenue - (ret.original_value || 0)),
    });
  }

  const sortedProducts = [...products].sort((a, b) => {
    const gkA = getProductGroupKey(a);
    const gkB = getProductGroupKey(b);
    if (gkA !== gkB) return gkA.localeCompare(gkB);
    return a.sku.localeCompare(b.sku, 'vi');
  });

  const sheet3Header = [
    'Mã SKU',
    'Tên hàng hóa',
    'Dạng hàng hóa',
    'Nhóm hàng',
    'Đơn vị tính',
    'Đơn giá Cửa hàng (VNĐ)',
    'Đơn giá Bán lẻ (VNĐ)',
    'Giá vốn (VNĐ)',
    'SL Tồn thực tế',
    'SL Đang giữ chỗ',
    'SL Tồn khả dụng',
    'Giá trị tồn kho theo Giá vốn (VNĐ)',
    'Giá trị tồn kho theo Giá bán (VNĐ)',
    'SL Đã bán trong kỳ',
    'Giá trị hàng đã bán (VNĐ)',
    'Giá vốn hàng đã bán (VNĐ)',
  ];

  let sumStockOnHand = 0;
  let sumStockCostValue = 0;
  let sumStockSaleValue = 0;
  let sumSoldQty = 0;
  let sumSoldRevenue = 0;
  let sumSoldCost = 0;

  const sheet3Body = sortedProducts.map((prod) => {
    const category =
      prod.product_category === 'sanitary_ware' ? 'sanitary_ware' : 'architectural_tile';
    const groupKey = getProductGroupKey(prod);
    const unit = prod.unit_label || (category === 'sanitary_ware' ? 'Bộ' : 'Thùng');
    const stock = lotStockByProduct.get(prod.id) || { onHand: 0, reserved: 0 };
    const available = Math.max(0, stock.onHand - stock.reserved);
    const costPrice = prod.cost_price || 0;
    const stockCostValue = stock.onHand * costPrice;
    const stockSaleValue = stock.onHand * (prod.contractor_price || prod.retail_price || 0);

    const sold = soldByProduct.get(prod.id) || { qty: 0, revenue: 0 };
    const soldCost = sold.qty * costPrice;

    sumStockOnHand += stock.onHand;
    sumStockCostValue += stockCostValue;
    sumStockSaleValue += stockSaleValue;
    sumSoldQty += sold.qty;
    sumSoldRevenue += sold.revenue;
    sumSoldCost += soldCost;

    return [
      prod.sku,
      prod.name,
      PRODUCT_CATEGORY_LABELS[category],
      groupKey === 'TBVS' ? 'Thiết bị vệ sinh' : `Nhóm ${groupKey}`,
      unit,
      prod.contractor_price,
      prod.retail_price,
      costPrice,
      stock.onHand,
      stock.reserved,
      available,
      stockCostValue,
      stockSaleValue,
      sold.qty,
      sold.revenue,
      soldCost,
    ];
  });

  const sheet3TotalRow = [
    'TỔNG CỘNG',
    `${sortedProducts.length} mã hàng`,
    '',
    '',
    '',
    '',
    '',
    '',
    sumStockOnHand,
    '',
    '',
    sumStockCostValue,
    sumStockSaleValue,
    sumSoldQty,
    sumSoldRevenue,
    sumSoldCost,
  ];

  const ws3 = XLSX.utils.aoa_to_sheet([
    [`BÁO CÁO TỒN KHO & HÀNG ĐÃ BÁN RA — ${branchName} (${periodLabel})`],
    [],
    sheet3Header,
    ...sheet3Body,
    sheet3TotalRow,
  ]);

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, ws1, 'Doanh so NVKD theo nhom hang');
  XLSX.utils.book_append_sheet(workbook, ws2, 'Dong tien chi nhanh');
  XLSX.utils.book_append_sheet(workbook, ws3, 'Ton kho & Hang da ban');
  return workbook;
}

export function exportBranchReportWorkbook(params: BranchReportExportParams): string {
  const workbook = buildBranchReportWorkbook(params);
  const periodSuffix =
    params.periodMode === 'month'
      ? `${params.selectedYear}-${String(Math.max(1, Number(params.selectedMonth) || 1)).padStart(2, '0')}`
      : params.selectedYear;
  const safeCode = (params.branchCode || 'CHINHANH').replace(/[^a-zA-Z0-9_-]/g, '');
  const filename = `BaoCao_${safeCode}_${periodSuffix}.xlsx`;
  XLSX.writeFile(workbook, filename);
  return filename;
}
