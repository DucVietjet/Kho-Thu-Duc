'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  InventoryTransaction,
  ORDER_STATUS_LABELS,
  Order,
  TileLot,
  TileProduct,
  UserProfile,
} from '@/types/domain';
import {
  AlertCircle,
  AlertTriangle,
  ArrowDownToLine,
  Boxes,
  ClipboardCheck,
  FileSpreadsheet,
  History,
  PackageCheck,
  Printer,
  QrCode,
  Search,
  Truck,
  X,
} from 'lucide-react';

interface WarehouseWorkspaceProps {
  products: TileProduct[];
  lots: TileLot[];
  orders: Order[];
  inventoryTxs: InventoryTransaction[];
  drivers: UserProfile[];
  activeDriverLoads: Record<string, number>;
  canImportCatalog?: boolean;
  onConfirmExport: (orderId: string, driverId: string) => Promise<void> | void;
  onImportStock: (
    lotId: string,
    qtyBoxes: number,
    sourceType: 'import_purchase' | 'import_transfer',
    note: string
  ) => Promise<void> | void;
  onStocktakeAdjust: (
    lotId: string,
    actualQty: number,
    isBreakage: boolean,
    reason: string
  ) => Promise<void> | void;
  onOpenImportModal?: () => void;
  onOpenQrScanner?: () => void;
  onOpenQrLabel?: (product: TileProduct, lot: TileLot) => void;
  qrLotSelection?: { lotId: string; lotCode: string; seq: number } | null;
  onQrLotSelectionConsumed?: () => void;
}

type WarehouseTab = 'export_queue' | 'stock_lots' | 'import_history';

const DEFAULT_VEHICLE_CAPACITY_KG = 1500;
const NEAR_CAPACITY_RATIO = 0.85;

function formatNumber(value: number): string {
  return new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 }).format(value);
}

function getDriverCapacity(driver: UserProfile): number {
  return driver.vehicle_capacity_kg && driver.vehicle_capacity_kg > 0
    ? driver.vehicle_capacity_kg
    : DEFAULT_VEHICLE_CAPACITY_KG;
}

function formatDriverOptionLabel(driver: UserProfile): string {
  const capacity = formatNumber(getDriverCapacity(driver));
  const plate = driver.vehicle_plate?.trim();
  return plate
    ? `${driver.full_name} | ${plate} (${capacity} kg)`
    : `${driver.full_name} (Tối đa ${capacity} kg)`;
}

function computeOrderStockStatus(
  order: Order,
  lotsById: Map<string, TileLot>
): { hasEnoughStock: boolean; lotDemand: Map<string, number> } {
  const lotDemand = new Map<string, number>();
  let hasInvalidItem = order.items.length === 0;

  for (const item of order.items) {
    if (!item.lot_id || item.qty_boxes <= 0) {
      hasInvalidItem = true;
      continue;
    }
    lotDemand.set(item.lot_id, (lotDemand.get(item.lot_id) || 0) + item.qty_boxes);
  }

  const hasEnoughStock =
    !hasInvalidItem &&
    Array.from(lotDemand.entries()).every(([lotId, neededBoxes]) => {
      const lot = lotsById.get(lotId);
      return Boolean(lot && lot.qty_on_hand >= neededBoxes);
    });

  return { hasEnoughStock, lotDemand };
}

function getTxTypeLabel(txType: InventoryTransaction['tx_type']): string {
  switch (txType) {
    case 'export_sale':
      return 'Xuất bán';
    case 'import_purchase':
      return 'Nhập Kho Tổng';
    case 'import_transfer':
      return 'Nhập điều chuyển';
    case 'export_transfer':
      return 'Xuất điều chuyển';
    case 'breakage_out':
      return 'Xuất bù bể vỡ';
    case 'return_in':
      return 'Nhập hoàn hàng';
    case 'stocktake_adjust':
      return 'Kiểm kê điều chỉnh';
    default:
      return 'Biến động kho';
  }
}

interface DriverDispatchPanelProps {
  order: Order;
  activeDrivers: UserProfile[];
  driversById: Map<string, UserProfile>;
  activeDriverLoads: Record<string, number>;
  selectedDriverId: string;
  hasEnoughStock: boolean;
  isExporting: boolean;
  onSelectDriver: (driverId: string) => void;
  onConfirmExport: () => void;
  selectId: string;
}

