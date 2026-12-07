'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Branch,
  Order,
  ROLE_LABELS,
  ROLE_PERMISSIONS,
  TileLot,
  TileProduct,
  UserProfile,
} from '@/types/domain';
import { createClient, isSupabaseConfigured } from '@/lib/supabase/client';
import {
  addOrderAddonItemRpc,
  addOrInviteBranchStaff,
  approveAdjustmentRequestRpc,
  type BranchSnapshot,
  bulkImportTileLotsRpc,
  bulkUpsertCustomers,
  cancelBranchOrderRpc,
  collectCustomerDebtRpc,
  createAdjustmentRequest,
  createExpenseRequest,
  createOrderRpc,
  deleteBranchCustomerRpc,
  deleteOrArchiveProductRpc,
  deleteStaffInvitation,
  deleteTaxRecord,
  driverAcceptOrderRpc,
  driverConfirmDeliveryRpc,
  exportOrderRpc,
  fetchBranchesForManager,
  fetchBranchSnapshot,
  fetchCurrentUserProfile,
  formatSupabaseError,
  recordOperatingExpenseRpc,
  reviewExpenseRequestRpc,
  saveBranchCustomer,
  saveTaxRecord,
  saveTileProduct,
  setupOrUpdateBranchRpc,
  type StaffProfilePatch,
  updateStaffProfile,
  uploadBreakageImage,
  uploadPodImage,
  upsertMonthlySalesTargetsRpc,
  warehouseStocktakeAdjustRpc,
} from '@/lib/supabase/data-service';
import { normalizeVietnamPhone } from '@/lib/file-importer';
import SalesOrderWorkspace, {
  type CreateAdjustmentRequestPayload,
  type CreateSalesOrderPayload,
} from '@/components/SalesOrderWorkspace';
import DebtWorkspace, { type CollectDebtPayload } from '@/components/DebtWorkspace';
import WarehouseWorkspace, { type SaveWarehouseProductPayload } from '@/components/WarehouseWorkspace';
import DriverPodWorkspace, {
  type DriverPodConfirmPayload,
} from '@/components/DriverPodWorkspace';
import AccountantWorkspace, {
  type RecordOperatingExpensePayload,
  type SaveStoreFormPayload,
  type SaveTaxFormPayload,
} from '@/components/AccountantWorkspace';
import StaffWorkspace, { type AddStaffPayload } from '@/components/StaffWorkspace';
import ManagerReportWorkspace from '@/components/ManagerReportWorkspace';
import ExpenseRequestModal, {
  type CreateExpenseRequestPayload,
} from '@/components/ExpenseRequestModal';
import ImportDataModal, { type ImportMode } from '@/components/ImportDataModal';
import OrderPrintSheet from '@/components/OrderPrintSheet';
import QrLabelModal, { type QrLabelTarget } from '@/components/QrLabelModal';
import QrScannerModal from '@/components/QrScannerModal';
import {
  AlertCircle,
  BarChart3,
  Building2,
  Calculator,
  CheckCircle2,
  Clock,
  FileSpreadsheet,
  Layers,
  Lock,
  LogOut,
  MoreHorizontal,
  Pencil,
  QrCode,
  ReceiptText,
  RefreshCw,
  ShoppingCart,
  Truck,
  Users,
  Wallet,
  Warehouse,
  X,
} from 'lucide-react';

type TabKey =
  | 'sales'
  | 'debt'
  | 'warehouse'
  | 'driver'
  | 'accounting'
  | 'staff'
  | 'manager_report';

