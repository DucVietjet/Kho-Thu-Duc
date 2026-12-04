'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AuditLog,
  BranchExpense,
  CashflowTransaction,
  Order,
  ROLE_LABELS,
  ROLE_PERMISSIONS,
  ReturnRecord,
  TileLot,
  TileProduct,
  UserProfile,
} from '@/types/domain';
import {
  DEMO_AUDIT_LOGS,
  DEMO_BRANCH,
  DEMO_CASHFLOW,
  DEMO_EXPENSES,
  DEMO_LOTS,
  DEMO_ORDERS,
  DEMO_PRODUCTS,
  DEMO_RETURNS,
  DEMO_STAFF,
} from '@/lib/demo-data';
import { createClient, isSupabaseConfigured } from '@/lib/supabase/client';
import SalesOrderWorkspace from '@/components/SalesOrderWorkspace';
import WarehouseWorkspace from '@/components/WarehouseWorkspace';
import DriverPodWorkspace from '@/components/DriverPodWorkspace';
import ManagerReportWorkspace from '@/components/ManagerReportWorkspace';
import {
  Layers,
  ShoppingCart,
  Warehouse,
  Truck,
  BarChart3,
  LogOut,
  CheckCircle2,
} from 'lucide-react';

type TabKey = 'sales' | 'warehouse' | 'driver' | 'manager_report';

