'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  ARCHITECTURAL_GROUPS,
  ArchitecturalTileGroup,
  InventoryTransaction,
  ORDER_STATUS_LABELS,
  Order,
  PRODUCT_CATEGORY_LABELS,
  ProductCategory,
  ProductGroupCode,
  TileLot,
  TileProduct,
  UserProfile,
} from '@/types/domain';
import { formatVND } from '@/lib/demo-data';
import {
  AlertCircle,
  AlertTriangle,
  Archive,
  ArrowDownToLine,
  Boxes,
  ClipboardCheck,
  FileSpreadsheet,
  History,
  Layers,
  PackageCheck,
  Pencil,
  Plus,
  Printer,
  QrCode,
  RotateCcw,
  Search,
  Trash2,
  Truck,
  X,
} from 'lucide-react';

export interface SaveWarehouseProductPayload {
  productId?: string;
  sku: string;
  name: string;
  product_category?: ProductCategory;
  product_group?: ProductGroupCode;
  unit_label?: string;
  size_label: string;
  material: string;
  surface: string;
  sqm_per_box: number;
  pieces_per_box: number;
  weight_kg_per_box: number;
  retail_price: number;
  contractor_price: number;
  cost_price?: number;
  is_active?: boolean;
  initialLotCode?: string;
  initialShadeTone?: string;
  initialQty?: number;
}

export const SELF_CLAIM_DRIVER_VALUE = '__SELF_CLAIM__';

interface WarehouseWorkspaceProps {
  products: TileProduct[];
  lots: TileLot[];
  orders: Order[];
  inventoryTxs: InventoryTransaction[];
  drivers: UserProfile[];
  activeDriverLoads: Record<string, number>;
  canImportCatalog?: boolean;
  readOnlyInventory?: boolean;
  onConfirmExport: (orderId: string, driverId: string | null) => Promise<void> | void;
  onImportStock: (
    lotId: string,
    qtyBoxes: number,
    sourceType: 'import_purchase' | 'import_transfer',
    note: string
  ) => Promise<void> | void;
  onImportNewLot?: (
    productId: string,
    lotCode: string,
    shadeTone: string,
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
  onSaveProduct?: (input: SaveWarehouseProductPayload) => Promise<void> | void;
  onDeleteProduct?: (productId: string) => Promise<'deleted' | 'archived' | void> | void;
  onOpenImportModal?: () => void;
  onOpenQrScanner?: () => void;
  onOpenQrLabel?: (product: TileProduct, lot: TileLot) => void;
  qrLotSelection?: { lotId: string; lotCode: string; seq: number } | null;
  onQrLotSelectionConsumed?: () => void;
}

type WarehouseTab = 'export_queue' | 'stock_lots' | 'import_history' | 'catalog';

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
  const isSelfClaim = selectedDriverId === SELF_CLAIM_DRIVER_VALUE;
  const selectedDriver =
    !isSelfClaim && selectedDriverId ? driversById.get(selectedDriverId) : undefined;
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

  const canSubmit = hasEnoughStock && (isSelfClaim || Boolean(selectedDriver)) && !isExporting;

  const barColorClass = isOverloaded
    ? 'bg-red-600'
    : isNearLimit
      ? 'bg-amber-500'
      : 'bg-emerald-600';

