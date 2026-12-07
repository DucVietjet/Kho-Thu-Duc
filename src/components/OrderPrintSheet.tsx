'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { toPng } from 'html-to-image';
import {
  Branch,
  Customer,
  INVOICE_TYPE_LABELS,
  InvoiceType,
  ORDER_STATUS_LABELS,
  Order,
  TileLot,
  TileProduct,
} from '@/types/domain';
import {
  AlertCircle,
  Download,
  FileText,
  Image as ImageIcon,
  Layers,
  Printer,
  Store,
  X,
} from 'lucide-react';

interface OrderPrintSheetProps {
  order: Order | null;
  branch: Branch | null;
  products: TileProduct[];
  lots: TileLot[];
  customers?: Customer[];
  onClose: () => void;
}

function formatVnd(amount: number): string {
  return new Intl.NumberFormat('vi-VN', {
    style: 'currency',
    currency: 'VND',
    maximumFractionDigits: 0,
  }).format(amount);
}

function formatDateTimeVn(iso?: string): string {
  const date = iso ? new Date(iso) : new Date();
  const safeDate = Number.isNaN(date.getTime()) ? new Date() : date;
  return new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(safeDate);
}

function getItemTypeBadge(itemType: Order['items'][number]['item_type']): string | null {
  if (itemType === 'addon') return 'Mua thêm';
  if (itemType === 'breakage_replacement') return 'Xuất bù bể vỡ';
  return null;
}

