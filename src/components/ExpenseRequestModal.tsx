'use client';

import { useMemo, useState } from 'react';
import {
  BranchExpenseType,
  EXPENSE_REQUEST_STATUS_LABELS,
  EXPENSE_TYPE_LABELS,
  ExpenseRequest,
  UserProfile,
} from '@/types/domain';
import { formatVND } from '@/lib/demo-data';
import {
  AlertCircle,
  Banknote,
  CheckCircle2,
  Landmark,
  ReceiptText,
  Send,
  X,
} from 'lucide-react';

export interface CreateExpenseRequestPayload {
  expenseType: BranchExpenseType;
  amount: number;
  paymentMethod: 'cash' | 'bank_transfer';
  expenseDate: string;
  description: string;
}

interface ExpenseRequestModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser: UserProfile;
  expenseRequests: ExpenseRequest[];
  onCreateExpenseRequest: (input: CreateExpenseRequestPayload) => Promise<void> | void;
}

const REQUEST_EXPENSE_TYPES: Exclude<BranchExpenseType, 'breakage'>[] = [
  'delivery_fuel',
  'loading_labor',
  'utilities',
  'commission',
  'other',
];

function getLocalTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export default function ExpenseRequestModal({
  isOpen,
  onClose,
  currentUser,
  expenseRequests,
  onCreateExpenseRequest,
}: ExpenseRequestModalProps) {
  const [expenseType, setExpenseType] =
    useState<Exclude<BranchExpenseType, 'breakage'>>('delivery_fuel');
  const [amountInput, setAmountInput] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'bank_transfer'>('cash');
  const [expenseDate, setExpenseDate] = useState(() => getLocalTodayIso());
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const visibleRequests = useMemo(() => {
    const canSeeAll =
      currentUser.role === 'branch_manager' || currentUser.role === 'accountant';
    return canSeeAll
      ? expenseRequests
      : expenseRequests.filter((r) => r.requested_by === currentUser.id);
  }, [expenseRequests, currentUser.id, currentUser.role]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    const amount = Math.round(Number(amountInput) || 0);
    if (amount <= 0) {
      setErrorMsg('Số tiền đề nghị chi phải lớn hơn 0.');
      return;
    }
    if (!description.trim()) {
      setErrorMsg('Vui lòng nhập lý do / chứng từ đề nghị chi.');
      return;
    }

    setSubmitting(true);
    try {
      await onCreateExpenseRequest({
        expenseType,
        amount,
        paymentMethod,
        expenseDate: expenseDate || getLocalTodayIso(),
        description: description.trim(),
      });
      setAmountInput('');
      setDescription('');
      setSuccessMsg('Đã gửi yêu cầu chi tới Kế toán để xét duyệt.');
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Không thể gửi đề nghị chi.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/45 flex items-center justify-center p-4"
      onClick={() => {
        if (!submitting) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="expense-request-modal-title"
        onClick={(e) => e.stopPropagation()}
        className="bg-white rounded-2xl max-w-3xl w-full max-h-[90vh] overflow-y-auto border border-slate-300 shadow-xl"
      >
        <div className="p-4 sm:p-5 border-b border-slate-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#31C3E3] text-slate-950 flex items-center justify-center shrink-0">
              <ReceiptText className="w-5 h-5" aria-hidden="true" />
            </div>
            <div>
              <h2 id="expense-request-modal-title" className="font-bold text-slate-900">
                Đề nghị Chi phí gửi Kế toán
              </h2>
              <p className="text-xs text-slate-500">
                Nhân sự gửi đề xuất chi phí để Kế toán duyệt & hạch toán dòng tiền
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="min-h-[44px] px-3 rounded-lg text-xs font-medium text-slate-600 hover:bg-slate-100 inline-flex items-center gap-1 cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
            <span>Đóng</span>
          </button>
        </div>

        <div className="p-4 sm:p-5 grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Form tạo yêu cầu chi */}
          <form onSubmit={handleSubmit} className="lg:col-span-5 space-y-3">
            {errorMsg && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-red-300 bg-red-50 p-3 text-xs text-red-800"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" aria-hidden="true" />
                <span>{errorMsg}</span>
              </div>
            )}

            {successMsg && (
              <div className="flex items-start gap-2 rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-xs text-emerald-800">
                <CheckCircle2
                  className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600"
                  aria-hidden="true"
                />
                <span>{successMsg}</span>
              </div>
            )}

            <div>
              <label htmlFor="req-expense-type" className="block text-xs font-medium text-slate-700">
                Nhóm chi phí
              </label>
              <select
                id="req-expense-type"
                value={expenseType}
                onChange={(e) =>
                  setExpenseType(e.target.value as Exclude<BranchExpenseType, 'breakage'>)
                }
                disabled={submitting}
                className="w-full min-h-[44px] mt-1 rounded-lg border border-slate-300 px-3 text-xs bg-white cursor-pointer"
              >
                {REQUEST_EXPENSE_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {EXPENSE_TYPE_LABELS[t]}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="req-expense-amount" className="block text-xs font-medium text-slate-700">
                Số tiền đề nghị (VNĐ) *
              </label>
              <input
                id="req-expense-amount"
                type="number"
                min={1000}
                step={1000}
                required
                value={amountInput}
                onChange={(e) => {
                  setAmountInput(e.target.value);
                  if (successMsg) setSuccessMsg(null);
                }}
                disabled={submitting}
                placeholder="VD: 500000"
                className="w-full min-h-[44px] mt-1 rounded-lg border border-slate-300 px-3 text-sm font-mono tabular-nums"
              />
            </div>

            <div>
              <span className="block text-xs font-medium text-slate-700">
                Hình thức nhận / thanh toán
              </span>
              <div className="grid grid-cols-2 gap-2 mt-1">
                <button
                  type="button"
                  aria-pressed={paymentMethod === 'cash'}
                  disabled={submitting}
                  onClick={() => setPaymentMethod('cash')}
                  className={`min-h-[44px] px-2 rounded-lg border text-xs font-semibold inline-flex items-center justify-center gap-1 cursor-pointer ${
                    paymentMethod === 'cash'
                      ? 'bg-[#31C3E3] border-[#31C3E3] text-slate-950'
                      : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <Banknote className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>Tiền mặt</span>
                </button>
                <button
                  type="button"
                  aria-pressed={paymentMethod === 'bank_transfer'}
                  disabled={submitting}
                  onClick={() => setPaymentMethod('bank_transfer')}
                  className={`min-h-[44px] px-2 rounded-lg border text-xs font-semibold inline-flex items-center justify-center gap-1 cursor-pointer ${
                    paymentMethod === 'bank_transfer'
                      ? 'bg-[#31C3E3] border-[#31C3E3] text-slate-950'
                      : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <Landmark className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>Chuyển khoản</span>
                </button>
              </div>
            </div>

            <div>
              <label htmlFor="req-expense-date" className="block text-xs font-medium text-slate-700">
                Ngày phát sinh
              </label>
              <input
                id="req-expense-date"
                type="date"
                value={expenseDate}
                onChange={(e) => setExpenseDate(e.target.value)}
                disabled={submitting}
                className="w-full min-h-[44px] mt-1 rounded-lg border border-slate-300 px-3 text-sm font-mono"
              />
            </div>

            <div>
              <label htmlFor="req-expense-desc" className="block text-xs font-medium text-slate-700">
                Nội dung & Lý do chi *
              </label>
              <textarea
                id="req-expense-desc"
                rows={3}
                required
                value={description}
                onChange={(e) => {
                  setDescription(e.target.value);
                  if (successMsg) setSuccessMsg(null);
                }}
                disabled={submitting}
                placeholder="VD: Đổ dầu xe giao đơn CH Minh Phát / Tiền bốc xếp 40 thùng gạch"
                className="w-full rounded-lg border border-slate-300 p-3 mt-1 text-xs"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full min-h-[44px] rounded-lg bg-[#31C3E3] hover:bg-[#22B3D3] disabled:bg-slate-200 text-slate-950 text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Send className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{submitting ? 'Đang gửi yêu cầu...' : 'Gửi Kế toán duyệt chi'}</span>
            </button>
          </form>

          {/* Danh sách yêu cầu đã gửi */}
          <div className="lg:col-span-7 flex flex-col">
            <div className="text-xs font-bold text-slate-700 mb-2">
              Danh sách Đề nghị chi đã gửi ({visibleRequests.length})
            </div>
            {visibleRequests.length === 0 ? (
              <div className="flex-1 rounded-xl border border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-500 flex items-center justify-center">
                Bạn chưa gửi yêu cầu chi nào.
              </div>
            ) : (
              <div className="space-y-2.5 max-h-[420px] overflow-y-auto pr-1">
                {visibleRequests.map((req) => (
                  <article
                    key={req.id}
                    className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-1.5 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`px-2 py-0.5 rounded border font-semibold ${
                          req.status === 'approved'
                            ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                            : req.status === 'rejected'
                              ? 'bg-red-50 border-red-200 text-red-700'
                              : 'bg-amber-50 border-amber-200 text-amber-800'
                        }`}
                      >
                        {EXPENSE_REQUEST_STATUS_LABELS[req.status]}
                      </span>
                      <span className="font-mono tabular-nums font-bold text-sm text-slate-900">
                        {formatVND(req.amount)}
                      </span>
                    </div>
                    <div className="font-semibold text-slate-800">
                      {EXPENSE_TYPE_LABELS[req.expense_type]} —{' '}
                      <span className="font-mono text-slate-500">{req.expense_date}</span>
                    </div>
                    <div className="text-slate-700">{req.description}</div>
                    {req.review_note && (
                      <div className="text-slate-600 bg-white rounded border border-slate-200 px-2 py-1">
                        Phản hồi Kế toán: {req.review_note}
                      </div>
                    )}
                  </article>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
