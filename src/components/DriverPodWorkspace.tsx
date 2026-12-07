'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { formatVND } from '@/lib/demo-data';
import {
  GpsReading,
  formatVietnamDateTime,
  getCurrentPositionSafe,
  watermarkPodImage,
} from '@/lib/pod-watermark';
import {
  CodPaymentMethod,
  ORDER_STATUS_LABELS,
  Order,
  ROLE_LABELS,
  TileProduct,
  UserProfile,
} from '@/types/domain';
import {
  AlertCircle,
  AlertTriangle,
  Banknote,
  Camera,
  CheckCircle2,
  Clock,
  MapPin,
  PackageCheck,
  Phone,
  RefreshCw,
  Truck,
  User,
  Weight,
  X,
} from 'lucide-react';

export interface DriverPodConfirmPayload {
  imageBlob: Blob;
  previewDataUrl?: string;
  gpsLat: number | null;
  gpsLng: number | null;
  gpsAccuracyM: number | null;
  locationText: string;
  codCollectedAmount: number;
  codPaymentMethod: CodPaymentMethod;
  hasBreakage: boolean;
  breakageNote: string;
  breakageImageFile?: File | null;
  capturedAt: string;
}

interface DriverPodWorkspaceProps {
  currentUser: UserProfile;
  orders: Order[];
  products: TileProduct[];
  drivers?: UserProfile[];
  onAcceptOrder: (orderId: string) => Promise<void> | void;
  onConfirmDelivery: (
    orderId: string,
    payload: DriverPodConfirmPayload
  ) => Promise<void> | void;
}

type DriverSubTab = 'pending_accept' | 'in_transit' | 'delivered';

interface PodDraft {
  watermarkedBlob: Blob | null;
  previewUrl: string | null;
  gps: GpsReading | null;
  gpsResolved: boolean;
  locationText: string;
  capturedAt: string;
  codPaymentMethod: CodPaymentMethod;
  codAmountInput: string;
  hasBreakage: boolean;
  breakageNote: string;
  breakageImageFile: File | null;
  isProcessingPhoto: boolean;
  photoError: string | null;
}

const DEFAULT_DRAFT: PodDraft = {
  watermarkedBlob: null,
  previewUrl: null,
  gps: null,
  gpsResolved: false,
  locationText: '',
  capturedAt: '',
  codPaymentMethod: 'none',
  codAmountInput: '0',
  hasBreakage: false,
  breakageNote: '',
  breakageImageFile: null,
  isProcessingPhoto: false,
  photoError: null,
};

const COD_METHOD_OPTIONS: { value: CodPaymentMethod; label: string }[] = [
  { value: 'none', label: 'Không thu (công nợ)' },
  { value: 'cash', label: 'Tiền mặt' },
  { value: 'bank_transfer', label: 'Chuyển khoản' },
];

function sanitizeTelHref(phone?: string): string {
  if (!phone) return '';
  return phone.replace(/[^\d+]/g, '');
}

function getRemainingCod(order: Order): number {
  return Math.max(0, (order.total_amount || 0) - (order.paid_amount || 0));
}

function formatWeightKg(weightKg: number): string {
  return `${new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 }).format(weightKg || 0)} kg`;
}

function getCodMethodLabel(method?: CodPaymentMethod): string {
  switch (method) {
    case 'cash':
      return 'Tiền mặt';
    case 'bank_transfer':
      return 'Chuyển khoản';
    case 'card':
      return 'Thẻ';
    case 'none':
    default:
      return 'Không thu (công nợ)';
  }
}

function formatDeliveredTime(order: Order): string {
  const raw = order.pod_captured_at || order.delivered_at;
  if (!raw) return 'Chưa ghi nhận';
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return 'Chưa ghi nhận';
  return formatVietnamDateTime(parsed);
}

function formatDeliveredGpsText(order: Order): string {
  if (order.pod_location_text?.trim()) {
    return order.pod_location_text.trim();
  }
  if (
    order.pod_gps_lat !== null &&
    order.pod_gps_lat !== undefined &&
    order.pod_gps_lng !== null &&
    order.pod_gps_lng !== undefined
  ) {
    const acc =
      order.pod_gps_accuracy_m !== null && order.pod_gps_accuracy_m !== undefined
        ? ` (±${Math.round(order.pod_gps_accuracy_m)}m)`
        : '';
    return `${order.pod_gps_lat.toFixed(6)}, ${order.pod_gps_lng.toFixed(6)}${acc}`;
  }
  return 'Chưa xác định GPS (Thiết bị tắt vị trí)';
}

function buildItemsSummary(order: Order, productsById: Map<string, TileProduct>): string {
  if (!order.items || order.items.length === 0) return 'Chưa có chi tiết hàng';
  return order.items
    .map((item) => {
      const prod = productsById.get(item.product_id);
      const u =
        prod?.unit_label || (prod?.product_category === 'sanitary_ware' ? 'bộ' : 'thùng');
      return `${prod?.sku || 'SKU'} (${item.qty_boxes} ${u})`;
    })
    .join(', ');
}

function blobToDataUrl(blob: Blob): Promise<string | undefined> {
  if (typeof FileReader === 'undefined') {
    return Promise.resolve(undefined);
  }
  return new Promise((resolve) => {
    try {
      const reader = new FileReader();
      reader.onload = () => {
        resolve(typeof reader.result === 'string' ? reader.result : undefined);
      };
      reader.onerror = () => resolve(undefined);
      reader.readAsDataURL(blob);
    } catch {
      resolve(undefined);
    }
  });
}

function validateCodInput(
  draft: PodDraft,
  remainingCod: number
): {
  isValid: boolean;
  effectiveAmount: number;
  effectiveMethod: CodPaymentMethod;
  errorText: string | null;
} {
  if (remainingCod <= 0 || draft.codPaymentMethod === 'none') {
    return {
      isValid: true,
      effectiveAmount: 0,
      effectiveMethod: 'none',
      errorText: null,
    };
  }

  const trimmed = draft.codAmountInput.trim();
  const parsed = Number(trimmed);
  if (!trimmed || !Number.isFinite(parsed) || parsed < 0 || parsed > remainingCod) {
    return {
      isValid: false,
      effectiveAmount: 0,
      effectiveMethod: draft.codPaymentMethod,
      errorText: `Số tiền thu hộ phải nằm trong khoảng 0 đ đến ${formatVND(remainingCod)}.`,
    };
  }

  return {
    isValid: true,
    effectiveAmount: parsed,
    effectiveMethod: parsed > 0 ? draft.codPaymentMethod : 'none',
    errorText: null,
  };
}

interface PhoneCallLinkProps {
  phone?: string;
}

function PhoneCallLink({ phone }: PhoneCallLinkProps) {
  const telHref = sanitizeTelHref(phone);
  if (!telHref) {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs text-slate-500">
        <Phone className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
        <span>Chưa có số điện thoại</span>
      </span>
    );
  }

  return (
    <a
      href={`tel:${telHref}`}
      className="min-h-[44px] px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-900 inline-flex items-center gap-1.5 font-mono tabular-nums cursor-pointer"
    >
      <Phone className="w-3.5 h-3.5 text-emerald-700 shrink-0" aria-hidden="true" />
      <span>Gọi {phone}</span>
    </a>
  );
}