const EMPTY_SNAPSHOT: BranchSnapshot = {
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

function formatVnd(amount: number): string {
  return new Intl.NumberFormat('vi-VN', {
    style: 'currency',
    currency: 'VND',
    maximumFractionDigits: 0,
  }).format(amount);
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
  const [toast, setToast] = useState<{ message: string; tone: 'success' | 'warning' } | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Quản lý / thiết lập mã chi nhánh trực tiếp trên web cho Trưởng chi nhánh
  const [availableBranches, setAvailableBranches] = useState<Branch[]>([]);
  const [branchModalOpen, setBranchModalOpen] = useState(false);
  const [branchFormCode, setBranchFormCode] = useState('CN-HCM-TD');
  const [branchFormName, setBranchFormName] = useState('Chi nhánh Kho Thủ Đức');
  const [branchFormAddress, setBranchFormAddress] = useState('');
  const [branchFormPhone, setBranchFormPhone] = useState('');
  const [branchFormTarget, setBranchFormTarget] = useState('1500000000');
  const [branchFormSaving, setBranchFormSaving] = useState(false);
  const [branchFormError, setBranchFormError] = useState<string | null>(null);

  // Modals: Import Excel/PDF, In/Zalo phiếu đơn, In tem QR, Quét QR
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [importModalMode, setImportModalMode] = useState<ImportMode>('products');
  const [printOrder, setPrintOrder] = useState<Order | null>(null);
  const [qrLabelTarget, setQrLabelTarget] = useState<QrLabelTarget | null>(null);
  const [qrScannerOpen, setQrScannerOpen] = useState(false);
  const [expenseRequestModalOpen, setExpenseRequestModalOpen] = useState(false);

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

  const clearQrSalesSelection = useCallback(() => {
    setQrSalesSelection(null);
  }, []);

  const clearQrWarehouseLotSelection = useCallback(() => {
    setQrWarehouseLotSelection(null);
  }, []);

  const showToast = useCallback((message: string, tone: 'success' | 'warning' = 'success') => {
    setToast({ message, tone });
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

  useEffect(() => {
    if (!currentUser || currentUser.role !== 'branch_manager' || currentUser.branch_id) return;
    let active = true;
    void fetchBranchesForManager()
      .then((list) => {
        if (active) setAvailableBranches(list);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [currentUser]);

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
    return fetchSessionPayload().then(applySessionPayload);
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

  const refreshAfterMutation = useCallback(
    async (successMessage: string) => {
      try {
        await refreshSnapshot();
        showToast(successMessage, 'success');
      } catch {
        showToast(
          `${successMessage} (Chưa tải lại được dữ liệu mới, vui lòng bấm Làm mới)`,
          'warning'
        );
      }
    },
    [refreshSnapshot, showToast]
  );

  const handleManualRefresh = async () => {
    setRefreshing(true);
    try {
      await refreshSnapshot();
      showToast('Đã đồng bộ dữ liệu mới nhất từ Supabase.');
    } catch (err) {
      showToast(formatSupabaseError(err, 'Không thể đồng bộ lại dữ liệu'), 'warning');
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
  } = effectiveSnapshot;

  const drivers = useMemo(
    () =>
      staffList.filter(
        (s) =>
          (s.role === 'driver' || s.role === 'sales' || s.role === 'branch_manager') &&
          s.is_active !== false
      ),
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
              className="min-h-[44px] px-4 rounded-lg bg-[#31C3E3] hover:bg-[#22B3D3] text-slate-950 text-xs font-semibold cursor-pointer"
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
            className="min-h-[44px] inline-flex items-center gap-2 px-5 rounded-lg bg-[#31C3E3] hover:bg-[#22B3D3] text-slate-950 text-xs font-semibold cursor-pointer"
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
            <strong>Trưởng chi nhánh</strong> để gán chi nhánh và vai trò (NVKD, Kế toán, Thủ kho, hoặc Tài xế) trong hệ thống.
          </p>
          <button
            type="button"
            onClick={handleSignOut}
            className="min-h-[44px] inline-flex items-center justify-center gap-2 px-5 rounded-lg bg-[#31C3E3] hover:bg-[#22B3D3] text-slate-950 text-xs font-semibold cursor-pointer"
          >
            <LogOut className="w-4 h-4" aria-hidden="true" />
            <span>Đăng xuất</span>
          </button>
        </div>
      </div>
    );
  }

  if (!currentUser.branch_id) {
    const canSelfConfigureBranch = currentUser.role === 'branch_manager';

    const handleAttachOrCreateBranch = async (e: React.FormEvent) => {
      e.preventDefault();
      setBranchFormError(null);
      setBranchFormSaving(true);
      try {
        const newBranchId = await setupOrUpdateBranchRpc({
          actorId: currentUser.id,
          code: branchFormCode,
          name: branchFormName,
          address: branchFormAddress,
          phone: branchFormPhone,
          monthlyTarget: Number(branchFormTarget) || 0,
        });
        setCurrentUser((prev) => (prev ? { ...prev, branch_id: newBranchId } : prev));
        await handleRetryLoad();
        showToast(`Đã gắn chi nhánh ${branchFormCode.toUpperCase()} thành công.`);
      } catch (err) {
        setBranchFormError(formatSupabaseError(err, 'Không thể thiết lập chi nhánh'));
      } finally {
        setBranchFormSaving(false);
      }
    };

    const handleSelectExistingBranch = async (branchIdToAttach: string) => {
      setBranchFormError(null);
      setBranchFormSaving(true);
      try {
        await setupOrUpdateBranchRpc({
          actorId: currentUser.id,
          branchId: branchIdToAttach,
        });
        setCurrentUser((prev) => (prev ? { ...prev, branch_id: branchIdToAttach } : prev));
        await handleRetryLoad();
      } catch (err) {
        setBranchFormError(formatSupabaseError(err, 'Không thể chọn chi nhánh'));
      } finally {
        setBranchFormSaving(false);
      }
    };

    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-4">
        <div className="max-w-lg w-full bg-white rounded-xl border border-slate-200 p-6 space-y-5">
          <div className="flex items-start gap-3">
            <div className="p-2.5 rounded-lg bg-[#31C3E3] text-slate-950 shrink-0">
              <Building2 className="w-5 h-5" aria-hidden="true" />
            </div>
            <div className="space-y-1">
              <h2 className="text-base font-bold text-slate-900">
                {canSelfConfigureBranch ? 'Thiết lập Chi nhánh làm việc' : 'Tài khoản chưa gắn chi nhánh'}
              </h2>
              <p className="text-xs text-slate-600">
                {canSelfConfigureBranch
                  ? `Tài khoản Trưởng chi nhánh (${currentUser.email}) có thể tự nhập hoặc chọn mã chi nhánh trực tiếp tại đây.`
                  : `Hồ sơ của bạn (${currentUser.email}) chưa được gắn mã chi nhánh. Vui lòng liên hệ Trưởng chi nhánh.`}
              </p>
            </div>
          </div>

          {branchFormError && (
            <div role="alert" className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
              {branchFormError}
            </div>
          )}

          {canSelfConfigureBranch ? (
            <div className="space-y-4">
              {availableBranches.length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-slate-700">Chọn nhanh chi nhánh có sẵn</div>
                  <div className="space-y-2">
                    {availableBranches.map((b) => (
                      <button
                        key={b.id}
                        type="button"
                        disabled={branchFormSaving}
                        onClick={() => handleSelectExistingBranch(b.id)}
                        className="w-full min-h-[44px] px-3.5 py-2.5 rounded-lg border border-slate-200 hover:border-slate-400 hover:bg-slate-50 flex items-center justify-between text-left cursor-pointer disabled:opacity-50"
                      >
                        <div>
                          <div className="text-xs font-bold text-slate-900">{b.name}</div>
                          <div className="text-[11px] font-mono text-slate-500">Mã: {b.code}</div>
                        </div>
                        <span className="text-xs font-semibold text-emerald-700">Chọn</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <form onSubmit={handleAttachOrCreateBranch} className="space-y-3 border-t border-slate-100 pt-4">
                <div className="text-xs font-semibold text-slate-700">Hoặc nhập / tạo Mã chi nhánh mới</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="setup-branch-code" className="text-xs font-medium text-slate-600">
                      Mã chi nhánh
                    </label>
                    <input
                      id="setup-branch-code"
                      required
                      value={branchFormCode}
                      onChange={(e) => setBranchFormCode(e.target.value.toUpperCase())}
                      placeholder="VD: CN-HCM-TD"
                      className="w-full min-h-[44px] mt-1 rounded-lg border border-slate-300 px-3 text-sm font-mono"
                    />
                  </div>
                  <div>
                    <label htmlFor="setup-branch-name" className="text-xs font-medium text-slate-600">
                      Tên chi nhánh
                    </label>
                    <input
                      id="setup-branch-name"
                      required
                      value={branchFormName}
                      onChange={(e) => setBranchFormName(e.target.value)}
                      placeholder="VD: Chi nhánh Kho Thủ Đức"
                      className="w-full min-h-[44px] mt-1 rounded-lg border border-slate-300 px-3 text-sm"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="setup-branch-addr" className="text-xs font-medium text-slate-600">
                      Địa chỉ
                    </label>
                    <input
                      id="setup-branch-addr"
                      value={branchFormAddress}
                      onChange={(e) => setBranchFormAddress(e.target.value)}
                      placeholder="Quận Thủ Đức, TP.HCM"
                      className="w-full min-h-[44px] mt-1 rounded-lg border border-slate-300 px-3 text-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="setup-branch-phone" className="text-xs font-medium text-slate-600">
                      Số điện thoại
                    </label>
                    <input
                      id="setup-branch-phone"
                      value={branchFormPhone}
                      onChange={(e) => setBranchFormPhone(e.target.value)}
                      placeholder="0909..."
                      className="w-full min-h-[44px] mt-1 rounded-lg border border-slate-300 px-3 text-sm"
                    />
                  </div>
                </div>
                <div className="flex flex-wrap gap-2 justify-end pt-2">
                  <button
                    type="button"
                    onClick={handleSignOut}
                    className="min-h-[44px] px-4 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <LogOut className="w-4 h-4" aria-hidden="true" />
                    <span>Đăng xuất</span>
                  </button>
                  <button
                    type="submit"
                    disabled={branchFormSaving}
                    className="min-h-[44px] px-5 rounded-lg bg-[#059669] hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    {branchFormSaving ? 'Đang lưu...' : 'Lưu & Vào hệ thống'}
                  </button>
                </div>
              </form>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2 justify-end">
              <button
                type="button"
                onClick={handleRetryLoad}
                className="min-h-[44px] px-4 rounded-lg bg-[#31C3E3] hover:bg-[#22B3D3] text-slate-950 text-xs font-semibold cursor-pointer"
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
          )}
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
              className="min-h-[44px] px-4 rounded-lg bg-[#31C3E3] hover:bg-[#22B3D3] text-slate-950 text-xs font-semibold cursor-pointer"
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
    warehouse: perms.canWarehouseExportImport || perms.canViewInventory,
    driver: perms.canDeliverAndUploadPOD || isManager,
    accounting: perms.canManageStoresAndTax,
    staff: perms.canManageStaff,
    manager_report: perms.canViewExecutiveReport,
  };

  const defaultTab: TabKey =
    currentUser.role === 'warehouse'
      ? 'warehouse'
      : currentUser.role === 'driver'
        ? 'driver'
        : currentUser.role === 'accountant'
          ? 'accounting'
          : isManager
            ? 'manager_report'
            : 'sales';

  const activeTab: TabKey =
    selectedTab && allowedTabs[selectedTab] ? selectedTab : defaultTab;

  const canUseQrScanner = currentUser.role !== 'driver';

  const openTab = (tab: TabKey) => {
    if (tab !== 'sales') {
      setQrSalesSelection(null);
    }
    if (tab !== 'warehouse') {
      setQrWarehouseLotSelection(null);
    }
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

      if (existingCustomer) {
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
        resolvedCustomerId = upsertedCustomers[0]?.id ?? null;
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
      invoiceType: payload.invoiceType,
      zaloRawMessage: payload.zaloRawMessage ?? null,
      depositAmount: payload.depositAmount,
      depositPaymentMethod: payload.depositPaymentMethod,
      notes: payload.notes ?? null,
      items: payload.items,
      actorId: currentUser.id,
    });

    await refreshAfterMutation(`Đã tạo đơn ${created.order_code} và giữ kho cho Thủ kho xuất hàng.`);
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
    await refreshAfterMutation('Đã gửi phiếu yêu cầu chờ Trưởng chi nhánh duyệt.');
  };

  const handleAddExtraToOrder = async (
    orderId: string,
    productId: string,
    lotId: string,
    qtyBoxes: number
  ) => {
    const cleanBoxes = Math.trunc(qtyBoxes);
    await addOrderAddonItemRpc({
      orderId,
      productId,
      lotId,
      qtyBoxes: cleanBoxes,
      actorId: currentUser.id,
    });

    const ord = orders.find((o) => o.id === orderId);
    await refreshAfterMutation(`Đã bổ sung +${cleanBoxes} thùng vào đơn ${ord?.order_code || ''}.`);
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
    await refreshAfterMutation(`Đã xuất bù ${Math.trunc(qtyBoxes)} thùng bể vỡ và ghi nhận chi phí.`);
  };

  const handleProcessReturn80 = async (
    orderId: string,
    productId: string,
    lotId: string,
    qtyBoxes: number,
    note: string,
    feePercent = 20
  ) => {
    const ord = orders.find((o) => o.id === orderId);
    const prod = products.find((p) => p.id === productId);
    if (!ord || !prod) {
      throw new Error('Không tìm thấy đơn hàng hoặc sản phẩm để hoàn trả.');
    }

    const cleanFee = Math.min(100, Math.max(0, Number.isFinite(feePercent) ? feePercent : 20));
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
      p_fee_percent: cleanFee,
    });
    if (error) {
      throw new Error(formatSupabaseError(error, 'Không thể xử lý hoàn hàng'));
    }
    await refreshAfterMutation(
      `Đã nhập hoàn +${Math.trunc(qtyBoxes)} thùng, hoàn ${100 - cleanFee}% (khấu hao ${cleanFee}%).`
    );
  };

  const handleWarehouseExport = async (orderId: string, driverId: string | null) => {
    await exportOrderRpc(orderId, currentUser.id, driverId);
    const ord = orders.find((o) => o.id === orderId);
    const drv = driverId ? drivers.find((d) => d.id === driverId) : undefined;
    await refreshAfterMutation(
      driverId
        ? `Đã xuất kho đơn ${ord?.order_code || ''} và giao cho tài xế ${drv?.full_name || ''}.`
        : `Đã xuất kho đơn ${ord?.order_code || ''} — Mở cho tài xế tự nhận đơn.`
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

    const defaultNote =
      sourceType === 'import_transfer'
        ? `Nhập điều chuyển lô ${lot.lot_code}`
        : `Nhập từ Kho Tổng lô ${lot.lot_code}`;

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
      note || defaultNote,
      sourceType
    );

    await refreshAfterMutation(`Đã nhập +${cleanQty} đơn vị vào lô ${lot.lot_code}.`);
  };

  const handleImportNewLot = async (
    productId: string,
    lotCode: string,
    shadeTone: string,
    qtyBoxes: number,
    sourceType: 'import_purchase' | 'import_transfer',
    note: string
  ) => {
    const cleanQty = Math.trunc(qtyBoxes);
    const cleanLotCode = lotCode.trim().toUpperCase();
    const prod = products.find((p) => p.id === productId);
    if (!prod || !cleanLotCode || cleanQty <= 0) {
      throw new Error('Vui lòng chọn sản phẩm, mã lô mới và số lượng hợp lệ.');
    }

    const defaultNote =
      sourceType === 'import_transfer'
        ? `Nhập điều chuyển lô mới ${cleanLotCode} (${prod.sku})`
        : `Nhập lô mới ${cleanLotCode} (${prod.sku}) từ Kho Tổng`;

    await bulkImportTileLotsRpc(
      currentUser.branch_id,
      'add',
      [
        {
          product_id: productId,
          sku: prod.sku,
          lot_code: cleanLotCode,
          shade_tone: shadeTone || 'Tone S1 / Cal 01',
          qty: cleanQty,
        },
      ],
      currentUser.id,
      note || defaultNote,
      sourceType
    );

    await refreshAfterMutation(`Đã tạo lô ${cleanLotCode} (+${cleanQty}) cho mã ${prod.sku}.`);
  };

  const handleCancelOrder = async (orderId: string, reason?: string) => {
    await cancelBranchOrderRpc(orderId, currentUser.id, reason);
    const ord = orders.find((o) => o.id === orderId);
    await refreshAfterMutation(
      `Đã hủy đơn ${ord?.order_code || ''} và nhả tồn kho giữ chỗ.`
    );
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

    await warehouseStocktakeAdjustRpc({
      branchId: currentUser.branch_id,
      lotId,
      actualQty: cleanActual,
      isBreakage,
      actorId: currentUser.id,
      reason: reason || (isBreakage ? `Bể vỡ tại kho lô ${lot.lot_code}` : `Kiểm kê thực tế lô ${lot.lot_code}`),
    });

    await refreshAfterMutation(
      isBreakage && diff < 0
        ? `Đã ghi nhận bể vỡ ${diff} thùng lô ${lot.lot_code} và hạch toán chi phí vận hành.`
        : `Đã cập nhật kiểm kê lô ${lot.lot_code} (${diff >= 0 ? `+${diff}` : diff} thùng).`
    );
  };

  const handleSaveProduct = async (payload: SaveWarehouseProductPayload) => {
    const saved = await saveTileProduct({
      branchId: currentUser.branch_id,
      actorId: currentUser.id,
      productId: payload.productId,
      sku: payload.sku,
      name: payload.name,
      product_category: payload.product_category,
      product_group: payload.product_group,
      unit_label: payload.unit_label,
      size_label: payload.size_label,
      material: payload.material,
      surface: payload.surface,
      sqm_per_box: payload.sqm_per_box,
      pieces_per_box: payload.pieces_per_box,
      weight_kg_per_box: payload.weight_kg_per_box,
      retail_price: payload.retail_price,
      contractor_price: payload.contractor_price,
      cost_price: payload.cost_price,
      is_active: payload.is_active,
      initialLotCode: payload.initialLotCode,
      initialShadeTone: payload.initialShadeTone,
      initialQty: payload.initialQty,
    });
    await refreshAfterMutation(
      payload.productId
        ? `Đã cập nhật mã gạch ${saved.sku}.`
        : `Đã thêm mã gạch mới ${saved.sku}.`
    );
  };

  const handleDeleteProduct = async (productId: string) => {
    const target = products.find((p) => p.id === productId);
    const skuLabel = target?.sku || productId;
    const outcome = await deleteOrArchiveProductRpc(productId, currentUser.id);
    await refreshAfterMutation(
      outcome === 'deleted'
        ? `Đã xóa vĩnh viễn mã gạch ${skuLabel}.`
        : `Mã gạch ${skuLabel} đã có lịch sử giao dịch nên được chuyển sang Ngừng bán.`
    );
    return outcome;
  };

  const handleDriverAcceptOrder = async (orderId: string) => {
    const targetOrder = orders.find((o) => o.id === orderId);
    await driverAcceptOrderRpc(orderId, currentUser.id);
    await refreshAfterMutation(
      targetOrder && !targetOrder.driver_id
        ? `Đã tự nhận đơn ${targetOrder.order_code} đi giao.`
        : `Đã nhận đơn ${targetOrder?.order_code || ''} đi giao.`
    );
  };

  const handleDriverPod = async (orderId: string, payload: DriverPodConfirmPayload) => {
    const imageUrl = await uploadPodImage(orderId, payload.imageBlob, currentUser.branch_id);
    const breakageImageUrl =
      payload.hasBreakage && payload.breakageImageFile
        ? await uploadBreakageImage(orderId, payload.breakageImageFile, currentUser.branch_id)
        : null;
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
      breakageImageUrl,
      capturedAt: payload.capturedAt,
    });
    await refreshAfterMutation('Đã lưu ảnh POD & cập nhật trạng thái Đã giao hàng.');
  };

  const handleReviewAdjustmentRequest = async (requestId: string, approved: boolean) => {
    await approveAdjustmentRequestRpc(requestId, currentUser.id, approved);
    await refreshAfterMutation(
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
    await refreshAfterMutation(`Đã ghi nhận thu nợ ${formatVnd(input.amount)}.`);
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
    await refreshAfterMutation(`Đã ghi nhận chi phí vận hành ${formatVnd(input.amount)}.`);
  };

  const handleSaveMonthlyTargets = async (input: {
    targetMonth: string;
    branchTarget: number;
    salesTargets: Array<{ sales_id: string; target_amount: number }>;
  }) => {
    await upsertMonthlySalesTargetsRpc({
      branchId: currentUser.branch_id,
      actorId: currentUser.id,
      targetMonth: input.targetMonth,
      branchTarget: input.branchTarget,
      salesTargets: input.salesTargets,
    });
    await refreshAfterMutation(`Đã lưu chỉ tiêu doanh số tháng ${input.targetMonth}.`);
  };

  const handleSaveCustomer = async (input: SaveStoreFormPayload) => {
    const saved = await saveBranchCustomer({
      branchId: currentUser.branch_id,
      ...input,
    });
    await refreshAfterMutation(
      input.customerId
        ? `Đã cập nhật cửa hàng "${saved.name}".`
        : `Đã thêm cửa hàng mới "${saved.name}".`
    );
  };

  const handleDeleteCustomer = async (customerId: string) => {
    const target = customers.find((c) => c.id === customerId);
    const outcome = await deleteBranchCustomerRpc(customerId, currentUser.id);
    await refreshAfterMutation(
      outcome === 'archived'
        ? `Cửa hàng "${target?.name || ''}" đã chuyển sang Ngừng giao dịch.`
        : `Đã xóa cửa hàng "${target?.name || ''}".`
    );
    return outcome;
  };

  const handleSaveTaxRecord = async (input: SaveTaxFormPayload) => {
    const saved = await saveTaxRecord({
      branchId: currentUser.branch_id,
      actorId: currentUser.id,
      ...input,
    });
    await refreshAfterMutation(`Đã lưu tờ khai thuế kỳ ${saved.period_key}.`);
  };

  const handleDeleteTaxRecord = async (taxId: string) => {
    await deleteTaxRecord(currentUser.branch_id, taxId);
    await refreshAfterMutation('Đã xóa hồ sơ thuế.');
  };

  const handleCreateExpenseRequest = async (input: CreateExpenseRequestPayload) => {
    await createExpenseRequest({
      branchId: currentUser.branch_id,
      actorId: currentUser.id,
      ...input,
    });
    await refreshAfterMutation('Đã gửi yêu cầu chi tới Kế toán xét duyệt.');
  };

  const handleReviewExpenseRequest = async (
    requestId: string,
    approved: boolean,
    reviewNote?: string
  ) => {
    await reviewExpenseRequestRpc(requestId, currentUser.id, approved, reviewNote);
    await refreshAfterMutation(
      approved
        ? 'Đã duyệt chi và ghi nhận vào Chi phí vận hành & Dòng tiền.'
        : 'Đã từ chối yêu cầu đề nghị chi.'
    );
  };

  const handleUpdateStaff = async (staffId: string, patch: StaffProfilePatch) => {
    await updateStaffProfile(staffId, patch);
    await refreshAfterMutation('Đã cập nhật hồ sơ nhân sự chi nhánh.');
  };

  const handleAddOrInviteStaff = async (payload: AddStaffPayload) => {
    const result = await addOrInviteBranchStaff({
      branchId: currentUser.branch_id,
      actorId: currentUser.id,
      email: payload.email,
      full_name: payload.full_name,
      role: payload.role,
      phone: payload.phone,
      monthly_sales_target: payload.monthly_sales_target,
      vehicle_plate: payload.vehicle_plate,
      vehicle_capacity_kg: payload.vehicle_capacity_kg,
      invitationId: payload.invitationId,
    });

    await refreshAfterMutation(
      result.status === 'activated'
        ? `Đã kích hoạt tài khoản nhân sự ${result.email} vào chi nhánh.`
        : result.status === 'updated_invitation'
          ? `Đã cập nhật thông tin cấp quyền trước cho ${result.email}.`
          : `Đã thêm ${result.email}. Nhân sự sẽ tự vào chi nhánh khi đăng nhập Google lần đầu.`
    );

    return result;
  };

  const handleDeleteStaffInvitation = async (invitationId: string) => {
    await deleteStaffInvitation(invitationId, currentUser.id);
    await refreshAfterMutation('Đã thu hồi quyền đăng nhập cấp trước của nhân sự.');
  };

  const openImportForMode = (mode: ImportMode) => {
    setImportModalMode(mode);
    setImportModalOpen(true);
    setMobileMoreOpen(false);
  };

  const handleSelectQrForSale = (productId: string, lotId: string) => {
    setQrScannerOpen(false);
    setQrWarehouseLotSelection(null);
    setQrSalesSelection({ productId, lotId, seq: Date.now() });
    setSelectedTab('sales');
    const prod = products.find((p) => p.id === productId);
    const lot = lots.find((l) => l.id === lotId);
    showToast(`Đã điền ${prod?.sku || 'mã gạch'} (${lot?.lot_code || 'lô'}) vào form lên đơn.`);
  };

  const handleSelectQrForWarehouse = (lotId: string) => {
    const lot = lots.find((l) => l.id === lotId);
    setQrScannerOpen(false);
    setQrSalesSelection(null);
    if (lot) {
      setQrWarehouseLotSelection({ lotId: lot.id, lotCode: lot.lot_code, seq: Date.now() });
    }
    setSelectedTab('warehouse');
    showToast(`Đã mở tab Kho cho lô ${lot?.lot_code || ''}.`);
  };

  const handleOpenQrLabel = (product: TileProduct, lot: TileLot) => {
    setQrLabelTarget({ product, lot });
  };

  const pendingExpenseCount = expenseRequests.filter((r) => r.status === 'pending').length;

  return (
    <div className="min-h-screen flex flex-col bg-[#F8FAFC]">
      <header className="no-print bg-white border-b border-slate-200 sticky top-0 z-40">
        <div className="max-w-7xl mx-auto px-4 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2 bg-[#31C3E3] rounded-lg text-slate-950 shrink-0">
              <Layers className="w-5 h-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="font-bold text-sm text-slate-900 truncate">
                {branch?.name || 'Chi nhánh Kho Thủ Đức'}
              </div>
              <div className="flex items-center gap-2 text-xs text-slate-500 truncate">
                <span>Mã chi nhánh:</span>
                <span className="font-mono font-semibold text-slate-700">{branch?.code || 'Đang tải'}</span>
                {isManager && (
                  <button
                    type="button"
                    onClick={() => {
                      setBranchFormCode(branch?.code || 'CN-HCM-TD');
                      setBranchFormName(branch?.name || 'Chi nhánh Kho Thủ Đức');
                      setBranchFormAddress(branch?.address || '');
                      setBranchFormPhone(branch?.phone || '');
                      setBranchFormTarget(String(branch?.monthly_target ?? 1500000000));
                      setBranchFormError(null);
                      setBranchModalOpen(true);
                      void fetchBranchesForManager().then(setAvailableBranches).catch(() => {});
                    }}
                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-slate-300 bg-slate-50 hover:bg-slate-100 text-[11px] font-sans font-semibold text-slate-700 cursor-pointer"
                    title="Điều chỉnh mã và thông tin chi nhánh"
                  >
                    <Pencil className="w-3 h-3" aria-hidden="true" />
                    <span>Sửa mã CN</span>
                  </button>
                )}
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

            {perms.canCreateExpenseRequest && (
              <button
                type="button"
                onClick={() => setExpenseRequestModalOpen(true)}
                className="hidden sm:inline-flex min-h-[44px] px-3 rounded-lg border border-[#99E2F3] bg-[#ECFBFE] hover:bg-[#D4F4FC] text-xs font-semibold text-[#0C4A6E] items-center gap-1.5 cursor-pointer"
              >
                <ReceiptText className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Đề nghị chi</span>
              </button>
            )}

            {canUseQrScanner && (
              <button
                type="button"
                onClick={() => setQrScannerOpen(true)}
                className="hidden md:inline-flex min-h-[44px] px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 items-center gap-1.5 cursor-pointer"
              >
                <QrCode className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Tồn kho</span>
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
                  ? 'border-[#31C3E3] text-[#0E7490]'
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
                  ? 'border-[#31C3E3] text-[#0E7490]'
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
                  ? 'border-[#31C3E3] text-[#0E7490]'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <Warehouse className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{perms.canWarehouseExportImport ? 'Kho & Lô màu' : 'Tồn kho & Danh mục'}</span>
            </button>
          )}

          {allowedTabs.driver && (
            <button
              type="button"
              onClick={() => openTab('driver')}
              className={`min-h-[44px] px-4 py-2 text-xs font-semibold flex items-center gap-2 border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
                activeTab === 'driver'
                  ? 'border-[#31C3E3] text-[#0E7490]'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <Truck className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Giao hàng & Ảnh POD</span>
            </button>
          )}

          {allowedTabs.accounting && (
            <button
              type="button"
              onClick={() => openTab('accounting')}
              className={`min-h-[44px] px-4 py-2 text-xs font-semibold flex items-center gap-2 border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
                activeTab === 'accounting'
                  ? 'border-[#31C3E3] text-[#0E7490]'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <Calculator className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>
                Kế toán & Cửa hàng{pendingExpenseCount > 0 ? ` (${pendingExpenseCount})` : ''}
              </span>
            </button>
          )}

          {allowedTabs.staff && (
            <button
              type="button"
              onClick={() => openTab('staff')}
              className={`min-h-[44px] px-4 py-2 text-xs font-semibold flex items-center gap-2 border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
                activeTab === 'staff'
                  ? 'border-[#31C3E3] text-[#0E7490]'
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
                  ? 'border-[#31C3E3] text-[#0E7490]'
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
          className={`no-print fixed bottom-20 md:bottom-5 left-4 right-4 sm:left-auto sm:right-5 z-50 bg-slate-900 text-white px-4 py-2.5 rounded-lg flex items-center gap-2 text-xs border ${
            toast.tone === 'warning' ? 'border-amber-400' : 'border-slate-700'
          }`}
        >
          {toast.tone === 'warning' ? (
            <AlertCircle className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
          ) : (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
          )}
          <span className="flex-1">{toast.message}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            aria-label="Đóng thông báo"
            className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center text-slate-300 hover:text-white cursor-pointer shrink-0"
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
            returns={returns}
            customers={customers}
            adjustmentRequests={adjustmentRequests}
            monthlySalesTargets={monthlySalesTargets}
            onCreateOrder={handleCreateOrder}
            onCancelOrder={handleCancelOrder}
            onCreateAdjustmentRequest={handleCreateAdjustmentRequest}
            onReviewAdjustmentRequest={
              perms.canApproveReturnsAndBreakage ? handleReviewAdjustmentRequest : undefined
            }
            onAddExtraToOrder={handleAddExtraToOrder}
            onRecordBreakage={perms.canApproveReturnsAndBreakage ? handleRecordBreakage : undefined}
            onProcessReturn80={
              perms.canApproveReturnsAndBreakage ? handleProcessReturn80 : undefined
            }
            onOpenPrintSheet={(ord) => setPrintOrder(ord)}
            onOpenQrScanner={() => setQrScannerOpen(true)}
            qrSelection={qrSalesSelection}
            onQrSelectionConsumed={clearQrSalesSelection}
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
            readOnlyInventory={!perms.canWarehouseExportImport}
            onConfirmExport={handleWarehouseExport}
            onImportStock={handleImportStock}
            onImportNewLot={handleImportNewLot}
            onStocktakeAdjust={handleStocktakeAdjust}
            onSaveProduct={isManager ? handleSaveProduct : undefined}
            onDeleteProduct={isManager ? handleDeleteProduct : undefined}
            onOpenImportModal={() => openImportForMode('products')}
            onOpenQrScanner={() => setQrScannerOpen(true)}
            onOpenQrLabel={handleOpenQrLabel}
            qrLotSelection={qrWarehouseLotSelection}
            onQrLotSelectionConsumed={clearQrWarehouseLotSelection}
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

        {activeTab === 'accounting' && allowedTabs.accounting && (
          <AccountantWorkspace
            staffList={staffList}
            customers={customers}
            orders={orders}
            expenses={expenses}
            taxRecords={taxRecords}
            expenseRequests={expenseRequests}
            canManageStoresAndTax={perms.canManageStoresAndTax}
            onReviewExpenseRequest={handleReviewExpenseRequest}
            onRecordExpense={handleRecordExpense}
            onSaveCustomer={handleSaveCustomer}
            onDeleteCustomer={handleDeleteCustomer}
            onOpenImportCustomers={() => openImportForMode('customers')}
            onSaveTaxRecord={handleSaveTaxRecord}
            onDeleteTaxRecord={handleDeleteTaxRecord}
          />
        )}

        {activeTab === 'staff' && allowedTabs.staff && (
          <StaffWorkspace
            staffList={staffList}
            staffInvitations={staffInvitations}
            branchId={currentUser.branch_id}
            currentUserId={currentUser.id}
            onUpdateStaff={handleUpdateStaff}
            onAddStaff={isManager ? handleAddOrInviteStaff : undefined}
            onDeleteInvitation={isManager ? handleDeleteStaffInvitation : undefined}
          />
        )}

        {activeTab === 'manager_report' && allowedTabs.manager_report && (
          <ManagerReportWorkspace
            branch={branch}
            staffList={staffList}
            products={products}
            lots={lots}
            orders={orders}
            expenses={expenses}
            returns={returns}
            cashflow={cashflow}
            auditLogs={auditLogs}
            customers={customers}
            adjustmentRequests={adjustmentRequests}
            monthlySalesTargets={monthlySalesTargets}
            onReviewAdjustmentRequest={handleReviewAdjustmentRequest}
            onSaveMonthlyTargets={handleSaveMonthlyTargets}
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
              onClick={() => openTab('accounting')}
              className={`w-full min-h-[44px] px-3.5 rounded-lg text-sm font-semibold flex items-center gap-3 cursor-pointer ${
                activeTab === 'accounting'
                  ? 'bg-[#31C3E3] text-slate-950'
                  : 'text-slate-800 hover:bg-slate-100'
              }`}
            >
              <Calculator className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Kế toán & Cửa hàng</span>
            </button>
            <button
              type="button"
              onClick={() => openTab('driver')}
              className={`w-full min-h-[44px] px-3.5 rounded-lg text-sm font-semibold flex items-center gap-3 cursor-pointer ${
                activeTab === 'driver'
                  ? 'bg-[#31C3E3] text-slate-950'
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
                  ? 'bg-[#31C3E3] text-slate-950'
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
                setExpenseRequestModalOpen(true);
              }}
              className="w-full min-h-[44px] px-3.5 rounded-lg text-sm font-semibold text-slate-800 hover:bg-slate-100 flex items-center gap-3 cursor-pointer"
            >
              <ReceiptText className="w-4 h-4 shrink-0 text-[#0E7490]" aria-hidden="true" />
              <span>Đề nghị chi</span>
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
                activeTab === 'sales' ? 'text-[#0E7490] bg-[#ECFBFE]' : 'text-slate-500'
              }`}
            >
              <ShoppingCart className="w-5 h-5 shrink-0" aria-hidden="true" />
              <span className="truncate max-w-full">Bán hàng</span>
            </button>
            <button
              type="button"
              onClick={() => openTab('debt')}
              className={`min-h-[56px] px-1 py-1.5 flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold cursor-pointer ${
                activeTab === 'debt' ? 'text-[#0E7490] bg-[#ECFBFE]' : 'text-slate-500'
              }`}
            >
              <Wallet className="w-5 h-5 shrink-0" aria-hidden="true" />
              <span className="truncate max-w-full">Công nợ</span>
            </button>
            <button
              type="button"
              onClick={() => openTab('warehouse')}
              className={`min-h-[56px] px-1 py-1.5 flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold cursor-pointer ${
                activeTab === 'warehouse' ? 'text-[#0E7490] bg-[#ECFBFE]' : 'text-slate-500'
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
                  ? 'text-[#0E7490] bg-[#ECFBFE]'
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
                mobileMoreOpen ||
                activeTab === 'driver' ||
                activeTab === 'staff' ||
                activeTab === 'accounting'
                  ? 'text-[#0E7490] bg-[#ECFBFE]'
                  : 'text-slate-500'
              }`}
            >
              <MoreHorizontal className="w-5 h-5 shrink-0" aria-hidden="true" />
              <span className="truncate max-w-full">Thêm</span>
            </button>
          </div>
        )}

        {currentUser.role === 'sales' && (
          <div className="grid grid-cols-5">
            <button
              type="button"
              onClick={() => openTab('sales')}
              className={`min-h-[56px] px-1 py-1.5 flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold cursor-pointer ${
                activeTab === 'sales' ? 'text-[#0E7490] bg-[#ECFBFE]' : 'text-slate-500'
              }`}
            >
              <ShoppingCart className="w-5 h-5 shrink-0" aria-hidden="true" />
              <span className="truncate max-w-full">Đơn hàng</span>
            </button>
            <button
              type="button"
              onClick={() => openTab('debt')}
              className={`min-h-[56px] px-1 py-1.5 flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold cursor-pointer ${
                activeTab === 'debt' ? 'text-[#0E7490] bg-[#ECFBFE]' : 'text-slate-500'
              }`}
            >
              <Wallet className="w-5 h-5 shrink-0" aria-hidden="true" />
              <span className="truncate max-w-full">Công nợ</span>
            </button>
            <button
              type="button"
              onClick={() => openTab('warehouse')}
              className={`min-h-[56px] px-1 py-1.5 flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold cursor-pointer ${
                activeTab === 'warehouse' ? 'text-[#0E7490] bg-[#ECFBFE]' : 'text-slate-500'
              }`}
            >
              <Warehouse className="w-5 h-5 shrink-0" aria-hidden="true" />
              <span className="truncate max-w-full">Tồn kho</span>
            </button>
            <button
              type="button"
              onClick={() => openTab('driver')}
              className={`min-h-[56px] px-1 py-1.5 flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold cursor-pointer ${
                activeTab === 'driver' ? 'text-[#0E7490] bg-[#ECFBFE]' : 'text-slate-500'
              }`}
            >
              <Truck className="w-5 h-5 shrink-0" aria-hidden="true" />
              <span className="truncate max-w-full">Giao POD</span>
            </button>
            <button
              type="button"
              onClick={() => setExpenseRequestModalOpen(true)}
              className="min-h-[56px] px-1 py-1.5 flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold text-slate-700 cursor-pointer"
            >
              <ReceiptText className="w-5 h-5 shrink-0 text-[#0E7490]" aria-hidden="true" />
              <span className="truncate max-w-full">Đề nghị chi</span>
            </button>
          </div>
        )}

        {currentUser.role === 'accountant' && (
          <div className="grid grid-cols-4">
            <button
              type="button"
              onClick={() => openTab('accounting')}
              className={`min-h-[56px] px-1 py-1.5 flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold cursor-pointer ${
                activeTab === 'accounting' ? 'text-[#0E7490] bg-[#ECFBFE]' : 'text-slate-500'
              }`}
            >
              <Calculator className="w-5 h-5 shrink-0" aria-hidden="true" />
              <span className="truncate max-w-full">Kế toán</span>
            </button>
            <button
              type="button"
              onClick={() => openTab('debt')}
              className={`min-h-[56px] px-1 py-1.5 flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold cursor-pointer ${
                activeTab === 'debt' ? 'text-[#0E7490] bg-[#ECFBFE]' : 'text-slate-500'
              }`}
            >
              <Wallet className="w-5 h-5 shrink-0" aria-hidden="true" />
              <span className="truncate max-w-full">Công nợ</span>
            </button>
            <button
              type="button"
              onClick={() => openTab('warehouse')}
              className={`min-h-[56px] px-1 py-1.5 flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold cursor-pointer ${
                activeTab === 'warehouse' ? 'text-[#0E7490] bg-[#ECFBFE]' : 'text-slate-500'
              }`}
            >
              <Warehouse className="w-5 h-5 shrink-0" aria-hidden="true" />
              <span className="truncate max-w-full">Tồn kho</span>
            </button>
            <button
              type="button"
              onClick={() => setExpenseRequestModalOpen(true)}
              className="min-h-[56px] px-1 py-1.5 flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold text-slate-700 cursor-pointer"
            >
              <ReceiptText className="w-5 h-5 shrink-0 text-[#0E7490]" aria-hidden="true" />
              <span className="truncate max-w-full">Đề nghị chi</span>
            </button>
          </div>
        )}

        {currentUser.role === 'warehouse' && (
          <div className="grid grid-cols-3">
            <button
              type="button"
              onClick={() => openTab('warehouse')}
              className={`min-h-[56px] px-2 py-1.5 flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold cursor-pointer ${
                activeTab === 'warehouse' ? 'text-[#0E7490] bg-[#ECFBFE]' : 'text-slate-500'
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
            <button
              type="button"
              onClick={() => setExpenseRequestModalOpen(true)}
              className="min-h-[56px] px-2 py-1.5 flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold text-slate-700 cursor-pointer"
            >
              <ReceiptText className="w-5 h-5 shrink-0 text-[#0E7490]" aria-hidden="true" />
              <span>Đề nghị chi</span>
            </button>
          </div>
        )}

        {currentUser.role === 'driver' && (
          <div className="grid grid-cols-2">
            <button
              type="button"
              onClick={() => openTab('driver')}
              className="min-h-[56px] px-2 py-1.5 flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold text-[#0E7490] bg-[#ECFBFE] cursor-pointer"
            >
              <Truck className="w-5 h-5 shrink-0" aria-hidden="true" />
              <span>Giao hàng POD</span>
            </button>
            <button
              type="button"
              onClick={() => setExpenseRequestModalOpen(true)}
              className="min-h-[56px] px-2 py-1.5 flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold text-slate-700 cursor-pointer"
            >
              <ReceiptText className="w-5 h-5 shrink-0 text-[#0E7490]" aria-hidden="true" />
              <span>Đề nghị chi</span>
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
          await refreshAfterMutation('Đã nhập dữ liệu từ Excel/PDF lên Supabase thành công.');
        }}
      />

      <OrderPrintSheet
        order={printOrder}
        branch={branch}
        products={products}
        lots={lots}
        customers={customers}
        onClose={() => setPrintOrder(null)}
      />

      <ExpenseRequestModal
        isOpen={expenseRequestModalOpen}
        onClose={() => setExpenseRequestModalOpen(false)}
        currentUser={currentUser}
        expenseRequests={expenseRequests}
        onCreateExpenseRequest={handleCreateExpenseRequest}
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

      {branchModalOpen && isManager && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="branch-settings-title"
          className="fixed inset-0 z-50 bg-slate-950/40 flex items-center justify-center p-4"
        >
          <div className="bg-white rounded-xl max-w-lg w-full p-5 space-y-4 border border-slate-200 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 id="branch-settings-title" className="font-bold text-base text-slate-900">
                Chỉnh sửa / Đổi Mã Chi nhánh
              </h3>
              <button
                type="button"
                onClick={() => setBranchModalOpen(false)}
                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
                aria-label="Đóng"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            {branchFormError && (
              <div role="alert" className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                {branchFormError}
              </div>
            )}

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setBranchFormError(null);
                setBranchFormSaving(true);
                try {
                  await setupOrUpdateBranchRpc({
                    actorId: currentUser.id,
                    branchId: branch?.id || currentUser.branch_id,
                    code: branchFormCode,
                    name: branchFormName,
                    address: branchFormAddress,
                    phone: branchFormPhone,
                    monthlyTarget: Number(branchFormTarget) || 0,
                  });
                  setBranchModalOpen(false);
                  await refreshAfterMutation(`Đã cập nhật mã chi nhánh ${branchFormCode.toUpperCase()}.`);
                } catch (err) {
                  setBranchFormError(formatSupabaseError(err, 'Không thể cập nhật chi nhánh'));
                } finally {
                  setBranchFormSaving(false);
                }
              }}
              className="space-y-3"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="edit-branch-code" className="text-xs font-medium text-slate-600">
                    Mã chi nhánh
                  </label>
                  <input
                    id="edit-branch-code"
                    required
                    value={branchFormCode}
                    onChange={(e) => setBranchFormCode(e.target.value.toUpperCase())}
                    className="w-full min-h-[44px] mt-1 rounded-lg border border-slate-300 px-3 text-sm font-mono"
                  />
                </div>
                <div>
                  <label htmlFor="edit-branch-name" className="text-xs font-medium text-slate-600">
                    Tên chi nhánh
                  </label>
                  <input
                    id="edit-branch-name"
                    required
                    value={branchFormName}
                    onChange={(e) => setBranchFormName(e.target.value)}
                    className="w-full min-h-[44px] mt-1 rounded-lg border border-slate-300 px-3 text-sm"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="edit-branch-addr" className="text-xs font-medium text-slate-600">
                    Địa chỉ
                  </label>
                  <input
                    id="edit-branch-addr"
                    value={branchFormAddress}
                    onChange={(e) => setBranchFormAddress(e.target.value)}
                    className="w-full min-h-[44px] mt-1 rounded-lg border border-slate-300 px-3 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="edit-branch-phone" className="text-xs font-medium text-slate-600">
                    Số điện thoại
                  </label>
                  <input
                    id="edit-branch-phone"
                    value={branchFormPhone}
                    onChange={(e) => setBranchFormPhone(e.target.value)}
                    className="w-full min-h-[44px] mt-1 rounded-lg border border-slate-300 px-3 text-sm"
                  />
                </div>
              </div>
              <div>
                <label htmlFor="edit-branch-target" className="text-xs font-medium text-slate-600">
                  Chỉ tiêu doanh số tháng (VNĐ)
                </label>
                <input
                  id="edit-branch-target"
                  type="number"
                  min={0}
                  step={1}
                  value={branchFormTarget}
                  onChange={(e) => setBranchFormTarget(e.target.value)}
                  className="w-full min-h-[44px] mt-1 rounded-lg border border-slate-300 px-3 text-sm font-mono tabular-nums"
                />
              </div>

              <div className="flex flex-wrap gap-2 justify-end pt-2">
                <button
                  type="button"
                  onClick={() => setBranchModalOpen(false)}
                  className="min-h-[44px] px-4 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={branchFormSaving}
                  className="min-h-[44px] px-5 rounded-lg bg-[#059669] hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  {branchFormSaving ? 'Đang lưu...' : 'Lưu thông tin chi nhánh'}
                </button>
              </div>
            </form>

            {availableBranches.length > 1 && (
              <div className="border-t border-slate-200 pt-3 space-y-2">
                <div className="text-xs font-semibold text-slate-700">Chuyển sang chi nhánh khác</div>
                <div className="space-y-1.5">
                  {availableBranches
                    .filter((b) => b.id !== currentUser.branch_id)
                    .map((b) => (
                      <button
                        key={b.id}
                        type="button"
                        disabled={branchFormSaving}
                        onClick={async () => {
                          setBranchFormSaving(true);
                          try {
                            await setupOrUpdateBranchRpc({
                              actorId: currentUser.id,
                              branchId: b.id,
                            });
                            setCurrentUser((prev) => (prev ? { ...prev, branch_id: b.id } : prev));
                            setBranchModalOpen(false);
                            await handleRetryLoad();
                            showToast(`Đã chuyển sang chi nhánh ${b.code}.`);
                          } catch (err) {
                            setBranchFormError(formatSupabaseError(err, 'Không thể chuyển chi nhánh'));
                          } finally {
                            setBranchFormSaving(false);
                          }
                        }}
                        className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-200 hover:bg-slate-50 flex items-center justify-between text-left cursor-pointer"
                      >
                        <span className="text-xs font-semibold text-slate-800">
                          {b.name} ({b.code})
                        </span>
                        <span className="text-xs font-semibold text-emerald-700">Chuyển</span>
                      </button>
                    ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