function DriverDispatchPanel({
  order,
  activeDrivers,
  driversById,
  activeDriverLoads,
  selectedDriverId,
  hasEnoughStock,
  isExporting,
  onSelectDriver,
  onConfirmExport,
  selectId,
}: DriverDispatchPanelProps) {
  const selectedDriver = selectedDriverId ? driversById.get(selectedDriverId) : undefined;
  const currentLoad = selectedDriver ? Math.max(0, activeDriverLoads[selectedDriver.id] || 0) : 0;
  const orderWeight = Math.max(0, order.total_weight_kg || 0);
  const projectedLoad = currentLoad + orderWeight;
  const capacity = selectedDriver ? getDriverCapacity(selectedDriver) : DEFAULT_VEHICLE_CAPACITY_KG;
  const loadRatio = capacity > 0 ? projectedLoad / capacity : 0;
  const loadPercent = Math.round(loadRatio * 100);
  const barWidth = Math.min(100, Math.max(0, loadPercent));
  const isOverloaded = Boolean(selectedDriver && projectedLoad > capacity);
  const isNearLimit = Boolean(
    selectedDriver && !isOverloaded && loadRatio >= NEAR_CAPACITY_RATIO
  );
  const overByKg = Math.max(0, projectedLoad - capacity);

  const canSubmit = hasEnoughStock && Boolean(selectedDriver) && !isExporting;

  const barColorClass = isOverloaded
    ? 'bg-red-600'
    : isNearLimit
      ? 'bg-amber-500'
      : 'bg-emerald-600';

  return (
    <div className="space-y-3">
      <div className="space-y-1">
        <label htmlFor={selectId} className="block text-xs font-medium text-slate-700">
          Chỉ định tài xế giao hàng
        </label>
        <select
          id={selectId}
          value={selectedDriverId}
          onChange={(e) => onSelectDriver(e.target.value)}
          disabled={activeDrivers.length === 0 || isExporting}
          className="w-full min-h-[44px] px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 cursor-pointer disabled:bg-slate-100 disabled:cursor-not-allowed"
        >
          <option value="">
            {activeDrivers.length === 0
              ? 'Chưa có tài xế đang hoạt động'
              : 'Chọn tài xế nhận đơn...'}
          </option>
          {activeDrivers.map((driver) => (
            <option key={driver.id} value={driver.id}>
              {formatDriverOptionLabel(driver)}
            </option>
          ))}
        </select>
      </div>

      {selectedDriver ? (
        <div
          className={`rounded-lg border p-3 space-y-2 ${
            isOverloaded
              ? 'bg-red-50 border-red-300'
              : isNearLimit
                ? 'bg-amber-50 border-amber-300'
                : 'bg-slate-50 border-slate-200'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 font-medium text-slate-800">
              <Truck className="w-3.5 h-3.5 text-slate-600 shrink-0" aria-hidden="true" />
              <span>
                {selectedDriver.vehicle_plate
                  ? `Xe ${selectedDriver.vehicle_plate}`
                  : 'Tải trọng dự kiến'}
              </span>
            </span>
            <span
              className={`font-mono tabular-nums font-semibold ${
                isOverloaded
                  ? 'text-red-700'
                  : isNearLimit
                    ? 'text-amber-800'
                    : 'text-slate-800'
              }`}
            >
              {formatNumber(projectedLoad)} / {formatNumber(capacity)} kg ({loadPercent}%)
            </span>
          </div>

          <div
            role="progressbar"
            aria-label="Tải trọng xe dự kiến"
            aria-valuenow={projectedLoad}
            aria-valuemin={0}
            aria-valuemax={capacity}
            className="w-full h-2.5 rounded-full bg-white border border-slate-200 overflow-hidden"
          >
            <div
              className={`h-full transition-all duration-150 ${barColorClass}`}
              style={{ width: `${barWidth}%` }}
            />
          </div>

          <div className="text-xs text-slate-600 font-mono tabular-nums">
            Đang gán: {formatNumber(currentLoad)} kg + Đơn này: {formatNumber(orderWeight)} kg
          </div>

          {isOverloaded && (
            <div
              role="alert"
              className="flex items-start gap-2 pt-1 text-xs font-medium text-red-800"
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" aria-hidden="true" />
              <span>
                Cảnh báo vượt tải trọng xe +{formatNumber(overByKg)} kg so với định mức{' '}
                {formatNumber(capacity)} kg. Vẫn có thể xuất kho nếu xe tăng cường.
              </span>
            </div>
          )}

          {isNearLimit && (
            <div className="flex items-start gap-2 pt-1 text-xs font-medium text-amber-800">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" aria-hidden="true" />
              <span>Xe gần đạt tải trọng tối đa ({loadPercent}%).</span>
            </div>
          )}
        </div>
      ) : (
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
          Chọn tài xế để kiểm tra tải trọng xe (đơn này nặng{' '}
          <span className="font-mono tabular-nums font-semibold text-slate-800">
            {formatNumber(orderWeight)} kg
          </span>
          ).
        </div>
      )}

      <button
        type="button"
        onClick={onConfirmExport}
        disabled={!canSubmit}
        className="w-full min-h-[44px] px-4 py-2 rounded-lg bg-[#059669] hover:bg-emerald-700 disabled:bg-slate-300 disabled:text-slate-600 text-white font-semibold text-xs inline-flex items-center justify-center gap-2 transition-colors duration-150 cursor-pointer disabled:cursor-not-allowed"
      >
        <PackageCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
        <span>
          {isExporting
            ? 'Đang xuất kho...'
            : !hasEnoughStock
              ? 'Thiếu tồn kho'
              : 'Xác nhận Xuất kho'}
        </span>
      </button>

      {hasEnoughStock && !selectedDriver && (
        <p className="text-xs text-amber-700">
          Vui lòng chọn tài xế giao hàng trước khi xác nhận xuất kho.
        </p>
      )}
    </div>
  );
}

export default function WarehouseWorkspace({
  products,
  lots,
  orders,
  inventoryTxs,
  drivers,
  activeDriverLoads,
  canImportCatalog = false,
  onConfirmExport,
  onImportStock,
  onStocktakeAdjust,
  onOpenImportModal,
  onOpenQrScanner,
  onOpenQrLabel,
  qrLotSelection,
  onQrLotSelectionConsumed,
}: WarehouseWorkspaceProps) {
  const [subTab, setSubTab] = useState<WarehouseTab>('export_queue');
  const [searchQuery, setSearchQuery] = useState('');
  const [onlyLowStock, setOnlyLowStock] = useState(false);
  const [lastQrLotSeq, setLastQrLotSeq] = useState(0);

  if (qrLotSelection && qrLotSelection.seq !== lastQrLotSeq) {
    setLastQrLotSeq(qrLotSelection.seq);
    setSubTab('stock_lots');
    setSearchQuery(qrLotSelection.lotCode);
    setOnlyLowStock(false);
  }

  useEffect(() => {
    if (qrLotSelection) {
      onQrLotSelectionConsumed?.();
    }
  }, [qrLotSelection, onQrLotSelectionConsumed]);

  // Chỉ định tài xế theo từng đơn
  const [selectedDrivers, setSelectedDrivers] = useState<Record<string, string>>({});
  const [exportingOrderId, setExportingOrderId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Nhập kho
  const [importLotId, setImportLotId] = useState(lots[0]?.id || '');
  const [importQty, setImportQty] = useState(20);
  const [importSource, setImportSource] = useState<'import_purchase' | 'import_transfer'>(
    'import_purchase'
  );
  const [importNote, setImportNote] = useState('Nhập từ Kho Tổng');
  const [importingStock, setImportingStock] = useState(false);

  // Kiểm kê / Điều chỉnh lô
  const [adjustLot, setAdjustLot] = useState<TileLot | null>(null);
  const [actualQty, setActualQty] = useState(0);
  const [isBreakage, setIsBreakage] = useState(false);
  const [adjustReason, setAdjustReason] = useState('');
  const [savingAdjust, setSavingAdjust] = useState(false);

  useEffect(() => {
    if (!adjustLot) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !savingAdjust) {
        setAdjustLot(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [adjustLot, savingAdjust]);

  const productsById = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const lotsById = useMemo(() => new Map(lots.map((l) => [l.id, l])), [lots]);

  const activeDrivers = useMemo(
    () => drivers.filter((d) => d.role === 'driver' && d.is_active !== false),
    [drivers]
  );
  const driversById = useMemo(
    () => new Map(activeDrivers.map((d) => [d.id, d])),
    [activeDrivers]
  );

  const pendingOrders = useMemo(
    () => orders.filter((o) => o.status === 'pending_warehouse'),
    [orders]
  );

  const filteredLots = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return lots.filter((l) => {
      const prod = productsById.get(l.product_id);
      const available = l.qty_on_hand - l.qty_reserved;
      if (onlyLowStock && available > 20) return false;
      if (!q) return true;
      return (
        l.lot_code.toLowerCase().includes(q) ||
        l.shade_tone.toLowerCase().includes(q) ||
        (prod?.sku.toLowerCase().includes(q) ?? false) ||
        (prod?.name.toLowerCase().includes(q) ?? false)
      );
    });
  }, [lots, productsById, searchQuery, onlyLowStock]);

  const totalBoxes = useMemo(() => lots.reduce((s, l) => s + l.qty_on_hand, 0), [lots]);
  const totalReserved = useMemo(() => lots.reduce((s, l) => s + l.qty_reserved, 0), [lots]);
  const lowLotsCount = useMemo(
    () => lots.filter((l) => l.qty_on_hand - l.qty_reserved <= 20).length,
    [lots]
  );

  const effectiveImportLotId = lotsById.has(importLotId) ? importLotId : lots[0]?.id || '';

  const getSelectedDriverId = (order: Order): string => {
    const chosen = selectedDrivers[order.id];
    if (chosen !== undefined) {
      return driversById.has(chosen) ? chosen : '';
    }
    if (order.driver_id && driversById.has(order.driver_id)) {
      return order.driver_id;
    }
    return '';
  };

  const handleConfirmOrderExport = async (order: Order) => {
    const driverId = getSelectedDriverId(order);
    if (!driverId) {
      setActionError('Vui lòng chọn tài xế giao hàng trước khi xác nhận xuất kho.');
      return;
    }

    setActionError(null);
    setExportingOrderId(order.id);
    try {
      await onConfirmExport(order.id, driverId);
      setSelectedDrivers((prev) => {
        const next = { ...prev };
        delete next[order.id];
        return next;
      });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Không thể xác nhận xuất kho.');
    } finally {
      setExportingOrderId(null);
    }
  };

  const handleImport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!effectiveImportLotId || importQty <= 0) return;
    setActionError(null);
    setImportingStock(true);
    try {
      await onImportStock(effectiveImportLotId, importQty, importSource, importNote.trim());
      setImportQty(20);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Không thể nhập kho lô gạch.');
    } finally {
      setImportingStock(false);
    }
  };

  const handleSaveAdjust = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustLot || actualQty < 0) return;
    setActionError(null);
    setSavingAdjust(true);
    try {
      await onStocktakeAdjust(
        adjustLot.id,
        actualQty,
        isBreakage,
        adjustReason.trim() || (isBreakage ? 'Bể vỡ tại kho' : 'Kiểm kê thực tế')
      );
      setAdjustLot(null);
      setAdjustReason('');
      setIsBreakage(false);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Không thể lưu kết quả kiểm kê.');
    } finally {
      setSavingAdjust(false);
    }
  };

  const openAdjustModal = (lot: TileLot) => {
    setActionError(null);
    setAdjustLot(lot);
    setActualQty(lot.qty_on_hand);
    setIsBreakage(false);
    setAdjustReason('');
  };

  return (
    <div className="space-y-4">
      {/* Tóm tắt nhanh trạng thái kho */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="bg-white rounded-xl border border-slate-200 p-3.5">
          <div className="text-xs text-slate-500">Đơn chờ xuất kho</div>
          <div className="text-xl font-bold text-amber-600 mt-0.5 font-mono tabular-nums">
            {pendingOrders.length} đơn
          </div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-3.5">
          <div className="text-xs text-slate-500">Tổng tồn thực tế</div>
          <div className="text-xl font-bold text-slate-900 mt-0.5 font-mono tabular-nums">
            {formatNumber(totalBoxes)} thùng
          </div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-3.5">
          <div className="text-xs text-slate-500">Đang giữ cho đơn</div>
          <div className="text-xl font-bold text-blue-600 mt-0.5 font-mono tabular-nums">
            {formatNumber(totalReserved)} thùng
          </div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-3.5">
          <div className="text-xs text-slate-500">Lô lẻ / Sắp hết (≤ 20)</div>
          <div className="text-xl font-bold text-red-600 mt-0.5 font-mono tabular-nums">
            {lowLotsCount} lô
          </div>
        </div>
      </div>

      {/* Thanh chuyển tác vụ kho & công cụ QR / Import */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-slate-200 pb-3">
        <div role="tablist" aria-label="Phân hệ kho" className="flex flex-wrap gap-2">
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'export_queue'}
            onClick={() => setSubTab('export_queue')}
            className={`min-h-[44px] px-4 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors duration-150 cursor-pointer ${
              subTab === 'export_queue'
                ? 'bg-[#334155] text-white'
                : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
          >
            <PackageCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Xuất kho ({pendingOrders.length})</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'stock_lots'}
            onClick={() => setSubTab('stock_lots')}
            className={`min-h-[44px] px-4 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors duration-150 cursor-pointer ${
              subTab === 'stock_lots'
                ? 'bg-[#334155] text-white'
                : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
          >
            <Boxes className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Tồn kho & Kiểm kê</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'import_history'}
            onClick={() => setSubTab('import_history')}
            className={`min-h-[44px] px-4 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors duration-150 cursor-pointer ${
              subTab === 'import_history'
                ? 'bg-[#334155] text-white'
                : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
          >
            <History className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Nhập kho & Thẻ kho</span>
          </button>
        </div>

        {(onOpenQrScanner || onOpenImportModal) && (
          <div className="flex flex-wrap gap-2">
            {onOpenQrScanner && (
              <button
                type="button"
                onClick={onOpenQrScanner}
                className="min-h-[44px] px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors duration-150 cursor-pointer"
              >
                <QrCode className="w-4 h-4 text-slate-700 shrink-0" aria-hidden="true" />
                <span>Quét QR</span>
              </button>
            )}
            {onOpenImportModal && (
              <button
                type="button"
                onClick={onOpenImportModal}
                title={
                  canImportCatalog
                    ? 'Nhập danh mục gạch và tồn kho lô từ Excel/PDF'
                    : 'Nhập số lượng tồn kho theo lô từ Excel/PDF'
                }
                className="min-h-[44px] px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors duration-150 cursor-pointer"
              >
                <FileSpreadsheet className="w-4 h-4 text-emerald-700 shrink-0" aria-hidden="true" />
                <span>Nhập Excel/PDF</span>
              </button>
            )}
          </div>
        )}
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

      {/* TAB 1: LỆNH CHỜ XUẤT KHO */}
      {subTab === 'export_queue' && (
        <section aria-label="Danh sách đơn hàng chờ xuất kho" className="space-y-3">
          {pendingOrders.length === 0 ? (
            <div className="bg-white rounded-xl border border-slate-200 p-8 text-center text-sm text-slate-500">
              Không có đơn hàng nào đang chờ xuất kho.
            </div>
          ) : (
            <>
              {/* Mobile Card View (< 768px) */}
              <div className="md:hidden space-y-3">
                {pendingOrders.map((ord) => {
                  const { hasEnoughStock, lotDemand } = computeOrderStockStatus(ord, lotsById);
                  const selectedDriverId = getSelectedDriverId(ord);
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
                          <div className="text-sm font-medium text-slate-800 mt-1">
                            {ord.customer_name}
                          </div>
                          <div className="text-xs text-slate-500">NVKD: {ord.sales_name}</div>
                        </div>
                        <span className="font-mono tabular-nums text-xs font-semibold px-2.5 py-1 rounded-md bg-slate-100 border border-slate-200 text-slate-800 shrink-0">
                          {formatNumber(ord.total_weight_kg)} kg
                        </span>
                      </div>

                      <div className="text-xs text-slate-600">
                        Giao tới: {ord.delivery_address || 'Chưa có địa chỉ giao'}
                      </div>

                      <div className="flex flex-wrap gap-1.5">
                        {ord.items.map((item) => {
                          const prod = productsById.get(item.product_id);
                          const lot = lotsById.get(item.lot_id);
                          const totalNeeded = lotDemand.get(item.lot_id) || item.qty_boxes;
                          const enough = Boolean(lot && lot.qty_on_hand >= totalNeeded);
                          return (
                            <span
                              key={item.id}
                              className={`text-xs px-2.5 py-1 rounded-md font-medium border ${
                                enough
                                  ? 'bg-slate-50 border-slate-200 text-slate-800'
                                  : 'bg-red-50 border-red-300 text-red-800'
                              }`}
                            >
                              <span className="font-mono">{prod?.sku || 'SKU'}</span> | Lô{' '}
                              <span className="font-mono">{lot?.lot_code || 'N/A'}</span>:{' '}
                              <strong className="font-mono tabular-nums">
                                {item.qty_boxes} thùng
                              </strong>{' '}
                              (Kho: <span className="font-mono tabular-nums">{lot?.qty_on_hand ?? 0}</span>)
                            </span>
                          );
                        })}
                      </div>

                      <div className="pt-2 border-t border-slate-100">
                        <DriverDispatchPanel
                          order={ord}
                          activeDrivers={activeDrivers}
                          driversById={driversById}
                          activeDriverLoads={activeDriverLoads}
                          selectedDriverId={selectedDriverId}
                          hasEnoughStock={hasEnoughStock}
                          isExporting={exportingOrderId === ord.id}
                          onSelectDriver={(driverId) =>
                            setSelectedDrivers((prev) => ({ ...prev, [ord.id]: driverId }))
                          }
                          onConfirmExport={() => handleConfirmOrderExport(ord)}
                          selectId={`driver-select-mobile-${ord.id}`}
                        />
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
                        <th className="py-3 px-4">Đơn hàng & Giao tới</th>
                        <th className="py-3 px-4">Chi tiết gạch & Lô xuất</th>
                        <th className="py-3 px-4 w-[380px]">Chỉ định tài xế & Tải trọng xe</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {pendingOrders.map((ord) => {
                        const { hasEnoughStock, lotDemand } = computeOrderStockStatus(
                          ord,
                          lotsById
                        );
                        const selectedDriverId = getSelectedDriverId(ord);
                        return (
                          <tr key={ord.id} className="align-top hover:bg-slate-50/50">
                            <td className="py-4 px-4 space-y-1.5">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-bold font-mono tabular-nums text-slate-900">
                                  {ord.order_code}
                                </span>
                                <span className="px-2 py-0.5 rounded border border-amber-200 bg-amber-50 text-amber-800 text-xs font-medium">
                                  {ORDER_STATUS_LABELS[ord.status]}
                                </span>
                              </div>
                              <div className="font-medium text-slate-800">{ord.customer_name}</div>
                              <div className="text-xs text-slate-500">NVKD: {ord.sales_name}</div>
                              <div className="text-xs text-slate-600">
                                Giao tới: {ord.delivery_address || 'Chưa có địa chỉ giao'}
                              </div>
                              <div className="text-xs text-slate-700">
                                Khối lượng đơn:{' '}
                                <strong className="font-mono tabular-nums">
                                  {formatNumber(ord.total_weight_kg)} kg
                                </strong>
                              </div>
                            </td>

                            <td className="py-4 px-4">
                              <div className="flex flex-col gap-1.5">
                                {ord.items.map((item) => {
                                  const prod = productsById.get(item.product_id);
                                  const lot = lotsById.get(item.lot_id);
                                  const totalNeeded = lotDemand.get(item.lot_id) || item.qty_boxes;
                                  const enough = Boolean(lot && lot.qty_on_hand >= totalNeeded);
                                  return (
                                    <div
                                      key={item.id}
                                      className={`text-xs px-2.5 py-1.5 rounded-md font-medium border ${
                                        enough
                                          ? 'bg-slate-50 border-slate-200 text-slate-800'
                                          : 'bg-red-50 border-red-300 text-red-800'
                                      }`}
                                    >
                                      <span className="font-mono font-semibold">
                                        {prod?.sku || 'SKU'}
                                      </span>{' '}
                                      | Lô <span className="font-mono">{lot?.lot_code || 'N/A'}</span>:{' '}
                                      <strong className="font-mono tabular-nums">
                                        {item.qty_boxes} thùng
                                      </strong>{' '}
                                      (Kho còn:{' '}
                                      <span className="font-mono tabular-nums">
                                        {lot?.qty_on_hand ?? 0}
                                      </span>
                                      )
                                    </div>
                                  );
                                })}
                              </div>
                            </td>

                            <td className="py-4 px-4">
                              <DriverDispatchPanel
                                order={ord}
                                activeDrivers={activeDrivers}
                                driversById={driversById}
                                activeDriverLoads={activeDriverLoads}
                                selectedDriverId={selectedDriverId}
                                hasEnoughStock={hasEnoughStock}
                                isExporting={exportingOrderId === ord.id}
                                onSelectDriver={(driverId) =>
                                  setSelectedDrivers((prev) => ({ ...prev, [ord.id]: driverId }))
                                }
                                onConfirmExport={() => handleConfirmOrderExport(ord)}
                                selectId={`driver-select-desktop-${ord.id}`}
                              />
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

      {/* TAB 2: TỒN KHO THEO LÔ & KIỂM KÊ */}
      {subTab === 'stock_lots' && (
        <section aria-label="Tồn kho theo lô và kiểm kê" className="space-y-3">
          <div className="bg-white rounded-xl border border-slate-200 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search
                className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm mã SKU, tên gạch, mã lô, tone màu..."
                aria-label="Tìm kiếm lô gạch theo SKU, tên hoặc mã lô"
                className="w-full min-h-[44px] pl-9 pr-3 rounded-lg border border-slate-300 text-sm text-slate-900"
              />
            </div>
            <label className="min-h-[44px] inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer px-1">
              <input
                type="checkbox"
                checked={onlyLowStock}
                onChange={(e) => setOnlyLowStock(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 cursor-pointer"
              />
              <span>Chỉ hiện lô lẻ / sắp hết (≤ 20 thùng)</span>
            </label>
          </div>

          {filteredLots.length === 0 ? (
            <div className="bg-white rounded-xl border border-slate-200 p-8 text-center text-sm text-slate-500">
              Không có lô gạch nào khớp với bộ lọc hiện tại.
            </div>
          ) : (
            <>
              {/* Mobile Card View (< 768px) */}
              <div className="md:hidden space-y-3">
                {filteredLots.map((l) => {
                  const prod = productsById.get(l.product_id);
                  const available = l.qty_on_hand - l.qty_reserved;
                  const isLow = available <= 20;
                  return (
                    <article
                      key={l.id}
                      className="bg-white rounded-xl border border-slate-200 p-4 space-y-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-mono font-semibold text-slate-900">
                            {prod?.sku || 'Chưa rõ SKU'}
                          </div>
                          <div className="text-xs text-slate-600 mt-0.5">
                            {prod?.name || 'Sản phẩm chưa xác định'}
                          </div>
                        </div>
                        <span className="font-mono text-xs font-semibold px-2.5 py-1 rounded-md bg-slate-100 border border-slate-200 text-slate-800 shrink-0">
                          {l.lot_code}
                        </span>
                      </div>

                      {l.shade_tone && (
                        <div className="text-xs text-slate-600">Tone màu: {l.shade_tone}</div>
                      )}

                      <div className="grid grid-cols-3 gap-2 bg-slate-50 border border-slate-200 rounded-lg p-2.5 text-center">
                        <div>
                          <div className="text-[11px] text-slate-500">Thực tế</div>
                          <div className="text-sm font-semibold text-slate-900 font-mono tabular-nums">
                            {l.qty_on_hand}
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] text-slate-500">Đã giữ</div>
                          <div className="text-sm font-semibold text-blue-600 font-mono tabular-nums">
                            {l.qty_reserved}
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] text-slate-500">Khả dụng</div>
                          <div
                            className={`text-sm font-bold font-mono tabular-nums ${
                              isLow ? 'text-red-600' : 'text-emerald-700'
                            }`}
                          >
                            {available}
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-2">
                        {onOpenQrLabel && prod && (
                          <button
                            type="button"
                            onClick={() => onOpenQrLabel(prod, l)}
                            className="flex-1 min-h-[44px] px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-800 inline-flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <Printer className="w-4 h-4 shrink-0" aria-hidden="true" />
                            <span>In tem QR</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openAdjustModal(l)}
                          className="flex-1 min-h-[44px] px-3 rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-200 text-xs font-semibold text-slate-800 inline-flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <ClipboardCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
                          <span>Kiểm kê</span>
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>

              {/* Desktop Table View (>= 768px) */}
              <div className="hidden md:block bg-white rounded-xl border border-slate-200 overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left border-collapse">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 text-xs font-semibold">
                      <tr>
                        <th className="px-4 py-3">Mã SKU & Tên gạch</th>
                        <th className="px-4 py-3">Lô & Tone màu</th>
                        <th className="px-4 py-3 text-right">Thực tế</th>
                        <th className="px-4 py-3 text-right">Đã giữ</th>
                        <th className="px-4 py-3 text-right">Khả dụng</th>
                        <th className="px-4 py-3 text-right">Thao tác</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredLots.map((l) => {
                        const prod = productsById.get(l.product_id);
                        const available = l.qty_on_hand - l.qty_reserved;
                        const isLow = available <= 20;
                        return (
                          <tr key={l.id} className="hover:bg-slate-50/70">
                            <td className="px-4 py-3">
                              <div className="font-mono font-semibold text-slate-900">
                                {prod?.sku || 'Chưa rõ SKU'}
                              </div>
                              <div className="text-xs text-slate-500">{prod?.name}</div>
                            </td>
                            <td className="px-4 py-3">
                              <span className="font-mono text-xs font-semibold px-2 py-0.5 rounded bg-slate-100 border border-slate-200">
                                {l.lot_code}
                              </span>
                              <div className="text-xs text-slate-500 mt-0.5">{l.shade_tone}</div>
                            </td>
                            <td className="px-4 py-3 text-right font-semibold font-mono tabular-nums">
                              {l.qty_on_hand}
                            </td>
                            <td className="px-4 py-3 text-right text-blue-600 font-mono tabular-nums">
                              {l.qty_reserved}
                            </td>
                            <td className="px-4 py-3 text-right">
                              <span
                                className={`font-bold font-mono tabular-nums ${
                                  isLow ? 'text-red-600' : 'text-emerald-700'
                                }`}
                              >
                                {available} thùng
                              </span>
                              {isLow && (
                                <span
                                  className="inline-flex items-center text-red-600 ml-1.5 align-middle"
                                  title="Lô sắp hết hàng"
                                >
                                  <AlertCircle className="w-3.5 h-3.5" aria-hidden="true" />
                                </span>
                              )}
                            </td>
                            <td className="px-4 py-3 text-right">
                              <div className="inline-flex items-center justify-end gap-2">
                                {onOpenQrLabel && prod && (
                                  <button
                                    type="button"
                                    onClick={() => onOpenQrLabel(prod, l)}
                                    className="min-h-[44px] inline-flex items-center gap-1.5 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-800 cursor-pointer"
                                  >
                                    <Printer className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                    <span>In tem QR</span>
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => openAdjustModal(l)}
                                  className="min-h-[44px] inline-flex items-center gap-1.5 px-3 rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-200 text-xs font-medium text-slate-800 cursor-pointer"
                                >
                                  <ClipboardCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                  <span>Kiểm kê</span>
                                </button>
                              </div>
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

      {/* TAB 3: NHẬP KHO & THẺ KHO */}
      {subTab === 'import_history' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <form
            onSubmit={handleImport}
            className="lg:col-span-4 bg-white rounded-xl border border-slate-200 p-4 space-y-3 h-fit"
          >
            <div className="flex items-center gap-2 font-bold text-sm text-slate-900">
              <ArrowDownToLine className="w-4 h-4 text-blue-600 shrink-0" aria-hidden="true" />
              <span>Phiếu Nhập Kho</span>
            </div>

            <div>
              <label htmlFor="import-source" className="block text-xs font-medium text-slate-600">
                Nguồn nhập
              </label>
              <select
                id="import-source"
                value={importSource}
                onChange={(e) =>
                  setImportSource(e.target.value as 'import_purchase' | 'import_transfer')
                }
                className="w-full min-h-[44px] mt-1 rounded-lg border border-slate-300 px-3 text-xs bg-white cursor-pointer"
              >
                <option value="import_purchase">Nhập từ Kho Tổng / Nhà máy</option>
                <option value="import_transfer">Điều chuyển từ Chi nhánh khác</option>
              </select>
            </div>

            <div>
              <label htmlFor="import-lot" className="block text-xs font-medium text-slate-600">
                Chọn Lô gạch
              </label>
              <select
                id="import-lot"
                value={effectiveImportLotId}
                onChange={(e) => setImportLotId(e.target.value)}
                disabled={lots.length === 0}
                className="w-full min-h-[44px] mt-1 rounded-lg border border-slate-300 px-3 text-xs bg-white cursor-pointer disabled:bg-slate-100"
              >
                {lots.length === 0 ? (
                  <option value="">Chưa có lô gạch nào</option>
                ) : (
                  lots.map((l) => {
                    const prod = productsById.get(l.product_id);
                    return (
                      <option key={l.id} value={l.id}>
                        {prod?.sku || 'SKU'} | {l.lot_code} (Tồn: {l.qty_on_hand})
                      </option>
                    );
                  })
                )}
              </select>
            </div>

            <div>
              <label htmlFor="import-qty" className="block text-xs font-medium text-slate-600">
                Số lượng nhập (Thùng)
              </label>
              <input
                id="import-qty"
                type="number"
                min={1}
                value={importQty}
                onChange={(e) => setImportQty(Math.max(1, Number(e.target.value) || 1))}
                className="w-full min-h-[44px] mt-1 rounded-lg border border-slate-300 px-3 text-sm font-mono tabular-nums"
              />
            </div>

            <div>
              <label htmlFor="import-note" className="block text-xs font-medium text-slate-600">
                Ghi chú / Số chứng từ
              </label>
              <input
                id="import-note"
                value={importNote}
                onChange={(e) => setImportNote(e.target.value)}
                className="w-full min-h-[44px] mt-1 rounded-lg border border-slate-300 px-3 text-xs"
              />
            </div>

            <button
              type="submit"
              disabled={!effectiveImportLotId || importingStock}
              className="w-full min-h-[44px] rounded-lg bg-slate-900 hover:bg-slate-800 disabled:bg-slate-300 text-white font-semibold text-xs cursor-pointer disabled:cursor-not-allowed"
            >
              {importingStock ? 'Đang ghi nhận nhập kho...' : 'Xác nhận Nhập kho'}
            </button>
          </form>

          <div className="lg:col-span-8 bg-white rounded-xl border border-slate-200 overflow-hidden">
            <div className="p-3.5 border-b border-slate-200 font-bold text-sm text-slate-900">
              Thẻ Kho: Lịch sử Xuất / Nhập gần đây
            </div>

            {inventoryTxs.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                Chưa ghi nhận giao dịch xuất nhập kho nào.
              </div>
            ) : (
              <>
                {/* Mobile Card View (< 768px) */}
                <div className="md:hidden divide-y divide-slate-100">
                  {inventoryTxs.map((tx) => (
                    <article key={tx.id} className="p-3.5 space-y-1.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <div className="font-mono font-semibold text-slate-900">
                          {tx.product_sku} | {tx.lot_code}
                        </div>
                        <span
                          className={`font-bold font-mono tabular-nums ${
                            tx.qty_change >= 0 ? 'text-emerald-700' : 'text-red-600'
                          }`}
                        >
                          {tx.qty_change >= 0 ? `+${tx.qty_change}` : tx.qty_change} thùng
                        </span>
                      </div>
                      <div className="text-slate-700 font-medium">{getTxTypeLabel(tx.tx_type)}</div>
                      {tx.note && <div className="text-slate-600">{tx.note}</div>}
                      <div className="text-slate-500">Thực hiện: {tx.performed_by}</div>
                    </article>
                  ))}
                </div>

                {/* Desktop Table View (>= 768px) */}
                <div className="hidden md:block overflow-x-auto max-h-96">
                  <table className="w-full text-xs text-left border-collapse">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                      <tr>
                        <th className="px-4 py-3">Mã gạch & Lô</th>
                        <th className="px-4 py-3">Loại giao dịch</th>
                        <th className="px-4 py-3 text-right">Biến động</th>
                        <th className="px-4 py-3">Người thực hiện & Ghi chú</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {inventoryTxs.map((tx) => (
                        <tr key={tx.id}>
                          <td className="px-4 py-2.5">
                            <div className="font-mono font-semibold text-slate-900">
                              {tx.product_sku}
                            </div>
                            <div className="font-mono text-slate-500">{tx.lot_code}</div>
                          </td>
                          <td className="px-4 py-2.5 text-slate-700">
                            {getTxTypeLabel(tx.tx_type)}
                          </td>
                          <td
                            className={`px-4 py-2.5 text-right font-bold font-mono tabular-nums ${
                              tx.qty_change >= 0 ? 'text-emerald-700' : 'text-red-600'
                            }`}
                          >
                            {tx.qty_change >= 0 ? `+${tx.qty_change}` : tx.qty_change}
                          </td>
                          <td className="px-4 py-2.5">
                            <div className="text-slate-800">{tx.note}</div>
                            <div className="text-slate-500">{tx.performed_by}</div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Modal Kiểm kê / Báo vỡ tại kho */}
      {adjustLot && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/40 flex items-center justify-center p-4"
          onClick={() => {
            if (!savingAdjust) setAdjustLot(null);
          }}
        >
          <form
            role="dialog"
            aria-modal="true"
            aria-labelledby="stocktake-modal-title"
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSaveAdjust}
            className="bg-white rounded-xl max-w-md w-full p-5 space-y-4 border border-slate-300"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 id="stocktake-modal-title" className="font-bold text-slate-900">
                Kiểm kê Lô <span className="font-mono">{adjustLot.lot_code}</span>
              </h3>
              <button
                type="button"
                onClick={() => setAdjustLot(null)}
                disabled={savingAdjust}
                className="min-h-[44px] px-3 rounded-lg text-xs font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
              >
                Đóng
              </button>
            </div>

            <div className="text-xs text-slate-600">
              Tồn hệ thống hiện tại:{' '}
              <strong className="font-mono tabular-nums">{adjustLot.qty_on_hand} thùng</strong>
            </div>

            <div>
              <label htmlFor="adjust-actual-qty" className="block text-xs font-medium text-slate-600">
                Số lượng đếm thực tế (Thùng)
              </label>
              <input
                id="adjust-actual-qty"
                type="number"
                min={0}
                value={actualQty}
                onChange={(e) => setActualQty(Math.max(0, Number(e.target.value) || 0))}
                className="w-full min-h-[44px] mt-1 rounded-lg border border-slate-300 px-3 text-sm font-semibold font-mono tabular-nums"
              />
              <div className="text-xs mt-1 text-slate-500">
                Chênh lệch:{' '}
                <strong className="font-mono tabular-nums">
                  {actualQty - adjustLot.qty_on_hand} thùng
                </strong>
              </div>
            </div>

            {actualQty < adjustLot.qty_on_hand && (
              <label className="min-h-[44px] flex items-center gap-2 text-xs text-red-700 font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={isBreakage}
                  onChange={(e) => setIsBreakage(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 cursor-pointer"
                />
                <span>Hao hụt do bể vỡ tại kho (tự động trừ vào Chi phí vận hành)</span>
              </label>
            )}

            <div>
              <label htmlFor="adjust-reason" className="block text-xs font-medium text-slate-600">
                Lý do kiểm kê
              </label>
              <input
                id="adjust-reason"
                required
                value={adjustReason}
                onChange={(e) => setAdjustReason(e.target.value)}
                placeholder="VD: Kiểm kê định kỳ / Vỡ khi bốc xếp..."
                className="w-full min-h-[44px] mt-1 rounded-lg border border-slate-300 px-3 text-xs"
              />
            </div>

            <button
              type="submit"
              disabled={savingAdjust}
              className="w-full min-h-[44px] rounded-lg bg-slate-900 hover:bg-slate-800 disabled:bg-slate-300 text-white font-semibold text-xs cursor-pointer disabled:cursor-not-allowed"
            >
              {savingAdjust ? 'Đang lưu kiểm kê...' : 'Lưu kết quả kiểm kê'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