interface InTransitPodPanelProps {
  order: Order;
  draft: PodDraft;
  isDriverRole: boolean;
  isSubmitting: boolean;
  inputIdPrefix: string;
  onCaptureFile: (order: Order, file: File) => void;
  onUpdateDraft: (orderId: string, updater: (current: PodDraft) => PodDraft) => void;
  onConfirmDelivery: (order: Order) => void;
}

function InTransitPodPanel({
  order,
  draft,
  isDriverRole,
  isSubmitting,
  inputIdPrefix,
  onCaptureFile,
  onUpdateDraft,
  onConfirmDelivery,
}: InTransitPodPanelProps) {
  const remainingCod = getRemainingCod(order);
  const codValidation = validateCodInput(draft, remainingCod);
  const inputId = `${inputIdPrefix}-pod-camera-${order.id}`;

  const canConfirm =
    isDriverRole &&
    Boolean(draft.watermarkedBlob) &&
    !draft.isProcessingPhoto &&
    !isSubmitting &&
    codValidation.isValid;

  const handleSelectCodMethod = (method: CodPaymentMethod) => {
    onUpdateDraft(order.id, (current) => {
      if (method === 'none') {
        return { ...current, codPaymentMethod: 'none', codAmountInput: '0' };
      }
      const currentNum = Number(current.codAmountInput);
      const shouldFillRemaining =
        current.codPaymentMethod === 'none' ||
        !current.codAmountInput.trim() ||
        !Number.isFinite(currentNum) ||
        currentNum <= 0;

      return {
        ...current,
        codPaymentMethod: method,
        codAmountInput: shouldFillRemaining ? String(remainingCod) : current.codAmountInput,
      };
    });
  };

  if (!isDriverRole) {
    return (
      <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-700 flex items-center justify-between gap-2">
        <span>
          Tài xế phụ trách:{' '}
          <strong className="text-slate-900">{order.driver_name || 'Chưa rõ'}</strong> đang trên
          đường giao. Chỉ tài xế được chỉ định mới chụp ảnh POD và xác nhận giao hàng.
        </span>
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-4">
      {/* Bước 1: Chụp ảnh & Đóng dấu GPS */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold text-slate-800">
            1. Chụp ảnh giao hàng (POD tự đóng dấu GPS & thời gian)
          </span>
          {draft.gpsResolved && (
            <span
              className={`px-2.5 py-1 rounded-md border text-xs font-medium inline-flex items-center gap-1.5 ${
                draft.gps
                  ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                  : 'bg-amber-50 border-amber-300 text-amber-900'
              }`}
            >
              <MapPin className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span className="font-mono tabular-nums">
                {draft.gps
                  ? `${draft.gps.lat.toFixed(6)}, ${draft.gps.lng.toFixed(6)} (±${Math.round(draft.gps.accuracyM)}m)`
                  : 'Chưa xác định GPS (Thiết bị tắt vị trí)'}
              </span>
            </span>
          )}
        </div>

        <div>
          <input
            id={inputId}
            type="file"
            accept="image/*"
            capture="environment"
            disabled={draft.isProcessingPhoto || isSubmitting}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) {
                onCaptureFile(order, file);
              }
            }}
            className="sr-only"
          />
          <label
            htmlFor={inputId}
            className={`w-full min-h-[48px] px-4 py-2.5 rounded-lg font-semibold text-sm inline-flex items-center justify-center gap-2 transition-colors duration-150 ${
              draft.isProcessingPhoto || isSubmitting
                ? 'bg-slate-300 text-slate-600 cursor-not-allowed'
                : 'bg-[#334155] hover:bg-slate-800 text-white cursor-pointer'
            }`}
          >
            {draft.previewUrl ? (
              <RefreshCw className="w-4 h-4 shrink-0" aria-hidden="true" />
            ) : (
              <Camera className="w-4 h-4 shrink-0" aria-hidden="true" />
            )}
            <span>
              {draft.isProcessingPhoto
                ? 'Đang lấy GPS và đóng dấu ảnh...'
                : draft.previewUrl
                  ? 'Chụp lại ảnh POD'
                  : 'Chụp ảnh giao hàng (POD)'}
            </span>
          </label>
        </div>

        {draft.isProcessingPhoto && (
          <div
            role="status"
            aria-live="polite"
            className="rounded-lg border border-slate-200 bg-white p-3 text-xs text-slate-700"
          >
            Đang lấy tọa độ GPS và đóng dấu thông tin đơn hàng lên ảnh...
          </div>
        )}

        {draft.photoError && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-red-300 bg-red-50 p-3 text-xs text-red-800"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" aria-hidden="true" />
            <span>{draft.photoError}</span>
          </div>
        )}

        {draft.previewUrl && (
          <div className="bg-white rounded-xl border border-slate-200 p-2.5 space-y-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={draft.previewUrl}
              alt={`Ảnh POD đã đóng dấu cho đơn ${order.order_code}`}
              className="w-full max-h-72 object-contain rounded-lg bg-slate-100"
            />
            <div className="text-xs text-slate-600 flex flex-wrap items-center justify-between gap-2">
              <span>Đã đóng dấu ảnh xác nhận bàn giao</span>
              {draft.capturedAt && (
                <span className="font-mono tabular-nums text-slate-700">
                  {formatVietnamDateTime(new Date(draft.capturedAt))}
                </span>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Bước 2: Thu tiền COD còn lại */}
      <div className="space-y-2.5 pt-2 border-t border-slate-200">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold text-slate-800 inline-flex items-center gap-1.5">
            <Banknote className="w-4 h-4 text-emerald-700 shrink-0" aria-hidden="true" />
            <span>2. Thu tiền COD tại công trình</span>
          </span>
          <span className="text-xs font-mono tabular-nums font-semibold text-slate-900">
            Còn phải thu: {formatVND(remainingCod)}
          </span>
        </div>

        {remainingCod <= 0 ? (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-xs font-medium text-emerald-800">
            Đơn hàng đã thanh toán đủ. Không cần thu thêm COD.
          </div>
        ) : (
          <div className="space-y-2.5">
            <div
              role="group"
              aria-label="Phương thức thu tiền COD"
              className="grid grid-cols-1 sm:grid-cols-3 gap-2"
            >
              {COD_METHOD_OPTIONS.map((opt) => {
                const active = draft.codPaymentMethod === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={active}
                    disabled={isSubmitting}
                    onClick={() => handleSelectCodMethod(opt.value)}
                    className={`min-h-[44px] px-3 rounded-lg border text-xs font-semibold transition-colors duration-150 cursor-pointer ${
                      active
                        ? 'bg-slate-900 border-slate-900 text-white'
                        : 'bg-white border-slate-300 text-slate-800 hover:bg-slate-100'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            {draft.codPaymentMethod !== 'none' && (
              <div className="space-y-1.5">
                <label
                  htmlFor={`${inputIdPrefix}-cod-amount-${order.id}`}
                  className="block text-xs font-medium text-slate-700"
                >
                  Số tiền tài xế đã thu (VNĐ)
                </label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    id={`${inputIdPrefix}-cod-amount-${order.id}`}
                    type="number"
                    min={0}
                    max={remainingCod}
                    step={1000}
                    value={draft.codAmountInput}
                    disabled={isSubmitting}
                    onChange={(e) =>
                      onUpdateDraft(order.id, (current) => ({
                        ...current,
                        codAmountInput: e.target.value,
                      }))
                    }
                    className="flex-1 min-h-[44px] px-3 rounded-lg border border-slate-300 bg-white text-sm font-semibold font-mono tabular-nums text-slate-900"
                  />
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={() =>
                      onUpdateDraft(order.id, (current) => ({
                        ...current,
                        codAmountInput: String(remainingCod),
                      }))
                    }
                    className="min-h-[44px] px-3.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-800 cursor-pointer shrink-0"
                  >
                    Thu đủ ({formatVND(remainingCod)})
                  </button>
                </div>

                {codValidation.errorText ? (
                  <div
                    role="alert"
                    className="text-xs font-medium text-red-700 flex items-center gap-1.5"
                  >
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>{codValidation.errorText}</span>
                  </div>
                ) : codValidation.effectiveAmount === 0 ? (
                  <div className="text-xs text-slate-600">
                    Số tiền 0 đ sẽ được ghi nhận là Không thu (công nợ).
                  </div>
                ) : (
                  <div className="text-xs text-slate-600 font-mono tabular-nums">
                    Đã thu: {formatVND(codValidation.effectiveAmount)} | Còn nợ lại:{' '}
                    {formatVND(Math.max(0, remainingCod - codValidation.effectiveAmount))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Bước 3: Báo cáo bể vỡ (nếu có) */}
      <div className="space-y-2 pt-2 border-t border-slate-200">
        <label className="min-h-[44px] flex items-center gap-2.5 text-xs font-medium text-red-700 cursor-pointer">
          <input
            type="checkbox"
            checked={draft.hasBreakage}
            disabled={isSubmitting}
            onChange={(e) =>
              onUpdateDraft(order.id, (current) => ({
                ...current,
                hasBreakage: e.target.checked,
              }))
            }
            className="w-4 h-4 rounded border-slate-300 cursor-pointer"
          />
          <span>Có gạch bể vỡ khi vận chuyển / hạ hàng</span>
        </label>

        {draft.hasBreakage && (
          <div className="space-y-2.5">
            <div>
              <label
                htmlFor={`${inputIdPrefix}-breakage-note-${order.id}`}
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Ghi chú số lượng hàng bể vỡ (để NVKD/Kế toán xuất bù)
              </label>
              <input
                id={`${inputIdPrefix}-breakage-note-${order.id}`}
                type="text"
                value={draft.breakageNote}
                disabled={isSubmitting}
                onChange={(e) =>
                  onUpdateDraft(order.id, (current) => ({
                    ...current,
                    breakageNote: e.target.value,
                  }))
                }
                placeholder="VD: Vỡ 2 thùng G6060-DA02 khi hạ xuống công trình"
                className="w-full min-h-[44px] rounded-lg border border-red-300 px-3 text-xs bg-white text-slate-900"
              />
            </div>
            <div>
              <label
                htmlFor={`${inputIdPrefix}-breakage-photo-${order.id}`}
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Ảnh chụp hàng bể vỡ (tùy chọn)
              </label>
              <input
                id={`${inputIdPrefix}-breakage-photo-${order.id}`}
                type="file"
                accept="image/*"
                disabled={isSubmitting}
                onChange={(e) => {
                  const file = e.target.files?.[0] ?? null;
                  onUpdateDraft(order.id, (current) => ({
                    ...current,
                    breakageImageFile: file,
                  }));
                }}
                className="block w-full text-xs text-slate-600 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border file:border-slate-300 file:text-xs file:font-semibold file:bg-white file:text-slate-700 hover:file:bg-slate-50 cursor-pointer"
              />
              {draft.breakageImageFile && (
                <div className="text-[11px] text-emerald-700 mt-1">
                  Đã chọn ảnh bể vỡ: {draft.breakageImageFile.name}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Nút xác nhận đã giao */}
      <button
        type="button"
        onClick={() => onConfirmDelivery(order)}
        disabled={!canConfirm}
        className="w-full min-h-[48px] px-4 py-2.5 rounded-lg bg-[#059669] hover:bg-emerald-700 disabled:bg-slate-300 disabled:text-slate-600 text-white font-bold text-sm inline-flex items-center justify-center gap-2 transition-colors duration-150 cursor-pointer disabled:cursor-not-allowed"
      >
        <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
        <span>{isSubmitting ? 'Đang gửi xác nhận POD...' : 'Xác nhận đã giao'}</span>
      </button>

      {!draft.watermarkedBlob && !draft.isProcessingPhoto && (
        <p className="text-xs text-slate-600 text-center">
          Chụp ảnh POD tại công trình trước khi bấm Xác nhận đã giao.
        </p>
      )}
    </div>
  );
}

function buildPendingOrderMeta(
  order: Order,
  currentUserId: string,
  currentUserActiveLoadKg: number,
  currentUserCapacityKg: number,
  isDriverRole: boolean
) {
  const isOpenOrder = !order.driver_id;
  const projectedLoadKg = isOpenOrder
    ? currentUserActiveLoadKg + Math.max(0, order.total_weight_kg || 0)
    : currentUserActiveLoadKg;
  const wouldExceedCapacity =
    isOpenOrder && isDriverRole && projectedLoadKg > currentUserCapacityKg;
  const assignmentLabel = isOpenOrder
    ? 'Đơn mở · Tự nhận'
    : order.driver_id === currentUserId
      ? 'Giao cho bạn'
      : `Chỉ định: ${order.driver_name || 'Tài xế chi nhánh'}`;

  return {
    remainingCod: getRemainingCod(order),
    isOpenOrder,
    projectedLoadKg,
    wouldExceedCapacity,
    assignmentLabel,
    acceptButtonLabel: isOpenOrder ? 'Tự nhận đơn đi giao' : 'Nhận đơn đi giao',
  };
}

export default function DriverPodWorkspace({
  currentUser,
  orders,
  products,
  drivers = [],
  onAcceptOrder,
  onConfirmDelivery,
}: DriverPodWorkspaceProps) {
  const [subTab, setSubTab] = useState<DriverSubTab>('pending_accept');
  const [driverFilter, setDriverFilter] = useState<string>('all');
  const [pendingScopeFilter, setPendingScopeFilter] = useState<'all' | 'self_claim' | 'assigned'>('all');
  const [selectedInTransitId, setSelectedInTransitId] = useState<string>('');
  const [acceptingOrderId, setAcceptingOrderId] = useState<string | null>(null);
  const [submittingOrderId, setSubmittingOrderId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, PodDraft>>({});
  const [lightboxImage, setLightboxImage] = useState<{ url: string; orderCode: string } | null>(
    null
  );

  const isMountedRef = useRef(true);
  const objectUrlsRef = useRef<Set<string>>(new Set());
  const activePreviewUrlsRef = useRef<Record<string, string>>({});
  const captureSeqRef = useRef<Record<string, number>>({});

  useEffect(() => {
    const urls = objectUrlsRef.current;
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      urls.forEach((url) => URL.revokeObjectURL(url));
      urls.clear();
    };
  }, []);

  useEffect(() => {
    if (!lightboxImage) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setLightboxImage(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [lightboxImage]);

  const isStrictDriver = currentUser.role === 'driver';
  const isDriverRole =
    isStrictDriver || currentUser.role === 'sales' || currentUser.role === 'branch_manager';
  const productsById = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);

  const driverFilterOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const d of drivers) {
      if (d.role === 'driver' || d.role === 'sales' || d.role === 'branch_manager') {
        map.set(d.id, d.full_name);
      }
    }
    for (const ord of orders) {
      if (ord.driver_id && !map.has(ord.driver_id)) {
        map.set(ord.driver_id, ord.driver_name || 'Tài xế chi nhánh');
      }
    }
    return Array.from(map.entries())
      .map(([id, fullName]) => ({ id, fullName }))
      .sort((a, b) => a.fullName.localeCompare(b.fullName, 'vi'));
  }, [drivers, orders]);

  const scopedOrders = useMemo(() => {
    if (isStrictDriver) {
      return orders.filter(
        (o) => o.driver_id === currentUser.id || (o.status === 'dispatched' && !o.driver_id)
      );
    }
    if (driverFilter === 'all') {
      return orders;
    }
    if (driverFilter === '__unassigned__') {
      return orders.filter((o) => o.status === 'dispatched' && !o.driver_id);
    }
    return orders.filter((o) => o.driver_id === driverFilter);
  }, [isStrictDriver, orders, currentUser.id, driverFilter]);

  const currentUserActiveLoadKg = useMemo(
    () =>
      orders.reduce((sum, o) => {
        if (
          o.driver_id === currentUser.id &&
          (o.status === 'dispatched' || o.status === 'in_transit')
        ) {
          return sum + Math.max(0, o.total_weight_kg || 0);
        }
        return sum;
      }, 0),
    [orders, currentUser.id]
  );

  const currentUserCapacityKg =
    currentUser.vehicle_capacity_kg && currentUser.vehicle_capacity_kg > 0
      ? currentUser.vehicle_capacity_kg
      : 1500;

  const pendingAcceptOrders = useMemo(
    () => scopedOrders.filter((o) => o.status === 'dispatched'),
    [scopedOrders]
  );
  const openSelfClaimCount = useMemo(
    () => pendingAcceptOrders.filter((o) => !o.driver_id).length,
    [pendingAcceptOrders]
  );
  const assignedPendingCount = pendingAcceptOrders.length - openSelfClaimCount;
  const displayedPendingOrders = useMemo(() => {
    if (pendingScopeFilter === 'self_claim') {
      return pendingAcceptOrders.filter((o) => !o.driver_id);
    }
    if (pendingScopeFilter === 'assigned') {
      return pendingAcceptOrders.filter((o) => Boolean(o.driver_id));
    }
    return pendingAcceptOrders;
  }, [pendingAcceptOrders, pendingScopeFilter]);
  const inTransitOrders = useMemo(
    () => scopedOrders.filter((o) => o.status === 'in_transit'),
    [scopedOrders]
  );
  const deliveredOrders = useMemo(
    () => scopedOrders.filter((o) => o.status === 'delivered'),
    [scopedOrders]
  );

  const activeInTransitOrder =
    inTransitOrders.find((o) => o.id === selectedInTransitId) || inTransitOrders[0] || null;

  const updateDraft = (orderId: string, updater: (current: PodDraft) => PodDraft) => {
    setDrafts((prev) => ({
      ...prev,
      [orderId]: updater(prev[orderId] || DEFAULT_DRAFT),
    }));
  };

  const handleCapturePhoto = async (order: Order, file: File) => {
    const nextSeq = (captureSeqRef.current[order.id] || 0) + 1;
    captureSeqRef.current[order.id] = nextSeq;
    setActionError(null);

    updateDraft(order.id, (current) => ({
      ...current,
      isProcessingPhoto: true,
      photoError: null,
    }));

    try {
      const capturedDate = new Date();
      const gps = await getCurrentPositionSafe();
      const locationText = gps
        ? `${gps.lat.toFixed(6)}, ${gps.lng.toFixed(6)} (±${Math.round(gps.accuracyM)}m) - ${
            order.delivery_address?.trim() || 'Công trình'
          }`
        : 'Chưa xác định GPS (Thiết bị tắt vị trí)';

      const watermarkedBlob = await watermarkPodImage(file, {
        orderCode: order.order_code,
        driverName: currentUser.full_name,
        address: order.delivery_address,
        gps,
        capturedAt: capturedDate,
      });

      const nextObjectUrl = URL.createObjectURL(watermarkedBlob);

      if (!isMountedRef.current || captureSeqRef.current[order.id] !== nextSeq) {
        URL.revokeObjectURL(nextObjectUrl);
        return;
      }

      const previousUrl = activePreviewUrlsRef.current[order.id];
      if (previousUrl) {
        URL.revokeObjectURL(previousUrl);
        objectUrlsRef.current.delete(previousUrl);
      }
      activePreviewUrlsRef.current[order.id] = nextObjectUrl;
      objectUrlsRef.current.add(nextObjectUrl);

      updateDraft(order.id, (current) => ({
        ...current,
        watermarkedBlob,
        previewUrl: nextObjectUrl,
        gps,
        gpsResolved: true,
        locationText,
        capturedAt: capturedDate.toISOString(),
        isProcessingPhoto: false,
        photoError: null,
      }));
    } catch (err) {
      if (!isMountedRef.current || captureSeqRef.current[order.id] !== nextSeq) {
        return;
      }
      const message =
        err instanceof Error ? err.message : 'Không thể xử lý ảnh POD. Vui lòng chụp lại.';
      updateDraft(order.id, (current) => ({
        ...current,
        isProcessingPhoto: false,
        photoError: message,
      }));
    }
  };

  const handleAccept = async (order: Order) => {
    if (!isDriverRole) return;
    setActionError(null);
    setAcceptingOrderId(order.id);
    try {
      await onAcceptOrder(order.id);
      setSelectedInTransitId(order.id);
      if (pendingAcceptOrders.length <= 1) {
        setSubTab('in_transit');
      }
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Không thể nhận đơn đi giao.');
    } finally {
      setAcceptingOrderId(null);
    }
  };

  const handleSubmitDelivery = async (order: Order) => {
    const draft = drafts[order.id] || DEFAULT_DRAFT;
    if (!draft.watermarkedBlob) {
      setActionError('Vui lòng chụp ảnh POD trước khi xác nhận đã giao.');
      return;
    }

    const remainingCod = getRemainingCod(order);
    const codValidation = validateCodInput(draft, remainingCod);
    if (!codValidation.isValid) {
      setActionError(codValidation.errorText || 'Số tiền thu hộ COD không hợp lệ.');
      return;
    }

    setActionError(null);
    setSubmittingOrderId(order.id);
    try {
      const previewDataUrl = await blobToDataUrl(draft.watermarkedBlob);
      const locationText =
        draft.locationText || 'Chưa xác định GPS (Thiết bị tắt vị trí)';

      await onConfirmDelivery(order.id, {
        imageBlob: draft.watermarkedBlob,
        previewDataUrl,
        gpsLat: draft.gps?.lat ?? null,
        gpsLng: draft.gps?.lng ?? null,
        gpsAccuracyM: draft.gps?.accuracyM ?? null,
        locationText,
        codCollectedAmount: codValidation.effectiveAmount,
        codPaymentMethod: codValidation.effectiveMethod,
        hasBreakage: draft.hasBreakage,
        breakageNote: draft.breakageNote.trim(),
        breakageImageFile: draft.hasBreakage ? draft.breakageImageFile : null,
        capturedAt: draft.capturedAt || new Date().toISOString(),
      });

      const oldUrl = activePreviewUrlsRef.current[order.id];
      if (oldUrl) {
        URL.revokeObjectURL(oldUrl);
        objectUrlsRef.current.delete(oldUrl);
        delete activePreviewUrlsRef.current[order.id];
      }

      setDrafts((prev) => {
        const next = { ...prev };
        delete next[order.id];
        return next;
      });
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Không thể xác nhận hoàn thành giao hàng.'
      );
    } finally {
      setSubmittingOrderId(null);
    }
  };

  return (
    <div className="space-y-4">
      {/* Header & Bộ lọc cho Trưởng Chi nhánh */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-lg bg-slate-100 border border-slate-200 text-slate-700 flex items-center justify-center shrink-0">
              <Truck className="w-5 h-5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="font-bold text-slate-900">
                Giao hàng, Thu hộ COD & Ảnh POD GPS
              </h2>
              <p className="text-xs text-slate-500">
                {isDriverRole
                  ? `Tài xế phụ trách: ${currentUser.full_name}${
                      currentUser.vehicle_plate ? ` · Xe ${currentUser.vehicle_plate}` : ''
                    } (${new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 }).format(
                      currentUserActiveLoadKg
                    )} / ${new Intl.NumberFormat('vi-VN').format(currentUserCapacityKg)} kg)`
                  : 'Theo dõi toàn bộ chuyến giao hàng và ảnh xác nhận POD theo từng tài xế'}
              </p>
            </div>
          </div>

          {!isStrictDriver && (
            <div className="w-full md:w-72">
              <label
                htmlFor="driver-scope-filter"
                className="block text-xs font-medium text-slate-600 mb-1"
              >
                Lọc theo tài xế
              </label>
              <select
                id="driver-scope-filter"
                value={driverFilter}
                onChange={(e) => setDriverFilter(e.target.value)}
                className="w-full min-h-[44px] px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 cursor-pointer"
              >
                <option value="all">Tất cả tài xế & đơn mở</option>
                <option value="__unassigned__">Đơn mở (Chờ tài xế tự nhận)</option>
                {driverFilterOptions.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.fullName}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {!isDriverRole && (
          <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700">
            Đang xem với vai trò {ROLE_LABELS[currentUser.role]}. Chỉ tài xế được phân công mới
            có thể bấm Nhận đơn hoặc chụp ảnh POD giao hàng.
          </div>
        )}

        {/* 3 Sub-tabs */}
        <div
          role="tablist"
          aria-label="Trạng thái giao hàng tài xế"
          className="grid grid-cols-3 gap-2 pt-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'pending_accept'}
            onClick={() => setSubTab('pending_accept')}
            className={`min-h-[44px] px-3 py-2 rounded-lg border text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors duration-150 cursor-pointer ${
              subTab === 'pending_accept'
                ? 'bg-[#334155] border-[#334155] text-white'
                : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
          >
            <PackageCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Chờ nhận</span>
            <span className="font-mono tabular-nums">({pendingAcceptOrders.length})</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'in_transit'}
            onClick={() => setSubTab('in_transit')}
            className={`min-h-[44px] px-3 py-2 rounded-lg border text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors duration-150 cursor-pointer ${
              subTab === 'in_transit'
                ? 'bg-[#334155] border-[#334155] text-white'
                : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
          >
            <Camera className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Đang giao</span>
            <span className="font-mono tabular-nums">({inTransitOrders.length})</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'delivered'}
            onClick={() => setSubTab('delivered')}
            className={`min-h-[44px] px-3 py-2 rounded-lg border text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors duration-150 cursor-pointer ${
              subTab === 'delivered'
                ? 'bg-[#334155] border-[#334155] text-white'
                : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
          >
            <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Đã giao</span>
            <span className="font-mono tabular-nums">({deliveredOrders.length})</span>
          </button>
        </div>
      </div>

      {actionError && (
        <div
          role="alert"
          className="flex items-start justify-between gap-3 rounded-xl border border-red-300 bg-red-50 p-3.5 text-xs text-red-800"
        >
          <div className="flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" aria-hidden="true" />
            <span>{actionError}</span>
          </div>
          <button
            type="button"
            onClick={() => setActionError(null)}
            aria-label="Đóng thông báo lỗi"
            className="min-h-[44px] min-w-[44px] -my-2 -mr-2 flex items-center justify-center text-red-700 hover:text-red-900 cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* TAB 1: CHỜ NHẬN (dispatched) */}
      {subTab === 'pending_accept' && (
        <section aria-label="Đơn hàng chờ tài xế nhận" className="space-y-3">
          {openSelfClaimCount > 0 && (
            <div className="bg-white rounded-xl border border-[#99E2F3] p-3 flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs text-slate-700">
                Có{' '}
                <strong className="font-mono text-[#0E7490]">{openSelfClaimCount}</strong> đơn mở
                đã xuất kho đang chờ tài xế tự nhận đi giao.
              </div>
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Lọc đơn chờ nhận">
                <button
                  type="button"
                  onClick={() => setPendingScopeFilter('all')}
                  className={`min-h-[36px] px-3 rounded-lg border text-xs font-semibold cursor-pointer ${
                    pendingScopeFilter === 'all'
                      ? 'bg-[#31C3E3] border-[#31C3E3] text-slate-950'
                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  Tất cả ({pendingAcceptOrders.length})
                </button>
                <button
                  type="button"
                  onClick={() => setPendingScopeFilter('self_claim')}
                  className={`min-h-[36px] px-3 rounded-lg border text-xs font-semibold cursor-pointer ${
                    pendingScopeFilter === 'self_claim'
                      ? 'bg-[#31C3E3] border-[#31C3E3] text-slate-950'
                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  Đơn mở · Tự nhận ({openSelfClaimCount})
                </button>
                <button
                  type="button"
                  onClick={() => setPendingScopeFilter('assigned')}
                  className={`min-h-[36px] px-3 rounded-lg border text-xs font-semibold cursor-pointer ${
                    pendingScopeFilter === 'assigned'
                      ? 'bg-[#31C3E3] border-[#31C3E3] text-slate-950'
                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  Được giao ({assignedPendingCount})
                </button>
              </div>
            </div>
          )}

          {displayedPendingOrders.length === 0 ? (
            <div className="bg-white rounded-xl border border-slate-200 p-8 text-center text-sm text-slate-500">
              Không có đơn hàng nào phù hợp trong mục Chờ nhận.
            </div>
          ) : (
            <>
              {/* Mobile Card View (< 768px) */}
              <div className="md:hidden space-y-3">
                {displayedPendingOrders.map((ord) => {
                  const isAccepting = acceptingOrderId === ord.id;
                  const meta = buildPendingOrderMeta(
                    ord,
                    currentUser.id,
                    currentUserActiveLoadKg,
                    currentUserCapacityKg,
                    isDriverRole
                  );
                  return (
                    <article
                      key={ord.id}
                      className={`bg-white rounded-xl border p-4 space-y-3 ${
                        meta.isOpenOrder ? 'border-[#99E2F3]' : 'border-slate-200'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-bold font-mono tabular-nums text-slate-900">
                              {ord.order_code}
                            </span>
                            {meta.isOpenOrder ? (
                              <span className="px-2 py-0.5 rounded border border-[#99E2F3] bg-[#ECFBFE] text-[#0E7490] text-xs font-semibold">
                                {meta.assignmentLabel}
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded border border-blue-200 bg-blue-50 text-blue-800 text-xs font-medium">
                                {ORDER_STATUS_LABELS[ord.status]}
                              </span>
                            )}
                          </div>
                          <div className="text-sm font-semibold text-slate-900 mt-1">
                            {ord.customer_name}
                          </div>
                          {!meta.isOpenOrder && ord.driver_name && (
                            <div className="text-xs text-slate-500 mt-0.5">
                              {meta.assignmentLabel}
                            </div>
                          )}
                        </div>
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-100 border border-slate-200 text-xs font-semibold font-mono tabular-nums text-slate-800 shrink-0">
                          <Weight className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                          {formatWeightKg(ord.total_weight_kg)}
                        </span>
                      </div>

                      <div className="text-xs text-slate-700 flex items-start gap-1.5">
                        <MapPin
                          className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5"
                          aria-hidden="true"
                        />
                        <span>{ord.delivery_address || 'Chưa có địa chỉ giao hàng'}</span>
                      </div>

                      <div className="text-xs text-slate-600">
                        Hàng giao: {buildItemsSummary(ord, productsById)}
                      </div>

                      {meta.wouldExceedCapacity && (
                        <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-800 flex items-start gap-1.5">
                          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" aria-hidden="true" />
                          <span>
                            Nếu tự nhận đơn này, tổng tải lên{' '}
                            <strong className="font-mono tabular-nums">
                              {formatWeightKg(meta.projectedLoadKg)}
                            </strong>{' '}
                            (vượt định mức {formatWeightKg(currentUserCapacityKg)}).
                          </span>
                        </div>
                      )}

                      <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 flex items-center justify-between gap-2">
                        <span className="text-xs text-slate-600">Cần thu hộ (COD)</span>
                        <span className="text-sm font-bold font-mono tabular-nums text-slate-900">
                          {formatVND(meta.remainingCod)}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <PhoneCallLink phone={ord.customer_phone} />
                        {isDriverRole ? (
                          <button
                            type="button"
                            onClick={() => handleAccept(ord)}
                            disabled={isAccepting}
                            className={`flex-1 min-h-[44px] px-4 rounded-lg disabled:bg-slate-300 font-semibold text-sm inline-flex items-center justify-center gap-2 transition-colors duration-150 cursor-pointer disabled:cursor-not-allowed ${
                              meta.isOpenOrder
                                ? 'bg-[#31C3E3] hover:bg-[#22B2D3] text-slate-950'
                                : 'bg-[#059669] hover:bg-emerald-700 text-white'
                            }`}
                          >
                            <Truck className="w-4 h-4 shrink-0" aria-hidden="true" />
                            <span>
                              {isAccepting ? 'Đang nhận đơn...' : meta.acceptButtonLabel}
                            </span>
                          </button>
                        ) : (
                          <span className="flex-1 text-right text-xs text-slate-500">
                            {meta.isOpenOrder ? 'Chờ tài xế tự nhận' : 'Chờ tài xế nhận đơn'}
                          </span>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>

              {/* Desktop Table View (>= 768px) */}
              <div className="hidden md:block bg-white rounded-xl border border-slate-200 overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-sm">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                        <th className="py-3 px-4">Mã đơn & Hình thức</th>
                        <th className="py-3 px-4">Khách hàng & Địa chỉ giao</th>
                        <th className="py-3 px-4">Chi tiết gạch</th>
                        <th className="py-3 px-4 text-right">Khối lượng</th>
                        <th className="py-3 px-4 text-right">Cần thu COD</th>
                        <th className="py-3 px-4 text-right">Thao tác</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {displayedPendingOrders.map((ord) => {
                        const isAccepting = acceptingOrderId === ord.id;
                        const meta = buildPendingOrderMeta(
                          ord,
                          currentUser.id,
                          currentUserActiveLoadKg,
                          currentUserCapacityKg,
                          isDriverRole
                        );
                        return (
                          <tr key={ord.id} className="align-top hover:bg-slate-50/60">
                            <td className="py-3.5 px-4 space-y-1">
                              <div className="font-bold font-mono tabular-nums text-slate-900">
                                {ord.order_code}
                              </div>
                              {meta.isOpenOrder ? (
                                <span className="inline-flex px-2 py-0.5 rounded border border-[#99E2F3] bg-[#ECFBFE] text-[#0E7490] text-xs font-semibold">
                                  {meta.assignmentLabel}
                                </span>
                              ) : (
                                <div className="text-xs text-slate-600">{meta.assignmentLabel}</div>
                              )}
                            </td>
                            <td className="py-3.5 px-4 space-y-1.5">
                              <div className="font-medium text-slate-900">{ord.customer_name}</div>
                              <div className="text-xs text-slate-600">{ord.delivery_address}</div>
                              <div>
                                <PhoneCallLink phone={ord.customer_phone} />
                              </div>
                            </td>
                            <td className="py-3.5 px-4 text-xs text-slate-600 space-y-1">
                              <div>{buildItemsSummary(ord, productsById)}</div>
                              {meta.wouldExceedCapacity && (
                                <div className="text-amber-700 font-medium">
                                  Lưu ý: Tổng tải lên {formatWeightKg(meta.projectedLoadKg)} /{' '}
                                  {formatWeightKg(currentUserCapacityKg)}
                                </div>
                              )}
                            </td>
                            <td className="py-3.5 px-4 text-right font-mono tabular-nums font-semibold text-slate-800 whitespace-nowrap">
                              {formatWeightKg(ord.total_weight_kg)}
                            </td>
                            <td className="py-3.5 px-4 text-right font-mono tabular-nums font-bold text-slate-900 whitespace-nowrap">
                              {formatVND(meta.remainingCod)}
                            </td>
                            <td className="py-3.5 px-4 text-right whitespace-nowrap">
                              {isDriverRole ? (
                                <button
                                  type="button"
                                  onClick={() => handleAccept(ord)}
                                  disabled={isAccepting}
                                  className={`min-h-[44px] px-4 rounded-lg disabled:bg-slate-300 font-semibold text-xs inline-flex items-center gap-1.5 cursor-pointer disabled:cursor-not-allowed ${
                                    meta.isOpenOrder
                                      ? 'bg-[#31C3E3] hover:bg-[#22B2D3] text-slate-950'
                                      : 'bg-[#059669] hover:bg-emerald-700 text-white'
                                  }`}
                                >
                                  <Truck className="w-4 h-4 shrink-0" aria-hidden="true" />
                                  <span>
                                    {isAccepting ? 'Đang nhận...' : meta.acceptButtonLabel}
                                  </span>
                                </button>
                              ) : (
                                <span className="text-xs text-slate-500">
                                  {meta.isOpenOrder ? 'Chờ tài xế tự nhận' : 'Chờ tài xế nhận'}
                                </span>
                              )}
                            </td>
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

      {/* TAB 2: ĐANG GIAO (in_transit) */}
      {subTab === 'in_transit' && (
        <section aria-label="Đơn hàng đang giao cần chụp ảnh POD" className="space-y-4">
          {inTransitOrders.length === 0 ? (
            <div className="bg-white rounded-xl border border-slate-200 p-8 text-center text-sm text-slate-500">
              Không có đơn hàng nào đang trên đường giao.
            </div>
          ) : (
            <>
              {/* Mobile Card View (< 768px) */}
              <div className="md:hidden space-y-4">
                {inTransitOrders.map((ord) => {
                  const draft = drafts[ord.id] || DEFAULT_DRAFT;
                  const remainingCod = getRemainingCod(ord);
                  return (
                    <article
                      key={ord.id}
                      className="bg-white rounded-xl border border-slate-200 p-4 space-y-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-bold font-mono tabular-nums text-slate-900">
                              {ord.order_code}
                            </span>
                            <span className="px-2 py-0.5 rounded border border-amber-200 bg-amber-50 text-amber-800 text-xs font-medium">
                              {ORDER_STATUS_LABELS[ord.status]}
                            </span>
                          </div>
                          <div className="text-sm font-semibold text-slate-900 mt-1">
                            {ord.customer_name}
                          </div>
                        </div>
                        <span className="font-mono tabular-nums text-xs font-semibold px-2.5 py-1 rounded-md bg-slate-100 border border-slate-200 text-slate-800 shrink-0">
                          {formatWeightKg(ord.total_weight_kg)}
                        </span>
                      </div>

                      <div className="text-xs text-slate-700 flex items-start gap-1.5">
                        <MapPin
                          className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5"
                          aria-hidden="true"
                        />
                        <span>{ord.delivery_address || 'Chưa có địa chỉ giao hàng'}</span>
                      </div>

                      <div className="text-xs text-slate-600">
                        Hàng giao: {buildItemsSummary(ord, productsById)}
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <PhoneCallLink phone={ord.customer_phone} />
                        <div className="text-xs font-mono tabular-nums font-semibold text-slate-800">
                          Cần thu: {formatVND(remainingCod)}
                        </div>
                      </div>

                      <InTransitPodPanel
                        order={ord}
                        draft={draft}
                        isDriverRole={isDriverRole}
                        isSubmitting={submittingOrderId === ord.id}
                        inputIdPrefix="mobile"
                        onCaptureFile={handleCapturePhoto}
                        onUpdateDraft={updateDraft}
                        onConfirmDelivery={handleSubmitDelivery}
                      />
                    </article>
                  );
                })}
              </div>

              {/* Desktop Table View + Active POD Panel (>= 768px) */}
              <div className="hidden md:block space-y-4">
                <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-sm">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                          <th className="py-3 px-4">Mã đơn & Tài xế</th>
                          <th className="py-3 px-4">Khách hàng & Địa chỉ</th>
                          <th className="py-3 px-4">Hàng giao</th>
                          <th className="py-3 px-4 text-right">Cần thu COD</th>
                          <th className="py-3 px-4 text-right">Thao tác</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {inTransitOrders.map((ord) => {
                          const isSelected = activeInTransitOrder?.id === ord.id;
                          const draft = drafts[ord.id] || DEFAULT_DRAFT;
                          return (
                            <tr
                              key={ord.id}
                              className={isSelected ? 'bg-slate-50' : 'hover:bg-slate-50/50'}
                            >
                              <td className="py-3.5 px-4 space-y-1">
                                <div className="font-bold font-mono tabular-nums text-slate-900">
                                  {ord.order_code}
                                </div>
                                <div className="text-xs text-slate-600">
                                  {ord.driver_name || currentUser.full_name}
                                </div>
                              </td>
                              <td className="py-3.5 px-4 space-y-1.5">
                                <div className="font-medium text-slate-900">{ord.customer_name}</div>
                                <div className="text-xs text-slate-600">{ord.delivery_address}</div>
                                <div>
                                  <PhoneCallLink phone={ord.customer_phone} />
                                </div>
                              </td>
                              <td className="py-3.5 px-4 text-xs text-slate-600">
                                <div>{buildItemsSummary(ord, productsById)}</div>
                                <div className="font-mono tabular-nums text-slate-700 mt-1">
                                  {formatWeightKg(ord.total_weight_kg)}
                                </div>
                              </td>
                              <td className="py-3.5 px-4 text-right font-mono tabular-nums font-bold text-slate-900 whitespace-nowrap">
                                {formatVND(getRemainingCod(ord))}
                              </td>
                              <td className="py-3.5 px-4 text-right whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={() => setSelectedInTransitId(ord.id)}
                                  className={`min-h-[44px] px-3.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                                    isSelected
                                      ? 'bg-[#31C3E3] border-[#31C3E3] text-slate-950'
                                      : 'bg-white border-slate-300 text-slate-800 hover:bg-slate-50'
                                  }`}
                                >
                                  <Camera className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                  <span>
                                    {draft.previewUrl
                                      ? 'Đã có ảnh POD'
                                      : isSelected
                                        ? 'Đang mở POD'
                                        : 'Chọn cập nhật POD'}
                                  </span>
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>

                {activeInTransitOrder && (
                  <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-sm font-bold text-slate-900">
                        Báo cáo POD đơn{' '}
                        <span className="font-mono tabular-nums">
                          {activeInTransitOrder.order_code}
                        </span>{' '}
                        ({activeInTransitOrder.customer_name})
                      </h3>
                      <span className="text-xs text-slate-600">
                        {activeInTransitOrder.delivery_address}
                      </span>
                    </div>

                    <InTransitPodPanel
                      order={activeInTransitOrder}
                      draft={drafts[activeInTransitOrder.id] || DEFAULT_DRAFT}
                      isDriverRole={isDriverRole}
                      isSubmitting={submittingOrderId === activeInTransitOrder.id}
                      inputIdPrefix="desktop"
                      onCaptureFile={handleCapturePhoto}
                      onUpdateDraft={updateDraft}
                      onConfirmDelivery={handleSubmitDelivery}
                    />
                  </div>
                )}
              </div>
            </>
          )}
        </section>
      )}

      {/* TAB 3: ĐÃ GIAO (delivered) */}
      {subTab === 'delivered' && (
        <section aria-label="Đơn hàng đã giao thành công" className="space-y-3">
          {deliveredOrders.length === 0 ? (
            <div className="bg-white rounded-xl border border-slate-200 p-8 text-center text-sm text-slate-500">
              Chưa có đơn hàng nào hoàn thành giao hàng.
            </div>
          ) : (
            <>
              {/* Mobile Card View (< 768px) */}
              <div className="md:hidden space-y-3">
                {deliveredOrders.map((ord) => {
                  const driverSnapshot =
                    ord.pod_driver_name_snapshot || ord.driver_name || 'Chưa rõ tài xế';
                  const codCollected = ord.pod_cod_collected_amount ?? 0;
                  return (
                    <article
                      key={ord.id}
                      className="bg-white rounded-xl border border-slate-200 p-4 space-y-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="font-bold font-mono tabular-nums text-slate-900">
                            {ord.order_code}
                          </div>
                          <div className="text-sm font-semibold text-slate-800">
                            {ord.customer_name}
                          </div>
                        </div>
                        <span className="px-2 py-0.5 rounded border border-emerald-200 bg-emerald-50 text-emerald-800 text-xs font-medium">
                          Đã giao
                        </span>
                      </div>

                      {ord.pod_image_url ? (
                        <button
                          type="button"
                          onClick={() =>
                            setLightboxImage({
                              url: ord.pod_image_url!,
                              orderCode: ord.order_code,
                            })
                          }
                          aria-label={`Xem phóng to ảnh POD đơn ${ord.order_code}`}
                          className="w-full rounded-lg border border-slate-200 overflow-hidden block cursor-pointer"
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={ord.pod_image_url}
                            alt={`Ảnh POD đơn ${ord.order_code}`}
                            className="w-full h-44 object-cover"
                          />
                        </button>
                      ) : (
                        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-500">
                          Chưa có ảnh POD đính kèm
                        </div>
                      )}

                      <div className="space-y-1.5 text-xs text-slate-600">
                        <div className="flex items-center gap-1.5">
                          <User className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                          <span>Tài xế: {driverSnapshot}</span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                          <span className="font-mono tabular-nums">
                            {formatDeliveredTime(ord)}
                          </span>
                        </div>
                        <div className="flex items-start gap-1.5">
                          <MapPin
                            className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5"
                            aria-hidden="true"
                          />
                          <span>{formatDeliveredGpsText(ord)}</span>
                        </div>
                      </div>

                      <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 flex items-center justify-between gap-2 text-xs">
                        <span className="text-slate-600">
                          Thu COD ({getCodMethodLabel(ord.pod_cod_payment_method)})
                        </span>
                        <span className="font-bold font-mono tabular-nums text-slate-900">
                          {formatVND(codCollected)}
                        </span>
                      </div>

                      {ord.pod_has_breakage && (
                        <div className="rounded-lg border border-red-200 bg-red-50 p-2.5 text-xs text-red-800 flex items-start gap-1.5">
                          <AlertTriangle
                            className="w-4 h-4 shrink-0 mt-0.5 text-red-600"
                            aria-hidden="true"
                          />
                          <span>
                            Báo vỡ: {ord.pod_breakage_note || 'Có ghi nhận bể vỡ khi giao hàng'}
                          </span>
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>

              {/* Desktop Table View (>= 768px) */}
              <div className="hidden md:block bg-white rounded-xl border border-slate-200 overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-sm">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                        <th className="py-3 px-4">Ảnh POD</th>
                        <th className="py-3 px-4">Đơn hàng & Khách</th>
                        <th className="py-3 px-4">Tài xế & Thời gian chụp</th>
                        <th className="py-3 px-4">Vị trí GPS</th>
                        <th className="py-3 px-4 text-right">COD đã thu</th>
                        <th className="py-3 px-4">Bể vỡ</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {deliveredOrders.map((ord) => {
                        const driverSnapshot =
                          ord.pod_driver_name_snapshot || ord.driver_name || 'Chưa rõ';
                        const codCollected = ord.pod_cod_collected_amount ?? 0;
                        return (
                          <tr key={ord.id} className="align-top hover:bg-slate-50/50">
                            <td className="py-3.5 px-4 w-32">
                              {ord.pod_image_url ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setLightboxImage({
                                      url: ord.pod_image_url!,
                                      orderCode: ord.order_code,
                                    })
                                  }
                                  aria-label={`Xem phóng to ảnh POD đơn ${ord.order_code}`}
                                  className="w-24 h-20 rounded-lg border border-slate-200 overflow-hidden block cursor-pointer"
                                >
                                  {/* eslint-disable-next-line @next/next/no-img-element */}
                                  <img
                                    src={ord.pod_image_url}
                                    alt={`POD ${ord.order_code}`}
                                    className="w-full h-full object-cover"
                                  />
                                </button>
                              ) : (
                                <span className="text-xs text-slate-400">Chưa có ảnh</span>
                              )}
                            </td>
                            <td className="py-3.5 px-4 space-y-1">
                              <div className="font-bold font-mono tabular-nums text-slate-900">
                                {ord.order_code}
                              </div>
                              <div className="font-medium text-slate-800">{ord.customer_name}</div>
                              <div className="text-xs text-slate-500">{ord.delivery_address}</div>
                            </td>
                            <td className="py-3.5 px-4 space-y-1 text-xs">
                              <div className="font-semibold text-slate-800">{driverSnapshot}</div>
                              <div className="font-mono tabular-nums text-slate-600">
                                {formatDeliveredTime(ord)}
                              </div>
                            </td>
                            <td className="py-3.5 px-4 text-xs text-slate-700 max-w-xs">
                              {formatDeliveredGpsText(ord)}
                            </td>
                            <td className="py-3.5 px-4 text-right whitespace-nowrap">
                              <div className="font-bold font-mono tabular-nums text-slate-900">
                                {formatVND(codCollected)}
                              </div>
                              <div className="text-xs text-slate-500">
                                {getCodMethodLabel(ord.pod_cod_payment_method)}
                              </div>
                            </td>
                            <td className="py-3.5 px-4 text-xs">
                              {ord.pod_has_breakage ? (
                                <span className="text-red-700 font-medium">
                                  {ord.pod_breakage_note || 'Có báo bể vỡ'}
                                </span>
                              ) : (
                                <span className="text-emerald-700">Nguyên vẹn</span>
                              )}
                            </td>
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

      {/* Lightbox xem ảnh POD phóng to */}
      {lightboxImage && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/70 flex items-center justify-center p-4"
          onClick={() => setLightboxImage(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="pod-lightbox-title"
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-xl border border-slate-300 max-w-2xl w-full overflow-hidden"
          >
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-2">
              <h3 id="pod-lightbox-title" className="font-bold text-sm text-slate-900">
                Ảnh POD đơn <span className="font-mono">{lightboxImage.orderCode}</span>
              </h3>
              <button
                type="button"
                onClick={() => setLightboxImage(null)}
                className="min-h-[44px] px-3 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-100 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
                <span>Đóng</span>
              </button>
            </div>
            <div className="p-4 bg-slate-50 flex justify-center">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={lightboxImage.url}
                alt={`Ảnh POD phóng to đơn ${lightboxImage.orderCode}`}
                className="max-h-[75vh] w-auto object-contain rounded-lg border border-slate-200"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