  return (
    <div className="space-y-3">
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <label htmlFor={selectId} className="block text-xs font-medium text-slate-700">
            Điều phối giao hàng
          </label>
        </div>
        <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="Hình thức phân công tài xế">
          <button
            type="button"
            disabled={isExporting}
            onClick={() => {
              if (isSelfClaim) onSelectDriver('');
            }}
            className={`min-h-[40px] px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 ${
              !isSelfClaim
                ? 'bg-[#31C3E3] border-[#31C3E3] text-slate-950'
                : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
            }`}
          >
            Chỉ định tài xế
          </button>
          <button
            type="button"
            disabled={isExporting}
            onClick={() => onSelectDriver(SELF_CLAIM_DRIVER_VALUE)}
            className={`min-h-[40px] px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 ${
              isSelfClaim
                ? 'bg-[#31C3E3] border-[#31C3E3] text-slate-950'
                : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
            }`}
          >
            Tài xế tự nhận đơn
          </button>
        </div>

        {!isSelfClaim && (
          <select
            id={selectId}
            value={selectedDriverId}
            onChange={(e) => onSelectDriver(e.target.value)}
            disabled={isExporting}
            className="w-full min-h-[44px] px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 cursor-pointer disabled:bg-slate-100 disabled:cursor-not-allowed"
          >
            <option value="">
              {activeDrivers.length === 0
                ? 'Chưa có tài xế đang hoạt động'
                : 'Chọn tài xế nhận đơn...'}
            </option>
            <option value={SELF_CLAIM_DRIVER_VALUE}>
              Tài xế tự nhận đơn (Mở cho tài xế chi nhánh)
            </option>
            {activeDrivers.map((driver) => (
              <option key={driver.id} value={driver.id}>
                {formatDriverOptionLabel(driver)}
              </option>
            ))}
          </select>
        )}
      </div>

      {isSelfClaim ? (
        <div className="rounded-lg border border-[#99E2F3] bg-[#ECFBFE] p-3 space-y-1.5 text-xs text-slate-800">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-semibold text-slate-900">
              <Truck className="w-3.5 h-3.5 text-[#0E7490] shrink-0" aria-hidden="true" />
              <span>Xuất kho mở — Tài xế tự nhận đơn</span>
            </span>
            <span className="font-mono tabular-nums font-semibold text-slate-900">
              {formatNumber(orderWeight)} kg
            </span>
          </div>
          <p className="text-slate-700 leading-relaxed">
            Đơn sẽ chuyển sang mục <strong>Đơn mở · Chờ nhận</strong> để tài xế trong chi nhánh tự
            bấm nhận đi giao.
          </p>
        </div>
      ) : selectedDriver ? (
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
          Chọn tài xế để kiểm tra tải trọng xe hoặc bấm <strong>Tài xế tự nhận đơn</strong> (đơn
          này nặng{' '}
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
              : isSelfClaim
                ? 'Xác nhận Xuất kho (Tài xế tự nhận)'
                : 'Xác nhận Xuất kho'}
        </span>
      </button>

      {hasEnoughStock && !isSelfClaim && !selectedDriver && (
        <p className="text-xs text-amber-700">
          Vui lòng chọn tài xế giao hàng hoặc bật &ldquo;Tài xế tự nhận đơn&rdquo; trước khi xuất
          kho.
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
  readOnlyInventory = false,
  onConfirmExport,
  onImportStock,
  onImportNewLot,
  onStocktakeAdjust,
  onSaveProduct,
  onDeleteProduct,
  onOpenImportModal,
  onOpenQrScanner,
  onOpenQrLabel,
  qrLotSelection,
  onQrLotSelectionConsumed,
}: WarehouseWorkspaceProps) {
  const [subTab, setSubTab] = useState<WarehouseTab>(
    readOnlyInventory ? 'stock_lots' : 'export_queue'
  );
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
  const [importModeType, setImportModeType] = useState<'existing_lot' | 'new_lot'>('existing_lot');
  const [importProductId, setImportProductId] = useState('');
  const [importNewLotCode, setImportNewLotCode] = useState('');
  const [importNewShadeTone, setImportNewShadeTone] = useState('Tone S1 / Cal 01');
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

  // Danh mục hàng hóa (Thêm / Sửa / Xóa)
  const [catalogSearch, setCatalogSearch] = useState('');
  const [catalogStatusFilter, setCatalogStatusFilter] = useState<'all' | 'active' | 'archived'>('all');
  const [catalogCategoryFilter, setCatalogCategoryFilter] = useState<'all' | ProductCategory>('all');
  const [catalogGroupFilter, setCatalogGroupFilter] = useState<'all' | ArchitecturalTileGroup>('all');
  const [productModalOpen, setProductModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<TileProduct | null>(null);
  const [formCategory, setFormCategory] = useState<ProductCategory>('architectural_tile');
  const [formGroup, setFormGroup] = useState<ProductGroupCode>('I');
  const [formUnitLabel, setFormUnitLabel] = useState('Thùng');
  const [formSku, setFormSku] = useState('');
  const [formName, setFormName] = useState('');
  const [formSizeLabel, setFormSizeLabel] = useState('60x60');
  const [formMaterial, setFormMaterial] = useState('Porcelain');
  const [formSurface, setFormSurface] = useState('Men bóng');
  const [formSqmPerBox, setFormSqmPerBox] = useState('1.44');
  const [formPiecesPerBox, setFormPiecesPerBox] = useState('4');
  const [formWeightKgPerBox, setFormWeightKgPerBox] = useState('28');
  const [formRetailPrice, setFormRetailPrice] = useState('');
  const [formContractorPrice, setFormContractorPrice] = useState('');
  const [formCostPrice, setFormCostPrice] = useState('');
  const [formIsActive, setFormIsActive] = useState(true);
  const [formInitialLotCode, setFormInitialLotCode] = useState('');
  const [formInitialShadeTone, setFormInitialShadeTone] = useState('');
  const [formInitialQty, setFormInitialQty] = useState('');
  const [productFormError, setProductFormError] = useState<string | null>(null);
  const [savingProduct, setSavingProduct] = useState(false);
  const [deleteProductTarget, setDeleteProductTarget] = useState<TileProduct | null>(null);
  const [deletingProductId, setDeletingProductId] = useState<string | null>(null);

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

  useEffect(() => {
    if (!productModalOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !savingProduct) {
        setProductModalOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [productModalOpen, savingProduct]);

  useEffect(() => {
    if (!deleteProductTarget) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !deletingProductId) {
        setDeleteProductTarget(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [deleteProductTarget, deletingProductId]);

  const productsById = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const lotsById = useMemo(() => new Map(lots.map((l) => [l.id, l])), [lots]);

  const activeDrivers = useMemo(
    () =>
      drivers.filter(
        (d) =>
          (d.role === 'driver' || d.role === 'sales' || d.role === 'branch_manager') &&
          d.is_active !== false
      ),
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

  const openDispatchedOrders = useMemo(
    () => orders.filter((o) => o.status === 'dispatched' && !o.driver_id),
    [orders]
  );

  const filteredLots = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return lots.filter((l) => {
      const prod = productsById.get(l.product_id);
      const isArchivedEmpty =
        prod?.is_active === false && l.qty_on_hand === 0 && l.qty_reserved === 0;
      if (isArchivedEmpty && !q) return false;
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

  const activeImportLots = useMemo(
    () => lots.filter((l) => productsById.get(l.product_id)?.is_active !== false),
    [lots, productsById]
  );

  const productStockSummary = useMemo(() => {
    const summary = new Map<string, { onHand: number; reserved: number; lotCount: number }>();
    for (const lot of lots) {
      const prev = summary.get(lot.product_id) || { onHand: 0, reserved: 0, lotCount: 0 };
      summary.set(lot.product_id, {
        onHand: prev.onHand + lot.qty_on_hand,
        reserved: prev.reserved + lot.qty_reserved,
        lotCount: prev.lotCount + 1,
      });
    }
    return summary;
  }, [lots]);

  const activeProductsCount = useMemo(
    () => products.filter((p) => p.is_active !== false).length,
    [products]
  );
  const archivedProductsCount = products.length - activeProductsCount;

  const filteredCatalogProducts = useMemo(() => {
    const q = catalogSearch.trim().toLowerCase();
    return products
      .filter((p) => {
        const isActive = p.is_active !== false;
        const cat: ProductCategory =
          p.product_category === 'sanitary_ware' ? 'sanitary_ware' : 'architectural_tile';
        const grp = p.product_group || (cat === 'sanitary_ware' ? 'TBVS' : 'I');
        if (catalogStatusFilter === 'active' && !isActive) return false;
        if (catalogStatusFilter === 'archived' && isActive) return false;
        if (catalogCategoryFilter !== 'all' && cat !== catalogCategoryFilter) return false;
        if (catalogCategoryFilter !== 'sanitary_ware' && catalogGroupFilter !== 'all' && grp !== catalogGroupFilter) {
          return false;
        }
        if (!q) return true;
        return (
          p.sku.toLowerCase().includes(q) ||
          p.name.toLowerCase().includes(q) ||
          p.size_label.toLowerCase().includes(q) ||
          p.material.toLowerCase().includes(q) ||
          p.surface.toLowerCase().includes(q) ||
          String(grp).toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const aActive = a.is_active !== false ? 0 : 1;
        const bActive = b.is_active !== false ? 0 : 1;
        if (aActive !== bActive) return aActive - bActive;
        return a.sku.localeCompare(b.sku, 'vi');
      });
  }, [products, catalogSearch, catalogStatusFilter, catalogCategoryFilter, catalogGroupFilter]);

  const totalBoxes = useMemo(() => lots.reduce((s, l) => s + l.qty_on_hand, 0), [lots]);
  const totalReserved = useMemo(() => lots.reduce((s, l) => s + l.qty_reserved, 0), [lots]);
  const lowLotsCount = useMemo(
    () => lots.filter((l) => l.qty_on_hand - l.qty_reserved <= 20).length,
    [lots]
  );

  const effectiveImportLotId = useMemo(() => {
    if (activeImportLots.some((l) => l.id === importLotId)) {
      return importLotId;
    }
    return activeImportLots[0]?.id || '';
  }, [activeImportLots, importLotId]);

  const getSelectedDriverId = (order: Order): string => {
    const chosen = selectedDrivers[order.id];
    if (chosen !== undefined) {
      if (chosen === SELF_CLAIM_DRIVER_VALUE) {
        return SELF_CLAIM_DRIVER_VALUE;
      }
      return driversById.has(chosen) ? chosen : '';
    }
    if (order.driver_id && driversById.has(order.driver_id)) {
      return order.driver_id;
    }
    return '';
  };

  const handleConfirmOrderExport = async (order: Order) => {
    const selectedValue = getSelectedDriverId(order);
    const isSelfClaim = selectedValue === SELF_CLAIM_DRIVER_VALUE;
    const driverId = isSelfClaim ? null : selectedValue;
    if (!isSelfClaim && !driverId) {
      setActionError(
        'Vui lòng chọn tài xế giao hàng hoặc chọn "Tài xế tự nhận đơn" trước khi xác nhận xuất kho.'
      );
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
    if (importQty <= 0) return;
    setActionError(null);
    setImportingStock(true);
    try {
      if (importModeType === 'new_lot' && onImportNewLot) {
        const targetProductId = importProductId || products[0]?.id || '';
        const cleanLotCode = importNewLotCode.trim().toUpperCase();
        if (!targetProductId || !cleanLotCode) {
          setActionError('Vui lòng chọn mã hàng và nhập mã lô mới.');
          setImportingStock(false);
          return;
        }
        await onImportNewLot(
          targetProductId,
          cleanLotCode,
          importNewShadeTone.trim() || 'Tone S1 / Cal 01',
          importQty,
          importSource,
          importNote.trim()
        );
        setImportNewLotCode('');
        setImportQty(20);
      } else {
        if (!effectiveImportLotId) {
          setImportingStock(false);
          return;
        }
        await onImportStock(effectiveImportLotId, importQty, importSource, importNote.trim());
        setImportQty(20);
      }
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Không thể nhập kho lô hàng.');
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

  const openCreateProductModal = () => {
    setEditingProduct(null);
    setFormCategory('architectural_tile');
    setFormGroup('I');
    setFormUnitLabel('Thùng');
    setFormSku('');
    setFormName('');
    setFormSizeLabel('60x60');
    setFormMaterial('Porcelain');
    setFormSurface('Men bóng');
    setFormSqmPerBox('1.44');
    setFormPiecesPerBox('4');
    setFormWeightKgPerBox('28');
    setFormRetailPrice('');
    setFormContractorPrice('');
    setFormCostPrice('');
    setFormIsActive(true);
    setFormInitialLotCode('');
    setFormInitialShadeTone('');
    setFormInitialQty('');
    setProductFormError(null);
    setProductModalOpen(true);
  };

  const openEditProductModal = (product: TileProduct) => {
    const cat: ProductCategory =
      product.product_category === 'sanitary_ware' ? 'sanitary_ware' : 'architectural_tile';
    setEditingProduct(product);
    setFormCategory(cat);
    setFormGroup(product.product_group || (cat === 'sanitary_ware' ? 'TBVS' : 'I'));
    setFormUnitLabel(product.unit_label || (cat === 'sanitary_ware' ? 'Bộ' : 'Thùng'));
    setFormSku(product.sku);
    setFormName(product.name);
    setFormSizeLabel(product.size_label);
    setFormMaterial(product.material);
    setFormSurface(product.surface);
    setFormSqmPerBox(String(product.sqm_per_box));
    setFormPiecesPerBox(String(product.pieces_per_box));
    setFormWeightKgPerBox(String(product.weight_kg_per_box));
    setFormRetailPrice(String(product.retail_price));
    setFormContractorPrice(String(product.contractor_price));
    setFormCostPrice(
      canImportCatalog && product.cost_price != null ? String(product.cost_price) : ''
    );
    setFormIsActive(product.is_active !== false);
    setFormInitialLotCode('');
    setFormInitialShadeTone('');
    setFormInitialQty('');
    setProductFormError(null);
    setProductModalOpen(true);
  };

  const handleSubmitProductForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSaveProduct) return;

    const cleanSku = formSku.trim().toUpperCase();
    const cleanName = formName.trim();
    const cleanSize = formSizeLabel.trim() || (formCategory === 'sanitary_ware' ? 'Tiêu chuẩn' : '');
    const cleanMaterial = formMaterial.trim() || (formCategory === 'sanitary_ware' ? 'Sứ vệ sinh' : '');
    const cleanSurface = formSurface.trim() || (formCategory === 'sanitary_ware' ? 'Men nano' : '');

    if (!cleanSku) {
      setProductFormError('Vui lòng nhập mã SKU hàng hóa.');
      return;
    }
    if (!cleanName) {
      setProductFormError('Vui lòng nhập tên sản phẩm.');
      return;
    }
    if (!cleanSize || !cleanMaterial || !cleanSurface) {
      setProductFormError('Vui lòng nhập đầy đủ quy cách, chất liệu và bề mặt.');
      return;
    }

    const duplicateSku = products.find(
      (p) => p.sku.trim().toUpperCase() === cleanSku && p.id !== editingProduct?.id
    );
    if (duplicateSku) {
      setProductFormError(`Mã hàng "${cleanSku}" đã tồn tại trong danh mục chi nhánh.`);
      return;
    }

    const sqmPerBox = formCategory === 'sanitary_ware' ? 1 : Number(formSqmPerBox);
    const piecesPerBox = formCategory === 'sanitary_ware' ? 1 : Number(formPiecesPerBox);
    const weightKgPerBox = Number(formWeightKgPerBox);
    const retailPrice = Number(formRetailPrice);
    const contractorPrice = Number(formContractorPrice);

    if (formCategory === 'architectural_tile' && (!Number.isFinite(sqmPerBox) || sqmPerBox <= 0)) {
      setProductFormError('Số m²/thùng phải lớn hơn 0.');
      return;
    }
    if (formCategory === 'architectural_tile' && (!Number.isFinite(piecesPerBox) || piecesPerBox < 1)) {
      setProductFormError('Số viên/thùng phải lớn hơn hoặc bằng 1.');
      return;
    }
    if (!Number.isFinite(weightKgPerBox) || weightKgPerBox <= 0) {
      setProductFormError('Khối lượng (kg) phải lớn hơn 0.');
      return;
    }
    if (!Number.isFinite(retailPrice) || retailPrice < 0) {
      setProductFormError('Giá bán người tiêu dùng phải là số hợp lệ (>= 0).');
      return;
    }
    if (!Number.isFinite(contractorPrice) || contractorPrice < 0) {
      setProductFormError('Giá bán Cửa hàng phải là số hợp lệ (>= 0).');
      return;
    }

    let parsedCostPrice: number | undefined;
    if (canImportCatalog && formCostPrice.trim() !== '') {
      const val = Number(formCostPrice);
      if (!Number.isFinite(val) || val < 0) {
        setProductFormError('Giá vốn phải là số hợp lệ (>= 0).');
        return;
      }
      parsedCostPrice = Math.round(val);
    }

    let parsedInitialQty: number | undefined;
    if (!editingProduct && formInitialQty.trim() !== '') {
      const qVal = Number(formInitialQty);
      if (!Number.isFinite(qVal) || qVal < 0) {
        setProductFormError('Tồn đầu kỳ phải là số hợp lệ (>= 0).');
        return;
      }
      parsedInitialQty = Math.round(qVal);
    }

    setProductFormError(null);
    setActionError(null);
    setSavingProduct(true);
    try {
      await onSaveProduct({
        productId: editingProduct?.id,
        sku: cleanSku,
        name: cleanName,
        product_category: formCategory,
        product_group: formCategory === 'sanitary_ware' ? 'TBVS' : formGroup,
        unit_label: formUnitLabel.trim() || (formCategory === 'sanitary_ware' ? 'Bộ' : 'Thùng'),
        size_label: cleanSize,
        material: cleanMaterial,
        surface: cleanSurface,
        sqm_per_box: sqmPerBox,
        pieces_per_box: Math.round(piecesPerBox),
        weight_kg_per_box: weightKgPerBox,
        retail_price: Math.round(retailPrice),
        contractor_price: Math.round(contractorPrice),
        cost_price: parsedCostPrice,
        is_active: formIsActive,
        initialLotCode: !editingProduct ? formInitialLotCode.trim() || undefined : undefined,
        initialShadeTone: !editingProduct ? formInitialShadeTone.trim() || undefined : undefined,
        initialQty: !editingProduct ? parsedInitialQty : undefined,
      });
      setProductModalOpen(false);
      setEditingProduct(null);
      setSubTab('catalog');
    } catch (err) {
      setProductFormError(err instanceof Error ? err.message : 'Không thể lưu thông tin mã gạch.');
    } finally {
      setSavingProduct(false);
    }
  };

  const handleConfirmDeleteProduct = async () => {
    if (!deleteProductTarget || !onDeleteProduct) return;
    setActionError(null);
    setDeletingProductId(deleteProductTarget.id);
    try {
      await onDeleteProduct(deleteProductTarget.id);
      setDeleteProductTarget(null);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Không thể xóa mã gạch.');
      setDeleteProductTarget(null);
    } finally {
      setDeletingProductId(null);
    }
  };

  const handleReactivateProduct = async (product: TileProduct) => {
    if (!onSaveProduct) return;
    setActionError(null);
    setDeletingProductId(product.id);
    try {
      await onSaveProduct({
        productId: product.id,
        sku: product.sku,
        name: product.name,
        product_category: product.product_category,
        product_group: product.product_group,
        unit_label: product.unit_label,
        size_label: product.size_label,
        material: product.material,
        surface: product.surface,
        sqm_per_box: product.sqm_per_box,
        pieces_per_box: product.pieces_per_box,
        weight_kg_per_box: product.weight_kg_per_box,
        retail_price: product.retail_price,
        contractor_price: product.contractor_price,
        cost_price: canImportCatalog ? product.cost_price : undefined,
        is_active: true,
      });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Không thể khôi phục mã hàng.');
    } finally {
      setDeletingProductId(null);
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
          {!readOnlyInventory && (
            <button
              type="button"
              role="tab"
              aria-selected={subTab === 'export_queue'}
              onClick={() => setSubTab('export_queue')}
              className={`min-h-[44px] px-4 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors duration-150 cursor-pointer ${
                subTab === 'export_queue'
                  ? 'bg-[#31C3E3] text-slate-950'
                  : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              <PackageCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Xuất kho ({pendingOrders.length})</span>
            </button>
          )}
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'stock_lots'}
            onClick={() => setSubTab('stock_lots')}
            className={`min-h-[44px] px-4 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors duration-150 cursor-pointer ${
              subTab === 'stock_lots'
                ? 'bg-[#31C3E3] text-slate-950'
                : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
          >
            <Boxes className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{readOnlyInventory ? 'Xem Tồn kho theo lô' : 'Tồn kho & Kiểm kê'}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'import_history'}
            onClick={() => setSubTab('import_history')}
            className={`min-h-[44px] px-4 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors duration-150 cursor-pointer ${
              subTab === 'import_history'
                ? 'bg-[#31C3E3] text-slate-950'
                : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
          >
            <History className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{readOnlyInventory ? 'Thẻ kho (Lịch sử)' : 'Nhập kho & Thẻ kho'}</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'catalog'}
            onClick={() => setSubTab('catalog')}
            className={`min-h-[44px] px-4 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors duration-150 cursor-pointer ${
              subTab === 'catalog'
                ? 'bg-[#31C3E3] text-slate-950'
                : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
          >
            <Layers className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Danh mục hàng ({products.length})</span>
          </button>
        </div>

        {!readOnlyInventory && (onOpenQrScanner || onOpenImportModal || (canImportCatalog && onSaveProduct)) && (
          <div className="flex flex-wrap gap-2">
            {canImportCatalog && onSaveProduct && (
              <button
                type="button"
                onClick={openCreateProductModal}
                className="min-h-[44px] px-3.5 py-2 rounded-lg bg-[#31C3E3] hover:bg-[#22B2D3] text-slate-950 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors duration-150 cursor-pointer"
              >
                <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Thêm mã hàng</span>
              </button>
            )}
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
                                {item.qty_boxes}{' '}
                                {prod?.unit_label ||
                                  (prod?.product_category === 'sanitary_ware' ? 'bộ' : 'thùng')}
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
                                        {item.qty_boxes}{' '}
                                        {prod?.unit_label ||
                                          (prod?.product_category === 'sanitary_ware'
                                            ? 'bộ'
                                            : 'thùng')}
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

          {openDispatchedOrders.length > 0 && (
            <div className="bg-white rounded-xl border border-[#99E2F3] p-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
                  <Truck className="w-4 h-4 text-[#0E7490] shrink-0" aria-hidden="true" />
                  <span>
                    Đơn mở đã xuất kho — chờ tài xế tự nhận ({openDispatchedOrders.length})
                  </span>
                </div>
                <span className="text-xs text-slate-500">
                  Hiển thị trong mục Chờ nhận của tài xế chi nhánh
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {openDispatchedOrders.map((ord) => (
                  <div
                    key={ord.id}
                    className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-bold text-slate-900">{ord.order_code}</span>
                      <span className="font-mono tabular-nums font-semibold text-slate-700">
                        {formatNumber(ord.total_weight_kg)} kg
                      </span>
                    </div>
                    <div className="font-medium text-slate-800 truncate">{ord.customer_name}</div>
                    <div className="text-slate-600 truncate">
                      {ord.delivery_address || 'Chưa có địa chỉ giao'}
                    </div>
                  </div>
                ))}
              </div>
            </div>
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
              <span>Chỉ hiện lô lẻ / sắp hết (≤ 20 đơn vị)</span>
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
                        {!readOnlyInventory && (
                          <button
                            type="button"
                            onClick={() => openAdjustModal(l)}
                            className="flex-1 min-h-[44px] px-3 rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-200 text-xs font-semibold text-slate-800 inline-flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <ClipboardCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
                            <span>Kiểm kê</span>
                          </button>
                        )}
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
                                {available}{' '}
                                {prod?.unit_label ||
                                  (prod?.product_category === 'sanitary_ware' ? 'bộ' : 'thùng')}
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
                                {!readOnlyInventory && (
                                  <button
                                    type="button"
                                    onClick={() => openAdjustModal(l)}
                                    className="min-h-[44px] inline-flex items-center gap-1.5 px-3 rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-200 text-xs font-medium text-slate-800 cursor-pointer"
                                  >
                                    <ClipboardCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                    <span>Kiểm kê</span>
                                  </button>
                                )}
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

          {openDispatchedOrders.length > 0 && (
            <div className="bg-white rounded-xl border border-[#99E2F3] p-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
                  <Truck className="w-4 h-4 text-[#0E7490] shrink-0" aria-hidden="true" />
                  <span>
                    Đơn mở đã xuất kho — chờ tài xế tự nhận ({openDispatchedOrders.length})
                  </span>
                </div>
                <span className="text-xs text-slate-500">
                  Hiển thị trong mục Chờ nhận của tài xế chi nhánh
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {openDispatchedOrders.map((ord) => (
                  <div
                    key={ord.id}
                    className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-bold text-slate-900">{ord.order_code}</span>
                      <span className="font-mono tabular-nums font-semibold text-slate-700">
                        {formatNumber(ord.total_weight_kg)} kg
                      </span>
                    </div>
                    <div className="font-medium text-slate-800 truncate">{ord.customer_name}</div>
                    <div className="text-slate-600 truncate">
                      {ord.delivery_address || 'Chưa có địa chỉ giao'}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {/* TAB 3: NHẬP KHO & THẺ KHO */}
      {subTab === 'import_history' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {!readOnlyInventory && (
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

            {onImportNewLot && (
              <div className="grid grid-cols-2 gap-1.5 bg-slate-100 p-1 rounded-lg">
                <button
                  type="button"
                  onClick={() => setImportModeType('existing_lot')}
                  className={`min-h-[36px] px-2 rounded-md text-xs font-semibold cursor-pointer ${
                    importModeType === 'existing_lot'
                      ? 'bg-[#31C3E3] text-slate-950'
                      : 'text-slate-600'
                  }`}
                >
                  Nhập vào lô sẵn
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setImportModeType('new_lot');
                    if (!importProductId && products[0]) {
                      setImportProductId(products[0].id);
                    }
                  }}
                  className={`min-h-[36px] px-2 rounded-md text-xs font-semibold cursor-pointer ${
                    importModeType === 'new_lot'
                      ? 'bg-[#31C3E3] text-slate-950'
                      : 'text-slate-600'
                  }`}
                >
                  Tạo lô mới
                </button>
              </div>
            )}

            {importModeType === 'new_lot' && onImportNewLot ? (
              <div className="space-y-3">
                <div>
                  <label htmlFor="import-new-product" className="block text-xs font-medium text-slate-600">
                    Chọn Sản phẩm *
                  </label>
                  <select
                    id="import-new-product"
                    value={importProductId || products[0]?.id || ''}
                    onChange={(e) => setImportProductId(e.target.value)}
                    className="w-full min-h-[44px] mt-1 rounded-lg border border-slate-300 px-3 text-xs bg-white cursor-pointer"
                  >
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.sku} — {p.name} ({p.unit_label || 'Thùng'})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label htmlFor="import-new-lotcode" className="block text-xs font-medium text-slate-600">
                      Mã lô mới *
                    </label>
                    <input
                      id="import-new-lotcode"
                      required
                      value={importNewLotCode}
                      onChange={(e) => setImportNewLotCode(e.target.value.toUpperCase())}
                      placeholder="VD: LOT-26F9"
                      className="w-full min-h-[44px] mt-1 rounded-lg border border-slate-300 px-2.5 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label htmlFor="import-new-shade" className="block text-xs font-medium text-slate-600">
                      Tone màu
                    </label>
                    <input
                      id="import-new-shade"
                      value={importNewShadeTone}
                      onChange={(e) => setImportNewShadeTone(e.target.value)}
                      placeholder="Tone S1"
                      className="w-full min-h-[44px] mt-1 rounded-lg border border-slate-300 px-2.5 text-xs"
                    />
                  </div>
                </div>
              </div>
            ) : (
              <div>
                <label htmlFor="import-lot" className="block text-xs font-medium text-slate-600">
                  Chọn Lô hàng
                </label>
                <select
                  id="import-lot"
                  value={effectiveImportLotId}
                  onChange={(e) => setImportLotId(e.target.value)}
                  disabled={activeImportLots.length === 0}
                  className="w-full min-h-[44px] mt-1 rounded-lg border border-slate-300 px-3 text-xs bg-white cursor-pointer disabled:bg-slate-100"
                >
                  {activeImportLots.length === 0 ? (
                    <option value="">Chưa có lô hàng đang bán nào</option>
                  ) : (
                    activeImportLots.map((l) => {
                      const prod = productsById.get(l.product_id);
                      const u =
                        prod?.unit_label ||
                        (prod?.product_category === 'sanitary_ware' ? 'bộ' : 'thùng');
                      return (
                        <option key={l.id} value={l.id}>
                          {prod?.sku || 'SKU'} | {l.lot_code} (Tồn: {l.qty_on_hand} {u})
                        </option>
                      );
                    })
                  )}
                </select>
              </div>
            )}

            <div>
              <label htmlFor="import-qty" className="block text-xs font-medium text-slate-600">
                Số lượng nhập (
                {(() => {
                  const targetProdId =
                    importModeType === 'new_lot'
                      ? importProductId || products[0]?.id
                      : lotsById.get(effectiveImportLotId)?.product_id;
                  const p = targetProdId ? productsById.get(targetProdId) : undefined;
                  return (
                    p?.unit_label ||
                    (p?.product_category === 'sanitary_ware' ? 'Bộ' : 'Thùng')
                  );
                })()}
                )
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
              disabled={
                importingStock ||
                (importModeType === 'existing_lot'
                  ? !effectiveImportLotId
                  : !importNewLotCode.trim())
              }
              className="w-full min-h-[44px] rounded-lg bg-[#31C3E3] hover:bg-[#22B3D3] disabled:bg-slate-200 disabled:text-slate-500 text-slate-950 font-semibold text-xs cursor-pointer disabled:cursor-not-allowed"
            >
              {importingStock ? 'Đang ghi nhận nhập kho...' : 'Xác nhận Nhập kho'}
            </button>
            </form>
          )}

          <div
            className={`${
              readOnlyInventory ? 'lg:col-span-12' : 'lg:col-span-8'
            } bg-white rounded-xl border border-slate-200 overflow-hidden`}
          >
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
              <strong className="font-mono tabular-nums">
                {adjustLot.qty_on_hand}{' '}
                {(() => {
                  const p = productsById.get(adjustLot.product_id);
                  return (
                    p?.unit_label ||
                    (p?.product_category === 'sanitary_ware' ? 'bộ' : 'thùng')
                  );
                })()}
              </strong>
            </div>

            <div>
              <label htmlFor="adjust-actual-qty" className="block text-xs font-medium text-slate-600">
                Số lượng đếm thực tế (
                {(() => {
                  const p = productsById.get(adjustLot.product_id);
                  return (
                    p?.unit_label ||
                    (p?.product_category === 'sanitary_ware' ? 'Bộ' : 'Thùng')
                  );
                })()}
                )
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
                  {actualQty - adjustLot.qty_on_hand}{' '}
                  {(() => {
                    const p = productsById.get(adjustLot.product_id);
                    return (
                      p?.unit_label ||
                      (p?.product_category === 'sanitary_ware' ? 'bộ' : 'thùng')
                    );
                  })()}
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

      {/* TAB 4: DANH MỤC MÃ GẠCH (SKU) */}
      {subTab === 'catalog' && (
        <section aria-label="Danh mục mã gạch chi nhánh" className="space-y-3">
          <div className="bg-white rounded-xl border border-slate-200 p-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search
                className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                value={catalogSearch}
                onChange={(e) => setCatalogSearch(e.target.value)}
                placeholder="Tìm mã SKU, tên gạch, kích thước, chất liệu..."
                aria-label="Tìm kiếm mã gạch trong danh mục"
                className="w-full min-h-[44px] pl-9 pr-3 rounded-lg border border-slate-300 text-sm text-slate-900"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {(
                [
                  { id: 'all', label: 'Tất cả dạng' },
                  { id: 'architectural_tile', label: 'Gạch kiến trúc' },
                  { id: 'sanitary_ware', label: 'Thiết bị vệ sinh' },
                ] as const
              ).map((catOpt) => (
                <button
                  key={catOpt.id}
                  type="button"
                  onClick={() => setCatalogCategoryFilter(catOpt.id)}
                  className={`min-h-[44px] px-3 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                    catalogCategoryFilter === catOpt.id
                      ? 'bg-[#31C3E3] border-[#31C3E3] text-slate-950'
                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {catOpt.label}
                </button>
              ))}

              {catalogCategoryFilter !== 'sanitary_ware' && (
                <select
                  aria-label="Lọc theo nhóm gạch"
                  value={catalogGroupFilter}
                  onChange={(e) =>
                    setCatalogGroupFilter(e.target.value as 'all' | ArchitecturalTileGroup)
                  }
                  className="min-h-[44px] px-3 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  <option value="all">Tất cả nhóm (I-V)</option>
                  {ARCHITECTURAL_GROUPS.map((g) => (
                    <option key={g} value={g}>
                      Nhóm {g}
                    </option>
                  ))}
                </select>
              )}

              {(
                [
                  { id: 'all', label: `Tất cả (${products.length})` },
                  { id: 'active', label: `Đang bán (${activeProductsCount})` },
                  { id: 'archived', label: `Ngừng bán (${archivedProductsCount})` },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setCatalogStatusFilter(opt.id)}
                  className={`min-h-[44px] px-3 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                    catalogStatusFilter === opt.id
                      ? 'bg-slate-900 border-slate-900 text-white'
                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {opt.label}
                </button>
              ))}

              {canImportCatalog && onSaveProduct && (
                <button
                  type="button"
                  onClick={openCreateProductModal}
                  className="min-h-[44px] px-3.5 rounded-lg bg-[#31C3E3] hover:bg-[#22B2D3] text-slate-950 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Thêm mã hàng</span>
                </button>
              )}
            </div>
          </div>

          {filteredCatalogProducts.length === 0 ? (
            <div className="bg-white rounded-xl border border-slate-200 p-8 text-center text-sm text-slate-500 space-y-3">
              <p>Chưa có mã gạch nào phù hợp với bộ lọc hiện tại.</p>
              {canImportCatalog && onSaveProduct && products.length === 0 && (
                <button
                  type="button"
                  onClick={openCreateProductModal}
                  className="min-h-[44px] px-4 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Tạo mã gạch đầu tiên</span>
                </button>
              )}
            </div>
          ) : (
            <>
              {/* Mobile Card View (< 768px) */}
              <div className="md:hidden space-y-3">
                {filteredCatalogProducts.map((prod) => {
                  const isActive = prod.is_active !== false;
                  const stock = productStockSummary.get(prod.id) || {
                    onHand: 0,
                    reserved: 0,
                    lotCount: 0,
                  };
                  const isBusy = deletingProductId === prod.id;

                  return (
                    <article
                      key={prod.id}
                      className={`bg-white rounded-xl border p-4 space-y-3 ${
                        isActive ? 'border-slate-200' : 'border-slate-200 bg-slate-50/70'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono font-bold text-sm text-slate-900">
                              {prod.sku}
                            </span>
                            <span className="px-2 py-0.5 rounded border border-[#99E2F3] bg-[#ECFBFE] text-xs font-semibold text-[#0C4A6E]">
                              {prod.product_category === 'sanitary_ware'
                                ? PRODUCT_CATEGORY_LABELS.sanitary_ware
                                : `Gạch Nhóm ${prod.product_group || 'I'}`}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded border text-xs font-medium ${
                                isActive
                                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                                  : 'bg-slate-100 border-slate-300 text-slate-600'
                              }`}
                            >
                              {isActive ? 'Đang bán' : 'Ngừng bán'}
                            </span>
                          </div>
                          <h3 className="font-semibold text-sm text-slate-900 mt-1">{prod.name}</h3>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2 text-xs">
                        <div className="rounded-lg bg-slate-50 border border-slate-200 p-2.5">
                          <div className="text-slate-500">Quy cách</div>
                          <div className="font-semibold text-slate-900 mt-0.5">
                            <span className="font-mono tabular-nums">{prod.size_label}</span>
                          </div>
                          <div className="text-slate-600 mt-0.5">
                            {prod.material} | {prod.surface}
                          </div>
                        </div>
                        <div className="rounded-lg bg-slate-50 border border-slate-200 p-2.5">
                          <div className="text-slate-500">Đóng gói & Tồn kho</div>
                          <div className="font-semibold text-slate-900 mt-0.5 font-mono tabular-nums">
                            {prod.product_category === 'sanitary_ware'
                              ? `ĐVT: ${prod.unit_label || 'Bộ'} | ${prod.weight_kg_per_box} kg`
                              : `${prod.sqm_per_box} m²/${prod.unit_label || 'thùng'} (${prod.pieces_per_box}v | ${prod.weight_kg_per_box} kg)`}
                          </div>
                          <div className="text-slate-600 mt-0.5 font-mono tabular-nums">
                            Tồn: {stock.onHand} {prod.unit_label || 'thùng'} ({stock.lotCount} lô)
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs">
                        <div>
                          <span className="text-slate-500">Lẻ: </span>
                          <span className="font-mono tabular-nums font-bold text-slate-900">
                            {formatVND(prod.retail_price)}
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-500">Thợ: </span>
                          <span className="font-mono tabular-nums font-semibold text-blue-700">
                            {formatVND(prod.contractor_price)}
                          </span>
                        </div>
                        {canImportCatalog && (
                          <div>
                            <span className="text-slate-500">Vốn: </span>
                            <span className="font-mono tabular-nums font-semibold text-slate-700">
                              {prod.cost_price != null ? formatVND(prod.cost_price) : 'Chưa nhập'}
                            </span>
                          </div>
                        )}
                      </div>

                      {canImportCatalog && (onSaveProduct || onDeleteProduct) && (
                        <div className="grid grid-cols-2 gap-2 pt-1">
                          {onSaveProduct && (
                            <button
                              type="button"
                              onClick={() => openEditProductModal(prod)}
                              disabled={isBusy}
                              className="min-h-[44px] px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                            >
                              <Pencil className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                              <span>Sửa mã gạch</span>
                            </button>
                          )}
                          {!isActive && onSaveProduct ? (
                            <button
                              type="button"
                              onClick={() => handleReactivateProduct(prod)}
                              disabled={isBusy}
                              className="min-h-[44px] px-3 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-xs font-semibold text-emerald-800 inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                            >
                              <RotateCcw className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                              <span>{isBusy ? 'Đang bật...' : 'Bán lại'}</span>
                            </button>
                          ) : (
                            onDeleteProduct && (
                              <button
                                type="button"
                                onClick={() => setDeleteProductTarget(prod)}
                                disabled={isBusy}
                                className="min-h-[44px] px-3 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-xs font-semibold text-red-700 inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                              >
                                <Trash2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                <span>Xóa mã gạch</span>
                              </button>
                            )
                          )}
                        </div>
                      )}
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
                        <th className="py-3.5 px-4">Mã gạch & Tên sản phẩm</th>
                        <th className="py-3.5 px-4">Quy cách & Đóng gói</th>
                        <th className="py-3.5 px-4 text-right">Giá lẻ / Giá thợ</th>
                        {canImportCatalog && <th className="py-3.5 px-4 text-right">Giá vốn</th>}
                        <th className="py-3.5 px-4 text-right">Tồn chi nhánh</th>
                        <th className="py-3.5 px-4">Trạng thái</th>
                        {canImportCatalog && (onSaveProduct || onDeleteProduct) && (
                          <th className="py-3.5 px-4 text-right">Thao tác</th>
                        )}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredCatalogProducts.map((prod) => {
                        const isActive = prod.is_active !== false;
                        const stock = productStockSummary.get(prod.id) || {
                          onHand: 0,
                          reserved: 0,
                          lotCount: 0,
                        };
                        const isBusy = deletingProductId === prod.id;

                        return (
                          <tr
                            key={prod.id}
                            className={isActive ? 'hover:bg-slate-50' : 'bg-slate-50/70'}
                          >
                            <td className="py-3 px-4">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-mono font-bold text-slate-900">{prod.sku}</span>
                                <span className="px-2 py-0.5 rounded border border-[#99E2F3] bg-[#ECFBFE] text-[11px] font-semibold text-[#0C4A6E]">
                                  {prod.product_category === 'sanitary_ware'
                                    ? PRODUCT_CATEGORY_LABELS.sanitary_ware
                                    : `Gạch Nhóm ${prod.product_group || 'I'}`}
                                </span>
                              </div>
                              <div className="text-xs font-medium text-slate-700 mt-0.5">
                                {prod.name}
                              </div>
                            </td>
                            <td className="py-3 px-4 text-xs text-slate-700">
                              <div>
                                <span className="font-mono tabular-nums font-semibold">
                                  {prod.size_label}
                                </span>{' '}
                                | {prod.material} ({prod.surface})
                              </div>
                              <div className="text-slate-500 mt-0.5 font-mono tabular-nums">
                                {prod.product_category === 'sanitary_ware'
                                  ? `ĐVT: ${prod.unit_label || 'Bộ'} | ${prod.weight_kg_per_box} kg`
                                  : `${prod.sqm_per_box} m²/${prod.unit_label || 'thùng'} | ${prod.pieces_per_box} viên | ${prod.weight_kg_per_box} kg`}
                              </div>
                            </td>
                            <td className="py-3 px-4 text-right text-xs">
                              <div className="font-mono tabular-nums font-bold text-slate-900">
                                NTD: {formatVND(prod.retail_price)}
                              </div>
                              <div className="font-mono tabular-nums text-[#0E7490] mt-0.5">
                                Cửa hàng: {formatVND(prod.contractor_price)}
                              </div>
                            </td>
                            {canImportCatalog && (
                              <td className="py-3 px-4 text-right text-xs font-mono tabular-nums text-slate-700">
                                {prod.cost_price != null ? formatVND(prod.cost_price) : 'Chưa nhập'}
                              </td>
                            )}
                            <td className="py-3 px-4 text-right text-xs font-mono tabular-nums">
                              <div className="font-bold text-slate-900">
                                {stock.onHand}{' '}
                                {prod.unit_label ||
                                  (prod.product_category === 'sanitary_ware' ? 'bộ' : 'thùng')}
                              </div>
                              <div className="text-slate-500 mt-0.5">{stock.lotCount} lô</div>
                            </td>
                            <td className="py-3 px-4">
                              <span
                                className={`inline-flex items-center px-2.5 py-0.5 rounded border text-xs font-medium ${
                                  isActive
                                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                                    : 'bg-slate-100 border-slate-300 text-slate-600'
                                }`}
                              >
                                {isActive ? 'Đang bán' : 'Ngừng bán'}
                              </span>
                            </td>
                            {canImportCatalog && (onSaveProduct || onDeleteProduct) && (
                              <td className="py-3 px-4 text-right">
                                <div className="inline-flex items-center justify-end gap-2">
                                  {onSaveProduct && (
                                    <button
                                      type="button"
                                      onClick={() => openEditProductModal(prod)}
                                      disabled={isBusy}
                                      className="min-h-[44px] inline-flex items-center gap-1.5 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-800 cursor-pointer disabled:opacity-50"
                                    >
                                      <Pencil className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                      <span>Sửa</span>
                                    </button>
                                  )}
                                  {!isActive && onSaveProduct && (
                                    <button
                                      type="button"
                                      onClick={() => handleReactivateProduct(prod)}
                                      disabled={isBusy}
                                      className="min-h-[44px] inline-flex items-center gap-1.5 px-3 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-xs font-medium text-emerald-800 cursor-pointer disabled:opacity-50"
                                    >
                                      <RotateCcw className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                      <span>{isBusy ? 'Đang bật...' : 'Bán lại'}</span>
                                    </button>
                                  )}
                                  {onDeleteProduct && (
                                    <button
                                      type="button"
                                      onClick={() => setDeleteProductTarget(prod)}
                                      disabled={isBusy}
                                      className="min-h-[44px] inline-flex items-center gap-1.5 px-3 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-xs font-medium text-red-700 cursor-pointer disabled:opacity-50"
                                    >
                                      <Trash2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                      <span>Xóa</span>
                                    </button>
                                  )}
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

          {openDispatchedOrders.length > 0 && (
            <div className="bg-white rounded-xl border border-[#99E2F3] p-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
                  <Truck className="w-4 h-4 text-[#0E7490] shrink-0" aria-hidden="true" />
                  <span>
                    Đơn mở đã xuất kho — chờ tài xế tự nhận ({openDispatchedOrders.length})
                  </span>
                </div>
                <span className="text-xs text-slate-500">
                  Hiển thị trong mục Chờ nhận của tài xế chi nhánh
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {openDispatchedOrders.map((ord) => (
                  <div
                    key={ord.id}
                    className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-bold text-slate-900">{ord.order_code}</span>
                      <span className="font-mono tabular-nums font-semibold text-slate-700">
                        {formatNumber(ord.total_weight_kg)} kg
                      </span>
                    </div>
                    <div className="font-medium text-slate-800 truncate">{ord.customer_name}</div>
                    <div className="text-slate-600 truncate">
                      {ord.delivery_address || 'Chưa có địa chỉ giao'}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {/* Modal Thêm / Sửa Mã Gạch */}
      {productModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/40 flex items-center justify-center p-4"
          onClick={() => {
            if (!savingProduct) setProductModalOpen(false);
          }}
        >
          <form
            role="dialog"
            aria-modal="true"
            aria-labelledby="product-modal-title"
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSubmitProductForm}
            className="bg-white rounded-xl max-w-xl w-full max-h-[90vh] overflow-y-auto p-5 space-y-4 border border-slate-300"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 id="product-modal-title" className="font-bold text-slate-900">
                {editingProduct ? (
                  <>
                    Sửa mã gạch <span className="font-mono">{editingProduct.sku}</span>
                  </>
                ) : (
                  'Thêm mã gạch mới'
                )}
              </h3>
              <button
                type="button"
                onClick={() => {
                  if (!savingProduct) setProductModalOpen(false);
                }}
                aria-label="Đóng hộp thoại mã gạch"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center text-slate-500 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>

            {productFormError && (
              <div
                role="alert"
                className="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-800 flex items-start gap-2"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" aria-hidden="true" />
                <span>{productFormError}</span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label htmlFor="prod-category" className="block font-medium text-slate-700">
                  Dạng hàng hóa
                </label>
                <select
                  id="prod-category"
                  value={formCategory}
                  onChange={(e) => {
                    const nextCat = e.target.value as ProductCategory;
                    setFormCategory(nextCat);
                    if (nextCat === 'sanitary_ware') {
                      setFormGroup('TBVS');
                      setFormUnitLabel((prev) => (prev === 'Thùng' ? 'Bộ' : prev));
                      setFormMaterial((prev) => (prev === 'Porcelain' ? 'Sứ vệ sinh' : prev));
                      setFormSurface((prev) => (prev === 'Men bóng' ? 'Men nano' : prev));
                      setFormSizeLabel((prev) => (prev === '60x60' ? 'Tiêu chuẩn' : prev));
                    } else {
                      setFormGroup((prev) => (prev === 'TBVS' ? 'I' : prev));
                      setFormUnitLabel((prev) => (prev === 'Bộ' ? 'Thùng' : prev));
                      setFormMaterial((prev) => (prev === 'Sứ vệ sinh' ? 'Porcelain' : prev));
                      setFormSurface((prev) => (prev === 'Men nano' ? 'Men bóng' : prev));
                      setFormSizeLabel((prev) => (prev === 'Tiêu chuẩn' ? '60x60' : prev));
                    }
                  }}
                  className="w-full min-h-[44px] mt-1 rounded-lg border border-slate-300 px-3 text-sm bg-white cursor-pointer"
                >
                  <option value="architectural_tile">Gạch kiến trúc (Nhóm I - V)</option>
                  <option value="sanitary_ware">Thiết bị vệ sinh (TBVS)</option>
                </select>
              </div>

              {formCategory === 'architectural_tile' ? (
                <div>
                  <label htmlFor="prod-group" className="block font-medium text-slate-700">
                    Nhóm hàng gạch kiến trúc
                  </label>
                  <select
                    id="prod-group"
                    value={formGroup === 'TBVS' ? 'I' : formGroup}
                    onChange={(e) => setFormGroup(e.target.value as ProductGroupCode)}
                    className="w-full min-h-[44px] mt-1 rounded-lg border border-slate-300 px-3 text-sm bg-white cursor-pointer"
                  >
                    {ARCHITECTURAL_GROUPS.map((g) => (
                      <option key={g} value={g}>
                        Nhóm {g}
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div>
                  <label htmlFor="prod-unit" className="block font-medium text-slate-700">
                    Đơn vị tính (TBVS)
                  </label>
                  <input
                    id="prod-unit"
                    type="text"
                    required
                    value={formUnitLabel}
                    onChange={(e) => setFormUnitLabel(e.target.value)}
                    placeholder="Bộ / Cái / Chậu"
                    className="w-full min-h-[44px] mt-1 rounded-lg border border-slate-300 px-3 text-sm"
                  />
                </div>
              )}

              <div>
                <label htmlFor="prod-sku" className="block font-medium text-slate-700">
                  Mã hàng (SKU)
                </label>
                <input
                  id="prod-sku"
                  type="text"
                  required
                  value={formSku}
                  onChange={(e) => setFormSku(e.target.value)}
                  placeholder="Ví dụ: VGC-6060-CARRARA"
                  className="w-full min-h-[44px] mt-1 rounded-lg border border-slate-300 px-3 text-sm font-mono"
                />
              </div>

              <div>
                <label htmlFor="prod-size" className="block font-medium text-slate-700">
                  {formCategory === 'sanitary_ware' ? 'Quy cách / Kích thước' : 'Kích thước (cm)'}
                </label>
                <input
                  id="prod-size"
                  type="text"
                  required
                  value={formSizeLabel}
                  onChange={(e) => setFormSizeLabel(e.target.value)}
                  placeholder={formCategory === 'sanitary_ware' ? 'Ví dụ: 700x410x780' : 'Ví dụ: 60x60, 80x80'}
                  className="w-full min-h-[44px] mt-1 rounded-lg border border-slate-300 px-3 text-sm font-mono"
                />
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="prod-name" className="block font-medium text-slate-700">
                  Tên sản phẩm
                </label>
                <input
                  id="prod-name"
                  type="text"
                  required
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder={
                    formCategory === 'sanitary_ware'
                      ? 'Ví dụ: Bồn cầu 1 khối men nano'
                      : 'Ví dụ: Gạch Porcelain Vân Đá Carrara Trắng'
                  }
                  className="w-full min-h-[44px] mt-1 rounded-lg border border-slate-300 px-3 text-sm"
                />
              </div>

              <div>
                <label htmlFor="prod-material" className="block font-medium text-slate-700">
                  Chất liệu
                </label>
                <input
                  id="prod-material"
                  type="text"
                  required
                  value={formMaterial}
                  onChange={(e) => setFormMaterial(e.target.value)}
                  placeholder={formCategory === 'sanitary_ware' ? 'Sứ vệ sinh / Inox 304' : 'Porcelain / Granite / Ceramic'}
                  className="w-full min-h-[44px] mt-1 rounded-lg border border-slate-300 px-3 text-sm"
                />
              </div>

              <div>
                <label htmlFor="prod-surface" className="block font-medium text-slate-700">
                  Bề mặt
                </label>
                <input
                  id="prod-surface"
                  type="text"
                  required
                  value={formSurface}
                  onChange={(e) => setFormSurface(e.target.value)}
                  placeholder={formCategory === 'sanitary_ware' ? 'Men nano / Mạ crom' : 'Men bóng / Men mờ / Nhám'}
                  className="w-full min-h-[44px] mt-1 rounded-lg border border-slate-300 px-3 text-sm"
                />
              </div>

              {formCategory === 'architectural_tile' && (
                <>
                  <div>
                    <label htmlFor="prod-sqm" className="block font-medium text-slate-700">
                      Diện tích mỗi thùng (m²)
                    </label>
                    <input
                      id="prod-sqm"
                      type="number"
                      step="any"
                      min="0.01"
                      required
                      value={formSqmPerBox}
                      onChange={(e) => setFormSqmPerBox(e.target.value)}
                      className="w-full min-h-[44px] mt-1 rounded-lg border border-slate-300 px-3 text-sm font-mono tabular-nums"
                    />
                  </div>

                  <div>
                    <label htmlFor="prod-pieces" className="block font-medium text-slate-700">
                      Số viên mỗi thùng
                    </label>
                    <input
                      id="prod-pieces"
                      type="number"
                      step={1}
                      min={1}
                      required
                      value={formPiecesPerBox}
                      onChange={(e) => setFormPiecesPerBox(e.target.value)}
                      className="w-full min-h-[44px] mt-1 rounded-lg border border-slate-300 px-3 text-sm font-mono tabular-nums"
                    />
                  </div>
                </>
              )}

              <div>
                <label htmlFor="prod-weight" className="block font-medium text-slate-700">
                  Khối lượng (kg/{formCategory === 'sanitary_ware' ? formUnitLabel || 'bộ' : 'thùng'})
                </label>
                <input
                  id="prod-weight"
                  type="number"
                  step="any"
                  min="0.1"
                  required
                  value={formWeightKgPerBox}
                  onChange={(e) => setFormWeightKgPerBox(e.target.value)}
                  className="w-full min-h-[44px] mt-1 rounded-lg border border-slate-300 px-3 text-sm font-mono tabular-nums"
                />
              </div>

              <div>
                <label htmlFor="prod-retail" className="block font-medium text-slate-700">
                  Giá Người tiêu dùng (VNĐ)
                </label>
                <input
                  id="prod-retail"
                  type="number"
                  step={1}
                  min={0}
                  required
                  value={formRetailPrice}
                  onChange={(e) => setFormRetailPrice(e.target.value)}
                  placeholder="245000"
                  className="w-full min-h-[44px] mt-1 rounded-lg border border-slate-300 px-3 text-sm font-mono tabular-nums"
                />
              </div>

              <div>
                <label htmlFor="prod-contractor" className="block font-medium text-slate-700">
                  Giá Cửa hàng (VNĐ)
                </label>
                <input
                  id="prod-contractor"
                  type="number"
                  step={1}
                  min={0}
                  required
                  value={formContractorPrice}
                  onChange={(e) => setFormContractorPrice(e.target.value)}
                  placeholder="225000"
                  className="w-full min-h-[44px] mt-1 rounded-lg border border-slate-300 px-3 text-sm font-mono tabular-nums"
                />
              </div>

              {canImportCatalog && (
                <div>
                  <label htmlFor="prod-cost" className="block font-medium text-slate-700">
                    Giá vốn nhập kho (VNĐ)
                  </label>
                  <input
                    id="prod-cost"
                    type="number"
                    step={1}
                    min={0}
                    value={formCostPrice}
                    onChange={(e) => setFormCostPrice(e.target.value)}
                    placeholder="Để trống nếu chưa có"
                    className="w-full min-h-[44px] mt-1 rounded-lg border border-slate-300 px-3 text-sm font-mono tabular-nums"
                  />
                </div>
              )}
            </div>

            {editingProduct ? (
              <label className="flex items-center gap-2.5 text-xs text-slate-700 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={formIsActive}
                  onChange={(e) => setFormIsActive(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300"
                />
                <span className="font-medium">
                  Đang mở bán (hiển thị trong danh sách tạo đơn hàng mới)
                </span>
              </label>
            ) : (
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2.5">
                <div className="text-xs font-semibold text-slate-800">
                  Lô tồn đầu kỳ (tùy chọn)
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                  <div>
                    <label htmlFor="prod-init-lot" className="block font-medium text-slate-600">
                      Mã lô đầu kỳ
                    </label>
                    <input
                      id="prod-init-lot"
                      type="text"
                      value={formInitialLotCode}
                      onChange={(e) => setFormInitialLotCode(e.target.value)}
                      placeholder="VD: LO-2612-A"
                      className="w-full min-h-[44px] mt-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label htmlFor="prod-init-shade" className="block font-medium text-slate-600">
                      Tone màu (Shade)
                    </label>
                    <input
                      id="prod-init-shade"
                      type="text"
                      value={formInitialShadeTone}
                      onChange={(e) => setFormInitialShadeTone(e.target.value)}
                      placeholder="VD: A1"
                      className="w-full min-h-[44px] mt-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label htmlFor="prod-init-qty" className="block font-medium text-slate-600">
                      Số lượng ({formUnitLabel || (formCategory === 'sanitary_ware' ? 'Bộ' : 'Thùng')})
                    </label>
                    <input
                      id="prod-init-qty"
                      type="number"
                      step={1}
                      min={0}
                      value={formInitialQty}
                      onChange={(e) => setFormInitialQty(e.target.value)}
                      placeholder="0"
                      className="w-full min-h-[44px] mt-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-mono tabular-nums"
                    />
                  </div>
                </div>
              </div>
            )}

            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setProductModalOpen(false)}
                disabled={savingProduct}
                className="min-h-[44px] px-4 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer disabled:opacity-50"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={savingProduct}
                className="min-h-[44px] px-5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:bg-slate-300 text-white text-xs font-semibold cursor-pointer disabled:cursor-not-allowed"
              >
                {savingProduct
                  ? 'Đang lưu mã gạch...'
                  : editingProduct
                    ? 'Lưu thay đổi'
                    : 'Thêm mã gạch'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Xác nhận Xóa / Ngừng bán Mã Gạch */}
      {deleteProductTarget && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/40 flex items-center justify-center p-4"
          onClick={() => {
            if (!deletingProductId) setDeleteProductTarget(null);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-product-title"
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-xl max-w-md w-full p-5 space-y-4 border border-slate-300"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-start gap-2.5">
                <div className="w-9 h-9 rounded-lg bg-red-50 border border-red-200 flex items-center justify-center shrink-0">
                  <Archive className="w-4 h-4 text-red-600" aria-hidden="true" />
                </div>
                <div>
                  <h3 id="delete-product-title" className="font-bold text-slate-900">
                    Xóa mã gạch <span className="font-mono">{deleteProductTarget.sku}</span>?
                  </h3>
                  <p className="text-xs text-slate-600 mt-0.5">{deleteProductTarget.name}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (!deletingProductId) setDeleteProductTarget(null);
                }}
                aria-label="Đóng hộp thoại xác nhận xóa"
                className="min-h-[44px] min-w-[44px] -mt-2 -mr-2 flex items-center justify-center text-slate-500 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>

            <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 text-xs text-slate-700 space-y-1.5">
              <p>
                Nếu mã gạch chưa phát sinh đơn hàng hoặc biến động kho, hệ thống sẽ{' '}
                <strong>xóa vĩnh viễn</strong> khỏi danh mục.
              </p>
              <p>
                Nếu mã gạch đã có lịch sử đơn hàng, xuất nhập kho hoặc kiểm kê, mã sẽ được chuyển
                sang trạng thái <strong>Ngừng bán</strong> để bảo toàn doanh thu và công nợ cũ.
              </p>
            </div>

            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteProductTarget(null)}
                disabled={Boolean(deletingProductId)}
                className="min-h-[44px] px-4 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer disabled:opacity-50"
              >
                Giữ lại
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteProduct}
                disabled={Boolean(deletingProductId)}
                className="min-h-[44px] px-4 rounded-lg bg-red-600 hover:bg-red-700 disabled:bg-red-300 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:cursor-not-allowed"
              >
                <Trash2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{deletingProductId ? 'Đang xử lý...' : 'Xác nhận Xóa'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