export default function BranchOperationsApp() {
  const [currentUser, setCurrentUser] = useState<UserProfile>(DEMO_STAFF[0]);
  const [activeTab, setActiveTab] = useState<TabKey>('manager_report');
  const [toast, setToast] = useState<string | null>(null);

  const [products] = useState<TileProduct[]>(DEMO_PRODUCTS);
  const [lots, setLots] = useState<TileLot[]>(DEMO_LOTS);
  const [orders, setOrders] = useState<Order[]>(DEMO_ORDERS);
  const [expenses, setExpenses] = useState<BranchExpense[]>(DEMO_EXPENSES);
  const [returns, setReturns] = useState<ReturnRecord[]>(DEMO_RETURNS);
  const [cashflow, setCashflow] = useState<CashflowTransaction[]>(DEMO_CASHFLOW);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>(DEMO_AUDIT_LOGS);

  const supabaseReady = isSupabaseConfigured();

  useEffect(() => {
    const loadAuth = async () => {
      if (supabaseReady) {
        const supabase = createClient();
        const { data: { user } } = await supabase.auth.getUser();
        if (user) {
          const { data: profile } = await supabase
            .from('user_profiles')
            .select('*')
            .eq('id', user.id)
            .single();
          if (profile) {
            setCurrentUser(profile as UserProfile);
            return;
          }
        }
      }
      const savedId = localStorage.getItem('demo_user_id');
      const found = DEMO_STAFF.find((s) => s.id === savedId);
      if (found) setCurrentUser(found);
    };
    loadAuth();
  }, [supabaseReady]);

  const perms = ROLE_PERMISSIONS[currentUser.role];

  // Tự động chuyển tab hợp lệ khi đổi vai trò
  useEffect(() => {
    if (currentUser.role === 'sales') setActiveTab('sales');
    else if (currentUser.role === 'warehouse') setActiveTab('warehouse');
    else if (currentUser.role === 'driver') setActiveTab('driver');
    else if (currentUser.role === 'branch_manager') setActiveTab('manager_report');
  }, [currentUser.role]);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 4000);
  };

  const handleRoleSwitch = (staffId: string) => {
    const staff = DEMO_STAFF.find((s) => s.id === staffId);
    if (staff) {
      localStorage.setItem('demo_user_id', staff.id);
      setCurrentUser(staff);
      showToast(`Đã chuyển sang vai trò: ${ROLE_LABELS[staff.role]}`);
    }
  };

  const handleCreateOrder = (newOrder: Omit<Order, 'id' | 'order_code' | 'created_at'>) => {
    const orderCode = `DH-2612-${String(orders.length + 10).padStart(3, '0')}`;
    const created: Order = {
      ...newOrder,
      id: `ord-${Date.now()}`,
      order_code: orderCode,
      created_at: new Date().toISOString(),
    };
    setOrders((prev) => [created, ...prev]);

    if (newOrder.deposit_amount > 0) {
      setCashflow((prev) => [
        {
          id: `cf-${Date.now()}`,
          branch_id: currentUser.branch_id,
          direction: 'in',
          category: 'order_deposit',
          payment_method: 'bank_transfer',
          amount: newOrder.deposit_amount,
          order_id: created.id,
          note: `Khách cọc đơn ${orderCode} (${newOrder.customer_name})`,
          tx_date: new Date().toISOString().slice(0, 10),
        },
        ...prev,
      ]);
    }
    showToast(`Đã tạo đơn ${orderCode} và chuyển sang Thủ kho!`);
  };

  const handleAddExtraToOrder = (
    orderId: string,
    productId: string,
    lotId: string,
    qtyBoxes: number
  ) => {
    const prod = products.find((p) => p.id === productId);
    if (!prod) return;
    const extraAmount = qtyBoxes * prod.retail_price;
    const extraWeight = qtyBoxes * prod.weight_kg_per_box;

    setOrders((prev) =>
      prev.map((o) =>
        o.id === orderId
          ? {
              ...o,
              total_amount: o.total_amount + extraAmount,
              total_weight_kg: o.total_weight_kg + extraWeight,
              items: [
                ...o.items,
                {
                  id: `oi-${Date.now()}`,
                  product_id: productId,
                  lot_id: lotId,
                  qty_boxes: qtyBoxes,
                  unit_price: prod.retail_price,
                  line_total: extraAmount,
                  item_type: 'addon',
                },
              ],
            }
          : o
      )
    );
    setLots((prev) =>
      prev.map((l) =>
        l.id === lotId ? { ...l, qty_on_hand: Math.max(0, l.qty_on_hand - qtyBoxes) } : l
      )
    );
    setAuditLogs((prev) => [
      {
        id: `log-${Date.now()}`,
        actor_name: currentUser.full_name,
        action: 'ORDER_ADDON',
        reason: `Mua thêm ${qtyBoxes} thùng ${prod.sku} vào đơn`,
        created_at: new Date().toISOString(),
      },
      ...prev,
    ]);
    showToast(`Đã bổ sung +${qtyBoxes} thùng và tự động trừ kho.`);
  };

  const handleRecordBreakage = (
    orderId: string,
    productId: string,
    lotId: string,
    qtyBoxes: number,
    note: string
  ) => {
    const prod = products.find((p) => p.id === productId);
    if (!prod) return;
    const costAmount = qtyBoxes * (prod.cost_price || 0);

    setLots((prev) =>
      prev.map((l) =>
        l.id === lotId ? { ...l, qty_on_hand: Math.max(0, l.qty_on_hand - qtyBoxes) } : l
      )
    );
    setExpenses((prev) => [
      {
        id: `exp-${Date.now()}`,
        branch_id: currentUser.branch_id,
        expense_type: 'breakage',
        amount: costAmount,
        order_id: orderId,
        description: `Bể vỡ ${qtyBoxes} thùng ${prod.sku}: ${note}`,
        expense_date: new Date().toISOString().slice(0, 10),
      },
      ...prev,
    ]);
    setAuditLogs((prev) => [
      {
        id: `log-${Date.now()}`,
        actor_name: currentUser.full_name,
        action: 'BREAKAGE_EXPENSE',
        reason: `Xuất bù ${qtyBoxes} thùng vỡ, trừ chi phí vận hành ${costAmount.toLocaleString('vi-VN')}đ`,
        created_at: new Date().toISOString(),
      },
      ...prev,
    ]);
    showToast(`Đã xuất bù ${qtyBoxes} thùng và trừ vào Chi phí vận hành!`);
  };

  const handleProcessReturn80 = (
    orderId: string,
    productId: string,
    lotId: string,
    qtyBoxes: number,
    note: string
  ) => {
    const ord = orders.find((o) => o.id === orderId);
    const prod = products.find((p) => p.id === productId);
    if (!ord || !prod) return;

    const originalValue = qtyBoxes * prod.retail_price;
    const refund80 = Math.round(originalValue * 0.8);
    const profit20 = originalValue - refund80;

    // 1. Cộng lại vào kho đúng lô
    setLots((prev) =>
      prev.map((l) => (l.id === lotId ? { ...l, qty_on_hand: l.qty_on_hand + qtyBoxes } : l))
    );

    // 2. Ghi nhận hoàn hàng 80% / lợi nhuận 20%
    setReturns((prev) => [
      {
        id: `ret-${Date.now()}`,
        branch_id: currentUser.branch_id,
        order_id: orderId,
        order_code: ord.order_code,
        product_id: productId,
        lot_id: lotId,
        qty_boxes: qtyBoxes,
        original_value: originalValue,
        refund_amount_80: refund80,
        profit_fee_20: profit20,
        note,
        created_at: new Date().toISOString(),
      },
      ...prev,
    ]);

    // 3. Ghi chi dòng tiền hoàn 80%
    setCashflow((prev) => [
      {
        id: `cf-${Date.now()}`,
        branch_id: currentUser.branch_id,
        direction: 'out',
        category: 'return_refund_80',
        payment_method: 'bank_transfer',
        amount: refund80,
        order_id: orderId,
        note: `Hoàn 80% trả ${qtyBoxes} thùng đơn ${ord.order_code} (20% giữ lại vào lợi nhuận)`,
        tx_date: new Date().toISOString().slice(0, 10),
      },
      ...prev,
    ]);

    setAuditLogs((prev) => [
      {
        id: `log-${Date.now()}`,
        actor_name: currentUser.full_name,
        action: 'RETURN_80_PERCENT',
        reason: `Hoàn ${qtyBoxes} thùng ${ord.order_code}: cộng kho, hoàn 80%, lãi 20%`,
        created_at: new Date().toISOString(),
      },
      ...prev,
    ]);

    showToast(`Đã nhập hoàn +${qtyBoxes} thùng vào kho, hoàn 80% và ghi nhận 20% lợi nhuận!`);
  };

  const handleWarehouseExport = (orderId: string) => {
    const ord = orders.find((o) => o.id === orderId);
    if (!ord) return;

    setLots((prev) =>
      prev.map((lot) => {
        const matched = ord.items.filter((i) => i.lot_id === lot.id);
        const deduct = matched.reduce((s, i) => s + i.qty_boxes, 0);
        return deduct > 0
          ? { ...lot, qty_on_hand: Math.max(0, lot.qty_on_hand - deduct) }
          : lot;
      })
    );

    setOrders((prev) =>
      prev.map((o) => (o.id === orderId ? { ...o, status: 'dispatched' } : o))
    );

    setAuditLogs((prev) => [
      {
        id: `log-${Date.now()}`,
        actor_name: currentUser.full_name,
        action: 'WAREHOUSE_EXPORT',
        reason: `Xuất kho đơn ${ord.order_code} & tự động trừ tồn kho`,
        created_at: new Date().toISOString(),
      },
      ...prev,
    ]);
    showToast(`Đã xuất kho đơn ${ord.order_code} và tự động trừ tồn kho!`);
  };

  const handleImportStock = (lotId: string, qtyBoxes: number, note: string) => {
    setLots((prev) =>
      prev.map((l) => (l.id === lotId ? { ...l, qty_on_hand: l.qty_on_hand + qtyBoxes } : l))
    );
    setAuditLogs((prev) => [
      {
        id: `log-${Date.now()}`,
        actor_name: currentUser.full_name,
        action: 'WAREHOUSE_IMPORT',
        reason: `Nhập +${qtyBoxes} thùng (${note})`,
        created_at: new Date().toISOString(),
      },
      ...prev,
    ]);
    showToast(`Đã nhập +${qtyBoxes} thùng vào kho!`);
  };

  const handleDriverPod = (
    orderId: string,
    imageUrl: string,
    hasBreakage: boolean,
    breakageNote: string
  ) => {
    setOrders((prev) =>
      prev.map((o) =>
        o.id === orderId
          ? {
              ...o,
              status: 'delivered',
              pod_image_url: imageUrl,
              pod_has_breakage: hasBreakage,
              pod_breakage_note: breakageNote,
              delivered_at: new Date().toISOString(),
            }
          : o
      )
    );
    setAuditLogs((prev) => [
      {
        id: `log-${Date.now()}`,
        actor_name: currentUser.full_name,
        action: 'POD_DELIVERED',
        reason: `Xác nhận giao hàng kèm ảnh POD${hasBreakage ? ` (Báo vỡ: ${breakageNote})` : ''}`,
        created_at: new Date().toISOString(),
      },
      ...prev,
    ]);
    showToast('Đã lưu ảnh POD & cập nhật trạng thái Đã giao hàng!');
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50">
      {/* Header */}
      <header className="bg-slate-950 text-white border-b border-slate-800 sticky top-0 z-40">
        <div className="max-w-7xl mx-auto px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-amber-500 rounded-xl text-slate-950">
              <Layers className="w-5 h-5" />
            </div>
            <div>
              <div className="font-bold text-base leading-tight">GạchViệt Branch OS</div>
              <div className="text-[11px] text-slate-400">
                {DEMO_BRANCH.name} ({DEMO_BRANCH.code}) •{' '}
                {supabaseReady ? 'Supabase Connected' : 'Demo Mode'}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <select
              value={currentUser.id}
              onChange={(e) => handleRoleSwitch(e.target.value)}
              className="rounded-xl bg-slate-900 border border-slate-700 px-3 py-1.5 text-xs text-white"
              title="Chuyển nhanh vai trò để kiểm thử phân quyền"
            >
              {DEMO_STAFF.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.full_name}
                </option>
              ))}
            </select>

            <Link
              href="/login"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200"
            >
              <LogOut className="w-3.5 h-3.5" />
              OAuth Login
            </Link>
          </div>
        </div>

        {/* Navigation Tabs theo Ma trận phân quyền */}
        <div className="max-w-7xl mx-auto px-4 flex gap-1 overflow-x-auto">
          {perms.canCreateEditOrders && (
            <button
              onClick={() => setActiveTab('sales')}
              className={`px-4 py-2.5 text-xs font-semibold flex items-center gap-2 border-b-2 transition cursor-pointer whitespace-nowrap ${
                activeTab === 'sales'
                  ? 'border-amber-400 text-amber-400'
                  : 'border-transparent text-slate-400 hover:text-white'
              }`}
            >
              <ShoppingCart className="w-4 h-4" />
              Bán hàng & AI Zalo
            </button>
          )}

          {perms.canWarehouseExportImport && (
            <button
              onClick={() => setActiveTab('warehouse')}
              className={`px-4 py-2.5 text-xs font-semibold flex items-center gap-2 border-b-2 transition cursor-pointer whitespace-nowrap ${
                activeTab === 'warehouse'
                  ? 'border-amber-400 text-amber-400'
                  : 'border-transparent text-slate-400 hover:text-white'
              }`}
            >
              <Warehouse className="w-4 h-4" />
              Thủ kho & Lô màu
            </button>
          )}

          {(perms.canDeliverAndUploadPOD || currentUser.role === 'branch_manager') && (
            <button
              onClick={() => setActiveTab('driver')}
              className={`px-4 py-2.5 text-xs font-semibold flex items-center gap-2 border-b-2 transition cursor-pointer whitespace-nowrap ${
                activeTab === 'driver'
                  ? 'border-amber-400 text-amber-400'
                  : 'border-transparent text-slate-400 hover:text-white'
              }`}
            >
              <Truck className="w-4 h-4" />
              Tài xế & Ảnh POD
            </button>
          )}

          {perms.canViewExecutiveReport && (
            <button
              onClick={() => setActiveTab('manager_report')}
              className={`px-4 py-2.5 text-xs font-semibold flex items-center gap-2 border-b-2 transition cursor-pointer whitespace-nowrap ${
                activeTab === 'manager_report'
                  ? 'border-amber-400 text-amber-400'
                  : 'border-transparent text-slate-400 hover:text-white'
              }`}
            >
              <BarChart3 className="w-4 h-4" />
              Báo cáo Trưởng Chi nhánh
            </button>
          )}
        </div>
      </header>

      {/* Toast notification */}
      {toast && (
        <div className="fixed bottom-5 right-5 z-50 bg-slate-900 text-white px-4 py-3 rounded-xl shadow-xl flex items-center gap-2 text-sm border border-slate-700">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{toast}</span>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto p-4 sm:p-6">
        {activeTab === 'sales' && perms.canCreateEditOrders && (
          <SalesOrderWorkspace
            currentUser={currentUser}
            products={products}
            lots={lots}
            orders={orders}
            onCreateOrder={handleCreateOrder}
            onAddExtraToOrder={handleAddExtraToOrder}
            onRecordBreakage={handleRecordBreakage}
            onProcessReturn80={handleProcessReturn80}
          />
        )}

        {activeTab === 'warehouse' && perms.canWarehouseExportImport && (
          <WarehouseWorkspace
            products={products}
            lots={lots}
            orders={orders}
            onConfirmExport={handleWarehouseExport}
            onImportStock={handleImportStock}
          />
        )}

        {activeTab === 'driver' &&
          (perms.canDeliverAndUploadPOD || currentUser.role === 'branch_manager') && (
            <DriverPodWorkspace
              orders={orders}
              products={products}
              onConfirmDelivery={handleDriverPod}
            />
          )}

        {activeTab === 'manager_report' && perms.canViewExecutiveReport && (
          <ManagerReportWorkspace
            staffList={DEMO_STAFF}
            products={products}
            orders={orders}
            expenses={expenses}
            returns={returns}
            cashflow={cashflow}
            auditLogs={auditLogs}
          />
        )}
      </main>
    </div>
  );
}
