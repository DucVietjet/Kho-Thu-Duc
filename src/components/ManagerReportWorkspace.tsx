'use client';

import { useMemo, useState } from 'react';
import {
  AuditLog,
  BranchExpense,
  CashflowTransaction,
  Order,
  ROLE_LABELS,
  ROLE_PERMISSIONS,
  ReturnRecord,
  TileProduct,
  UserProfile,
} from '@/types/domain';
import { formatVND } from '@/lib/demo-data';
import {
  BarChart3,
  TrendingUp,
  Wallet,
  Shield,
  Users,
  AlertTriangle,
  Network,
  Check,
  X,
} from 'lucide-react';

interface ManagerReportWorkspaceProps {
  staffList: UserProfile[];
  products: TileProduct[];
  orders: Order[];
  expenses: BranchExpense[];
  returns: ReturnRecord[];
  cashflow: CashflowTransaction[];
  auditLogs: AuditLog[];
}

export default function ManagerReportWorkspace({
  staffList,
  products,
  orders,
  expenses,
  returns,
  cashflow,
  auditLogs,
}: ManagerReportWorkspaceProps) {
  const [selectedYear, setSelectedYear] = useState<string>('2026');
  const [selectedMonth, setSelectedMonth] = useState<string>('all'); // 'all' | '11' | '12' ...
  const [selectedSalesId, setSelectedSalesId] = useState<string>('all');

  const salesStaff = staffList.filter((s) => s.role === 'sales');

  const matchPeriod = (isoDate: string) => {
    const d = new Date(isoDate);
    const y = String(d.getFullYear());
    const m = String(d.getMonth() + 1);
    if (y !== selectedYear) return false;
    if (selectedMonth !== 'all' && m !== selectedMonth) return false;
    return true;
  };

  const metrics = useMemo(() => {
    const filteredOrders = orders.filter((o) => {
      if (!matchPeriod(o.created_at)) return false;
      if (selectedSalesId !== 'all' && o.sales_id !== selectedSalesId) return false;
      return true;
    });

    const filteredReturns = returns.filter((r) => matchPeriod(r.created_at));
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

    const returnedValue =
      selectedSalesId === 'all'
        ? filteredReturns.reduce((sum, r) => sum + r.original_value, 0)
        : 0;
    const realizedSales = Math.max(0, deliveredGross - returnedValue);

    // Chỉ tiêu (Target)
    const targetSales =
      selectedSalesId === 'all'
        ? salesStaff.reduce((s, st) => s + st.monthly_sales_target, 0) *
          (selectedMonth === 'all' ? 12 : 1)
        : (salesStaff.find((s) => s.id === selectedSalesId)?.monthly_sales_target || 0) *
          (selectedMonth === 'all' ? 12 : 1);

    const targetPct = targetSales > 0 ? Math.round((realizedSales / targetSales) * 100) : 0;

    // 3. Dòng tiền (Cashflow)
    const cashIn = filteredCashflow
      .filter((c) => c.direction === 'in')
      .reduce((s, c) => s + c.amount, 0);
    const cashOut = filteredCashflow
      .filter((c) => c.direction === 'out')
      .reduce((s, c) => s + c.amount, 0);
    const netCashflow = cashIn - cashOut;

    // 4. Lợi nhuận ròng chi nhánh (P&L)
    const cogs = filteredOrders
      .filter((o) => o.status === 'delivered')
      .reduce((sum, o) => {
        const orderCost = o.items.reduce((isum, item) => {
          const p = products.find((prod) => prod.id === item.product_id);
          return isum + (p?.cost_price || 0) * item.qty_boxes;
        }, 0);
        return sum + orderCost;
      }, 0);

    const returnProfit20 = filteredReturns.reduce((s, r) => s + r.profit_fee_20, 0);
    const breakageExpense = filteredExpenses
      .filter((e) => e.expense_type === 'breakage')
      .reduce((s, e) => s + e.amount, 0);
    const otherExpenses = filteredExpenses
      .filter((e) => e.expense_type !== 'breakage')
      .reduce((s, e) => s + e.amount, 0);

    const netProfit = realizedSales - cogs + returnProfit20 - breakageExpense - otherExpenses;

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
    };
  }, [orders, returns, expenses, cashflow, products, salesStaff, selectedYear, selectedMonth, selectedSalesId]);

  return (
    <div className="space-y-6">
      {/* Bộ lọc dành riêng cho Trưởng chi nhánh */}
      <div className="bg-slate-900 text-white rounded-2xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 shadow-md">
        <div>
          <div className="flex items-center gap-2 text-amber-400 text-xs font-bold uppercase tracking-wider">
            <BarChart3 className="w-4 h-4" />
            <span>Báo cáo Điều hành — Dành riêng Trưởng Chi nhánh</span>
          </div>
          <h2 className="text-xl font-bold mt-1">Doanh số, Dòng tiền & Lợi nhuận Chi nhánh</h2>
        </div>

        <div className="flex flex-wrap gap-2.5">
          <select
            value={selectedYear}
            onChange={(e) => setSelectedYear(e.target.value)}
            className="rounded-xl bg-slate-800 border border-slate-700 px-3 py-2 text-sm text-white"
          >
            <option value="2026">Năm 2026</option>
            <option value="2025">Năm 2025</option>
          </select>

          <select
            value={selectedMonth}
            onChange={(e) => setSelectedMonth(e.target.value)}
            className="rounded-xl bg-slate-800 border border-slate-700 px-3 py-2 text-sm text-white"
          >
            <option value="all">Cả năm {selectedYear}</option>
            <option value="12">Tháng 12/{selectedYear}</option>
            <option value="11">Tháng 11/{selectedYear}</option>
            <option value="10">Tháng 10/{selectedYear}</option>
          </select>

          <select
            value={selectedSalesId}
            onChange={(e) => setSelectedSalesId(e.target.value)}
            className="rounded-xl bg-slate-800 border border-slate-700 px-3 py-2 text-sm text-white"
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
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
          <div className="text-xs font-medium text-slate-500">Doanh số Tổng (Lên đơn)</div>
          <div className="text-2xl font-bold text-slate-900 mt-1">{formatVND(metrics.bookedSales)}</div>
          <div className="text-xs text-slate-500 mt-1">Tổng giá trị đơn hàng đã xác nhận</div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">Doanh số Đã đạt (Đã giao)</span>
            <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
              {metrics.targetPct}% KPI
            </span>
          </div>
          <div className="text-2xl font-bold text-emerald-700 mt-1">{formatVND(metrics.realizedSales)}</div>
          <div className="text-xs text-slate-500 mt-1">Chỉ tiêu: {formatVND(metrics.targetSales)}</div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">Dòng tiền Thuần (Cashflow)</span>
            <Wallet className="w-4 h-4 text-blue-600" />
          </div>
          <div className="text-2xl font-bold text-blue-700 mt-1">{formatVND(metrics.netCashflow)}</div>
          <div className="text-xs text-slate-500 mt-1">
            Thu: {formatVND(metrics.cashIn)} • Chi: {formatVND(metrics.cashOut)}
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">Lợi nhuận Ròng (P&L)</span>
            <TrendingUp className="w-4 h-4 text-amber-600" />
          </div>
          <div className="text-2xl font-bold text-slate-900 mt-1">{formatVND(metrics.netProfit)}</div>
          <div className="text-xs text-slate-500 mt-1">
            +20% hoàn: {formatVND(metrics.returnProfit20)} | -Vỡ: {formatVND(metrics.breakageExpense)}
          </div>
        </div>
      </div>

      {/* Bảng Doanh số theo từng NVKD & Bảng Dòng tiền */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-6 bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex items-center gap-2">
            <Users className="w-5 h-5 text-amber-600" />
            <h3 className="font-bold text-slate-900">Doanh số Tổng & Đã đạt theo từng NVKD</h3>
          </div>
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-xs text-slate-600 uppercase">
              <tr>
                <th className="px-4 py-3">Nhân viên KD</th>
                <th className="px-4 py-3 text-right">DS Tổng</th>
                <th className="px-4 py-3 text-right">DS Đã đạt</th>
                <th className="px-4 py-3 text-right">% KPI</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {salesStaff.map((st) => {
                const stOrders = orders.filter((o) => o.sales_id === st.id && matchPeriod(o.created_at));
                const booked = stOrders.reduce((s, o) => s + o.total_amount, 0);
                const realized = stOrders
                  .filter((o) => o.status === 'delivered')
                  .reduce((s, o) => s + o.total_amount, 0);
                const tgt = st.monthly_sales_target * (selectedMonth === 'all' ? 12 : 1);
                const pct = tgt > 0 ? Math.round((realized / tgt) * 100) : 0;
                return (
                  <tr key={st.id}>
                    <td className="px-4 py-3 font-medium text-slate-900">{st.full_name}</td>
                    <td className="px-4 py-3 text-right">{formatVND(booked)}</td>
                    <td className="px-4 py-3 text-right font-semibold text-emerald-700">
                      {formatVND(realized)}
                    </td>
                    <td className="px-4 py-3 text-right font-bold">{pct}%</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="lg:col-span-6 bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex items-center gap-2">
            <Wallet className="w-5 h-5 text-blue-600" />
            <h3 className="font-bold text-slate-900">Sổ Dòng tiền Chi nhánh (Thu / Chi thực tế)</h3>
          </div>
          <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto">
            {metrics.filteredCashflow.map((cf) => (
              <div key={cf.id} className="px-4 py-3 flex items-center justify-between text-sm">
                <div>
                  <div className="font-medium text-slate-800">{cf.note}</div>
                  <div className="text-xs text-slate-500">
                    {cf.tx_date} • {cf.payment_method === 'cash' ? 'Tiền mặt' : 'Chuyển khoản'}
                  </div>
                </div>
                <span
                  className={`font-bold ${
                    cf.direction === 'in' ? 'text-emerald-700' : 'text-red-600'
                  }`}
                >
                  {cf.direction === 'in' ? '+' : '-'}
                  {formatVND(cf.amount)}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Chi phí Bể vỡ + Hoàn hàng 80% + Đấu nối Hệ thống Tổng */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm space-y-3">
          <h3 className="font-bold text-slate-900 flex items-center gap-2">
            <AlertTriangle className="w-5 h-5 text-red-600" />
            Chi phí Bể vỡ & Hoàn hàng 80% (Tự động hạch toán)
          </h3>
          <div className="space-y-2 text-xs">
            {metrics.filteredExpenses.map((e) => (
              <div key={e.id} className="p-2.5 rounded-xl bg-red-50/60 border border-red-100 flex justify-between">
                <span className="text-slate-700">{e.description}</span>
                <span className="font-bold text-red-700">-{formatVND(e.amount)}</span>
              </div>
            ))}
            {metrics.filteredReturns.map((r) => (
              <div key={r.id} className="p-2.5 rounded-xl bg-emerald-50/70 border border-emerald-200 flex justify-between">
                <span className="text-slate-700">
                  Hoàn {r.qty_boxes} thùng ({r.order_code}) — Lợi nhuận 20% giữ lại
                </span>
                <span className="font-bold text-emerald-700">+{formatVND(r.profit_fee_20)}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm space-y-3">
          <h3 className="font-bold text-slate-900 flex items-center gap-2">
            <Network className="w-5 h-5 text-indigo-600" />
            Sẵn sàng Đấu nối Hệ thống Tổng & Audit Log
          </h3>
          <div className="p-3 rounded-xl bg-indigo-50 border border-indigo-200 text-xs text-indigo-900 space-y-1">
            <div>• Định danh chi nhánh: <strong>CN-HCM-01 (UUID Ready)</strong></div>
            <div>• Đồng bộ Master Data & ERP Tổng: <strong>Sẵn sàng qua Supabase Webhook / REST API</strong></div>
          </div>
          <div className="space-y-1.5 max-h-36 overflow-y-auto">
            {auditLogs.map((log) => (
              <div key={log.id} className="text-xs text-slate-600 border-b border-slate-100 pb-1.5">
                <strong>{log.actor_name}</strong> [{log.action}]: {log.reason}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Ma trận phân quyền RBAC trực quan */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex items-center gap-2">
          <Shield className="w-5 h-5 text-slate-700" />
          <h3 className="font-bold text-slate-900">Ma trận Phân quyền Chi nhánh (Đang thực thi qua Supabase RLS)</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-center">
            <thead className="bg-slate-50 text-slate-600 uppercase">
              <tr>
                <th className="px-4 py-2.5 text-left">Vai trò</th>
                <th className="px-3 py-2.5">AI Zalo & Lên đơn</th>
                <th className="px-3 py-2.5">Duyệt Hoàn/Vỡ</th>
                <th className="px-3 py-2.5">Xuất/Nhập kho</th>
                <th className="px-3 py-2.5">Giao hàng POD</th>
                <th className="px-3 py-2.5">Xem Giá vốn & Báo cáo Tổng</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(['branch_manager', 'sales', 'warehouse', 'driver'] as const).map((role) => {
                const p = ROLE_PERMISSIONS[role];
                const renderPerm = (allowed: boolean, label: string) =>
                  allowed ? (
                    <span className="inline-flex items-center justify-center w-6 h-6 rounded-md bg-emerald-50 text-emerald-700" aria-label={`${label}: Có quyền`}>
                      <Check className="w-3.5 h-3.5" aria-hidden="true" />
                    </span>
                  ) : (
                    <span className="inline-flex items-center justify-center w-6 h-6 rounded-md bg-slate-100 text-slate-400" aria-label={`${label}: Không có quyền`}>
                      <X className="w-3.5 h-3.5" aria-hidden="true" />
                    </span>
                  );
                return (
                  <tr key={role}>
                    <td className="px-4 py-2.5 text-left font-semibold text-slate-900">
                      {ROLE_LABELS[role]}
                    </td>
                    <td>{renderPerm(p.canUseZaloAI, 'AI Zalo')}</td>
                    <td>{renderPerm(p.canApproveReturnsAndBreakage, 'Duyệt Hoàn/Vỡ')}</td>
                    <td>{renderPerm(p.canWarehouseExportImport, 'Xuất/Nhập kho')}</td>
                    <td>{renderPerm(p.canDeliverAndUploadPOD, 'Giao hàng POD')}</td>
                    <td>{renderPerm(p.canViewExecutiveReport, 'Báo cáo Tổng')}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
