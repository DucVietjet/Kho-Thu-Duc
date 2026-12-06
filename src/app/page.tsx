'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Order,
  ROLE_LABELS,
  ROLE_PERMISSIONS,
  TileLot,
  TileProduct,
  UserProfile,
} from '@/types/domain';
import { createClient, isSupabaseConfigured } from '@/lib/supabase/client';
import {
  approveAdjustmentRequestRpc,
  type BranchSnapshot,
  bulkImportTileLotsRpc,
  bulkUpsertCustomers,
  collectCustomerDebtRpc,
  createAdjustmentRequest,
  createOrderRpc,
  driverAcceptOrderRpc,
  driverConfirmDeliveryRpc,
  exportOrderRpc,
  fetchBranchSnapshot,
  fetchCurrentUserProfile,
  formatSupabaseError,
  recordOperatingExpenseRpc,
  type StaffProfilePatch,
  updateStaffProfile,
  uploadPodImage,
} from '@/lib/supabase/data-service';
import { normalizeVietnamPhone } from '@/lib/file-importer';
import SalesOrderWorkspace, {
  type CreateAdjustmentRequestPayload,
  type CreateSalesOrderPayload,
} from '@/components/SalesOrderWorkspace';
import DebtWorkspace, { type CollectDebtPayload } from '@/components/DebtWorkspace';
import WarehouseWorkspace from '@/components/WarehouseWorkspace';
import DriverPodWorkspace, {
  type DriverPodConfirmPayload,
} from '@/components/DriverPodWorkspace';
import StaffWorkspace from '@/components/StaffWorkspace';
import ManagerReportWorkspace, {
  type RecordOperatingExpensePayload,
} from '@/components/ManagerReportWorkspace';
import ImportDataModal, { type ImportMode } from '@/components/ImportDataModal';
import OrderPrintSheet from '@/components/OrderPrintSheet';
import QrLabelModal, { type QrLabelTarget } from '@/components/QrLabelModal';
import QrScannerModal from '@/components/QrScannerModal';
import {
  AlertCircle,
  BarChart3,
  CheckCircle2,
  Clock,
  FileSpreadsheet,
  Layers,
  Lock,
  LogOut,
  MoreHorizontal,
  QrCode,
  RefreshCw,
  ShoppingCart,
  Truck,
  Users,
  Wallet,
  Warehouse,
  X,
} from 'lucide-react';

type TabKey = 'sales' | 'debt' | 'warehouse' | 'driver' | 'staff' | 'manager_report';

const EMPTY_SNAPSHOT: BranchSnapshot = {
  branch: null,
  staffList: [],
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
};

function formatVnd(amount: number): string {
  return new Intl.NumberFormat('vi-VN', {
    style: 'currency',
    currency: 'VND',
    maximumFractionDigits: 0,
  }).format(amount);
}

function isContractorTier(customerType: string): boolean {
  return (
    customerType === 'contractor' ||
    customerType === 'designer' ||
    customerType === 'project'
  );
}

