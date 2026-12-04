'use client';

import { useState } from 'react';
import { Order, TileLot, TileProduct } from '@/types/domain';
import { PackageCheck, ArrowDownToLine, AlertCircle, Boxes } from 'lucide-react';

interface WarehouseWorkspaceProps {
  products: TileProduct[];
  lots: TileLot[];
  orders: Order[];
  onConfirmExport: (orderId: string) => void;
  onImportStock: (lotId: string, qtyBoxes: number, note: string) => void;
}

export default function WarehouseWorkspace({
  products,
  lots,
  orders,
  onConfirmExport,
  onImportStock,
}: WarehouseWorkspaceProps) {
  const [importLotId, setImportLotId] = useState(lots[0]?.id || '');
  const [importQty, setImportQty] = useState(20);
  const [importNote, setImportNote] = useState('Nhập hàng từ Kho Tổng');

  const pendingOrders = orders.filter((o) => o.status === 'pending_warehouse');

  const handleImport = (e: React.FormEvent) => {
    e.preventDefault();
    if (!importLotId || importQty <= 0) return;
    onImportStock(importLotId, importQty, importNote);
    setImportQty(20);
  };

  return (
    <div className="space-y-6">
      {/* Đơn chờ xuất kho */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <PackageCheck className="w-5 h-5 text-amber-600" />
            <h2 className="font-bold text-slate-900">Lệnh Chờ Xuất Kho (Tự động trừ kho khi xác nhận)</h2>
          </div>
          <span className="text-xs px-2.5 py-1 rounded-full bg-amber-100 text-amber-800 font-semibold">
            {pendingOrders.length} đơn chờ xuất
          </span>
        </div>

        {pendingOrders.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            Hiện không có đơn hàng nào đang chờ xuất kho.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {pendingOrders.map((ord) => (
              <div key={ord.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-slate-900">{ord.order_code}</span>
                    <span className="text-xs text-slate-500">• {ord.customer_name}</span>
                  </div>
                  <div className="text-xs text-slate-600">
                    Địa chỉ: {ord.delivery_address} • Tổng tải: <strong>{ord.total_weight_kg} kg</strong>
                  </div>
                  <div className="flex flex-wrap gap-2 mt-1">
                    {ord.items.map((item) => {
                      const prod = products.find((p) => p.id === item.product_id);
                      const lot = lots.find((l) => l.id === item.lot_id);
                      return (
                        <span
                          key={item.id}
                          className="text-xs px-2.5 py-1 rounded-lg bg-slate-100 text-slate-800 font-medium"
                        >
                          {prod?.sku} — Lô {lot?.lot_code}: <strong>{item.qty_boxes} thùng</strong>
                        </span>
                      );
                    })}
                  </div>
                </div>
                <button
                  onClick={() => onConfirmExport(ord.id)}
                  className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-sm shrink-0 cursor-pointer shadow-sm"
                >
                  Xác nhận Xuất kho & Trừ tồn
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Nhập kho & Bảng tồn kho theo Lô màu */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <form
          onSubmit={handleImport}
          className="lg:col-span-4 bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-4 h-fit"
        >
          <div className="flex items-center gap-2">
            <ArrowDownToLine className="w-5 h-5 text-blue-600" />
            <h3 className="font-bold text-slate-900">Nhập Kho (Tự động cộng tồn)</h3>
          </div>
          <div>
            <label className="text-xs font-medium text-slate-600">Chọn Lô gạch</label>
            <select
              value={importLotId}
              onChange={(e) => setImportLotId(e.target.value)}
              className="w-full mt-1 rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
            >
              {lots.map((l) => {
                const prod = products.find((p) => p.id === l.product_id);
                return (
                  <option key={l.id} value={l.id}>
                    {prod?.sku} — {l.lot_code} ({l.shade_tone})
                  </option>
                );
              })}
            </select>
          </div>
          <div>
            <label className="text-xs font-medium text-slate-600">Số lượng nhập (Thùng)</label>
            <input
              type="number"
              min={1}
              value={importQty}
              onChange={(e) => setImportQty(Math.max(1, Number(e.target.value)))}
              className="w-full mt-1 rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="text-xs font-medium text-slate-600">Nguồn nhập / Ghi chú</label>
            <input
              value={importNote}
              onChange={(e) => setImportNote(e.target.value)}
              className="w-full mt-1 rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <button
            type="submit"
            className="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm cursor-pointer"
          >
            Xác nhận Nhập kho
          </button>
        </form>

        <div className="lg:col-span-8 bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex items-center gap-2">
            <Boxes className="w-5 h-5 text-slate-700" />
            <h3 className="font-bold text-slate-900">Tồn kho chi tiết theo Lô màu (Lot / Shade)</h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-slate-600 text-xs uppercase">
                <tr>
                  <th className="px-4 py-3">Mã SKU & Tên gạch</th>
                  <th className="px-4 py-3">Mã Lô / Tone</th>
                  <th className="px-4 py-3 text-right">Tồn thực tế</th>
                  <th className="px-4 py-3 text-right">Cảnh báo</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {lots.map((l) => {
                  const prod = products.find((p) => p.id === l.product_id);
                  const isOddLot = l.qty_on_hand <= 20;
                  return (
                    <tr key={l.id}>
                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-900">{prod?.sku}</div>
                        <div className="text-xs text-slate-500">{prod?.name}</div>
                      </td>
                      <td className="px-4 py-3">
                        <span className="font-mono text-xs font-semibold px-2 py-0.5 rounded bg-slate-100">
                          {l.lot_code}
                        </span>
                        <div className="text-xs text-slate-500 mt-0.5">{l.shade_tone}</div>
                      </td>
                      <td className="px-4 py-3 text-right font-bold text-slate-900">
                        {l.qty_on_hand} thùng
                      </td>
                      <td className="px-4 py-3 text-right">
                        {isOddLot ? (
                          <span className="inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-medium">
                            <AlertCircle className="w-3 h-3" /> Lô lẻ / Sắp hết
                          </span>
                        ) : (
                          <span className="text-xs px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-medium">
                            Sẵn hàng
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
      </div>
    </div>
  );
}
