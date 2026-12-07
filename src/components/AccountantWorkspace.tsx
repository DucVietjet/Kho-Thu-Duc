'use client';

import { useMemo, useState } from 'react';
import {
  BranchExpense,
  BranchExpenseType,
  Customer,
  EXPENSE_REQUEST_STATUS_LABELS,
  EXPENSE_TYPE_LABELS,
  ExpenseRequest,
  Order,
  PaymentMethod,
  TAX_STATUS_LABELS,
  TAX_TYPE_LABELS,
  TaxRecord,
  TaxStatus,
  TaxType,
  UserProfile,
} from '@/types/domain';
import { formatVND } from '@/lib/demo-data';
import {
  AlertCircle,
  Banknote,
  Building2,
  Calculator,
  Check,
  CheckCircle2,
  ClipboardCheck,
  FileSpreadsheet,
  Landmark,
  Pencil,
  Plus,
  PlusCircle,
  Receipt,
  Search,
  Trash2,
  X,
} from 'lucide-react';

type AccountantSubTab = 'expense_approvals' | 'stores' | 'taxes';

export interface RecordOperatingExpensePayload {
  expenseType: BranchExpenseType;
  amount: number;
  description: string;
  paymentMethod: PaymentMethod;
  expenseDate: string;
}

const OPERATING_EXPENSE_TYPES: Exclude<BranchExpenseType, 'breakage'>[] = [
  'delivery_fuel',
  'loading_labor',
  'utilities',
  'commission',
  'other',
];

const EXPENSE_PAYMENT_OPTIONS: {
  value: Exclude<PaymentMethod, 'card'>;
  label: string;
  icon: typeof Banknote;
}[] = [
  { value: 'cash', label: 'Tiền mặt', icon: Banknote },
  { value: 'bank_transfer', label: 'Chuyển khoản', icon: Landmark },
];

export interface SaveStoreFormPayload {
  customerId?: string;
  name: string;
  phone: string;
  address?: string;
  tax_code?: string;
  contact_name?: string;
  assigned_sales_id?: string | null;
  is_active?: boolean;
}

export interface SaveTaxFormPayload {
  taxId?: string;
  period_key: string;
  tax_type: TaxType;
  tax_rate: number;
  taxable_amount: number;
  tax_amount: number;
  status: TaxStatus;
  reference_code?: string;
  note?: string;
  due_date?: string;
}

interface AccountantWorkspaceProps {
  staffList: UserProfile[];
  customers: Customer[];
  orders: Order[];
  expenses?: BranchExpense[];
  taxRecords: TaxRecord[];
  expenseRequests: ExpenseRequest[];
  canManageStoresAndTax: boolean;
  onReviewExpenseRequest: (
    requestId: string,
    approved: boolean,
    reviewNote?: string
  ) => Promise<void> | void;
  onRecordExpense?: (input: RecordOperatingExpensePayload) => Promise<void> | void;
  onSaveCustomer: (input: SaveStoreFormPayload) => Promise<void> | void;
  onDeleteCustomer: (customerId: string) => Promise<'deleted' | 'archived' | void>;
  onOpenImportCustomers?: () => void;
  onSaveTaxRecord: (input: SaveTaxFormPayload) => Promise<void> | void;
  onDeleteTaxRecord: (taxId: string) => Promise<void> | void;
}

function getLocalTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getCurrentMonthKey(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

function toLocalMonthKey(dateStr: string): string {
  const dateOnly = /^(\d{4})-(\d{2})(?:-\d{2})?$/.exec(dateStr.trim());
  if (dateOnly) return `${dateOnly[1]}-${dateOnly[2]}`;
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export default function AccountantWorkspace({
  staffList,
  customers,
  orders,
  expenses = [],
  taxRecords,
  expenseRequests,
  canManageStoresAndTax,
  onReviewExpenseRequest,
  onRecordExpense,
  onSaveCustomer,
  onDeleteCustomer,
  onOpenImportCustomers,
  onSaveTaxRecord,
  onDeleteTaxRecord,
}: AccountantWorkspaceProps) {
  const [subTab, setSubTab] = useState<AccountantSubTab>('expense_approvals');

  // Duyệt chi nhân sự
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});
  const [reviewingReqId, setReviewingReqId] = useState<string | null>(null);
  const [reqActionError, setReqActionError] = useState<string | null>(null);

  // Form Ghi nhận Chi phí vận hành trực tiếp (chuyển từ Báo cáo sang Kế toán)
  const [expenseType, setExpenseType] =
    useState<Exclude<BranchExpenseType, 'breakage'>>('delivery_fuel');
  const [expenseAmountInput, setExpenseAmountInput] = useState('');
  const [expenseDate, setExpenseDate] = useState(() => getLocalTodayIso());
  const [expenseMethod, setExpenseMethod] = useState<'cash' | 'bank_transfer'>('cash');
  const [expenseDescription, setExpenseDescription] = useState('');
  const [savingExpense, setSavingExpense] = useState(false);
  const [expenseError, setExpenseError] = useState<string | null>(null);
  const [expenseSuccess, setExpenseSuccess] = useState<string | null>(null);

  // Quản lý danh sách Cửa hàng
  const [storeSearch, setStoreSearch] = useState('');
  const [storeStatusFilter, setStoreStatusFilter] = useState<'all' | 'active' | 'archived'>('all');
  const [storeNotice, setStoreNotice] = useState<string | null>(null);
  const [storeError, setStoreError] = useState<string | null>(null);
  const [deletingStoreId, setDeletingStoreId] = useState<string | null>(null);

  const [storeModalOpen, setStoreModalOpen] = useState(false);
  const [editingStore, setEditingStore] = useState<Customer | null>(null);
  const [storeName, setStoreName] = useState('');
  const [storePhone, setStorePhone] = useState('');
  const [storeContactName, setStoreContactName] = useState('');
  const [storeTaxCode, setStoreTaxCode] = useState('');
  const [storeAddress, setStoreAddress] = useState('');
  const [storeAssignedSalesId, setStoreAssignedSalesId] = useState('');
  const [storeIsActive, setStoreIsActive] = useState(true);
  const [savingStore, setSavingStore] = useState(false);

  // Quản lý Thuế
  const [taxPeriodPreview, setTaxPeriodPreview] = useState<string>(() => getCurrentMonthKey());
  const [taxError, setTaxError] = useState<string | null>(null);
  const [taxModalOpen, setTaxModalOpen] = useState(false);
  const [editingTax, setEditingTax] = useState<TaxRecord | null>(null);
  const [taxPeriodKey, setTaxPeriodKey] = useState(() => getCurrentMonthKey());
  const [taxType, setTaxType] = useState<TaxType>('vat_out');
  const [taxRateInput, setTaxRateInput] = useState('10');
  const [taxableInput, setTaxableInput] = useState('0');
  const [taxAmountInput, setTaxAmountInput] = useState('0');
  const [taxStatus, setTaxStatus] = useState<TaxStatus>('draft');
  const [taxDueDate, setTaxDueDate] = useState(() => getLocalTodayIso());
  const [taxRefCode, setTaxRefCode] = useState('');
  const [taxNote, setTaxNote] = useState('');
  const [savingTax, setSavingTax] = useState(false);
  const [busyTaxId, setBusyTaxId] = useState<string | null>(null);

  const salesStaff = useMemo(
    () => staffList.filter((s) => s.role === 'sales' || s.role === 'branch_manager'),
    [staffList]
  );
  const staffById = useMemo(
    () => new Map(staffList.map((s) => [s.id, s])),
    [staffList]
  );

  const pendingExpenseRequests = useMemo(
    () => expenseRequests.filter((r) => r.status === 'pending'),
    [expenseRequests]
  );
  const processedExpenseRequests = useMemo(
    () => expenseRequests.filter((r) => r.status !== 'pending'),
    [expenseRequests]
  );

  const filteredStores = useMemo(() => {
    const q = storeSearch.trim().toLowerCase();
    return customers.filter((c) => {
      const isActive = c.is_active !== false;
      if (storeStatusFilter === 'active' && !isActive) return false;
      if (storeStatusFilter === 'archived' && isActive) return false;
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        (c.tax_code || '').toLowerCase().includes(q) ||
        (c.contact_name || '').toLowerCase().includes(q) ||
        (c.address || '').toLowerCase().includes(q)
      );
    });
  }, [customers, storeSearch, storeStatusFilter]);

  const deliveredRevenueInTaxMonth = useMemo(() => {
    let storeRev = 0;
    let consumerRev = 0;
    for (const o of orders) {
      if (o.status !== 'delivered') continue;
      if (toLocalMonthKey(o.created_at) !== taxPeriodPreview) continue;
      if (o.invoice_type === 'consumer') {
        consumerRev += o.total_amount;
      } else {
        storeRev += o.total_amount;
      }
    }
    return {
      storeRev,
      consumerRev,
      totalRev: storeRev + consumerRev,
    };
  }, [orders, taxPeriodPreview]);

  const handleSubmitExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onRecordExpense || !canManageStoresAndTax) return;
    setExpenseError(null);
    setExpenseSuccess(null);

    const amount = Math.round(Number(expenseAmountInput) || 0);
    if (amount <= 0) {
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
        amount,
        description: expenseDescription.trim(),
        paymentMethod: expenseMethod,
        expenseDate: expenseDate || getLocalTodayIso(),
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

  const taxSummary = useMemo(() => {
    let unpaidTotal = 0;
    let paidTotal = 0;
    for (const t of taxRecords) {
      if (t.status === 'paid') {
        paidTotal += t.tax_amount;
      } else {
        unpaidTotal += t.tax_amount;
      }
    }
    return { unpaidTotal, paidTotal };
  }, [taxRecords]);

  const handleReviewRequest = async (requestId: string, approved: boolean) => {
    if (!canManageStoresAndTax) return;
    setReqActionError(null);
    setReviewingReqId(requestId);
    try {
      await onReviewExpenseRequest(requestId, approved, reviewNotes[requestId]);
      setReviewNotes((prev) => {
        const next = { ...prev };
        delete next[requestId];
        return next;
      });
    } catch (err) {
      setReqActionError(
        err instanceof Error ? err.message : 'Không thể xử lý yêu cầu chi.'
      );
    } finally {
      setReviewingReqId(null);
    }
  };

  const openCreateStoreModal = () => {
    setEditingStore(null);
    setStoreName('');
    setStorePhone('');
    setStoreContactName('');
    setStoreTaxCode('');
    setStoreAddress('');
    setStoreAssignedSalesId('');
    setStoreIsActive(true);
    setStoreError(null);
    setStoreModalOpen(true);
  };

  const openEditStoreModal = (c: Customer) => {
    setEditingStore(c);
    setStoreName(c.name);
    setStorePhone(c.phone);
    setStoreContactName(c.contact_name || '');
    setStoreTaxCode(c.tax_code || '');
    setStoreAddress(c.address || '');
    setStoreAssignedSalesId(c.assigned_sales_id || '');
    setStoreIsActive(c.is_active !== false);
    setStoreError(null);
    setStoreModalOpen(true);
  };

  const handleSaveStoreSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageStoresAndTax) return;
    setStoreError(null);
    setStoreNotice(null);

    setSavingStore(true);
    try {
      await onSaveCustomer({
        customerId: editingStore?.id,
        name: storeName.trim(),
        phone: storePhone.trim(),
        contact_name: storeContactName.trim(),
        tax_code: storeTaxCode.trim(),
        address: storeAddress.trim(),
        assigned_sales_id: storeAssignedSalesId || null,
        is_active: storeIsActive,
      });
      setStoreModalOpen(false);
      setStoreNotice(
        editingStore
          ? `Đã cập nhật thông tin cửa hàng "${storeName.trim()}".`
          : `Đã thêm cửa hàng mới "${storeName.trim()}".`
      );
    } catch (err) {
      setStoreError(
        err instanceof Error ? err.message : 'Không thể lưu thông tin cửa hàng.'
      );
    } finally {
      setSavingStore(false);
    }
  };

  const handleDeleteStoreClick = async (c: Customer) => {
    if (!canManageStoresAndTax) return;
    const confirmed = window.confirm(
      `Bạn muốn xóa cửa hàng "${c.name}" (${c.phone})? Nếu cửa hàng đã phát sinh đơn hàng hoặc công nợ, hệ thống sẽ chuyển sang trạng thái Ngừng giao dịch.`
    );
    if (!confirmed) return;

    setStoreError(null);
    setStoreNotice(null);
    setDeletingStoreId(c.id);
    try {
      const outcome = await onDeleteCustomer(c.id);
      if (outcome === 'archived') {
        setStoreNotice(`Cửa hàng "${c.name}" đã có lịch sử đơn/nợ nên đã chuyển sang Ngừng giao dịch.`);
      } else {
        setStoreNotice(`Đã xóa cửa hàng "${c.name}".`);
      }
    } catch (err) {
      setStoreError(
        err instanceof Error ? err.message : 'Không thể xóa cửa hàng.'
      );
    } finally {
      setDeletingStoreId(null);
    }
  };

  const openCreateTaxModal = (prefillVatOut?: boolean) => {
    setEditingTax(null);
    setTaxPeriodKey(taxPeriodPreview);
    setTaxType(prefillVatOut ? 'vat_out' : 'vat_out');
    const rate = prefillVatOut ? 8 : 10;
    const taxable = prefillVatOut ? deliveredRevenueInTaxMonth.totalRev : 0;
    setTaxRateInput(String(rate));
    setTaxableInput(String(taxable));
    setTaxAmountInput(String(Math.round((taxable * rate) / 100)));
    setTaxStatus('draft');
    setTaxDueDate(getLocalTodayIso());
    setTaxRefCode('');
    setTaxNote(
      prefillVatOut
        ? `Tổng hợp doanh thu hóa đơn Cửa hàng (${formatVND(
            deliveredRevenueInTaxMonth.storeRev
          )}) + Người tiêu dùng (${formatVND(deliveredRevenueInTaxMonth.consumerRev)})`
        : ''
    );
    setTaxError(null);
    setTaxModalOpen(true);
  };

  const openEditTaxModal = (t: TaxRecord) => {
    setEditingTax(t);
    setTaxPeriodKey(t.period_key);
    setTaxType(t.tax_type);
    setTaxRateInput(String(t.tax_rate));
    setTaxableInput(String(t.taxable_amount));
    setTaxAmountInput(String(t.tax_amount));
    setTaxStatus(t.status);
    setTaxDueDate(t.due_date || getLocalTodayIso());
    setTaxRefCode(t.reference_code || '');
    setTaxNote(t.note || '');
    setTaxError(null);
    setTaxModalOpen(true);
  };

  const recalculateTaxAmount = (nextRateStr: string, nextTaxableStr: string) => {
    const rate = Math.max(0, Number(nextRateStr) || 0);
    const taxable = Math.max(0, Number(nextTaxableStr) || 0);
    setTaxAmountInput(String(Math.round((taxable * rate) / 100)));
  };

  const handleSaveTaxSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageStoresAndTax) return;
    setTaxError(null);
    setSavingTax(true);
    try {
      await onSaveTaxRecord({
        taxId: editingTax?.id,
        period_key: taxPeriodKey.trim(),
        tax_type: taxType,
        tax_rate: Math.max(0, Number(taxRateInput) || 0),
        taxable_amount: Math.max(0, Math.round(Number(taxableInput) || 0)),
        tax_amount: Math.max(0, Math.round(Number(taxAmountInput) || 0)),
        status: taxStatus,
        due_date: taxDueDate || undefined,
        reference_code: taxRefCode.trim(),
        note: taxNote.trim(),
      });
      setTaxModalOpen(false);
    } catch (err) {
      setTaxError(
        err instanceof Error ? err.message : 'Không thể lưu hồ sơ thuế.'
      );
    } finally {
      setSavingTax(false);
    }
  };

  const handleQuickTaxStatus = async (t: TaxRecord, nextStatus: TaxStatus) => {
    if (!canManageStoresAndTax) return;
    setTaxError(null);
    setBusyTaxId(t.id);
    try {
      await onSaveTaxRecord({
        taxId: t.id,
        period_key: t.period_key,
        tax_type: t.tax_type,
        tax_rate: t.tax_rate,
        taxable_amount: t.taxable_amount,
        tax_amount: t.tax_amount,
        status: nextStatus,
        due_date: t.due_date,
        reference_code: t.reference_code,
        note: t.note,
      });
    } catch (err) {
      setTaxError(
        err instanceof Error ? err.message : 'Không thể cập nhật trạng thái thuế.'
      );
    } finally {
      setBusyTaxId(null);
    }
  };

  const handleDeleteTaxClick = async (t: TaxRecord) => {
    if (!canManageStoresAndTax) return;
    if (!window.confirm(`Xóa tờ khai ${TAX_TYPE_LABELS[t.tax_type]} kỳ ${t.period_key}?`)) {
      return;
    }
    setTaxError(null);
    setBusyTaxId(t.id);
    try {
      await onDeleteTaxRecord(t.id);
    } catch (err) {
      setTaxError(
        err instanceof Error ? err.message : 'Không thể xóa hồ sơ thuế.'
      );
    } finally {
      setBusyTaxId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Thanh chuyển phân hệ Kế toán */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#31C3E3] text-slate-950 flex items-center justify-center shrink-0">
            <Calculator className="w-5 h-5" aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Nghiệp vụ Kế toán Chi nhánh
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Duyệt chi nhân sự, quản lý danh sách Cửa hàng đối tác và kê khai Thuế
            </p>
          </div>
        </div>

        <div role="tablist" aria-label="Phân hệ Kế toán" className="flex flex-wrap gap-2">
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'expense_approvals'}
            onClick={() => setSubTab('expense_approvals')}
            className={`min-h-[44px] px-4 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
              subTab === 'expense_approvals'
                ? 'bg-[#31C3E3] text-slate-950'
                : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
          >
            <ClipboardCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Duyệt chi & Chi phí ({pendingExpenseRequests.length})</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'stores'}
            onClick={() => setSubTab('stores')}
            className={`min-h-[44px] px-4 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
              subTab === 'stores'
                ? 'bg-[#31C3E3] text-slate-950'
                : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
          >
            <Building2 className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Danh sách Cửa hàng ({customers.length})</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'taxes'}
            onClick={() => setSubTab('taxes')}
            className={`min-h-[44px] px-4 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
              subTab === 'taxes'
                ? 'bg-[#31C3E3] text-slate-950'
                : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
          >
            <Receipt className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Thuế & Kê khai ({taxRecords.length})</span>
          </button>
        </div>
      </div>

      {/* SUB-TAB 1: DUYỆT CHI NHÂN SỰ & GHI NHẬN CHI PHÍ VẬN HÀNH */}
      {subTab === 'expense_approvals' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <section className="lg:col-span-7 bg-white rounded-xl border border-slate-200 p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="font-bold text-sm text-slate-900">
                    Yêu cầu chi từ Nhân sự chờ duyệt ({pendingExpenseRequests.length})
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Khi Kế toán bấm Duyệt chi, hệ thống tự động hạch toán vào Chi phí vận hành & Sổ Dòng tiền
                  </p>
                </div>
              </div>

              {reqActionError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-lg border border-red-300 bg-red-50 p-3 text-xs text-red-800"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" aria-hidden="true" />
                  <span>{reqActionError}</span>
                </div>
              )}

              {pendingExpenseRequests.length === 0 ? (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-8 text-center text-xs text-slate-500">
                  Hiện không có đề nghị chi nào đang chờ Kế toán phê duyệt.
                </div>
              ) : (
                <div className="space-y-3">
                  {pendingExpenseRequests.map((req) => {
                    const isBusy = reviewingReqId === req.id;
                    return (
                      <article
                        key={req.id}
                        className="rounded-xl border border-[#99E2F3] bg-[#ECFBFE]/40 p-4 space-y-3"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="px-2.5 py-0.5 rounded border border-[#99E2F3] bg-white text-xs font-semibold text-[#0C4A6E]">
                                {EXPENSE_TYPE_LABELS[req.expense_type]}
                              </span>
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-slate-200 bg-white text-xs text-slate-700">
                                {req.payment_method === 'cash' ? (
                                  <Banknote className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
                                ) : (
                                  <Landmark className="w-3.5 h-3.5 text-[#0E7490]" aria-hidden="true" />
                                )}
                                {req.payment_method === 'cash' ? 'Tiền mặt' : 'Chuyển khoản'}
                              </span>
                              <span className="text-xs font-mono tabular-nums text-slate-500">
                                Ngày: {req.expense_date}
                              </span>
                            </div>
                            <div className="text-sm font-semibold text-slate-900">
                              {req.description}
                            </div>
                            <div className="text-xs text-slate-600">
                              Người đề nghị: <strong>{req.requested_by_name || 'Nhân sự chi nhánh'}</strong>
                            </div>
                          </div>

                          <div className="text-right font-mono tabular-nums">
                            <div className="text-xs text-slate-500">Số tiền đề nghị</div>
                            <div className="text-lg font-bold text-slate-900">
                              {formatVND(req.amount)}
                            </div>
                          </div>
                        </div>

                        <div className="flex flex-col sm:flex-row gap-2 pt-2 border-t border-slate-200">
                          <input
                            type="text"
                            value={reviewNotes[req.id] ?? ''}
                            onChange={(e) =>
                              setReviewNotes((prev) => ({
                                ...prev,
                                [req.id]: e.target.value,
                              }))
                            }
                            disabled={isBusy || !canManageStoresAndTax}
                            placeholder="Ghi chú duyệt / lý do từ chối (tùy chọn)..."
                            className="flex-1 min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 text-xs"
                          />
                          <div className="flex gap-2">
                            <button
                              type="button"
                              disabled={isBusy || !canManageStoresAndTax}
                              onClick={() => handleReviewRequest(req.id, false)}
                              className="min-h-[44px] px-4 rounded-lg border border-red-300 bg-white hover:bg-red-50 text-red-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                            >
                              <X className="w-4 h-4 shrink-0" aria-hidden="true" />
                              <span>Từ chối</span>
                            </button>
                            <button
                              type="button"
                              disabled={isBusy || !canManageStoresAndTax}
                              onClick={() => handleReviewRequest(req.id, true)}
                              className="min-h-[44px] px-4 rounded-lg bg-[#31C3E3] hover:bg-[#22B3D3] text-slate-950 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                            >
                              <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
                              <span>{isBusy ? 'Đang duyệt...' : 'Duyệt chi & Ghi sổ'}</span>
                            </button>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Form Ghi nhận Chi phí vận hành trực tiếp */}
            <section
              aria-labelledby="accountant-record-expense-heading"
              className="lg:col-span-5 bg-white rounded-xl border border-slate-200 p-5 space-y-4"
            >
              <div className="flex items-center gap-2">
                <PlusCircle className="w-5 h-5 text-slate-700 shrink-0" aria-hidden="true" />
                <div>
                  <h3
                    id="accountant-record-expense-heading"
                    className="font-bold text-sm text-slate-900"
                  >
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
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" aria-hidden="true" />
                  <span>{expenseError}</span>
                </div>
              )}

              {expenseSuccess && (
                <div
                  role="status"
                  className="flex items-start gap-2 rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-xs text-emerald-800"
                >
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" aria-hidden="true" />
                  <span>{expenseSuccess}</span>
                </div>
              )}

              <form onSubmit={handleSubmitExpense} className="space-y-3">
                <div>
                  <label
                    htmlFor="acc-expense-type-select"
                    className="block text-xs font-medium text-slate-700"
                  >
                    Loại chi phí
                  </label>
                  <select
                    id="acc-expense-type-select"
                    value={expenseType}
                    disabled={savingExpense}
                    onChange={(e) =>
                      setExpenseType(e.target.value as Exclude<BranchExpenseType, 'breakage'>)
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
                      htmlFor="acc-expense-amount-input"
                      className="block text-xs font-medium text-slate-700"
                    >
                      Số tiền (VNĐ)
                    </label>
                    <input
                      id="acc-expense-amount-input"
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
                      htmlFor="acc-expense-date-input"
                      className="block text-xs font-medium text-slate-700"
                    >
                      Ngày chi
                    </label>
                    <input
                      id="acc-expense-date-input"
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
                    {EXPENSE_PAYMENT_OPTIONS.map((opt) => {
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
                    htmlFor="acc-expense-description-input"
                    className="block text-xs font-medium text-slate-700"
                  >
                    Nội dung chi phí *
                  </label>
                  <input
                    id="acc-expense-description-input"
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
                  disabled={savingExpense || !onRecordExpense || !canManageStoresAndTax}
                  className="w-full min-h-[44px] rounded-lg bg-[#31C3E3] hover:bg-[#22B3D3] disabled:bg-slate-200 disabled:text-slate-500 text-slate-950 text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:cursor-not-allowed"
                >
                  <PlusCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{savingExpense ? 'Đang lưu chi phí...' : 'Ghi nhận chi phí'}</span>
                </button>
              </form>
            </section>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Lịch sử Yêu cầu chi đã duyệt / từ chối */}
            <section className="bg-white rounded-xl border border-slate-200 overflow-hidden">
              <div className="p-4 border-b border-slate-200 font-bold text-sm text-slate-900">
                Lịch sử Yêu cầu chi đã xử lý ({processedExpenseRequests.length})
              </div>
              {processedExpenseRequests.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500">
                  Chưa có đề nghị chi nào được xử lý.
                </div>
              ) : (
                <div className="divide-y divide-slate-100 max-h-80 overflow-y-auto">
                  {processedExpenseRequests.map((req) => (
                    <div
                      key={req.id}
                      className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                    >
                      <div className="space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`px-2 py-0.5 rounded border font-semibold ${
                              req.status === 'approved'
                                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                                : 'bg-red-50 border-red-200 text-red-700'
                            }`}
                          >
                            {EXPENSE_REQUEST_STATUS_LABELS[req.status]}
                          </span>
                          <span className="font-semibold text-slate-900">
                            {EXPENSE_TYPE_LABELS[req.expense_type]}
                          </span>
                          <span className="text-slate-500 font-mono tabular-nums">
                            {req.expense_date}
                          </span>
                        </div>
                        <div className="text-slate-700">{req.description}</div>
                        <div className="text-slate-500">
                          Đề nghị: {req.requested_by_name || 'NV'} | Kế toán:{' '}
                          {req.reviewed_by_name || 'Kế toán'}
                          {req.review_note ? ` — "${req.review_note}"` : ''}
                        </div>
                      </div>
                      <div className="font-mono tabular-nums font-bold text-sm text-slate-900 shrink-0">
                        {formatVND(req.amount)}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Sổ Chi phí vận hành đã ghi nhận */}
            <section className="bg-white rounded-xl border border-slate-200 overflow-hidden">
              <div className="p-4 border-b border-slate-200 font-bold text-sm text-slate-900">
                Sổ Chi phí vận hành Chi nhánh ({expenses.length})
              </div>
              {expenses.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500">
                  Chưa có khoản chi phí vận hành nào được ghi nhận.
                </div>
              ) : (
                <div className="divide-y divide-slate-100 max-h-80 overflow-y-auto">
                  {expenses.slice(0, 40).map((ex) => (
                    <div
                      key={ex.id}
                      className="p-4 flex items-start justify-between gap-3 text-xs"
                    >
                      <div className="space-y-0.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="px-2 py-0.5 rounded border border-slate-200 bg-slate-50 font-semibold text-slate-800">
                            {EXPENSE_TYPE_LABELS[ex.expense_type]}
                          </span>
                          <span className="font-mono tabular-nums text-slate-500">
                            {ex.expense_date}
                          </span>
                        </div>
                        <div className="text-slate-700">{ex.description}</div>
                      </div>
                      <div className="font-mono tabular-nums font-bold text-red-700 shrink-0">
                        -{formatVND(ex.amount)}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      )}

      {/* SUB-TAB 2: QUẢN LÝ DANH SÁCH CỬA HÀNG */}
      {subTab === 'stores' && (
        <section className="space-y-4">
          <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 flex-1">
              <div className="relative flex-1 min-w-[220px]">
                <Search
                  className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  value={storeSearch}
                  onChange={(e) => setStoreSearch(e.target.value)}
                  placeholder="Tìm cửa hàng theo tên, SĐT, mã số thuế, địa chỉ..."
                  className="w-full min-h-[44px] pl-9 pr-3 rounded-lg border border-slate-300 text-xs"
                />
              </div>
              <select
                value={storeStatusFilter}
                onChange={(e) =>
                  setStoreStatusFilter(e.target.value as 'all' | 'active' | 'archived')
                }
                aria-label="Lọc trạng thái cửa hàng"
                className="min-h-[44px] rounded-lg border border-slate-300 px-3 text-xs bg-white cursor-pointer"
              >
                <option value="all">Tất cả cửa hàng ({customers.length})</option>
                <option value="active">Đang hợp tác</option>
                <option value="archived">Ngừng giao dịch</option>
              </select>
            </div>

            {canManageStoresAndTax && (
              <div className="flex flex-wrap gap-2">
                {onOpenImportCustomers && (
                  <button
                    type="button"
                    onClick={onOpenImportCustomers}
                    className="min-h-[44px] px-3.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <FileSpreadsheet className="w-4 h-4 shrink-0 text-[#0E7490]" aria-hidden="true" />
                    <span>Nhập Cửa hàng Excel/PDF</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={openCreateStoreModal}
                  className="min-h-[44px] px-4 rounded-lg bg-[#31C3E3] hover:bg-[#22B3D3] text-slate-950 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Thêm Cửa hàng</span>
                </button>
              </div>
            )}
          </div>

          {storeNotice && (
            <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-800">
              <div className="flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" aria-hidden="true" />
                <span>{storeNotice}</span>
              </div>
              <button
                type="button"
                onClick={() => setStoreNotice(null)}
                className="font-semibold hover:underline cursor-pointer"
              >
                Đóng
              </button>
            </div>
          )}

          {storeError && (
            <div
              role="alert"
              className="rounded-lg border border-red-300 bg-red-50 px-3.5 py-2.5 text-xs text-red-800"
            >
              {storeError}
            </div>
          )}

          {filteredStores.length === 0 ? (
            <div className="bg-white rounded-xl border border-slate-200 p-8 text-center text-sm text-slate-500">
              Chưa có cửa hàng nào khớp bộ lọc hiện tại.
            </div>
          ) : (
            <>
              {/* Mobile Cards (< 768px) */}
              <div className="md:hidden space-y-3">
                {filteredStores.map((c) => {
                  const active = c.is_active !== false;
                  const rep = c.assigned_sales_id
                    ? staffById.get(c.assigned_sales_id)?.full_name
                    : undefined;
                  const isBusy = deletingStoreId === c.id;
                  return (
                    <article
                      key={c.id}
                      className={`bg-white rounded-xl border p-4 space-y-2.5 text-xs ${
                        active ? 'border-slate-200' : 'border-slate-200 bg-slate-50/70'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <h4 className="font-bold text-sm text-slate-900">{c.name}</h4>
                          <div className="font-mono tabular-nums text-slate-600 mt-0.5">
                            {c.phone}
                            {c.contact_name ? ` — LH: ${c.contact_name}` : ''}
                          </div>
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded border font-semibold shrink-0 ${
                            active
                              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                              : 'bg-slate-100 border-slate-300 text-slate-600'
                          }`}
                        >
                          {active ? 'Đang hợp tác' : 'Ngừng GD'}
                        </span>
                      </div>
                      {c.tax_code && (
                        <div className="font-mono text-slate-600">MST: {c.tax_code}</div>
                      )}
                      {c.address && <div className="text-slate-600">Đ/c: {c.address}</div>}
                      <div className="flex items-center justify-between pt-2 border-t border-slate-100">
                        <span className="text-slate-500">
                          NVKD: <strong className="text-slate-800">{rep || 'Chưa gán'}</strong>
                        </span>
                        <span className="font-mono tabular-nums font-bold text-slate-900">
                          Nợ: {formatVND(c.debt_balance)}
                        </span>
                      </div>
                      {canManageStoresAndTax && (
                        <div className="flex justify-end gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => openEditStoreModal(c)}
                            className="min-h-[44px] px-3 rounded-lg border border-slate-300 bg-white text-slate-700 font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Sửa</span>
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleDeleteStoreClick(c)}
                            className="min-h-[44px] px-3 rounded-lg border border-red-200 bg-red-50 text-red-700 font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Xóa</span>
                          </button>
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>

              {/* Desktop Table (>= 768px) */}
              <div className="hidden md:block bg-white rounded-xl border border-slate-200 overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left border-collapse">
                    <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                      <tr>
                        <th className="py-3.5 px-4">Tên Cửa hàng & Liên hệ</th>
                        <th className="py-3.5 px-4">Mã số thuế & Địa chỉ</th>
                        <th className="py-3.5 px-4">NVKD phụ trách</th>
                        <th className="py-3.5 px-4 text-right">Công nợ hiện tại</th>
                        <th className="py-3.5 px-4">Trạng thái</th>
                        {canManageStoresAndTax && (
                          <th className="py-3.5 px-4 text-right">Thao tác</th>
                        )}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs">
                      {filteredStores.map((c) => {
                        const active = c.is_active !== false;
                        const rep = c.assigned_sales_id
                          ? staffById.get(c.assigned_sales_id)?.full_name
                          : undefined;
                        const isBusy = deletingStoreId === c.id;
                        return (
                          <tr
                            key={c.id}
                            className={active ? 'hover:bg-slate-50' : 'bg-slate-50/70'}
                          >
                            <td className="py-3 px-4">
                              <div className="font-bold text-slate-900 text-sm">{c.name}</div>
                              <div className="font-mono tabular-nums text-slate-600 mt-0.5">
                                {c.phone}
                                {c.contact_name ? ` — ${c.contact_name}` : ''}
                              </div>
                            </td>
                            <td className="py-3 px-4">
                              <div className="font-mono text-slate-800">
                                {c.tax_code ? `MST: ${c.tax_code}` : 'Chưa có MST'}
                              </div>
                              <div className="text-slate-500 mt-0.5 max-w-xs truncate">
                                {c.address || 'Chưa cập nhật địa chỉ'}
                              </div>
                            </td>
                            <td className="py-3 px-4 text-slate-700">
                              {rep || <span className="text-slate-400">Chưa gán</span>}
                            </td>
                            <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-slate-900">
                              {formatVND(c.debt_balance)}
                            </td>
                            <td className="py-3 px-4">
                              <span
                                className={`px-2 py-0.5 rounded border font-semibold ${
                                  active
                                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                                    : 'bg-slate-100 border-slate-300 text-slate-600'
                                }`}
                              >
                                {active ? 'Đang hợp tác' : 'Ngừng GD'}
                              </span>
                            </td>
                            {canManageStoresAndTax && (
                              <td className="py-3 px-4 text-right">
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => openEditStoreModal(c)}
                                    className="min-h-[38px] px-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 font-semibold inline-flex items-center gap-1 cursor-pointer"
                                  >
                                    <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                                    <span>Sửa</span>
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => handleDeleteStoreClick(c)}
                                    className="min-h-[38px] px-2.5 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                                    <span>Xóa</span>
                                  </button>
                                </div>
                              </td>
                            )}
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

      {/* SUB-TAB 3: QUẢN LÝ THUẾ & KÊ KHAI */}
      {subTab === 'taxes' && (
        <section className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* Tổng hợp VAT từ hóa đơn đã giao */}
            <div className="lg:col-span-8 bg-white rounded-xl border border-[#99E2F3] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-bold text-sm text-slate-900">
                    Ước tính Doanh thu Kê khai VAT từ Đơn hàng Đã giao
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Phân tách theo loại Hóa đơn Cửa hàng và Hóa đơn Người tiêu dùng
                  </p>
                </div>
                <input
                  type="month"
                  aria-label="Chọn tháng tính VAT"
                  value={taxPeriodPreview}
                  onChange={(e) => setTaxPeriodPreview(e.target.value)}
                  className="min-h-[44px] rounded-lg border border-slate-300 px-3 text-xs font-mono"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div className="rounded-lg bg-[#ECFBFE] border border-[#99E2F3] p-3">
                  <div className="text-[#0C4A6E]">Hóa đơn Cửa hàng</div>
                  <div className="text-base font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                    {formatVND(deliveredRevenueInTaxMonth.storeRev)}
                  </div>
                </div>
                <div className="rounded-lg bg-slate-50 border border-slate-200 p-3">
                  <div className="text-slate-600">Hóa đơn Người tiêu dùng</div>
                  <div className="text-base font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                    {formatVND(deliveredRevenueInTaxMonth.consumerRev)}
                  </div>
                </div>
                <div className="rounded-lg bg-emerald-50 border border-emerald-200 p-3">
                  <div className="text-emerald-800">Tổng DT tính VAT ({taxPeriodPreview})</div>
                  <div className="text-base font-bold font-mono tabular-nums text-emerald-900 mt-0.5">
                    {formatVND(deliveredRevenueInTaxMonth.totalRev)}
                  </div>
                </div>
              </div>

              {canManageStoresAndTax && (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => openCreateTaxModal(true)}
                    className="min-h-[44px] px-4 rounded-lg bg-[#31C3E3] hover:bg-[#22B3D3] text-slate-950 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>Lập tờ khai VAT tháng {taxPeriodPreview}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openCreateTaxModal(false)}
                    className="min-h-[44px] px-3.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>Thêm khoản Thuế khác</span>
                  </button>
                </div>
              )}
            </div>

            <div className="lg:col-span-4 bg-white rounded-xl border border-slate-200 p-4 flex flex-col justify-between gap-3">
              <div>
                <div className="text-xs text-slate-500 font-medium">
                  Thuế chưa nộp (Nháp / Đã kê khai)
                </div>
                <div className="text-2xl font-bold font-mono tabular-nums text-amber-700 mt-1">
                  {formatVND(taxSummary.unpaidTotal)}
                </div>
              </div>
              <div className="pt-3 border-t border-slate-100">
                <div className="text-xs text-slate-500 font-medium">Thuế đã nộp NSNN</div>
                <div className="text-xl font-bold font-mono tabular-nums text-emerald-700 mt-0.5">
                  {formatVND(taxSummary.paidTotal)}
                </div>
              </div>
            </div>
          </div>

          {taxError && (
            <div
              role="alert"
              className="rounded-lg border border-red-300 bg-red-50 px-3.5 py-2.5 text-xs text-red-800"
            >
              {taxError}
            </div>
          )}

          {taxRecords.length === 0 ? (
            <div className="bg-white rounded-xl border border-slate-200 p-8 text-center text-sm text-slate-500">
              Chưa có hồ sơ kê khai thuế nào.
            </div>
          ) : (
            <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left border-collapse">
                  <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                    <tr>
                      <th className="py-3.5 px-4">Kỳ & Loại thuế</th>
                      <th className="py-3.5 px-4 text-right">Giá trị chịu thuế</th>
                      <th className="py-3.5 px-4 text-right">Thuế suất</th>
                      <th className="py-3.5 px-4 text-right">Tiền thuế</th>
                      <th className="py-3.5 px-4">Trạng thái</th>
                      {canManageStoresAndTax && (
                        <th className="py-3.5 px-4 text-right">Thao tác</th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {taxRecords.map((t) => {
                      const isBusy = busyTaxId === t.id;
                      return (
                        <tr key={t.id} className="hover:bg-slate-50">
                          <td className="py-3 px-4">
                            <div className="font-bold text-slate-900">
                              <span className="font-mono">{t.period_key}</span> —{' '}
                              {TAX_TYPE_LABELS[t.tax_type]}
                            </div>
                            <div className="text-slate-500 mt-0.5">
                              {t.reference_code ? `Số CT: ${t.reference_code} | ` : ''}
                              {t.due_date ? `Hạn nộp: ${t.due_date}` : ''}
                              {t.note ? ` | ${t.note}` : ''}
                            </div>
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums">
                            {formatVND(t.taxable_amount)}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums">
                            {t.tax_rate}%
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-slate-900">
                            {formatVND(t.tax_amount)}
                          </td>
                          <td className="py-3 px-4">
                            <span
                              className={`px-2 py-0.5 rounded border font-semibold ${
                                t.status === 'paid'
                                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                                  : t.status === 'declared'
                                    ? 'bg-[#ECFBFE] border-[#99E2F3] text-[#0C4A6E]'
                                    : 'bg-amber-50 border-amber-200 text-amber-800'
                              }`}
                            >
                              {TAX_STATUS_LABELS[t.status]}
                            </span>
                          </td>
                          {canManageStoresAndTax && (
                            <td className="py-3 px-4 text-right">
                              <div className="inline-flex flex-wrap justify-end gap-1.5">
                                {t.status === 'draft' && (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => handleQuickTaxStatus(t, 'declared')}
                                    className="min-h-[36px] px-2.5 rounded border border-[#99E2F3] bg-[#ECFBFE] text-[#0C4A6E] font-semibold cursor-pointer"
                                  >
                                    Kê khai
                                  </button>
                                )}
                                {t.status !== 'paid' && (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => handleQuickTaxStatus(t, 'paid')}
                                    className="min-h-[36px] px-2.5 rounded border border-emerald-200 bg-emerald-50 text-emerald-800 font-semibold cursor-pointer"
                                  >
                                    Đã nộp
                                  </button>
                                )}
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => openEditTaxModal(t)}
                                  className="min-h-[36px] px-2 rounded border border-slate-300 bg-white text-slate-700 cursor-pointer"
                                  aria-label="Sửa tờ khai thuế"
                                >
                                  <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                                </button>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => handleDeleteTaxClick(t)}
                                  className="min-h-[36px] px-2 rounded border border-red-200 bg-red-50 text-red-700 cursor-pointer"
                                  aria-label="Xóa tờ khai thuế"
                                >
                                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                                </button>
                              </div>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </section>
      )}

      {/* MODAL THÊM / SỬA CỬA HÀNG */}
      {storeModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/40 flex items-center justify-center p-4"
          onClick={() => {
            if (!savingStore) setStoreModalOpen(false);
          }}
        >
          <form
            role="dialog"
            aria-modal="true"
            aria-labelledby="store-modal-title"
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSaveStoreSubmit}
            className="bg-white rounded-2xl max-w-lg w-full max-h-[90vh] overflow-y-auto p-5 space-y-4 border border-slate-300"
          >
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200">
              <h3 id="store-modal-title" className="font-bold text-slate-900">
                {editingStore ? 'Cập nhật Thông tin Cửa hàng' : 'Thêm Cửa hàng Mới'}
              </h3>
              <button
                type="button"
                onClick={() => setStoreModalOpen(false)}
                disabled={savingStore}
                className="min-h-[44px] px-3 rounded-lg text-xs font-medium text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                Đóng
              </button>
            </div>

            {storeError && (
              <div role="alert" className="rounded-lg border border-red-300 bg-red-50 p-3 text-xs text-red-800">
                {storeError}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="sm:col-span-2">
                <label htmlFor="store-name-input" className="block font-medium text-slate-700">
                  Tên Cửa hàng *
                </label>
                <input
                  id="store-name-input"
                  required
                  value={storeName}
                  onChange={(e) => setStoreName(e.target.value)}
                  disabled={savingStore}
                  placeholder="VD: Cửa hàng VLXD Hoàng Gia"
                  className="w-full min-h-[44px] mt-1 rounded-lg border border-slate-300 px-3 text-sm"
                />
              </div>

              <div>
                <label htmlFor="store-phone-input" className="block font-medium text-slate-700">
                  Số điện thoại *
                </label>
                <input
                  id="store-phone-input"
                  required
                  value={storePhone}
                  onChange={(e) => setStorePhone(e.target.value)}
                  disabled={savingStore}
                  placeholder="0909..."
                  className="w-full min-h-[44px] mt-1 rounded-lg border border-slate-300 px-3 text-sm font-mono"
                />
              </div>

              <div>
                <label htmlFor="store-contact-input" className="block font-medium text-slate-700">
                  Người liên hệ / Chủ CH
                </label>
                <input
                  id="store-contact-input"
                  value={storeContactName}
                  onChange={(e) => setStoreContactName(e.target.value)}
                  disabled={savingStore}
                  placeholder="Anh / Chị..."
                  className="w-full min-h-[44px] mt-1 rounded-lg border border-slate-300 px-3 text-sm"
                />
              </div>

              <div>
                <label htmlFor="store-tax-code-input" className="block font-medium text-slate-700">
                  Mã số thuế (xuất HĐ)
                </label>
                <input
                  id="store-tax-code-input"
                  value={storeTaxCode}
                  onChange={(e) => setStoreTaxCode(e.target.value)}
                  disabled={savingStore}
                  placeholder="031..."
                  className="w-full min-h-[44px] mt-1 rounded-lg border border-slate-300 px-3 text-sm font-mono"
                />
              </div>

              <div>
                <label htmlFor="store-sales-rep" className="block font-medium text-slate-700">
                  NVKD phụ trách
                </label>
                <select
                  id="store-sales-rep"
                  value={storeAssignedSalesId}
                  onChange={(e) => setStoreAssignedSalesId(e.target.value)}
                  disabled={savingStore}
                  className="w-full min-h-[44px] mt-1 rounded-lg border border-slate-300 px-3 text-xs bg-white cursor-pointer"
                >
                  <option value="">-- Chưa phân bổ --</option>
                  {salesStaff.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.full_name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="store-address-input" className="block font-medium text-slate-700">
                  Địa chỉ giao hàng mặc định
                </label>
                <input
                  id="store-address-input"
                  value={storeAddress}
                  onChange={(e) => setStoreAddress(e.target.value)}
                  disabled={savingStore}
                  placeholder="Số nhà, đường, phường/xã, quận/huyện..."
                  className="w-full min-h-[44px] mt-1 rounded-lg border border-slate-300 px-3 text-sm"
                />
              </div>

              {editingStore && (
                <label className="sm:col-span-2 min-h-[44px] flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={storeIsActive}
                    onChange={(e) => setStoreIsActive(e.target.checked)}
                    disabled={savingStore}
                    className="w-4 h-4 accent-[#31C3E3]"
                  />
                  <span className="font-medium text-slate-800">
                    Đang hợp tác (cho phép chọn khi lên đơn mới)
                  </span>
                </label>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setStoreModalOpen(false)}
                disabled={savingStore}
                className="min-h-[44px] px-4 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={savingStore}
                className="min-h-[44px] px-5 rounded-lg bg-[#31C3E3] hover:bg-[#22B3D3] disabled:bg-slate-200 text-slate-950 text-xs font-semibold cursor-pointer"
              >
                {savingStore ? 'Đang lưu...' : editingStore ? 'Lưu cập nhật' : 'Thêm Cửa hàng'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL THÊM / SỬA HỒ SƠ THUẾ */}
      {taxModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/40 flex items-center justify-center p-4"
          onClick={() => {
            if (!savingTax) setTaxModalOpen(false);
          }}
        >
          <form
            role="dialog"
            aria-modal="true"
            aria-labelledby="tax-modal-title"
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSaveTaxSubmit}
            className="bg-white rounded-2xl max-w-lg w-full max-h-[90vh] overflow-y-auto p-5 space-y-4 border border-slate-300"
          >
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200">
              <h3 id="tax-modal-title" className="font-bold text-slate-900">
                {editingTax ? 'Cập nhật Tờ khai Thuế' : 'Lập Hồ sơ Thuế Mới'}
              </h3>
              <button
                type="button"
                onClick={() => setTaxModalOpen(false)}
                disabled={savingTax}
                className="min-h-[44px] px-3 rounded-lg text-xs font-medium text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                Đóng
              </button>
            </div>

            {taxError && (
              <div role="alert" className="rounded-lg border border-red-300 bg-red-50 p-3 text-xs text-red-800">
                {taxError}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label htmlFor="tax-period-input" className="block font-medium text-slate-700">
                  Kỳ kê khai *
                </label>
                <input
                  id="tax-period-input"
                  required
                  value={taxPeriodKey}
                  onChange={(e) => setTaxPeriodKey(e.target.value)}
                  disabled={savingTax}
                  placeholder="2026-12 hoặc 2026-Q4"
                  className="w-full min-h-[44px] mt-1 rounded-lg border border-slate-300 px-3 text-sm font-mono"
                />
              </div>

              <div>
                <label htmlFor="tax-type-select" className="block font-medium text-slate-700">
                  Loại thuế
                </label>
                <select
                  id="tax-type-select"
                  value={taxType}
                  onChange={(e) => setTaxType(e.target.value as TaxType)}
                  disabled={savingTax}
                  className="w-full min-h-[44px] mt-1 rounded-lg border border-slate-300 px-3 text-xs bg-white cursor-pointer"
                >
                  {(Object.keys(TAX_TYPE_LABELS) as TaxType[]).map((k) => (
                    <option key={k} value={k}>
                      {TAX_TYPE_LABELS[k]}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="tax-taxable-input" className="block font-medium text-slate-700">
                  Giá trị tính thuế (VNĐ)
                </label>
                <input
                  id="tax-taxable-input"
                  type="number"
                  min={0}
                  value={taxableInput}
                  onChange={(e) => {
                    setTaxableInput(e.target.value);
                    recalculateTaxAmount(taxRateInput, e.target.value);
                  }}
                  disabled={savingTax}
                  className="w-full min-h-[44px] mt-1 rounded-lg border border-slate-300 px-3 text-sm font-mono tabular-nums"
                />
              </div>

              <div>
                <label htmlFor="tax-rate-input" className="block font-medium text-slate-700">
                  Thuế suất (%)
                </label>
                <input
                  id="tax-rate-input"
                  type="number"
                  step="0.1"
                  min={0}
                  value={taxRateInput}
                  onChange={(e) => {
                    setTaxRateInput(e.target.value);
                    recalculateTaxAmount(e.target.value, taxableInput);
                  }}
                  disabled={savingTax}
                  className="w-full min-h-[44px] mt-1 rounded-lg border border-slate-300 px-3 text-sm font-mono tabular-nums"
                />
              </div>

              <div>
                <label htmlFor="tax-amount-input" className="block font-medium text-slate-700">
                  Số tiền thuế (VNĐ) *
                </label>
                <input
                  id="tax-amount-input"
                  type="number"
                  min={0}
                  required
                  value={taxAmountInput}
                  onChange={(e) => setTaxAmountInput(e.target.value)}
                  disabled={savingTax}
                  className="w-full min-h-[44px] mt-1 rounded-lg border border-slate-300 px-3 text-sm font-bold font-mono tabular-nums"
                />
              </div>

              <div>
                <label htmlFor="tax-status-select" className="block font-medium text-slate-700">
                  Trạng thái
                </label>
                <select
                  id="tax-status-select"
                  value={taxStatus}
                  onChange={(e) => setTaxStatus(e.target.value as TaxStatus)}
                  disabled={savingTax}
                  className="w-full min-h-[44px] mt-1 rounded-lg border border-slate-300 px-3 text-xs bg-white cursor-pointer"
                >
                  {(Object.keys(TAX_STATUS_LABELS) as TaxStatus[]).map((st) => (
                    <option key={st} value={st}>
                      {TAX_STATUS_LABELS[st]}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="tax-due-date" className="block font-medium text-slate-700">
                  Hạn nộp
                </label>
                <input
                  id="tax-due-date"
                  type="date"
                  value={taxDueDate}
                  onChange={(e) => setTaxDueDate(e.target.value)}
                  disabled={savingTax}
                  className="w-full min-h-[44px] mt-1 rounded-lg border border-slate-300 px-3 text-sm font-mono"
                />
              </div>

              <div>
                <label htmlFor="tax-ref-input" className="block font-medium text-slate-700">
                  Số chứng từ / Mã tờ khai
                </label>
                <input
                  id="tax-ref-input"
                  value={taxRefCode}
                  onChange={(e) => setTaxRefCode(e.target.value)}
                  disabled={savingTax}
                  placeholder="TK-..."
                  className="w-full min-h-[44px] mt-1 rounded-lg border border-slate-300 px-3 text-sm font-mono"
                />
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="tax-note-input" className="block font-medium text-slate-700">
                  Ghi chú kê khai
                </label>
                <input
                  id="tax-note-input"
                  value={taxNote}
                  onChange={(e) => setTaxNote(e.target.value)}
                  disabled={savingTax}
                  className="w-full min-h-[44px] mt-1 rounded-lg border border-slate-300 px-3 text-sm"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setTaxModalOpen(false)}
                disabled={savingTax}
                className="min-h-[44px] px-4 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={savingTax}
                className="min-h-[44px] px-5 rounded-lg bg-[#31C3E3] hover:bg-[#22B3D3] disabled:bg-slate-200 text-slate-950 text-xs font-semibold cursor-pointer"
              >
                {savingTax ? 'Đang lưu...' : 'Lưu hồ sơ thuế'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
