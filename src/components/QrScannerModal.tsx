'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { TileLot, TileProduct, UserRole } from '@/types/domain';
import {
  AlertCircle,
  Camera,
  Package,
  QrCode,
  Search,
  ShoppingCart,
  Warehouse,
  X,
} from 'lucide-react';

interface QrScannerModalProps {
  isOpen: boolean;
  onClose: () => void;
  products: TileProduct[];
  lots: TileLot[];
  userRole: UserRole;
  onSelectForSale?: (productId: string, lotId: string) => void;
  onSelectForWarehouse?: (lotId: string) => void;
}

interface ParsedScanQuery {
  kind: 'tile' | 'order' | 'text';
  skuQuery: string;
  lotQuery: string;
  orderCode?: string;
}

function formatVnd(amount: number): string {
  return new Intl.NumberFormat('vi-VN', {
    style: 'currency',
    currency: 'VND',
    maximumFractionDigits: 0,
  }).format(amount);
}

function parseScanText(raw: string): ParsedScanQuery {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { kind: 'text', skuQuery: '', lotQuery: '' };
  }

  if (/^ORDER:/i.test(trimmed)) {
    return {
      kind: 'order',
      skuQuery: '',
      lotQuery: '',
      orderCode: trimmed.slice(6).trim(),
    };
  }

  if (/^TILE:/i.test(trimmed)) {
    const parts = trimmed.split(':');
    return {
      kind: 'tile',
      skuQuery: (parts[1] || '').trim().toUpperCase(),
      lotQuery: (parts[2] || '').trim().toUpperCase(),
    };
  }

  return {
    kind: 'text',
    skuQuery: trimmed.toUpperCase(),
    lotQuery: trimmed.toUpperCase(),
  };
}

