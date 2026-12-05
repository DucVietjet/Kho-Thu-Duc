'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  AuditLog,
  BranchExpense,
  CashflowTransaction,
  InventoryTransaction,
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
  INITIAL_INVENTORY_TXS,
} from '@/lib/demo-data';
import { createClient, isSupabaseConfigured } from '@/lib/supabase/client';
import SalesOrderWorkspace from '@/components/SalesOrderWorkspace';
import WarehouseWorkspace from '@/components/WarehouseWorkspace';
import DriverPodWorkspace, {
  type DriverPodConfirmPayload,
} from '@/components/DriverPodWorkspace';
import ManagerReportWorkspace from '@/components/ManagerReportWorkspace';
import {
  Layers,
  ShoppingCart,
  Warehouse,
  Truck,
  BarChart3,
  LogOut,
  CheckCircle2,
  Clock,
} from 'lucide-react';

type TabKey = 'sales' | 'warehouse' | 'driver' | 'manager_report';

export default function BranchOperationsApp() {
  const router = useRouter();
  const [authLoading, setAuthLoading] = useState(true);
  const [currentUser, setCurrentUser] = useState<UserProfile | null>(null);
  const [selectedTab, setSelectedTab] = useState<TabKey | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const [products] = useState<TileProduct[]>(DEMO_PRODUCTS);
  const [lots, setLots] = useState<TileLot[]>(DEMO_LOTS);
  const [orders, setOrders] = useState<Order[]>(DEMO_ORDERS);
  const [inventoryTxs, setInventoryTxs] = useState<InventoryTransaction[]>(INITIAL_INVENTORY_TXS);
  const [expenses, setExpenses] = useState<BranchExpense[]>(DEMO_EXPENSES);
  const [returns, setReturns] = useState<ReturnRecord[]>(DEMO_RETURNS);
  const [cashflow, setCashflow] = useState<CashflowTransaction[]>(DEMO_CASHFLOW);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>(DEMO_AUDIT_LOGS);

  const supabaseReady = isSupabaseConfigured();

  useEffect(() => {
    const checkAuth = async () => {
      if (!supabaseReady) {
        router.replace('/login');
        return;
      }

      const supabase = createClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();

      if (!user) {
        router.replace('/login');
        return;
      }

      const { data: profile } = await supabase
        .from('user_profiles')
        .select('*')
        .eq('id', user.id)
        .single();

      if (profile) {
        setCurrentUser(profile as UserProfile);
      } else {
        setCurrentUser({
          id: user.id,
          branch_id: DEMO_BRANCH.id,
          full_name: user.user_metadata?.full_name || user.email || 'Nhân viên',
          email: user.email || '',
          role: 'pending',
          monthly_sales_target: 0,
        });
      }
      setAuthLoading(false);
    };

    checkAuth();
  }, [router, supabaseReady]);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 4000);
  };

  const handleSignOut = async () => {
    if (supabaseReady) {
      const supabase = createClient();
      await supabase.auth.signOut();
    }
    router.replace('/login');
  };

  if (authLoading) {
    return (
      <div className="min-h-screen bg-slate-100 flex items-center justify-center text-sm text-slate-600">
        Đang tải phiên đăng nhập...
      </div>
    );
  }

  if (!currentUser) return null;

  if (currentUser.role === 'pending') {
    return (
      <div className="min-h-screen bg-slate-100 flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white rounded-xl border border-slate-200 p-6 text-center space-y-4 shadow-sm">
          <div className="w-12 h-12 rounded-full bg-amber-100 text-amber-700 flex items-center justify-center mx-auto">
            <Clock className="w-6 h-6" />
          </div>
          <h2 className="text-lg font-bold text-slate-900">Tài khoản đang chờ cấp quyền</h2>
          <p className="text-sm text-slate-600">
            Bạn đã đăng nhập bằng <strong>{currentUser.email}</strong>. Vui lòng liên hệ{' '}
            <strong>Trưởng chi nhánh</strong> để gán vai trò (NVKD, Thủ kho, hoặc Tài xế) trong hệ thống.
          </p>
          <button
            onClick={handleSignOut}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            Đăng xuất
          </button>
        </div>
      </div>
    );
  }

  const perms = ROLE_PERMISSIONS[currentUser.role];
  const defaultTab: TabKey =
    currentUser.role === 'warehouse'
      ? 'warehouse'
      : currentUser.role === 'driver'
        ? 'driver'
        : currentUser.role === 'branch_manager'
          ? 'manager_report'
          : 'sales';
  const activeTab = selectedTab ?? defaultTab;
  const drivers = DEMO_STAFF.filter((s) => s.role === 'driver' && s.is_active !== false);
  const activeDriverLoads = orders.reduce<Record<string, number>>((acc, ord) => {
    if ((ord.status === 'dispatched' || ord.status === 'in_transit') && ord.driver_id) {
      acc[ord.driver_id] = (acc[ord.driver_id] || 0) + (ord.total_weight_kg || 0);
    }
    return acc;
  }, {});

  const handleCreateOrder = (newOrder: Omit<Order, 'id' | 'order_code' | 'created_at'>) => {
    const orderCode = `DH-2612-${String(orders.length + 10).padStart(3, '0')}`;
    const created: Order = {
      ...newOrder,
      id: `ord-${Date.now()}`,
      order_code: orderCode,
      created_at: new Date().toISOString(),
    };
    setOrders((prev) => [created, ...prev]);

    // Giữ kho (Reserved) theo lô khi lên đơn
    setLots((prev) =>
      prev.map((lot) => {
        const addedQty = newOrder.items
          .filter((i) => i.lot_id === lot.id)
          .reduce((s, i) => s + i.qty_boxes, 0);
        return addedQty > 0 ? { ...lot, qty_reserved: lot.qty_reserved + addedQty } : lot;
      })
    );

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
    showToast(`Đã tạo đơn ${orderCode} và giữ kho cho Thủ kho xuất hàng.`);
  };

  const handleAddExtraToOrder = (
    orderId: string,
    productId: string,
    lotId: string,
    qtyBoxes: number
  ) => {
    const prod = products.find((p) => p.id === productId);
    const lot = lots.find((l) => l.id === lotId);
    const ord = orders.find((o) => o.id === orderId);
    if (!prod || !lot || !ord) return;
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
    setInventoryTxs((prev) => [
      {
        id: `tx-${Date.now()}`,
        order_code: ord.order_code,
        product_sku: prod.sku,
        lot_code: lot.lot_code,
        tx_type: 'export_sale',
        qty_change: -qtyBoxes,
        performed_by: currentUser.full_name,
        note: `Khách mua thêm vào đơn ${ord.order_code}`,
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
    const lot = lots.find((l) => l.id === lotId);
    const ord = orders.find((o) => o.id === orderId);
    if (!prod || !lot || !ord) return;
    const costAmount = qtyBoxes * (prod.cost_price || 0);

    setLots((prev) =>
      prev.map((l) =>
        l.id === lotId ? { ...l, qty_on_hand: Math.max(0, l.qty_on_hand - qtyBoxes) } : l
      )
    );
    setInventoryTxs((prev) => [
      {
        id: `tx-${Date.now()}`,
        order_code: ord.order_code,
        product_sku: prod.sku,
        lot_code: lot.lot_code,
        tx_type: 'breakage_out',
        qty_change: -qtyBoxes,
        performed_by: currentUser.full_name,
        note: `Xuất bù bể vỡ đơn ${ord.order_code}: ${note}`,
        created_at: new Date().toISOString(),
      },
      ...prev,
    ]);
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
    showToast(`Đã xuất bù ${qtyBoxes} thùng và trừ vào Chi phí vận hành.`);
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
    const lot = lots.find((l) => l.id === lotId);
    if (!ord || !prod || !lot) return;

    const originalValue = qtyBoxes * prod.retail_price;
    const refund80 = Math.round(originalValue * 0.8);
    const profit20 = originalValue - refund80;

    setLots((prev) =>
      prev.map((l) => (l.id === lotId ? { ...l, qty_on_hand: l.qty_on_hand + qtyBoxes } : l))
    );
    setInventoryTxs((prev) => [
      {
        id: `tx-${Date.now()}`,
        order_code: ord.order_code,
        product_sku: prod.sku,
        lot_code: lot.lot_code,
        tx_type: 'return_in',
        qty_change: qtyBoxes,
        performed_by: currentUser.full_name,
        note: `Nhập hoàn hàng ${ord.order_code}: ${note}`,
        created_at: new Date().toISOString(),
      },
      ...prev,
    ]);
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
    showToast(`Đã nhập hoàn +${qtyBoxes} thùng vào kho, hoàn 80% và ghi nhận 20% lợi nhuận.`);
  };

  const handleWarehouseExport = (orderId: string, driverId: string) => {
    const ord = orders.find((o) => o.id === orderId);
    const driver = drivers.find((d) => d.id === driverId);
    if (!ord || !driver) return;

    setLots((prev) =>
      prev.map((lot) => {
        const matched = ord.items.filter((i) => i.lot_id === lot.id);
        const deduct = matched.reduce((s, i) => s + i.qty_boxes, 0);
        return deduct > 0
          ? {
              ...lot,
              qty_on_hand: Math.max(0, lot.qty_on_hand - deduct),
              qty_reserved: Math.max(0, lot.qty_reserved - deduct),
            }
          : lot;
      })
    );

    ord.items.forEach((item) => {
      const prod = products.find((p) => p.id === item.product_id);
      const lot = lots.find((l) => l.id === item.lot_id);
      if (prod && lot) {
        setInventoryTxs((prev) => [
          {
            id: `tx-${Date.now()}-${item.id}`,
            order_code: ord.order_code,
            product_sku: prod.sku,
            lot_code: lot.lot_code,
            tx_type: 'export_sale',
            qty_change: -item.qty_boxes,
            performed_by: currentUser.full_name,
            note: `Xuất kho đơn ${ord.order_code} giao tài xế ${driver.full_name}`,
            created_at: new Date().toISOString(),
          },
          ...prev,
        ]);
      }
    });

    setOrders((prev) =>
      prev.map((o) =>
        o.id === orderId
          ? {
              ...o,
              status: 'dispatched',
              driver_id: driver.id,
              driver_name: driver.full_name,
              assigned_at: new Date().toISOString(),
            }
          : o
      )
    );
    showToast(`Đã xuất kho đơn ${ord.order_code} và giao cho tài xế ${driver.full_name}.`);
  };

  const handleImportStock = (
    lotId: string,
    qtyBoxes: number,
    sourceType: 'import_purchase' | 'import_transfer',
    note: string
  ) => {
    const lot = lots.find((l) => l.id === lotId);
    const prod = products.find((p) => p.id === lot?.product_id);
    if (!lot || !prod) return;

    setLots((prev) =>
      prev.map((l) => (l.id === lotId ? { ...l, qty_on_hand: l.qty_on_hand + qtyBoxes } : l))
    );
    setInventoryTxs((prev) => [
      {
        id: `tx-${Date.now()}`,
        product_sku: prod.sku,
        lot_code: lot.lot_code,
        tx_type: sourceType,
        qty_change: qtyBoxes,
        performed_by: currentUser.full_name,
        note,
        created_at: new Date().toISOString(),
      },
      ...prev,
    ]);
    showToast(`Đã nhập +${qtyBoxes} thùng vào kho.`);
  };

  const handleStocktakeAdjust = (
    lotId: string,
    actualQty: number,
    isBreakage: boolean,
    reason: string
  ) => {
    const lot = lots.find((l) => l.id === lotId);
    const prod = products.find((p) => p.id === lot?.product_id);
    if (!lot || !prod) return;

    const diff = actualQty - lot.qty_on_hand;
    setLots((prev) =>
      prev.map((l) => (l.id === lotId ? { ...l, qty_on_hand: actualQty } : l))
    );
    setInventoryTxs((prev) => [
      {
        id: `tx-${Date.now()}`,
        product_sku: prod.sku,
        lot_code: lot.lot_code,
        tx_type: isBreakage ? 'breakage_out' : 'stocktake_adjust',
        qty_change: diff,
        performed_by: currentUser.full_name,
        note: reason,
        created_at: new Date().toISOString(),
      },
      ...prev,
    ]);

    if (isBreakage && diff < 0) {
      const costAmount = Math.abs(diff) * (prod.cost_price || 0);
      setExpenses((prev) => [
        {
          id: `exp-${Date.now()}`,
          branch_id: currentUser.branch_id,
          expense_type: 'breakage',
          amount: costAmount,
          description: `Bể vỡ tại kho ${Math.abs(diff)} thùng ${prod.sku} (${lot.lot_code}): ${reason}`,
          expense_date: new Date().toISOString().slice(0, 10),
        },
        ...prev,
      ]);
    }
    showToast(`Đã cập nhật kiểm kê lô ${lot.lot_code} (${diff >= 0 ? `+${diff}` : diff} thùng).`);
  };

  const handleDriverAcceptOrder = (orderId: string) => {
    setOrders((prev) =>
      prev.map((o) =>
        o.id === orderId
          ? { ...o, status: 'in_transit', picked_up_at: new Date().toISOString() }
          : o
      )
    );
    showToast('Đã nhận đơn đi giao.');
  };

  const handleDriverPod = (orderId: string, payload: DriverPodConfirmPayload) => {
    setOrders((prev) =>
      prev.map((o) =>
        o.id === orderId
          ? {
              ...o,
              status: 'delivered',
              paid_amount: o.paid_amount + payload.codCollectedAmount,
              pod_image_url: payload.previewDataUrl || o.pod_image_url,
              pod_gps_lat: payload.gpsLat,
              pod_gps_lng: payload.gpsLng,
              pod_gps_accuracy_m: payload.gpsAccuracyM,
              pod_location_text: payload.locationText,
              pod_driver_name_snapshot: currentUser.full_name,
              pod_cod_collected_amount: payload.codCollectedAmount,
              pod_cod_payment_method: payload.codPaymentMethod,
              pod_has_breakage: payload.hasBreakage,
              pod_breakage_note: payload.breakageNote,
              pod_captured_at: payload.capturedAt,
              delivered_at: new Date().toISOString(),
            }
          : o
      )
    );
    showToast('Đã lưu ảnh POD & cập nhật trạng thái Đã giao hàng.');
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-100">
      <header className="bg-white border-b border-slate-200 sticky top-0 z-40">
        <div className="max-w-7xl mx-auto px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-slate-900 rounded-lg text-white">
              <Layers className="w-5 h-5" />
            </div>
            <div>
              <div className="font-bold text-sm text-slate-900">{DEMO_BRANCH.name}</div>
              <div className="text-xs text-slate-500">
                Mã chi nhánh: {DEMO_BRANCH.code}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="text-right hidden sm:block">
              <div className="text-xs font-semibold text-slate-900">{currentUser.full_name}</div>
              <div className="text-[11px] text-slate-500">{ROLE_LABELS[currentUser.role]}</div>
            </div>

            <button
              onClick={handleSignOut}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              Đăng xuất
            </button>
          </div>
        </div>

        <div className="max-w-7xl mx-auto px-4 flex gap-1 overflow-x-auto border-t border-slate-100">
          {perms.canCreateEditOrders && (
            <button
              onClick={() => setSelectedTab('sales')}
              className={`px-4 py-2.5 text-xs font-semibold flex items-center gap-2 border-b-2 transition cursor-pointer whitespace-nowrap ${
                activeTab === 'sales'
                  ? 'border-slate-900 text-slate-900'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <ShoppingCart className="w-4 h-4" />
              Bán hàng & Đơn hàng
            </button>
          )}

          {perms.canWarehouseExportImport && (
            <button
              onClick={() => setSelectedTab('warehouse')}
              className={`px-4 py-2.5 text-xs font-semibold flex items-center gap-2 border-b-2 transition cursor-pointer whitespace-nowrap ${
                activeTab === 'warehouse'
                  ? 'border-slate-900 text-slate-900'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <Warehouse className="w-4 h-4" />
              Quản lý Kho & Lô màu
            </button>
          )}

          {(perms.canDeliverAndUploadPOD || currentUser.role === 'branch_manager') && (
            <button
              onClick={() => setSelectedTab('driver')}
              className={`px-4 py-2.5 text-xs font-semibold flex items-center gap-2 border-b-2 transition cursor-pointer whitespace-nowrap ${
                activeTab === 'driver'
                  ? 'border-slate-900 text-slate-900'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <Truck className="w-4 h-4" />
              Giao hàng & Ảnh POD
            </button>
          )}

          {perms.canViewExecutiveReport && (
            <button
              onClick={() => setSelectedTab('manager_report')}
              className={`px-4 py-2.5 text-xs font-semibold flex items-center gap-2 border-b-2 transition cursor-pointer whitespace-nowrap ${
                activeTab === 'manager_report'
                  ? 'border-slate-900 text-slate-900'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <BarChart3 className="w-4 h-4" />
              Báo cáo Trưởng Chi nhánh
            </button>
          )}
        </div>
      </header>

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 right-5 z-50 bg-slate-900 text-white px-4 py-2.5 rounded-lg flex items-center gap-2 text-xs border border-slate-700"
        >
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
          <span>{toast}</span>
        </div>
      )}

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
            inventoryTxs={inventoryTxs}
            drivers={drivers}
            activeDriverLoads={activeDriverLoads}
            canImportCatalog={perms.canImportCatalog}
            onConfirmExport={handleWarehouseExport}
            onImportStock={handleImportStock}
            onStocktakeAdjust={handleStocktakeAdjust}
          />
        )}

        {activeTab === 'driver' &&
          (perms.canDeliverAndUploadPOD || currentUser.role === 'branch_manager') && (
            <DriverPodWorkspace
              currentUser={currentUser}
              orders={orders}
              products={products}
              drivers={drivers}
              onAcceptOrder={handleDriverAcceptOrder}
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
