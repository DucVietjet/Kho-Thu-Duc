'use client';

import { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { toPng } from 'html-to-image';
import { TileLot, TileProduct } from '@/types/domain';
import { AlertCircle, Download, Printer, QrCode, X } from 'lucide-react';

export interface QrLabelTarget {
  product: TileProduct;
  lot: TileLot;
}

interface QrLabelModalProps {
  target: QrLabelTarget | null;
  branchName: string;
  onClose: () => void;
}

export default function QrLabelModal({
  target,
  branchName,
  onClose,
}: QrLabelModalProps) {
  const labelRef = useRef<HTMLDivElement | null>(null);
  const [qrState, setQrState] = useState<{ payload: string; url: string } | null>(null);
  const [exportingPng, setExportingPng] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  const payload = target ? `TILE:${target.product.sku}:${target.lot.lot_code}` : '';

  useEffect(() => {
    if (!payload) return;
    let cancelled = false;

    QRCode.toDataURL(payload, {
      width: 220,
      margin: 1,
      color: {
        dark: '#0f172a',
        light: '#ffffff',
      },
    })
      .then((url) => {
        if (!cancelled) {
          setQrState({ payload, url });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setQrState({ payload, url: '' });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [payload]);

  useEffect(() => {
    if (!target) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !exportingPng) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [target, exportingPng, onClose]);

  if (!target) return null;

  const { product, lot } = target;
  const qrUrl = qrState?.payload === payload ? qrState.url : '';

  const handlePrint = () => {
    setExportError(null);
    window.print();
  };

  const handleDownloadPng = async () => {
    if (!labelRef.current) return;
    setExportError(null);
    setExportingPng(true);
    try {
      const dataUrl = await toPng(labelRef.current, {
        cacheBust: true,
        pixelRatio: 2,
        backgroundColor: '#ffffff',
      });
      const anchor = document.createElement('a');
      anchor.href = dataUrl;
      anchor.download = `tem-qr-${product.sku}-${lot.lot_code}.png`;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
    } catch {
      setExportError('Không thể xuất ảnh tem QR PNG. Vui lòng thử nút In tem QR.');
    } finally {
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
        aria-labelledby="qr-label-modal-title"
        onClick={(e) => e.stopPropagation()}
        className="print-modal-container bg-white w-full sm:max-w-md rounded-t-xl sm:rounded-xl border border-slate-200 max-h-[92vh] flex flex-col overflow-hidden"
      >
        <div className="no-print px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <QrCode className="w-5 h-5 text-slate-700 shrink-0" aria-hidden="true" />
            <h3 id="qr-label-modal-title" className="text-base font-bold text-slate-900 truncate">
              Tem QR Kệ Mẫu & Lô Gạch
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={exportingPng}
            aria-label="Đóng hộp thoại in tem QR"
            className="min-h-[44px] min-w-[44px] rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 flex items-center justify-center cursor-pointer disabled:opacity-50"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="p-5 bg-slate-100 overflow-y-auto space-y-3">
          {exportError && (
            <div
              role="alert"
              className="no-print flex items-start gap-2 rounded-lg border border-red-300 bg-red-50 p-3 text-xs text-red-800"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" aria-hidden="true" />
              <span>{exportError}</span>
            </div>
          )}

          {/* Tem nhãn in được */}
          <div
            ref={labelRef}
            className="printable-sheet bg-white border-2 border-slate-900 rounded-xl p-5 space-y-4 text-slate-900 mx-auto max-w-sm"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-2 text-xs">
              <span className="font-bold text-slate-900 truncate">
                {branchName || 'Kho Thủ Đức'}
              </span>
              <span className="font-mono text-[11px] text-slate-500 shrink-0">
                Tem Lô Showroom
              </span>
            </div>

            <div className="flex items-center gap-4">
              <div className="border border-slate-200 rounded-lg p-1.5 bg-white shrink-0">
                {qrUrl ? (
                  <>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={qrUrl}
                      alt={`Mã QR ${payload}`}
                      className="w-28 h-28 block"
                    />
                  </>
                ) : (
                  <div className="w-28 h-28 flex items-center justify-center text-xs text-slate-400">
                    Đang tạo QR...
                  </div>
                )}
              </div>

              <div className="min-w-0 space-y-1.5">
                <div className="text-base font-bold font-mono text-slate-900 break-all">
                  {product.sku}
                </div>
                <div className="text-xs font-medium text-slate-800 leading-snug">
                  {product.name}
                </div>
                <div className="text-xs text-slate-600 font-mono tabular-nums">
                  {product.product_category === 'sanitary_ware'
                    ? `${product.size_label} | ĐVT: ${product.unit_label || 'Bộ'} | ${product.weight_kg_per_box} kg`
                    : `${product.size_label} | ${product.sqm_per_box} m²/${product.unit_label || 'thùng'} | ${product.pieces_per_box} viên`}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
              <div>
                <div className="text-[11px] text-slate-500">Mã lô (Lot)</div>
                <div className="font-bold font-mono text-slate-900">{lot.lot_code}</div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500">Tone / Caliber</div>
                <div className="font-semibold text-slate-900">
                  {lot.shade_tone || 'Tiêu chuẩn'}
                </div>
              </div>
            </div>

            <div className="text-center font-mono text-[11px] text-slate-500 border-t border-slate-200 pt-2">
              {payload}
            </div>
          </div>
        </div>

        <div className="no-print px-5 py-4 border-t border-slate-200 bg-white flex flex-col-reverse sm:flex-row justify-end gap-2">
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
            <span>In tem QR</span>
          </button>
          <button
            type="button"
            onClick={handleDownloadPng}
            disabled={exportingPng}
            className="min-h-[44px] px-4 rounded-lg bg-[#31C3E3] hover:bg-[#22B3D3] disabled:bg-slate-200 text-slate-950 font-semibold text-sm inline-flex items-center justify-center gap-2 cursor-pointer disabled:cursor-not-allowed"
          >
            <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{exportingPng ? 'Đang xuất ảnh...' : 'Tải ảnh tem PNG'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