export default function OrderPrintSheet({
  order,
  branch,
  products,
  lots,
  customers = [],
  onClose,
}: OrderPrintSheetProps) {
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const [qrState, setQrState] = useState<{ code: string; url: string } | null>(null);
  const [exportingPng, setExportingPng] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [overrideInvoiceState, setOverrideInvoiceState] = useState<{
    orderId: string;
    invoiceType: InvoiceType;
  } | null>(null);

  useEffect(() => {
    if (!order) return;
    let cancelled = false;
    const orderCode = order.order_code;

    QRCode.toDataURL(`ORDER:${orderCode}`, {
      width: 160,
      margin: 1,
      color: {
        dark: '#0f172a',
        light: '#ffffff',
      },
    })
      .then((url) => {
        if (!cancelled) {
          setQrState({ code: orderCode, url });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setQrState({ code: orderCode, url: '' });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [order]);

  useEffect(() => {
    if (!order) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !exportingPng) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [order, exportingPng, onClose]);

  const productsById = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const lotsById = useMemo(() => new Map(lots.map((l) => [l.id, l])), [lots]);
  const customersById = useMemo(() => new Map(customers.map((c) => [c.id, c])), [customers]);

  if (!order) return null;

  const activeInvoiceType: InvoiceType =
    overrideInvoiceState && overrideInvoiceState.orderId === order.id
      ? overrideInvoiceState.invoiceType
      : order.invoice_type === 'consumer'
        ? 'consumer'
        : 'store';
  const linkedCustomer = order.customer_id ? customersById.get(order.customer_id) : undefined;
  const qrUrl = qrState?.code === order.order_code ? qrState.url : '';
  const remainingAmount = Math.max(0, (order.total_amount || 0) - (order.paid_amount || 0));

  const enrichedItems = order.items.map((item) => {
    const product = productsById.get(item.product_id);
    const lot = lotsById.get(item.lot_id);
    const isSanitary = product?.product_category === 'sanitary_ware';
    const sqm = product && !isSanitary ? item.qty_boxes * product.sqm_per_box : 0;
    const weightKg = product ? item.qty_boxes * product.weight_kg_per_box : 0;
    return {
      item,
      product,
      lot,
      isSanitary,
      sqm,
      weightKg,
    };
  });

  const totalBoxes = enrichedItems.reduce((sum, r) => sum + r.item.qty_boxes, 0);
  const totalSqm = enrichedItems.reduce((sum, r) => sum + r.sqm, 0);
  const computedWeightKg = enrichedItems.reduce((sum, r) => sum + r.weightKg, 0);
  const displayWeightKg = order.total_weight_kg > 0 ? order.total_weight_kg : computedWeightKg;

  const handlePrint = () => {
    setExportError(null);
    window.print();
  };

  const handleDownloadPng = async () => {
    if (!sheetRef.current) return;
    setExportError(null);
    setExportingPng(true);
    let captureHost: HTMLDivElement | null = null;
    try {
      const captureWidth = 760;
      const clone = sheetRef.current.cloneNode(true) as HTMLDivElement;
      clone.style.width = `${captureWidth}px`;
      clone.style.maxWidth = `${captureWidth}px`;
      clone.style.margin = '0';

      clone.querySelectorAll<HTMLElement>('[data-print-table-wrapper]').forEach((el) => {
        el.style.overflow = 'visible';
        el.style.overflowX = 'visible';
      });
      clone.querySelectorAll<HTMLElement>('[data-print-table]').forEach((el) => {
        el.style.minWidth = '0';
        el.style.width = '100%';
      });
      clone.querySelectorAll<HTMLElement>('[data-print-header-row]').forEach((el) => {
        el.style.flexDirection = 'row';
        el.style.alignItems = 'flex-start';
      });
      clone.querySelectorAll<HTMLElement>('[data-print-two-col]').forEach((el) => {
        el.style.gridTemplateColumns = 'repeat(2, minmax(0, 1fr))';
      });
      clone.querySelectorAll<HTMLElement>('[data-print-footer-row]').forEach((el) => {
        el.style.flexDirection = 'row';
        el.style.alignItems = 'center';
      });

      captureHost = document.createElement('div');
      captureHost.style.position = 'fixed';
      captureHost.style.left = '-10000px';
      captureHost.style.top = '0';
      captureHost.style.width = `${captureWidth}px`;
      captureHost.style.pointerEvents = 'none';
      captureHost.style.zIndex = '-1';
      captureHost.appendChild(clone);
      document.body.appendChild(captureHost);

      await new Promise<void>((resolve) => {
        requestAnimationFrame(() => resolve());
      });

      const dataUrl = await toPng(clone, {
        cacheBust: true,
        pixelRatio: 2,
        width: captureWidth,
        backgroundColor: '#ffffff',
      });
      const anchor = document.createElement('a');
      anchor.href = dataUrl;
      anchor.download = `phieu-${order.order_code}.png`;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
    } catch {
      setExportError('Không thể xuất ảnh PNG phiếu đơn hàng. Vui lòng thử lại hoặc dùng nút In phiếu.');
    } finally {
      if (captureHost && captureHost.parentNode) {
        captureHost.parentNode.removeChild(captureHost);
      }
      setExportingPng(false);
    }
  };

  return (
    <div
      className="print-modal-root fixed inset-0 z-50 bg-slate-900/55 flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={() => {
        if (!exportingPng) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="order-print-modal-title"
        onClick={(e) => e.stopPropagation()}
        className="print-modal-container bg-white w-full sm:max-w-3xl rounded-t-xl sm:rounded-xl border border-slate-200 max-h-[94vh] flex flex-col overflow-hidden"
      >
        <div className="no-print px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h3 id="order-print-modal-title" className="text-base font-bold text-slate-900 truncate">
              {INVOICE_TYPE_LABELS[activeInvoiceType]}: {order.order_code}
            </h3>
            <p className="text-xs text-slate-500 truncate mt-0.5">
              Chuyển đổi giữa Hóa đơn Cửa hàng và Hóa đơn Người tiêu dùng để in A5 hoặc xuất PNG gửi Zalo
            </p>
          </div>
          <div className="flex items-center gap-2">
            <div className="inline-flex rounded-lg border border-slate-200 p-0.5 bg-slate-50">
              <button
                type="button"
                onClick={() =>
                  setOverrideInvoiceState({ orderId: order.id, invoiceType: 'store' })
                }
                className={`min-h-[38px] px-2.5 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                  activeInvoiceType === 'store'
                    ? 'bg-[#31C3E3] text-slate-950'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Store className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Cửa hàng</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  setOverrideInvoiceState({ orderId: order.id, invoiceType: 'consumer' })
                }
                className={`min-h-[38px] px-2.5 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                  activeInvoiceType === 'consumer'
                    ? 'bg-[#31C3E3] text-slate-950'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Người tiêu dùng</span>
              </button>
            </div>

            <button
              type="button"
              onClick={onClose}
              disabled={exportingPng}
              aria-label="Đóng xem trước phiếu in"
              className="min-h-[44px] min-w-[44px] rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 flex items-center justify-center cursor-pointer disabled:opacity-50"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="p-4 sm:p-5 overflow-y-auto flex-1 bg-slate-100">
          {exportError && (
            <div
              role="alert"
              className="no-print mb-3 flex items-start gap-2 rounded-lg border border-red-300 bg-red-50 p-3 text-xs text-red-800"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" aria-hidden="true" />
              <span>{exportError}</span>
            </div>
          )}

          {/* Thẻ phiếu A5 / Zalo để in và xuất PNG */}
          <div
            ref={sheetRef}
            className="printable-sheet bg-white border border-slate-300 rounded-xl p-5 sm:p-6 space-y-5 text-slate-900 max-w-2xl mx-auto"
          >
            {/* Header Chi nhánh + QR đơn hàng */}
            <div
              data-print-header-row
              className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b border-slate-200 pb-4"
            >
              <div className="space-y-1.5 min-w-0">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-lg bg-[#31C3E3] text-slate-950 flex items-center justify-center shrink-0">
                    <Layers className="w-4 h-4" aria-hidden="true" />
                  </div>
                  <div>
                    <div className="font-bold text-sm text-slate-900">
                      {branch?.name || 'Chi nhánh Kho Thủ Đức'}
                    </div>
                    {branch?.code && (
                      <div className="text-[11px] font-mono text-slate-500">
                        Mã chi nhánh: {branch.code}
                      </div>
                    )}
                  </div>
                </div>
                {branch?.address && (
                  <div className="text-xs text-slate-600">Địa chỉ: {branch.address}</div>
                )}
                {branch?.phone && (
                  <div className="text-xs text-slate-600 font-mono tabular-nums">
                    Hotline: {branch.phone}
                  </div>
                )}
              </div>

              <div className="flex items-center gap-3 sm:text-right shrink-0">
                <div className="space-y-0.5">
                  <div className="text-xs font-bold text-[#0E7490]">
                    {activeInvoiceType === 'store'
                      ? 'HÓA ĐƠN DÀNH CHO CỬA HÀNG'
                      : 'HÓA ĐƠN DÀNH CHO NGƯỜI TIÊU DÙNG'}
                  </div>
                  <div className="text-base font-bold font-mono tabular-nums text-slate-900">
                    {order.order_code}
                  </div>
                  <div className="text-xs font-mono tabular-nums text-slate-600">
                    {formatDateTimeVn(order.created_at)}
                  </div>
                  <div className="inline-block px-2 py-0.5 rounded border border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-700">
                    {ORDER_STATUS_LABELS[order.status]}
                  </div>
                </div>
                {qrUrl ? (
                  <div className="border border-slate-200 rounded-lg p-1 bg-white shrink-0">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={qrUrl}
                      alt={`Mã QR đơn hàng ${order.order_code}`}
                      className="w-20 h-20 block"
                    />
                  </div>
                ) : null}
              </div>
            </div>

            {/* Thông tin khách hàng & giao nhận */}
            <div
              data-print-two-col
              className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs"
            >
              <div className="space-y-1">
                <div>
                  <span className="text-slate-500">
                    {activeInvoiceType === 'store' ? 'Cửa hàng nhận hàng: ' : 'Khách hàng: '}
                  </span>
                  <strong className="text-slate-900">{order.customer_name}</strong>
                </div>
                {activeInvoiceType === 'store' && linkedCustomer?.tax_code && (
                  <div className="font-mono tabular-nums">
                    <span className="font-sans text-slate-500">Mã số thuế: </span>
                    <strong className="text-slate-900">{linkedCustomer.tax_code}</strong>
                  </div>
                )}
                {activeInvoiceType === 'store' && linkedCustomer?.contact_name && (
                  <div>
                    <span className="text-slate-500">Người liên hệ: </span>
                    <span className="font-medium text-slate-900">{linkedCustomer.contact_name}</span>
                  </div>
                )}
                <div className="font-mono tabular-nums">
                  <span className="font-sans text-slate-500">Điện thoại: </span>
                  <strong className="text-slate-900">{order.customer_phone || 'Chưa cập nhật'}</strong>
                </div>
                <div>
                  <span className="text-slate-500">Địa chỉ giao: </span>
                  <span className="text-slate-800">{order.delivery_address || 'Nhận tại kho'}</span>
                </div>
              </div>
              <div className="space-y-1">
                <div>
                  <span className="text-slate-500">NVKD phụ trách: </span>
                  <span className="font-medium text-slate-900">{order.sales_name || 'NVKD'}</span>
                </div>
                <div>
                  <span className="text-slate-500">Tài xế giao hàng: </span>
                  <span className="font-medium text-slate-900">
                    {order.driver_name ||
                      (order.status === 'dispatched' ? 'Tài xế tự nhận đơn' : 'Chưa phân công')}
                  </span>
                </div>
                {order.notes && (
                  <div>
                    <span className="text-slate-500">Ghi chú: </span>
                    <span className="text-slate-800">{order.notes}</span>
                  </div>
                )}
              </div>
            </div>

            {/* Bảng chi tiết gạch & lô màu */}
            <div
              data-print-table-wrapper
              className="border border-slate-200 rounded-lg overflow-x-auto print:overflow-visible"
            >
              <table
                data-print-table
                className="w-full min-w-[560px] print:min-w-0 text-left border-collapse text-xs"
              >
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                  <tr>
                    <th className="px-3 py-2.5">Mã SKU & Tên sản phẩm</th>
                    <th className="px-3 py-2.5">Lô màu</th>
                    <th className="px-3 py-2.5 text-right">Số lượng</th>
                    <th className="px-3 py-2.5 text-right">Diện tích</th>
                    <th className="px-3 py-2.5 text-right">Khối lượng</th>
                    <th className="px-3 py-2.5 text-right">Đơn giá</th>
                    <th className="px-3 py-2.5 text-right">Thành tiền</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {enrichedItems.map(({ item, product, lot, isSanitary, sqm, weightKg }) => {
                    const typeBadge = getItemTypeBadge(item.item_type);
                    const groupBadge =
                      product?.product_category === 'sanitary_ware'
                        ? 'TBVS'
                        : `Nhóm ${product?.product_group || 'I'}`;
                    return (
                      <tr key={item.id}>
                        <td className="px-3 py-2.5">
                          <div className="font-mono font-semibold text-slate-900">
                            {product?.sku || 'SKU'} [{groupBadge}]
                            {typeBadge ? ` (${typeBadge})` : ''}
                          </div>
                          <div className="text-slate-600">
                            {product?.name || 'Sản phẩm'}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 font-mono text-slate-800">
                          <div>{lot?.lot_code || 'N/A'}</div>
                          {lot?.shade_tone && (
                            <div className="text-[11px] font-sans text-slate-500">
                              {lot.shade_tone}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums font-semibold">
                          {item.qty_boxes} {product?.unit_label || 'Thùng'}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                          {isSanitary ? '-' : `${sqm.toFixed(2)} m²`}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                          {weightKg.toFixed(1)} kg
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                          {formatVnd(item.unit_price)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums font-semibold text-slate-900">
                          {formatVnd(item.line_total)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Tổng hợp khối lượng & Thanh toán */}
            <div
              data-print-two-col
              className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1"
            >
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs space-y-1.5 font-mono tabular-nums">
                <div className="flex justify-between">
                  <span className="font-sans text-slate-600">Tổng số lượng:</span>
                  <strong className="text-slate-900">{totalBoxes} đơn vị</strong>
                </div>
                {totalSqm > 0 && (
                  <div className="flex justify-between">
                    <span className="font-sans text-slate-600">Tổng diện tích gạch:</span>
                    <strong className="text-slate-900">{totalSqm.toFixed(2)} m²</strong>
                  </div>
                )}
                <div className="flex justify-between">
                  <span className="font-sans text-slate-600">Tổng trọng lượng ước tính:</span>
                  <strong className="text-slate-900">{displayWeightKg.toFixed(1)} kg</strong>
                </div>
              </div>

              <div className="rounded-lg border border-slate-300 bg-white p-3.5 text-xs space-y-1.5 font-mono tabular-nums">
                <div className="flex justify-between">
                  <span className="font-sans text-slate-600">Tổng tiền đơn hàng:</span>
                  <strong className="text-sm text-slate-900">{formatVnd(order.total_amount)}</strong>
                </div>
                <div className="flex justify-between">
                  <span className="font-sans text-slate-600">Đặt cọc ban đầu:</span>
                  <span className="text-slate-800">{formatVnd(order.deposit_amount)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="font-sans text-slate-600">Tổng đã thanh toán:</span>
                  <span className="text-emerald-700 font-semibold">{formatVnd(order.paid_amount)}</span>
                </div>
                <div className="flex justify-between border-t border-slate-200 pt-1.5">
                  <span className="font-sans font-bold text-slate-900">Còn lại phải thu:</span>
                  <strong
                    className={`text-sm ${
                      remainingAmount > 0 ? 'text-red-700' : 'text-emerald-700'
                    }`}
                  >
                    {formatVnd(remainingAmount)}
                  </strong>
                </div>
              </div>
            </div>

            {/* Chân phiếu ký nhận */}
            <div
              data-print-footer-row
              className="border-t border-slate-200 pt-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px] text-slate-500"
            >
              <span>
                {activeInvoiceType === 'store'
                  ? 'Hóa đơn Cửa hàng / Đại lý: Vui lòng đối chiếu đúng mã hàng, nhóm hàng, lô màu (Shade/Cal) và chứng từ khi bàn giao.'
                  : 'Hóa đơn Người tiêu dùng: Quý khách kiểm tra đúng mã gạch, lô màu (Shade/Cal) và tình trạng nguyên đai kiện khi nhận hàng.'}
              </span>
              <span className="font-mono shrink-0">{order.order_code}</span>
            </div>
          </div>
        </div>

        <div className="no-print px-5 py-4 border-t border-slate-200 bg-white flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={exportingPng}
            className="min-h-[44px] px-4 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-medium text-sm cursor-pointer disabled:opacity-50"
          >
            Đóng
          </button>
          <button
            type="button"
            onClick={handlePrint}
            disabled={exportingPng}
            className="min-h-[44px] px-4 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-900 font-semibold text-sm inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
          >
            <Printer className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>In phiếu</span>
          </button>
          <button
            type="button"
            onClick={handleDownloadPng}
            disabled={exportingPng}
            className="min-h-[44px] px-5 rounded-lg bg-[#31C3E3] hover:bg-[#22B2D3] disabled:bg-slate-300 text-slate-950 font-semibold text-sm inline-flex items-center justify-center gap-2 cursor-pointer disabled:cursor-not-allowed"
          >
            {exportingPng ? (
              <ImageIcon className="w-4 h-4 shrink-0" aria-hidden="true" />
            ) : (
              <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
            )}
            <span>{exportingPng ? 'Đang xuất ảnh...' : 'Tải ảnh PNG gửi Zalo'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