export default function QrScannerModal({
  isOpen,
  onClose,
  products,
  lots,
  userRole,
  onSelectForSale,
  onSelectForWarehouse,
}: QrScannerModalProps) {
  const [manualInput, setManualInput] = useState('');
  const [activeQuery, setActiveQuery] = useState('');
  const [cameraStatus, setCameraStatus] = useState<'idle' | 'starting' | 'active' | 'error'>('idle');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [lastOpenState, setLastOpenState] = useState(false);
  const scannerRegionId = 'kho-thu-duc-qr-reader';
  const scannerRef = useRef<{ isScanning?: boolean; stop: () => Promise<void>; clear: () => void } | null>(null);

  if (isOpen !== lastOpenState) {
    setLastOpenState(isOpen);
    if (isOpen) {
      setManualInput('');
      setActiveQuery('');
      setCameraStatus('starting');
      setCameraError(null);
    } else {
      setCameraStatus('idle');
    }
  }

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!isOpen) return;

    let disposed = false;

    const startScanner = async () => {
      try {
        const { Html5Qrcode } = await import('html5-qrcode');
        if (disposed) return;

        const containerEl = document.getElementById(scannerRegionId);
        if (!containerEl) return;

        const instance = new Html5Qrcode(scannerRegionId, { verbose: false });
        scannerRef.current = instance;

        const cameras = await Html5Qrcode.getCameras().catch(() => []);
        if (disposed) {
          try {
            instance.clear();
          } catch {
            // Ignore cleanup errors
          }
          return;
        }

        const cameraConstraint: string | MediaTrackConstraints =
          cameras.length > 0 ? cameras[cameras.length - 1].id : { facingMode: 'environment' };

        await instance.start(
          cameraConstraint,
          { fps: 10, qrbox: { width: 220, height: 220 } },
          (decodedText) => {
            if (disposed) return;
            const clean = decodedText.trim();
            if (clean) {
              setManualInput(clean);
              setActiveQuery(clean);
            }
          },
          () => {
            // Ignore per-frame decode misses
          }
        );

        if (disposed) {
          try {
            if (instance.isScanning) {
              await instance.stop();
            }
          } catch {
            // Ignore stop errors
          }
          try {
            instance.clear();
          } catch {
            // Ignore clear errors
          }
          return;
        }

        setCameraStatus('active');
        setCameraError(null);
      } catch {
        if (disposed) return;
        setCameraStatus('error');
        setCameraError(
          'Không thể bật camera (thiết bị chưa cấp quyền hoặc không có camera). Bạn vẫn có thể nhập mã QR / SKU / mã lô thủ công bên dưới.'
        );
      }
    };

    startScanner();

    return () => {
      disposed = true;
      const instance = scannerRef.current;
      scannerRef.current = null;
      if (instance) {
        Promise.resolve().then(async () => {
          try {
            if (instance.isScanning) {
              await instance.stop();
            }
          } catch {
            // Ignore stop error if stream never started
          }
          try {
            instance.clear();
          } catch {
            // Ignore clear error
          }
        });
      }
    };
  }, [isOpen]);

  const parsedQuery = useMemo(() => parseScanText(activeQuery), [activeQuery]);

  const scanResult = useMemo(() => {
    if (!activeQuery.trim()) return null;

    if (parsedQuery.kind === 'order') {
      return {
        type: 'order_qr' as const,
        orderCode: parsedQuery.orderCode || '',
      };
    }

    const qSku = parsedQuery.skuQuery;
    const qLot = parsedQuery.lotQuery;

    let matchedProduct: TileProduct | undefined;
    let matchedLot: TileLot | undefined;

    if (parsedQuery.kind === 'tile') {
      matchedProduct = products.find((p) => p.sku.trim().toUpperCase() === qSku);
      if (matchedProduct && qLot) {
        matchedLot = lots.find(
          (l) =>
            l.product_id === matchedProduct!.id &&
            l.lot_code.trim().toUpperCase() === qLot
        );
      }
    } else {
      matchedProduct = products.find((p) => p.sku.trim().toUpperCase() === qSku);
      if (!matchedProduct) {
        matchedLot = lots.find((l) => l.lot_code.trim().toUpperCase() === qLot);
        if (matchedLot) {
          matchedProduct = products.find((p) => p.id === matchedLot!.product_id);
        }
      }
      if (!matchedProduct) {
        const lower = activeQuery.trim().toLowerCase();
        matchedProduct = products.find(
          (p) =>
            p.sku.toLowerCase().includes(lower) ||
            p.name.toLowerCase().includes(lower)
        );
      }
      if (!matchedProduct) {
        const lower = activeQuery.trim().toLowerCase();
        matchedLot = lots.find(
          (l) =>
            l.lot_code.toLowerCase().includes(lower) ||
            l.shade_tone.toLowerCase().includes(lower)
        );
        if (matchedLot) {
          matchedProduct = products.find((p) => p.id === matchedLot!.product_id);
        }
      }
    }

    if (!matchedProduct) {
      return {
        type: 'not_found' as const,
        query: activeQuery.trim(),
      };
    }

    const productLots = lots
      .filter((l) => l.product_id === matchedProduct!.id)
      .sort((a, b) => {
        if (matchedLot) {
          if (a.id === matchedLot.id) return -1;
          if (b.id === matchedLot.id) return 1;
        }
        return (b.qty_on_hand - b.qty_reserved) - (a.qty_on_hand - a.qty_reserved);
      });

    const missingLotCode =
      parsedQuery.kind === 'tile' && parsedQuery.lotQuery && !matchedLot
        ? parsedQuery.lotQuery
        : null;

    return {
      type: 'matched' as const,
      product: matchedProduct,
      highlightedLotId: matchedLot?.id || '',
      missingLotCode,
      lots: productLots,
    };
  }, [activeQuery, parsedQuery, products, lots]);

  if (!isOpen) return null;

  const canSelectSale = Boolean(
    onSelectForSale && (userRole === 'sales' || userRole === 'branch_manager')
  );
  const canSelectWarehouse = Boolean(
    onSelectForWarehouse && (userRole === 'warehouse' || userRole === 'branch_manager')
  );

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setActiveQuery(manualInput);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/55 flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="qr-scanner-modal-title"
        onClick={(e) => e.stopPropagation()}
        className="bg-white w-full sm:max-w-2xl rounded-t-xl sm:rounded-xl border border-slate-200 max-h-[92vh] flex flex-col overflow-hidden"
      >
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-[#31C3E3] text-slate-950 flex items-center justify-center shrink-0">
              <QrCode className="w-5 h-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h3 id="qr-scanner-modal-title" className="text-base font-bold text-slate-900 truncate">
                Quét mã QR Kệ Mẫu & Tra cứu Tồn Lô
              </h3>
              <p className="text-xs text-slate-500 truncate mt-0.5">
                Hỗ trợ quét camera trực tiếp hoặc nhập mã TILE:SKU:LOT / mã SKU / mã lô
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng hộp thoại quét QR"
            className="min-h-[44px] min-w-[44px] rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto flex-1">
          {/* Khu vực camera */}
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-700">
              <span className="inline-flex items-center gap-1.5">
                <Camera className="w-4 h-4 text-slate-600 shrink-0" aria-hidden="true" />
                <span>Camera quét mã QR</span>
              </span>
              <span className="font-mono text-[11px] text-slate-500">
                {cameraStatus === 'active'
                  ? 'Đang quét...'
                  : cameraStatus === 'starting'
                    ? 'Đang khởi tạo...'
                    : 'Chế độ nhập thủ công'}
              </span>
            </div>

            <div
              id={scannerRegionId}
              className="w-full max-w-sm mx-auto overflow-hidden rounded-lg bg-slate-950/5 min-h-[160px]"
            />

            {cameraError && (
              <div
                role="status"
                className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 p-2.5 text-xs text-amber-900"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" aria-hidden="true" />
                <span>{cameraError}</span>
              </div>
            )}
          </div>

          {/* Ô nhập mã thủ công fallback */}
          <form onSubmit={handleManualSubmit} className="space-y-2">
            <label htmlFor="qr-manual-input" className="block text-xs font-semibold text-slate-700">
              Nhập hoặc dán mã QR / Mã SKU / Mã lô thủ công
            </label>
            <div className="flex flex-col sm:flex-row gap-2">
              <div className="relative flex-1">
                <Search
                  className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  id="qr-manual-input"
                  type="text"
                  value={manualInput}
                  onChange={(e) => {
                    setManualInput(e.target.value);
                    setActiveQuery(e.target.value);
                  }}
                  placeholder="VD: TILE:G3060-VM01:LOT-26A1 hoặc G6060-DA02"
                  className="w-full min-h-[44px] pl-9 pr-3 rounded-lg border border-slate-300 bg-white text-sm font-mono text-slate-900"
                />
              </div>
              <button
                type="submit"
                className="min-h-[44px] px-4 rounded-lg bg-[#31C3E3] hover:bg-[#22B3D3] text-slate-950 text-xs font-semibold cursor-pointer shrink-0"
              >
                Tra cứu mã
              </button>
            </div>
            {products[0] && (
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                <span>Gợi ý nhanh:</span>
                {products.slice(0, 2).map((p) => {
                  const firstLot = lots.find((l) => l.product_id === p.id);
                  const sampleCode = firstLot ? `TILE:${p.sku}:${firstLot.lot_code}` : p.sku;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        setManualInput(sampleCode);
                        setActiveQuery(sampleCode);
                      }}
                      className="min-h-[44px] px-3 py-2 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 font-mono text-slate-700 cursor-pointer"
                    >
                      {sampleCode}
                    </button>
                  );
                })}
              </div>
            )}
          </form>

          {/* Kết quả tra cứu */}
          {scanResult?.type === 'order_qr' && (
            <div
              role="status"
              className="rounded-xl border border-[#99E2F3] bg-[#ECFBFE] p-4 text-xs text-[#0C4A6E]"
            >
              Đã quét mã đơn hàng <strong className="font-mono">{scanResult.orderCode}</strong>. Vui lòng nhập mã SKU hoặc mã lô gạch (<span className="font-mono">TILE:SKU:LOT</span>) để xem tồn kho.
            </div>
          )}

          {scanResult?.type === 'not_found' && (
            <div
              role="alert"
              className="rounded-xl border border-red-200 bg-red-50 p-4 text-xs text-red-800 flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" aria-hidden="true" />
              <span>
                Không tìm thấy mã gạch hoặc lô nào khớp với <strong className="font-mono">{scanResult.query}</strong>.
              </span>
            </div>
          )}

          {scanResult?.type === 'matched' && (
            <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-4">
              {/* Thông số sản phẩm */}
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 border-b border-slate-200 pb-3">
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Package className="w-4 h-4 text-slate-700 shrink-0" aria-hidden="true" />
                    <span className="font-mono font-bold text-sm text-slate-900">
                      {scanResult.product.sku}
                    </span>
                    <span className="px-2 py-0.5 rounded border border-slate-200 bg-slate-50 text-xs font-mono text-slate-700">
                      {scanResult.product.size_label}
                    </span>
                  </div>
                  <div className="text-sm font-semibold text-slate-900">
                    {scanResult.product.name}
                  </div>
                  <div className="text-xs text-slate-600 font-mono tabular-nums">
                    {scanResult.product.material} | {scanResult.product.surface} |{' '}
                    {scanResult.product.product_category === 'sanitary_ware'
                      ? `ĐVT: ${scanResult.product.unit_label || 'Bộ'} | ${scanResult.product.weight_kg_per_box} kg`
                      : `${scanResult.product.sqm_per_box} m²/${scanResult.product.unit_label || 'thùng'} | ${scanResult.product.pieces_per_box} viên | ${scanResult.product.weight_kg_per_box} kg`}
                  </div>
                </div>

                <div className="sm:text-right font-mono tabular-nums shrink-0 space-y-0.5">
                  <div className="text-xs text-slate-500">
                    Giá lẻ: <strong className="text-slate-900">{formatVnd(scanResult.product.retail_price)}</strong>
                  </div>
                  <div className="text-xs text-emerald-700">
                    Giá thợ: <strong>{formatVnd(scanResult.product.contractor_price)}</strong>
                  </div>
                </div>
              </div>

              {/* Tồn kho theo từng lô */}
              <div className="space-y-2">
                <div className="text-xs font-semibold text-slate-700">
                  Tồn kho khả dụng theo Lô ({scanResult.lots.length} lô)
                </div>

                {scanResult.missingLotCode && (
                  <div
                    role="status"
                    className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 p-2.5 text-xs text-amber-900"
                  >
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" aria-hidden="true" />
                    <span>
                      Không tìm thấy lô <strong className="font-mono">{scanResult.missingLotCode}</strong> tại chi nhánh — hiển thị các lô hiện có của mã gạch.
                    </span>
                  </div>
                )}

                {scanResult.lots.length === 0 ? (
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-500">
                    Sản phẩm này chưa có lô tồn kho nào tại chi nhánh.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {scanResult.lots.map((lot) => {
                      const available = Math.max(0, lot.qty_on_hand - lot.qty_reserved);
                      const isHighlighted = lot.id === scanResult.highlightedLotId;
                      return (
                        <div
                          key={lot.id}
                          className={`rounded-lg border p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                            isHighlighted
                              ? 'border-emerald-400 bg-emerald-50/40'
                              : 'border-slate-200 bg-slate-50'
                          }`}
                        >
                          <div className="space-y-1 min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono font-bold text-xs px-2 py-0.5 rounded border border-slate-300 bg-white text-slate-900">
                                {lot.lot_code}
                              </span>
                              {lot.shade_tone && (
                                <span className="text-xs text-slate-600">{lot.shade_tone}</span>
                              )}
                              {isHighlighted && (
                                <span className="text-[11px] px-2 py-0.5 rounded bg-emerald-100 text-emerald-900 font-semibold">
                                  Khớp mã quét
                                </span>
                              )}
                            </div>
                            <div className="text-xs font-mono tabular-nums text-slate-700">
                              Thực tế: <strong>{lot.qty_on_hand}</strong> | Đã giữ:{' '}
                              <span className="text-[#0E7490] font-semibold">{lot.qty_reserved}</span> | Khả dụng:{' '}
                              <strong className={available > 0 ? 'text-emerald-700' : 'text-red-700'}>
                                {available}{' '}
                                {scanResult.product.unit_label ||
                                  (scanResult.product.product_category === 'sanitary_ware'
                                    ? 'bộ'
                                    : 'thùng')}
                                {scanResult.product.product_category !== 'sanitary_ware'
                                  ? ` (${(available * scanResult.product.sqm_per_box).toFixed(1)} m²)`
                                  : ''}
                              </strong>
                            </div>
                          </div>

                          <div className="flex flex-wrap gap-2 shrink-0">
                            {canSelectSale && onSelectForSale && (
                              <button
                                type="button"
                                onClick={() => onSelectForSale(scanResult.product.id, lot.id)}
                                className="min-h-[44px] px-3.5 rounded-lg bg-[#059669] hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                              >
                                <ShoppingCart className="w-4 h-4 shrink-0" aria-hidden="true" />
                                <span>Lên đơn với mã này</span>
                              </button>
                            )}
                            {canSelectWarehouse && onSelectForWarehouse && (
                              <button
                                type="button"
                                onClick={() => onSelectForWarehouse(lot.id)}
                                className="min-h-[44px] px-3.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                              >
                                <Warehouse className="w-4 h-4 shrink-0" aria-hidden="true" />
                                <span>Mở tab Kho</span>
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-4 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 font-medium text-sm cursor-pointer"
          >
            Đóng
          </button>
        </div>
      </div>
    </div>
  );
}