export default function BranchOperationsApp() {
  const router = useRouter();
  const [authLoading, setAuthLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [currentUser, setCurrentUser] = useState<UserProfile | null>(null);
  const [snapshot, setSnapshot] = useState<BranchSnapshot | null>(null);
  const [snapshotError, setSnapshotError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const [selectedTab, setSelectedTab] = useState<TabKey | null>(null);
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Modals: Import Excel/PDF, In/Zalo phiếu đơn, In tem QR, Quét QR
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [importModalMode, setImportModalMode] = useState<ImportMode>('products');
  const [printOrder, setPrintOrder] = useState<Order | null>(null);
  const [qrLabelTarget, setQrLabelTarget] = useState<QrLabelTarget | null>(null);
  const [qrScannerOpen, setQrScannerOpen] = useState(false);

  // Điều hướng chọn nhanh từ Quét QR
  const [qrSalesSelection, setQrSalesSelection] = useState<{
    productId: string;
    lotId: string;
    seq: number;
  } | null>(null);
  const [qrWarehouseLotSelection, setQrWarehouseLotSelection] = useState<{
    lotId: string;
    lotCode: string;
    seq: number;
  } | null>(null);

  const supabaseReady = isSupabaseConfigured();

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 4500);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!mobileMoreOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMobileMoreOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [mobileMoreOpen]);

  const fetchSessionPayload = useCallback(async (): Promise<{
    redirectLogin?: boolean;
    user?: UserProfile;
    snapshot?: BranchSnapshot;
    snapshotError?: string;
    authError?: string;
  }> => {
    if (!supabaseReady) {
      return { redirectLogin: true };
    }

    try {
      const supabase = createClient();
      const {
        data: { user },
        error: userError,
      } = await supabase.auth.getUser();

      if (userError || !user) {
        return { redirectLogin: true };
      }

      const profile = await fetchCurrentUserProfile(user.id);
      const resolvedProfile: UserProfile = profile || {
        id: user.id,
        branch_id: '',
        full_name:
          String(user.user_metadata?.full_name || user.user_metadata?.name || '').trim() ||
          user.email ||
          'Nhân viên',
        email: user.email || '',
        role: 'pending',
        monthly_sales_target: 0,
        is_active: true,
      };

      if (
        resolvedProfile.is_active !== false &&
        resolvedProfile.role !== 'pending' &&
        resolvedProfile.branch_id
      ) {
        try {
          const branchData = await fetchBranchSnapshot(
            resolvedProfile.branch_id,
            resolvedProfile.role
          );
          return { user: resolvedProfile, snapshot: branchData };
        } catch (snapErr) {
          return {
            user: resolvedProfile,
            snapshotError: formatSupabaseError(
              snapErr,
              'Không thể tải dữ liệu vận hành chi nhánh'
            ),
          };
        }
      }

      return { user: resolvedProfile };
    } catch (err) {
      return {
        authError: formatSupabaseError(err, 'Không thể xác thực tài khoản đăng nhập'),
      };
    }
  }, [supabaseReady]);

  const applySessionPayload = useCallback(
    (res: Awaited<ReturnType<typeof fetchSessionPayload>>) => {
      if (res.redirectLogin) {
        router.replace('/login');
        return;
      }
      setAuthError(res.authError ?? null);
      if (res.user) {
        setCurrentUser(res.user);
      }
      if (res.snapshot) {
        setSnapshot(res.snapshot);
      }
      setSnapshotError(res.snapshotError ?? null);
      setAuthLoading(false);
    },
    [router]
  );

  const handleRetryLoad = () => {
    setAuthLoading(true);
    setAuthError(null);
    setSnapshotError(null);
    void fetchSessionPayload().then(applySessionPayload);
  };

  useEffect(() => {
    let cancelled = false;
    void fetchSessionPayload().then((res) => {
      if (!cancelled) {
        applySessionPayload(res);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [fetchSessionPayload, applySessionPayload]);

  const refreshSnapshot = useCallback(
    async (userOverride?: UserProfile) => {
      const targetUser = userOverride ?? currentUser;
      if (
        !targetUser ||
        !targetUser.branch_id ||
        targetUser.role === 'pending' ||
        targetUser.is_active === false
      ) {
        return;
      }
      const next = await fetchBranchSnapshot(targetUser.branch_id, targetUser.role);
      setSnapshot(next);
      setSnapshotError(null);
    },
    [currentUser]
  );

  const handleManualRefresh = async () => {
    setRefreshing(true);
    try {
      await refreshSnapshot();
      showToast('Đã đồng bộ dữ liệu mới nhất từ Supabase.');
    } catch (err) {
      showToast(formatSupabaseError(err, 'Không thể đồng bộ lại dữ liệu'));
    } finally {
      setRefreshing(false);
    }
  };

  const handleSignOut = async () => {
    if (supabaseReady) {
      const supabase = createClient();
      await supabase.auth.signOut();
    }
    router.replace('/login');
  };

  const effectiveSnapshot = snapshot ?? EMPTY_SNAPSHOT;
  const {
    branch,
    staffList,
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
  } = effectiveSnapshot;

  const drivers = useMemo(
    () => staffList.filter((s) => s.role === 'driver' && s.is_active !== false),
    [staffList]
  );

  const activeDriverLoads = useMemo(
    () =>
      orders.reduce<Record<string, number>>((acc, ord) => {
        if ((ord.status === 'dispatched' || ord.status === 'in_transit') && ord.driver_id) {
          acc[ord.driver_id] = (acc[ord.driver_id] || 0) + (ord.total_weight_kg || 0);
        }
        return acc;
      }, {}),
    [orders]
  );

  if (authLoading) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-4">
        <div
          role="status"
          className="bg-white rounded-xl border border-slate-200 px-6 py-5 flex items-center gap-3 text-sm text-slate-700"
        >
          <RefreshCw className="w-4 h-4 animate-spin text-slate-700" aria-hidden="true" />
          <span>Đang tải phiên làm việc và dữ liệu chi nhánh...</span>
        </div>
      </div>
    );
  }

  if (authError) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white rounded-xl border border-red-300 p-6 space-y-4">
          <div role="alert" className="flex items-start gap-3 text-red-800">
            <AlertCircle className="w-5 h-5 shrink-0 mt-0.5 text-red-600" aria-hidden="true" />
            <div className="space-y-1">
              <h2 className="text-base font-bold text-slate-900">Lỗi tải tài khoản</h2>
              <p className="text-xs text-red-700">{authError}</p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2 justify-end">
            <button
              type="button"
              onClick={handleRetryLoad}
              className="min-h-[44px] px-4 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer"
            >
              Thử lại
            </button>
            <button
              type="button"
              onClick={handleSignOut}
              className="min-h-[44px] px-4 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <LogOut className="w-4 h-4" aria-hidden="true" />
              <span>Đăng xuất</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!currentUser) return null;

  if (currentUser.is_active === false) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white rounded-xl border border-red-300 p-6 text-center space-y-4">
          <div className="w-12 h-12 rounded-full bg-red-50 border border-red-200 text-red-700 flex items-center justify-center mx-auto">
            <Lock className="w-6 h-6" aria-hidden="true" />
          </div>
          <h2 className="text-lg font-bold text-slate-900">Tài khoản đã bị khóa</h2>
          <p className="text-sm text-slate-600">
            Tài khoản <strong>{currentUser.email}</strong> hiện đang tạm ngưng hoạt động. Vui lòng liên hệ{' '}
            <strong>Trưởng chi nhánh</strong> để được mở khóa lại.
          </p>
          <button
            type="button"
            onClick={handleSignOut}
            className="min-h-[44px] inline-flex items-center justify-center gap-2 px-5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer"
          >
            <LogOut className="w-4 h-4" aria-hidden="true" />
            <span>Đăng xuất</span>
          </button>
        </div>
      </div>
    );
  }

  if (currentUser.role === 'pending') {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white rounded-xl border border-slate-200 p-6 text-center space-y-4">
          <div className="w-12 h-12 rounded-full bg-amber-100 border border-amber-200 text-amber-800 flex items-center justify-center mx-auto">
            <Clock className="w-6 h-6" aria-hidden="true" />
          </div>
          <h2 className="text-lg font-bold text-slate-900">Tài khoản đang chờ cấp quyền</h2>
          <p className="text-sm text-slate-600">
            Bạn đã đăng nhập bằng <strong>{currentUser.email}</strong>. Vui lòng liên hệ{' '}
            <strong>Trưởng chi nhánh</strong> để gán chi nhánh và vai trò (NVKD, Thủ kho, hoặc Tài xế) trong hệ thống.
          </p>
          <button
            type="button"
            onClick={handleSignOut}
            className="min-h-[44px] inline-flex items-center justify-center gap-2 px-5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer"
          >
            <LogOut className="w-4 h-4" aria-hidden="true" />
            <span>Đăng xuất</span>
          </button>
        </div>
      </div>
    );
  }

  if (!currentUser.branch_id) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white rounded-xl border border-amber-300 p-6 space-y-4">
          <div role="alert" className="flex items-start gap-3 text-slate-800">
            <AlertCircle className="w-5 h-5 shrink-0 mt-0.5 text-amber-700" aria-hidden="true" />
            <div className="space-y-1">
              <h2 className="text-base font-bold text-slate-900">Tài khoản chưa gắn chi nhánh</h2>
              <p className="text-xs text-slate-600">
                Hồ sơ của bạn ({currentUser.email}) chưa có mã chi nhánh (branch_id). Vui lòng kiểm tra cấu hình bảng user_profiles trên Supabase.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2 justify-end">
            <button
              type="button"
              onClick={handleRetryLoad}
              className="min-h-[44px] px-4 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer"
            >
              Tải lại
            </button>
            <button
              type="button"
              onClick={handleSignOut}
              className="min-h-[44px] px-4 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <LogOut className="w-4 h-4" aria-hidden="true" />
              <span>Đăng xuất</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (snapshotError && !snapshot) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white rounded-xl border border-red-300 p-6 space-y-4">
          <div role="alert" className="flex items-start gap-3 text-red-800">
            <AlertCircle className="w-5 h-5 shrink-0 mt-0.5 text-red-600" aria-hidden="true" />
            <div className="space-y-1">
              <h2 className="text-base font-bold text-slate-900">Không thể kết nối dữ liệu chi nhánh</h2>
              <p className="text-xs text-red-700">{snapshotError}</p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2 justify-end">
            <button
              type="button"
              onClick={handleRetryLoad}
              className="min-h-[44px] px-4 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer"
            >
              Thử lại
            </button>
            <button
              type="button"
              onClick={handleSignOut}
              className="min-h-[44px] px-4 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <LogOut className="w-4 h-4" aria-hidden="true" />
              <span>Đăng xuất</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  const perms = ROLE_PERMISSIONS[currentUser.role];
  const isManager = currentUser.role === 'branch_manager';

  const allowedTabs: Record<TabKey, boolean> = {
    sales: perms.canCreateEditOrders,
    debt: perms.canViewDebts,
    warehouse: perms.canWarehouseExportImport,
    driver: perms.canDeliverAndUploadPOD || isManager,
    staff: perms.canManageStaff,
    manager_report: perms.canViewExecutiveReport,
  };

  const defaultTab: TabKey =
    currentUser.role === 'warehouse'
      ? 'warehouse'
      : currentUser.role === 'driver'
        ? 'driver'
        : isManager
          ? 'manager_report'
          : 'sales';

  const activeTab: TabKey =
    selectedTab && allowedTabs[selectedTab] ? selectedTab : defaultTab;

  const canUseQrScanner = currentUser.role !== 'driver';

  const openTab = (tab: TabKey) => {
    setSelectedTab(tab);
    setMobileMoreOpen(false);
  };

  // --- Handlers đấu nối trực tiếp Supabase Live ---

  const handleCreateOrder = async (payload: CreateSalesOrderPayload) => {
    let resolvedCustomerId = payload.customerId ?? null;
    const rawPhone = payload.customerPhone.trim();
    const normalizedPhone = normalizeVietnamPhone(rawPhone);

    if (!resolvedCustomerId && rawPhone) {
      const existingCustomer = customers.find(
        (c) =>
          (normalizedPhone && normalizeVietnamPhone(c.phone) === normalizedPhone) ||
          c.phone.replace(/\s+/g, '') === rawPhone.replace(/\s+/g, '')
      );

      if (
        existingCustomer &&
        currentUser.role === 'sales' &&
        existingCustomer.assigned_sales_id &&
        existingCustomer.assigned_sales_id !== currentUser.id
      ) {
        resolvedCustomerId = existingCustomer.id;
      } else {
        const upsertedCustomers = await bulkUpsertCustomers(currentUser.branch_id, [
          {
            name: payload.customerName.trim(),
            phone: normalizedPhone || rawPhone,
            address: payload.deliveryAddress.trim() || null,
            customer_type: payload.customerType,
            assigned_sales_id: currentUser.id,
          },
        ]);
        resolvedCustomerId = upsertedCustomers[0]?.id ?? existingCustomer?.id ?? null;
      }
    }

    const created = await createOrderRpc({
      branchId: currentUser.branch_id,
      salesId: currentUser.id,
      customerId: resolvedCustomerId,
      customerName: payload.customerName,
      customerPhone: normalizedPhone || rawPhone || null,
      deliveryAddress: payload.deliveryAddress,
      source: payload.source,
      zaloRawMessage: payload.zaloRawMessage ?? null,
      depositAmount: payload.depositAmount,
      depositPaymentMethod: payload.depositPaymentMethod,
      notes: payload.notes ?? null,
      items: payload.items,
      actorId: currentUser.id,
    });

    await refreshSnapshot();
    showToast(`Đã tạo đơn ${created.order_code} và giữ kho cho Thủ kho xuất hàng.`);
  };

  const handleCreateAdjustmentRequest = async (input: CreateAdjustmentRequestPayload) => {
    await createAdjustmentRequest({
      branchId: currentUser.branch_id,
      orderId: input.orderId,
      productId: input.productId,
      lotId: input.lotId,
      requestType: input.requestType,
      qtyBoxes: input.qtyBoxes,
      unitPrice: input.unitPrice,
      note: input.note,
      requestedBy: currentUser.id,
    });
    await refreshSnapshot();
    showToast('Đã gửi phiếu yêu cầu chờ Trưởng chi nhánh duyệt.');
  };

  const handleAddExtraToOrder = async (
    orderId: string,
    productId: string,
    lotId: string,
    qtyBoxes: number
  ) => {
    const cleanBoxes = Math.trunc(qtyBoxes);
    if (cleanBoxes <= 0) {
      throw new Error('Số lượng mua thêm phải lớn hơn 0.');
    }

    const ord = orders.find((o) => o.id === orderId);
    const prod = products.find((p) => p.id === productId);
    const lot = lots.find((l) => l.id === lotId);
    if (!ord || !prod || !lot) {
      throw new Error('Không tìm thấy đơn hàng, sản phẩm hoặc lô gạch tương ứng.');
    }

    const supabase = createClient();
    const { data: freshLot, error: lotFetchError } = await supabase
      .from('tile_lots')
      .select('qty_on_hand, qty_reserved')
      .eq('id', lotId)
      .single();

    if (lotFetchError || !freshLot) {
      throw new Error(formatSupabaseError(lotFetchError, 'Không thể kiểm tra tồn kho lô gạch'));
    }

    const freshOnHand = Number(freshLot.qty_on_hand ?? 0);
    const freshReserved = Number(freshLot.qty_reserved ?? 0);
    const available = freshOnHand - freshReserved;
    if (available < cleanBoxes) {
      throw new Error(
        `Tồn kho khả dụng lô ${lot.lot_code} chỉ còn ${Math.max(0, available)} thùng.`
      );
    }

    const linkedCustomer = ord.customer_id
      ? customers.find((c) => c.id === ord.customer_id)
      : undefined;
    const useContractorPrice = linkedCustomer
      ? isContractorTier(linkedCustomer.customer_type)
      : false;
    const existingItem = ord.items.find((i) => i.product_id === productId);
    const unitPrice =
      existingItem?.unit_price ??
      (useContractorPrice ? prod.contractor_price : prod.retail_price);
    const extraAmount = Math.round(cleanBoxes * unitPrice);
    const extraWeight = cleanBoxes * (prod.weight_kg_per_box || 0);
    const isPreExport = ord.status === 'pending_warehouse' || ord.status === 'draft_ai';

    if (isPreExport) {
      const { error: reserveError } = await supabase
        .from('tile_lots')
        .update({ qty_reserved: freshReserved + cleanBoxes })
        .eq('id', lotId);
      if (reserveError) {
        throw new Error(formatSupabaseError(reserveError, 'Không thể giữ tồn kho lô gạch'));
      }
    } else {
      const { error: deductError } = await supabase
        .from('tile_lots')
        .update({ qty_on_hand: Math.max(0, freshOnHand - cleanBoxes) })
        .eq('id', lotId);
      if (deductError) {
        throw new Error(formatSupabaseError(deductError, 'Không thể trừ tồn kho lô gạch'));
      }

      const { error: txError } = await supabase.from('inventory_transactions').insert({
        branch_id: currentUser.branch_id,
        order_id: orderId,
        product_id: productId,
        lot_id: lotId,
        tx_type: 'export_sale',
        qty_boxes: -cleanBoxes,
        performed_by: currentUser.id,
        note: `Khách mua thêm vào đơn ${ord.order_code}`,
      });
      if (txError) {
        throw new Error(formatSupabaseError(txError, 'Không thể ghi thẻ kho'));
      }

      if (ord.customer_id && extraAmount > 0) {
        const { data: freshCust } = await supabase
          .from('customers')
          .select('debt_balance')
          .eq('id', ord.customer_id)
          .maybeSingle();
        if (freshCust) {
          const nextDebt = Number(freshCust.debt_balance ?? 0) + extraAmount;
          const { error: debtErr } = await supabase
            .from('customers')
            .update({ debt_balance: nextDebt })
            .eq('id', ord.customer_id);
          if (debtErr) {
            throw new Error(formatSupabaseError(debtErr, 'Không thể cập nhật dư nợ khách hàng'));
          }
        }
      }
    }

    const { error: itemError } = await supabase.from('order_items').insert({
      order_id: orderId,
      product_id: productId,
      lot_id: lotId,
      qty_boxes: cleanBoxes,
      unit_price: unitPrice,
      line_total: extraAmount,
      item_type: 'addon',
    });
    if (itemError) {
      throw new Error(formatSupabaseError(itemError, 'Không thể thêm dòng gạch vào đơn'));
    }

    const { error: orderUpdateError } = await supabase
      .from('orders')
      .update({
        total_amount: ord.total_amount + extraAmount,
        total_weight_kg: ord.total_weight_kg + extraWeight,
        updated_at: new Date().toISOString(),
      })
      .eq('id', orderId);
    if (orderUpdateError) {
      throw new Error(formatSupabaseError(orderUpdateError, 'Không thể cập nhật tổng tiền đơn'));
    }

    await supabase.from('audit_logs').insert({
      branch_id: currentUser.branch_id,
      actor_id: currentUser.id,
      action: 'ADD_ORDER_ADDON',
      table_name: 'orders',
      record_id: orderId,
      new_data: { product_id: productId, lot_id: lotId, qty_boxes: cleanBoxes, extraAmount },
      reason: `Bổ sung +${cleanBoxes} thùng ${prod.sku} vào đơn ${ord.order_code}`,
    });

    await refreshSnapshot();
    showToast(`Đã bổ sung +${cleanBoxes} thùng vào đơn ${ord.order_code}.`);
  };

  const handleRecordBreakage = async (
    orderId: string,
    productId: string,
    lotId: string,
    qtyBoxes: number,
    note: string
  ) => {
    const supabase = createClient();
    const { error } = await supabase.rpc('record_breakage_and_replace', {
      p_branch_id: currentUser.branch_id,
      p_order_id: orderId,
      p_product_id: productId,
      p_lot_id: lotId,
      p_qty_boxes: Math.trunc(qtyBoxes),
      p_actor_id: currentUser.id,
      p_note: note,
    });
    if (error) {
      throw new Error(formatSupabaseError(error, 'Không thể xuất bù bể vỡ'));
    }
    await refreshSnapshot();
    showToast(`Đã xuất bù ${Math.trunc(qtyBoxes)} thùng bể vỡ và ghi nhận chi phí.`);
  };

  const handleProcessReturn80 = async (
    orderId: string,
    productId: string,
    lotId: string,
    qtyBoxes: number,
    note: string
  ) => {
    const ord = orders.find((o) => o.id === orderId);
    const prod = products.find((p) => p.id === productId);
    if (!ord || !prod) {
      throw new Error('Không tìm thấy đơn hàng hoặc sản phẩm để hoàn trả.');
    }

    const unitPrice =
      ord.items.find((i) => i.product_id === productId && i.lot_id === lotId)?.unit_price ??
      ord.items.find((i) => i.product_id === productId)?.unit_price ??
      prod.retail_price;

    const supabase = createClient();
    const { error } = await supabase.rpc('process_return_80_percent', {
      p_branch_id: currentUser.branch_id,
      p_order_id: orderId,
      p_product_id: productId,
      p_lot_id: lotId,
      p_qty_boxes: Math.trunc(qtyBoxes),
      p_unit_price: unitPrice,
      p_actor_id: currentUser.id,
      p_note: note,
    });
    if (error) {
      throw new Error(formatSupabaseError(error, 'Không thể xử lý hoàn hàng 80%'));
    }
    await refreshSnapshot();
    showToast(`Đã nhập hoàn +${Math.trunc(qtyBoxes)} thùng, trừ công nợ/hoàn 80% và ghi nhận 20% lợi nhuận.`);
  };

  const handleWarehouseExport = async (orderId: string, driverId: string) => {
    await exportOrderRpc(orderId, currentUser.id, driverId);
    await refreshSnapshot();
    const ord = orders.find((o) => o.id === orderId);
    const drv = drivers.find((d) => d.id === driverId);
    showToast(
      `Đã xuất kho đơn ${ord?.order_code || ''} và giao cho tài xế ${drv?.full_name || ''}.`
    );
  };

  const handleImportStock = async (
    lotId: string,
    qtyBoxes: number,
    sourceType: 'import_purchase' | 'import_transfer',
    note: string
  ) => {
    const lot = lots.find((l) => l.id === lotId);
    if (!lot) {
      throw new Error('Không tìm thấy lô gạch cần nhập.');
    }
    const cleanQty = Math.trunc(qtyBoxes);
    if (cleanQty <= 0) {
      throw new Error('Số lượng nhập kho phải lớn hơn 0.');
    }

    if (sourceType === 'import_purchase') {
      await bulkImportTileLotsRpc(
        currentUser.branch_id,
        'add',
        [
          {
            product_id: lot.product_id,
            lot_code: lot.lot_code,
            shade_tone: lot.shade_tone,
            qty: cleanQty,
          },
        ],
        currentUser.id,
        note || `Nhập từ Kho Tổng lô ${lot.lot_code}`
      );
    } else {
      const supabase = createClient();
      const { data: freshLot, error: fetchError } = await supabase
        .from('tile_lots')
        .select('qty_on_hand')
        .eq('id', lotId)
        .single();
      if (fetchError || !freshLot) {
        throw new Error(formatSupabaseError(fetchError, 'Không thể kiểm tra tồn kho lô gạch'));
      }

      const nextQty = Number(freshLot.qty_on_hand ?? 0) + cleanQty;
      const { error: updateError } = await supabase
        .from('tile_lots')
        .update({ qty_on_hand: nextQty })
        .eq('id', lotId);
      if (updateError) {
        throw new Error(formatSupabaseError(updateError, 'Không thể cập nhật tồn kho điều chuyển'));
      }

      const { error: txError } = await supabase.from('inventory_transactions').insert({
        branch_id: currentUser.branch_id,
        product_id: lot.product_id,
        lot_id: lot.id,
        tx_type: 'import_transfer',
        qty_boxes: cleanQty,
        performed_by: currentUser.id,
        note: note || `Điều chuyển về lô ${lot.lot_code}`,
      });
      if (txError) {
        throw new Error(formatSupabaseError(txError, 'Không thể ghi thẻ kho nhập điều chuyển'));
      }

      await supabase.from('audit_logs').insert({
        branch_id: currentUser.branch_id,
        actor_id: currentUser.id,
        action: 'IMPORT_TRANSFER',
        table_name: 'tile_lots',
        record_id: lot.id,
        new_data: { qty_added: cleanQty, qty_on_hand: nextQty },
        reason: note || `Nhập điều chuyển +${cleanQty} thùng vào lô ${lot.lot_code}`,
      });
    }

    await refreshSnapshot();
    showToast(`Đã nhập +${cleanQty} thùng vào lô ${lot.lot_code}.`);
  };

  const handleStocktakeAdjust = async (
    lotId: string,
    actualQty: number,
    isBreakage: boolean,
    reason: string
  ) => {
    const lot = lots.find((l) => l.id === lotId);
    if (!lot) {
      throw new Error('Không tìm thấy lô gạch để kiểm kê.');
    }

    const cleanActual = Math.max(0, Math.trunc(actualQty));
    const diff = cleanActual - lot.qty_on_hand;

    if (isBreakage && diff < 0) {
      const brokenBoxes = Math.abs(diff);
      const supabase = createClient();

      if (isManager) {
        const { error } = await supabase.rpc('record_breakage_and_replace', {
          p_branch_id: currentUser.branch_id,
          p_order_id: null,
          p_product_id: lot.product_id,
          p_lot_id: lot.id,
          p_qty_boxes: brokenBoxes,
          p_actor_id: currentUser.id,
          p_note: reason || `Bể vỡ tại kho lô ${lot.lot_code}`,
        });
        if (error) {
          throw new Error(formatSupabaseError(error, 'Không thể ghi nhận bể vỡ tại kho'));
        }
        await refreshSnapshot();
        showToast(`Đã ghi nhận bể vỡ -${brokenBoxes} thùng lô ${lot.lot_code} và trừ chi phí vận hành.`);
        return;
      }

      if (cleanActual < lot.qty_reserved) {
        throw new Error(
          `Tồn thực tế (${cleanActual}) không thể thấp hơn số lượng đang giữ cho đơn (${lot.qty_reserved} thùng).`
        );
      }

      const { error: lotError } = await supabase
        .from('tile_lots')
        .update({ qty_on_hand: cleanActual })
        .eq('id', lot.id);
      if (lotError) {
        throw new Error(formatSupabaseError(lotError, 'Không thể cập nhật tồn kho bể vỡ'));
      }

      const { error: txError } = await supabase.from('inventory_transactions').insert({
        branch_id: currentUser.branch_id,
        product_id: lot.product_id,
        lot_id: lot.id,
        tx_type: 'breakage_out',
        qty_boxes: -brokenBoxes,
        performed_by: currentUser.id,
        note: reason || `Bể vỡ tại kho lô ${lot.lot_code}`,
      });
      if (txError) {
        throw new Error(formatSupabaseError(txError, 'Không thể ghi thẻ kho bể vỡ'));
      }

      await supabase.from('audit_logs').insert({
        branch_id: currentUser.branch_id,
        actor_id: currentUser.id,
        action: 'WAREHOUSE_STOCKTAKE_BREAKAGE',
        table_name: 'tile_lots',
        record_id: lot.id,
        new_data: { qty_on_hand: cleanActual, broken_boxes: brokenBoxes },
        reason: reason || `Thủ kho báo bể vỡ ${brokenBoxes} thùng lô ${lot.lot_code}`,
      });

      await refreshSnapshot();
      showToast(`Đã cập nhật hao hụt bể vỡ lô ${lot.lot_code} vào thẻ kho.`);
      return;
    }

    await bulkImportTileLotsRpc(
      currentUser.branch_id,
      'overwrite',
      [
        {
          product_id: lot.product_id,
          lot_code: lot.lot_code,
          shade_tone: lot.shade_tone,
          qty: cleanActual,
        },
      ],
      currentUser.id,
      reason || `Kiểm kê thực tế lô ${lot.lot_code}`
    );

    await refreshSnapshot();
    showToast(`Đã cập nhật kiểm kê lô ${lot.lot_code} (${diff >= 0 ? `+${diff}` : diff} thùng).`);
  };

  const handleDriverAcceptOrder = async (orderId: string) => {
    await driverAcceptOrderRpc(orderId, currentUser.id);
    await refreshSnapshot();
    showToast('Đã nhận đơn đi giao.');
  };

  const handleDriverPod = async (orderId: string, payload: DriverPodConfirmPayload) => {
    const imageUrl = await uploadPodImage(orderId, payload.imageBlob, currentUser.branch_id);
    await driverConfirmDeliveryRpc({
      orderId,
      driverId: currentUser.id,
      imageUrl,
      gpsLat: payload.gpsLat,
      gpsLng: payload.gpsLng,
      gpsAccuracyM: payload.gpsAccuracyM,
      locationText: payload.locationText,
      codCollectedAmount: payload.codCollectedAmount,
      codPaymentMethod: payload.codPaymentMethod,
      hasBreakage: payload.hasBreakage,
      breakageNote: payload.breakageNote || null,
      capturedAt: payload.capturedAt,
    });
    await refreshSnapshot();
    showToast('Đã lưu ảnh POD & cập nhật trạng thái Đã giao hàng.');
  };

  const handleReviewAdjustmentRequest = async (requestId: string, approved: boolean) => {
    await approveAdjustmentRequestRpc(requestId, currentUser.id, approved);
    await refreshSnapshot();
    showToast(
      approved
        ? 'Đã duyệt phiếu điều chỉnh và cập nhật tồn kho / tài chính.'
        : 'Đã từ chối phiếu yêu cầu điều chỉnh.'
    );
  };

  const handleCollectDebt = async (input: CollectDebtPayload) => {
    await collectCustomerDebtRpc({
      branchId: currentUser.branch_id,
      orderId: input.orderId ?? null,
      customerId: input.customerId ?? null,
      amount: input.amount,
      paymentMethod: input.paymentMethod,
      actorId: currentUser.id,
      note: input.note,
    });
    await refreshSnapshot();
    showToast(`Đã ghi nhận thu nợ ${formatVnd(input.amount)}.`);
  };

  const handleRecordExpense = async (input: RecordOperatingExpensePayload) => {
    await recordOperatingExpenseRpc({
      branchId: currentUser.branch_id,
      expenseType: input.expenseType,
      amount: input.amount,
      description: input.description,
      actorId: currentUser.id,
      paymentMethod: input.paymentMethod,
      expenseDate: input.expenseDate,
    });
    await refreshSnapshot();
    showToast(`Đã ghi nhận chi phí vận hành ${formatVnd(input.amount)}.`);
  };

  const handleUpdateStaff = async (staffId: string, patch: StaffProfilePatch) => {
    await updateStaffProfile(staffId, patch);
    await refreshSnapshot();
    showToast('Đã cập nhật hồ sơ nhân sự chi nhánh.');
  };

  const openImportForMode = (mode: ImportMode) => {
    setImportModalMode(mode);
    setImportModalOpen(true);
    setMobileMoreOpen(false);
  };

  const handleSelectQrForSale = (productId: string, lotId: string) => {
    setQrScannerOpen(false);
    setQrSalesSelection({ productId, lotId, seq: Date.now() });
    setSelectedTab('sales');
    const prod = products.find((p) => p.id === productId);
    const lot = lots.find((l) => l.id === lotId);
    showToast(`Đã điền ${prod?.sku || 'mã gạch'} (${lot?.lot_code || 'lô'}) vào form lên đơn.`);
  };

  const handleSelectQrForWarehouse = (lotId: string) => {
    const lot = lots.find((l) => l.id === lotId);
    setQrScannerOpen(false);
    if (lot) {
      setQrWarehouseLotSelection({ lotId: lot.id, lotCode: lot.lot_code, seq: Date.now() });
    }
    setSelectedTab('warehouse');
    showToast(`Đã mở tab Kho cho lô ${lot?.lot_code || ''}.`);
  };

  const handleOpenQrLabel = (product: TileProduct, lot: TileLot) => {
    setQrLabelTarget({ product, lot });
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F8FAFC]">
      <header className="no-print bg-white border-b border-slate-200 sticky top-0 z-40">
        <div className="max-w-7xl mx-auto px-4 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2 bg-slate-900 rounded-lg text-white shrink-0">
              <Layers className="w-5 h-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="font-bold text-sm text-slate-900 truncate">
                {branch?.name || 'Chi nhánh Kho Thủ Đức'}
              </div>
              <div className="text-xs text-slate-500 font-mono truncate">
                Mã chi nhánh: {branch?.code || 'Đang tải'}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleManualRefresh}
              disabled={refreshing}
              aria-label="Đồng bộ dữ liệu mới nhất"
              title="Đồng bộ dữ liệu mới nhất"
              className="min-h-[44px] min-w-[44px] px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw
                className={`w-4 h-4 shrink-0 ${refreshing ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span className="hidden lg:inline">Làm mới</span>
            </button>

            {canUseQrScanner && (
              <button
                type="button"
                onClick={() => setQrScannerOpen(true)}
                className="hidden md:inline-flex min-h-[44px] px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 items-center gap-1.5 cursor-pointer"
              >
                <QrCode className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Quét QR</span>
              </button>
            )}

            <div className="text-right hidden sm:block px-1">
              <div className="text-xs font-semibold text-slate-900">{currentUser.full_name}</div>
              <div className="text-[11px] text-slate-500">{ROLE_LABELS[currentUser.role]}</div>
            </div>

            <button
              type="button"
              onClick={handleSignOut}
              className="min-h-[44px] inline-flex items-center gap-1.5 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer"
            >
              <LogOut className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">Đăng xuất</span>
            </button>
          </div>
        </div>

        {/* Desktop Tab Bar */}
        <nav
          aria-label="Điều hướng phân hệ chi nhánh"
          className="hidden md:flex max-w-7xl mx-auto px-4 gap-1 overflow-x-auto border-t border-slate-100"
        >
          {allowedTabs.sales && (
            <button
              type="button"
              onClick={() => openTab('sales')}
              className={`min-h-[44px] px-4 py-2 text-xs font-semibold flex items-center gap-2 border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
                activeTab === 'sales'
                  ? 'border-slate-900 text-slate-900'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <ShoppingCart className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Bán hàng & Đơn hàng</span>
            </button>
          )}

          {allowedTabs.debt && (
            <button
              type="button"
              onClick={() => openTab('debt')}
              className={`min-h-[44px] px-4 py-2 text-xs font-semibold flex items-center gap-2 border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
                activeTab === 'debt'
                  ? 'border-slate-900 text-slate-900'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <Wallet className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Công nợ</span>
            </button>
          )}

          {allowedTabs.warehouse && (
            <button
              type="button"
              onClick={() => openTab('warehouse')}
              className={`min-h-[44px] px-4 py-2 text-xs font-semibold flex items-center gap-2 border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
                activeTab === 'warehouse'
                  ? 'border-slate-900 text-slate-900'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <Warehouse className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Kho & Lô màu</span>
            </button>
          )}

          {allowedTabs.driver && (
            <button
              type="button"
              onClick={() => openTab('driver')}
              className={`min-h-[44px] px-4 py-2 text-xs font-semibold flex items-center gap-2 border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
                activeTab === 'driver'
                  ? 'border-slate-900 text-slate-900'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <Truck className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Giao hàng & Ảnh POD</span>
            </button>
          )}

          {allowedTabs.staff && (
            <button
              type="button"
              onClick={() => openTab('staff')}
              className={`min-h-[44px] px-4 py-2 text-xs font-semibold flex items-center gap-2 border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
                activeTab === 'staff'
                  ? 'border-slate-900 text-slate-900'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <Users className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Nhân sự</span>
            </button>
          )}

          {allowedTabs.manager_report && (
            <button
              type="button"
              onClick={() => openTab('manager_report')}
              className={`min-h-[44px] px-4 py-2 text-xs font-semibold flex items-center gap-2 border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
                activeTab === 'manager_report'
                  ? 'border-slate-900 text-slate-900'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <BarChart3 className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Báo cáo Trưởng CN</span>
            </button>
          )}
        </nav>
      </header>

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="no-print fixed bottom-20 md:bottom-5 left-4 right-4 sm:left-auto sm:right-5 z-50 bg-slate-900 text-white px-4 py-3 rounded-lg flex items-center gap-2 text-xs border border-slate-700"
        >
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
          <span className="flex-1">{toast}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            aria-label="Đóng thông báo"
            className="text-slate-300 hover:text-white cursor-pointer p-1"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      <main className="no-print flex-1 max-w-7xl w-full mx-auto p-4 sm:p-6 pb-24 md:pb-6">
        {activeTab === 'sales' && allowedTabs.sales && (
          <SalesOrderWorkspace
            currentUser={currentUser}
            products={products}
            lots={lots}
            orders={orders}
            customers={customers}
            adjustmentRequests={adjustmentRequests}
            onCreateOrder={handleCreateOrder}
            onCreateAdjustmentRequest={handleCreateAdjustmentRequest}
            onAddExtraToOrder={isManager ? handleAddExtraToOrder : undefined}
            onRecordBreakage={isManager ? handleRecordBreakage : undefined}
            onProcessReturn80={isManager ? handleProcessReturn80 : undefined}
            onOpenPrintSheet={(ord) => setPrintOrder(ord)}
            onOpenQrScanner={() => setQrScannerOpen(true)}
            onOpenImportModal={() => openImportForMode('customers')}
            qrSelection={qrSalesSelection}
          />
        )}

        {activeTab === 'debt' && allowedTabs.debt && (
          <DebtWorkspace
            currentUser={currentUser}
            orders={orders}
            customers={customers}
            staffList={staffList}
            onCollectDebt={handleCollectDebt}
          />
        )}

        {activeTab === 'warehouse' && allowedTabs.warehouse && (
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
            onOpenImportModal={() => openImportForMode('products')}
            onOpenQrScanner={() => setQrScannerOpen(true)}
            onOpenQrLabel={handleOpenQrLabel}
            qrLotSelection={qrWarehouseLotSelection}
          />
        )}

        {activeTab === 'driver' && allowedTabs.driver && (
          <DriverPodWorkspace
            currentUser={currentUser}
            orders={orders}
            products={products}
            drivers={drivers}
            onAcceptOrder={handleDriverAcceptOrder}
            onConfirmDelivery={handleDriverPod}
          />
        )}

        {activeTab === 'staff' && allowedTabs.staff && (
          <StaffWorkspace
            staffList={staffList}
            branchId={currentUser.branch_id}
            currentUserId={currentUser.id}
            onUpdateStaff={handleUpdateStaff}
          />
        )}

        {activeTab === 'manager_report' && allowedTabs.manager_report && (
          <ManagerReportWorkspace
            staffList={staffList}
            products={products}
            orders={orders}
            expenses={expenses}
            returns={returns}
            cashflow={cashflow}
            auditLogs={auditLogs}
            customers={customers}
            adjustmentRequests={adjustmentRequests}
            onReviewAdjustmentRequest={handleReviewAdjustmentRequest}
            onRecordExpense={handleRecordExpense}
            onOpenDebtTab={() => openTab('debt')}
          />
        )}
      </main>

      {/* Mobile "Thêm" Popover Drawer cho Trưởng chi nhánh */}
      {isManager && mobileMoreOpen && (
        <div
          className="no-print fixed inset-0 z-40 bg-slate-900/35 md:hidden"
          onClick={() => setMobileMoreOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Mở rộng chức năng quản lý"
            onClick={(e) => e.stopPropagation()}
            className="fixed bottom-[calc(58px+env(safe-area-inset-bottom))] right-3 left-3 bg-white rounded-xl border border-slate-200 p-2 space-y-1"
          >
            <button
              type="button"
              onClick={() => openTab('driver')}
              className={`w-full min-h-[44px] px-3.5 rounded-lg text-sm font-semibold flex items-center gap-3 cursor-pointer ${
                activeTab === 'driver'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-800 hover:bg-slate-100'
              }`}
            >
              <Truck className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Giao hàng POD</span>
            </button>
            <button
              type="button"
              onClick={() => openTab('staff')}
              className={`w-full min-h-[44px] px-3.5 rounded-lg text-sm font-semibold flex items-center gap-3 cursor-pointer ${
                activeTab === 'staff'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-800 hover:bg-slate-100'
              }`}
            >
              <Users className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Nhân sự</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMobileMoreOpen(false);
                setQrScannerOpen(true);
              }}
              className="w-full min-h-[44px] px-3.5 rounded-lg text-sm font-semibold text-slate-800 hover:bg-slate-100 flex items-center gap-3 cursor-pointer"
            >
              <QrCode className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Quét QR</span>
            </button>
            <button
              type="button"
              onClick={() => openImportForMode('products')}
              className="w-full min-h-[44px] px-3.5 rounded-lg text-sm font-semibold text-slate-800 hover:bg-slate-100 flex items-center gap-3 cursor-pointer"
            >
              <FileSpreadsheet className="w-4 h-4 text-emerald-700 shrink-0" aria-hidden="true" />
              <span>Nhập Excel/PDF</span>
            </button>
          </div>
        </div>
      )}

      {/* Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Điều hướng nhanh trên điện thoại"
        className="no-print fixed bottom-0 inset-x-0 z-40 bg-white border-t border-slate-200 md:hidden pb-[env(safe-area-inset-bottom)]"
      >
        {isManager && (
          <div className="grid grid-cols-5">
            <button
              type="button"
              onClick={() => openTab('sales')}
              className={`min-h-[56px] px-1 py-1.5 flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold cursor-pointer ${
                activeTab === 'sales' ? 'text-slate-900 bg-slate-100' : 'text-slate-500'
              }`}
            >
              <ShoppingCart className="w-5 h-5 shrink-0" aria-hidden="true" />
              <span className="truncate max-w-full">Bán hàng</span>
            </button>
            <button
              type="button"
              onClick={() => openTab('debt')}
              className={`min-h-[56px] px-1 py-1.5 flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold cursor-pointer ${
                activeTab === 'debt' ? 'text-slate-900 bg-slate-100' : 'text-slate-500'
              }`}
            >
              <Wallet className="w-5 h-5 shrink-0" aria-hidden="true" />
              <span className="truncate max-w-full">Công nợ</span>
            </button>
            <button
              type="button"
              onClick={() => openTab('warehouse')}
              className={`min-h-[56px] px-1 py-1.5 flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold cursor-pointer ${
                activeTab === 'warehouse' ? 'text-slate-900 bg-slate-100' : 'text-slate-500'
              }`}
            >
              <Warehouse className="w-5 h-5 shrink-0" aria-hidden="true" />
              <span className="truncate max-w-full">Kho</span>
            </button>
            <button
              type="button"
              onClick={() => openTab('manager_report')}
              className={`min-h-[56px] px-1 py-1.5 flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold cursor-pointer ${
                activeTab === 'manager_report'
                  ? 'text-slate-900 bg-slate-100'
                  : 'text-slate-500'
              }`}
            >
              <BarChart3 className="w-5 h-5 shrink-0" aria-hidden="true" />
              <span className="truncate max-w-full">Báo cáo</span>
            </button>
            <button
              type="button"
              aria-expanded={mobileMoreOpen}
              onClick={() => setMobileMoreOpen((prev) => !prev)}
              className={`min-h-[56px] px-1 py-1.5 flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold cursor-pointer ${
                mobileMoreOpen || activeTab === 'driver' || activeTab === 'staff'
                  ? 'text-slate-900 bg-slate-100'
                  : 'text-slate-500'
              }`}
            >
              <MoreHorizontal className="w-5 h-5 shrink-0" aria-hidden="true" />
              <span className="truncate max-w-full">Thêm</span>
            </button>
          </div>
        )}

        {currentUser.role === 'sales' && (
          <div className="grid grid-cols-3">
            <button
              type="button"
              onClick={() => openTab('sales')}
              className={`min-h-[56px] px-2 py-1.5 flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold cursor-pointer ${
                activeTab === 'sales' ? 'text-slate-900 bg-slate-100' : 'text-slate-500'
              }`}
            >
              <ShoppingCart className="w-5 h-5 shrink-0" aria-hidden="true" />
              <span>Đơn hàng</span>
            </button>
            <button
              type="button"
              onClick={() => openTab('debt')}
              className={`min-h-[56px] px-2 py-1.5 flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold cursor-pointer ${
                activeTab === 'debt' ? 'text-slate-900 bg-slate-100' : 'text-slate-500'
              }`}
            >
              <Wallet className="w-5 h-5 shrink-0" aria-hidden="true" />
              <span>Công nợ</span>
            </button>
            <button
              type="button"
              onClick={() => setQrScannerOpen(true)}
              className="min-h-[56px] px-2 py-1.5 flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold text-slate-700 cursor-pointer"
            >
              <QrCode className="w-5 h-5 shrink-0" aria-hidden="true" />
              <span>Quét QR</span>
            </button>
          </div>
        )}

        {currentUser.role === 'warehouse' && (
          <div className="grid grid-cols-2">
            <button
              type="button"
              onClick={() => openTab('warehouse')}
              className={`min-h-[56px] px-2 py-1.5 flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold cursor-pointer ${
                activeTab === 'warehouse' ? 'text-slate-900 bg-slate-100' : 'text-slate-500'
              }`}
            >
              <Warehouse className="w-5 h-5 shrink-0" aria-hidden="true" />
              <span>Kho & Lô</span>
            </button>
            <button
              type="button"
              onClick={() => setQrScannerOpen(true)}
              className="min-h-[56px] px-2 py-1.5 flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold text-slate-700 cursor-pointer"
            >
              <QrCode className="w-5 h-5 shrink-0" aria-hidden="true" />
              <span>Quét QR</span>
            </button>
          </div>
        )}

        {currentUser.role === 'driver' && (
          <div className="grid grid-cols-1">
            <button
              type="button"
              onClick={() => openTab('driver')}
              className="min-h-[56px] px-2 py-1.5 flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold text-slate-900 bg-slate-100 cursor-pointer"
            >
              <Truck className="w-5 h-5 shrink-0" aria-hidden="true" />
              <span>Giao hàng POD</span>
            </button>
          </div>
        )}
      </nav>

      {/* Modals tích hợp */}
      <ImportDataModal
        isOpen={importModalOpen}
        onClose={() => setImportModalOpen(false)}
        userRole={currentUser.role}
        branchId={currentUser.branch_id}
        products={products}
        lots={lots}
        customers={customers}
        currentUserId={currentUser.id}
        initialMode={importModalMode}
        onImportSuccess={async () => {
          await refreshSnapshot();
          showToast('Đã nhập dữ liệu từ Excel/PDF lên Supabase thành công.');
        }}
      />

      <OrderPrintSheet
        order={printOrder}
        branch={branch}
        products={products}
        lots={lots}
        onClose={() => setPrintOrder(null)}
      />

      <QrLabelModal
        target={qrLabelTarget}
        branchName={branch?.name || 'Kho Thủ Đức'}
        onClose={() => setQrLabelTarget(null)}
      />

      <QrScannerModal
        isOpen={qrScannerOpen}
        onClose={() => setQrScannerOpen(false)}
        products={products}
        lots={lots}
        userRole={currentUser.role}
        onSelectForSale={
          allowedTabs.sales ? handleSelectQrForSale : undefined
        }
        onSelectForWarehouse={
          allowedTabs.warehouse ? handleSelectQrForWarehouse : undefined
        }
      />
    </div>
  );
}
