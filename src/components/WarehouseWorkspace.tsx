'use client';

import { useMemo, useState } from 'react';
import { InventoryTransaction, Order, TileLot, TileProduct } from '@/types/domain';
import {
  PackageCheck,
  ArrowDownToLine,
  AlertCircle,
  Boxes,
  Search,
  ClipboardCheck,
  History,
} from 'lucide-react';

interface WarehouseWorkspaceProps {
  products: TileProduct[];
  lots: TileLot[];
  orders: Order[];
  inventoryTxs: InventoryTransaction[];
  onConfirmExport: (orderId: string) => void;
  onImportStock: (
    lotId: string,
    qtyBoxes: number,
    sourceType: 'import_purchase' | 'import_transfer',
    note: string
  ) => void;
  onStocktakeAdjust: (lotId: string, actualQty: number, isBreakage: boolean, reason: string) => void;
}

type WarehouseTab = 'export_queue' | 'stock_lots' | 'import_history';

export default function WarehouseWorkspace({
  products,
  lots,
  orders,
  inventoryTxs,
  onConfirmExport,
  onImportStock,
  onStocktakeAdjust,
}: WarehouseWorkspaceProps) {
  const [subTab, setSubTab] = useState<WarehouseTab>('export_queue');
  const [searchQuery, setSearchQuery] = useState('');
  const [onlyLowStock, setOnlyLowStock] = useState(false);

  // Nhập kho
  const [importLotId, setImportLotId] = useState(lots[0]?.id || '');
  const [importQty, setImportQty] = useState(20);
  const [importSource, setImportSource] = useState<'import_purchase' | 'import_transfer'>('import_purchase');
  const [importNote, setImportNote] = useState('Nhập từ Kho Tổng');

  // Kiểm kê / Điều chỉnh lô
  const [adjustLot, setAdjustLot] = useState<TileLot | null>(null);
  const [actualQty, setActualQty] = useState(0);
  const [isBreakage, setIsBreakage] = useState(false);
  const [adjustReason, setAdjustReason] = useState('');

  const pendingOrders = orders.filter((o) => o.status === 'pending_warehouse');

  const filteredLots = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return lots.filter((l) => {
      const prod = products.find((p) => p.id === l.product_id);
      const available = l.qty_on_hand - l.qty_reserved;
      if (onlyLowStock && available > 20) return false;
      if (!q) return true;
      return (
        l.lot_code.toLowerCase().includes(q) ||
        (prod?.sku.toLowerCase().includes(q) ?? false) ||
        (prod?.name.toLowerCase().includes(q) ?? false)
      );
    });
  }, [lots, products, searchQuery, onlyLowStock]);

  const totalBoxes = lots.reduce((s, l) => s + l.qty_on_hand, 0);
  const totalReserved = lots.reduce((s, l) => s + l.qty_reserved, 0);
  const lowLotsCount = lots.filter((l) => l.qty_on_hand - l.qty_reserved <= 20).length;

  const handleImport = (e: React.FormEvent) => {
    e.preventDefault();
    if (!importLotId || importQty <= 0) return;
    onImportStock(importLotId, importQty, importSource, importNote);
    setImportQty(20);
  };

  const handleSaveAdjust = (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustLot || actualQty < 0) return;
    onStocktakeAdjust(
      adjustLot.id,
      actualQty,
      isBreakage,
      adjustReason || (isBreakage ? 'Bể vỡ tại kho' : 'Kiểm kê thực tế')
    );
    setAdjustLot(null);
    setAdjustReason('');
    setIsBreakage(false);
  };

  return (
    <div className="space-y-4">
      {/* Tóm tắt nhanh trạng thái kho */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="bg-white rounded-xl border border-slate-200 p-3.5">
          <div className="text-xs text-slate-500">Đơn chờ xuất kho</div>
          <div className="text-xl font-bold text-amber-600 mt-0.5">{pendingOrders.length} đơn</div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-3.5">
          <div className="text-xs text-slate-500">Tổng tồn thực tế</div>
          <div className="text-xl font-bold text-slate-900 mt-0.5">{totalBoxes} thùng</div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-3.5">
          <div className="text-xs text-slate-500">Đang giữ cho đơn</div>
          <div className="text-xl font-bold text-blue-600 mt-0.5">{totalReserved} thùng</div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-3.5">
          <div className="text-xs text-slate-500">Lô lẻ / Sắp hết (≤20)</div>
          <div className="text-xl font-bold text-red-600 mt-0.5">{lowLotsCount} lô</div>
        </div>
      </div>

      {/* Thanh chuyển tác vụ kho */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        <button
          onClick={() => setSubTab('export_queue')}
          className={`min-h-[44px] px-4 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors duration-150 cursor-pointer ${
            subTab === 'export_queue'
              ? 'bg-[#334155] text-white'
              : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
          }`}
        >
          <PackageCheck className="w-4 h-4" aria-hidden="true" />
          Xuất kho ({pendingOrders.length})
        </button>
        <button
          onClick={() => setSubTab('stock_lots')}
          className={`min-h-[44px] px-4 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors duration-150 cursor-pointer ${
            subTab === 'stock_lots'
              ? 'bg-[#334155] text-white'
              : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
          }`}
        >
          <Boxes className="w-4 h-4" aria-hidden="true" />
          Tồn kho & Kiểm kê
        </button>
        <button
          onClick={() => setSubTab('import_history')}
          className={`min-h-[44px] px-4 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors duration-150 cursor-pointer ${
            subTab === 'import_history'
              ? 'bg-[#334155] text-white'
              : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
          }`}
        >
          <History className="w-4 h-4" aria-hidden="true" />
          Nhập kho & Thẻ kho
        </button>
      </div>

      {/* TAB 1: LỆNH CHỜ XUẤT KHO */}
      {subTab === 'export_queue' && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          {pendingOrders.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              Không có đơn hàng nào đang chờ xuất kho.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {pendingOrders.map((ord) => {
                const canExport = ord.items.every((item) => {
                  const lot = lots.find((l) => l.id === item.lot_id);
                  return lot && lot.qty_on_hand >= item.qty_boxes;
                });

                return (
                  <div
                    key={ord.id}
                    className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="font-bold font-mono text-slate-900">{ord.order_code}</span>
                        <span className="text-xs text-slate-700">{ord.customer_name}</span>
                        <span className="text-xs text-slate-400">({ord.sales_name})</span>
                      </div>
                      <div className="text-xs text-slate-600">
                        Giao tới: {ord.delivery_address} (Tải trọng:{' '}
                        <strong className="font-mono tabular-nums">{ord.total_weight_kg} kg</strong>)
                      </div>
                      <div className="flex flex-wrap gap-2 pt-1">
                        {ord.items.map((item) => {
                          const prod = products.find((p) => p.id === item.product_id);
                          const lot = lots.find((l) => l.id === item.lot_id);
                          const enough = lot && lot.qty_on_hand >= item.qty_boxes;
                          return (
                            <span
                              key={item.id}
                              className={`text-xs px-2.5 py-1 rounded-md font-medium border ${
                                enough
                                  ? 'bg-slate-50 border-slate-200 text-slate-800'
                                  : 'bg-red-50 border-red-200 text-red-700'
                              }`}
                            >
                              {prod?.sku} | Lô {lot?.lot_code}: <strong>{item.qty_boxes} thùng</strong>{' '}
                              (Kho còn: {lot?.qty_on_hand ?? 0})
                            </span>
                          );
                        })}
                      </div>
                    </div>
                    <button
                      onClick={() => onConfirmExport(ord.id)}
                      disabled={!canExport}
                      className="min-h-[44px] px-4 py-2 rounded-lg bg-[#059669] hover:bg-emerald-700 disabled:bg-slate-300 text-white font-semibold text-xs shrink-0 transition-colors duration-150 cursor-pointer"
                    >
                      {canExport ? 'Xác nhận Xuất kho' : 'Thiếu tồn kho'}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: TỒN KHO THEO LÔ & KIỂM KÊ */}
      {subTab === 'stock_lots' && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="p-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[220px] max-w-sm">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm mã SKU, tên gạch, mã lô..."
                className="w-full pl-9 pr-3 py-1.5 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={onlyLowStock}
                onChange={(e) => setOnlyLowStock(e.target.checked)}
                className="rounded"
              />
              Chỉ hiện lô lẻ / sắp hết (≤ 20 thùng)
            </label>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-slate-600 text-xs">
                <tr>
                  <th className="px-4 py-2.5">Mã SKU và tên gạch</th>
                  <th className="px-4 py-2.5">Lô / Tone</th>
                  <th className="px-4 py-2.5 text-right">Thực tế</th>
                  <th className="px-4 py-2.5 text-right">Đã giữ</th>
                  <th className="px-4 py-2.5 text-right">Khả dụng</th>
                  <th className="px-4 py-2.5 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredLots.map((l) => {
                  const prod = products.find((p) => p.id === l.product_id);
                  const available = l.qty_on_hand - l.qty_reserved;
                  return (
                    <tr key={l.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-2.5">
                        <div className="font-semibold text-slate-900">{prod?.sku}</div>
                        <div className="text-xs text-slate-500">{prod?.name}</div>
                      </td>
                      <td className="px-4 py-2.5">
                        <span className="font-mono text-xs font-semibold px-2 py-0.5 rounded bg-slate-100">
                          {l.lot_code}
                        </span>
                        <div className="text-xs text-slate-500 mt-0.5">{l.shade_tone}</div>
                      </td>
                      <td className="px-4 py-2.5 text-right font-semibold">{l.qty_on_hand}</td>
                      <td className="px-4 py-2.5 text-right text-blue-600">{l.qty_reserved}</td>
                      <td className="px-4 py-2.5 text-right">
                        <span
                          className={`font-bold ${
                            available <= 20 ? 'text-red-600' : 'text-emerald-700'
                          }`}
                        >
                          {available} thùng
                        </span>
                        {available <= 20 && (
                          <div className="inline-flex items-center gap-0.5 text-[11px] text-red-600 ml-1.5">
                            <AlertCircle className="w-3 h-3" />
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <button
                          onClick={() => {
                            setAdjustLot(l);
                            setActualQty(l.qty_on_hand);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-100 hover:bg-slate-200 text-xs font-medium text-slate-800 cursor-pointer"
                        >
                          <ClipboardCheck className="w-3.5 h-3.5" />
                          Kiểm kê
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: NHẬP KHO & THẺ KHO */}
      {subTab === 'import_history' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <form
            onSubmit={handleImport}
            className="lg:col-span-4 bg-white rounded-xl border border-slate-200 p-4 space-y-3 h-fit"
          >
            <div className="flex items-center gap-2 font-bold text-sm text-slate-900">
              <ArrowDownToLine className="w-4 h-4 text-blue-600" />
              Phiếu Nhập Kho
            </div>
            <div>
              <label className="text-xs font-medium text-slate-600">Nguồn nhập</label>
              <select
                value={importSource}
                onChange={(e) =>
                  setImportSource(e.target.value as 'import_purchase' | 'import_transfer')
                }
                className="w-full mt-1 rounded-lg border border-slate-300 px-3 py-2 text-xs bg-white"
              >
                <option value="import_purchase">Nhập từ Kho Tổng / Nhà máy</option>
                <option value="import_transfer">Điều chuyển từ Chi nhánh khác</option>
              </select>
            </div>
            <div>
              <label className="text-xs font-medium text-slate-600">Chọn Lô gạch</label>
              <select
                value={importLotId}
                onChange={(e) => setImportLotId(e.target.value)}
                className="w-full mt-1 rounded-lg border border-slate-300 px-3 py-2 text-xs bg-white"
              >
                {lots.map((l) => {
                  const prod = products.find((p) => p.id === l.product_id);
                  return (
                    <option key={l.id} value={l.id}>
                      {prod?.sku} — {l.lot_code} (Tồn: {l.qty_on_hand})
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
                className="w-full mt-1 rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-slate-600">Ghi chú / Số chứng từ</label>
              <input
                value={importNote}
                onChange={(e) => setImportNote(e.target.value)}
                className="w-full mt-1 rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <button
              type="submit"
              className="w-full py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-semibold text-xs cursor-pointer"
            >
              Xác nhận Nhập kho
            </button>
          </form>

          <div className="lg:col-span-8 bg-white rounded-xl border border-slate-200 overflow-hidden">
            <div className="p-3.5 border-b border-slate-200 font-bold text-sm text-slate-900">
              Thẻ Kho — Lịch sử Xuất / Nhập gần đây
            </div>
            <div className="overflow-x-auto max-h-96">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 text-slate-600 uppercase">
                  <tr>
                    <th className="px-4 py-2.5">Mã gạch / Lô</th>
                    <th className="px-4 py-2.5">Loại giao dịch</th>
                    <th className="px-4 py-2.5 text-right">Biến động</th>
                    <th className="px-4 py-2.5">Người thực hiện & Ghi chú</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {inventoryTxs.map((tx) => (
                    <tr key={tx.id}>
                      <td className="px-4 py-2.5">
                        <div className="font-semibold text-slate-900">{tx.product_sku}</div>
                        <div className="text-slate-500">{tx.lot_code}</div>
                      </td>
                      <td className="px-4 py-2.5">
                        {tx.tx_type === 'export_sale' && 'Xuất bán'}
                        {tx.tx_type === 'import_purchase' && 'Nhập Kho Tổng'}
                        {tx.tx_type === 'import_transfer' && 'Nhập điều chuyển'}
                        {tx.tx_type === 'breakage_out' && 'Xuất bù bể vỡ'}
                        {tx.tx_type === 'return_in' && 'Nhập hoàn hàng'}
                        {tx.tx_type === 'stocktake_adjust' && 'Kiểm kê điều chỉnh'}
                      </td>
                      <td
                        className={`px-4 py-2.5 text-right font-bold ${
                          tx.qty_change >= 0 ? 'text-emerald-700' : 'text-red-600'
                        }`}
                      >
                        {tx.qty_change >= 0 ? `+${tx.qty_change}` : tx.qty_change}
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="text-slate-800">{tx.note}</div>
                        <div className="text-slate-400">{tx.performed_by}</div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Modal Kiểm kê / Báo vỡ tại kho */}
      {adjustLot && (
        <div className="fixed inset-0 z-50 bg-slate-950/40 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveAdjust}
            className="bg-white rounded-xl max-w-md w-full p-5 space-y-4 border border-slate-200 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-slate-900">Kiểm kê Lô {adjustLot.lot_code}</h3>
              <button
                type="button"
                onClick={() => setAdjustLot(null)}
                className="text-xs text-slate-500 hover:text-slate-800 cursor-pointer"
              >
                Đóng
              </button>
            </div>
            <div className="text-xs text-slate-600">
              Tồn hệ thống hiện tại: <strong>{adjustLot.qty_on_hand} thùng</strong>
            </div>
            <div>
              <label className="text-xs font-medium text-slate-600">Số lượng đếm thực tế (Thùng)</label>
              <input
                type="number"
                min={0}
                value={actualQty}
                onChange={(e) => setActualQty(Math.max(0, Number(e.target.value)))}
                className="w-full mt-1 rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold"
              />
              <div className="text-xs mt-1 text-slate-500">
                Chênh lệch: <strong>{actualQty - adjustLot.qty_on_hand} thùng</strong>
              </div>
            </div>
            {actualQty < adjustLot.qty_on_hand && (
              <label className="flex items-center gap-2 text-xs text-red-700 font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={isBreakage}
                  onChange={(e) => setIsBreakage(e.target.checked)}
                />
                Hao hụt do bể vỡ tại kho (tự động trừ vào Chi phí vận hành)
              </label>
            )}
            <div>
              <label className="text-xs font-medium text-slate-600">Lý do kiểm kê</label>
              <input
                required
                value={adjustReason}
                onChange={(e) => setAdjustReason(e.target.value)}
                placeholder="VD: Kiểm kê định kỳ / Vỡ khi bốc xếp..."
                className="w-full mt-1 rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <button
              type="submit"
              className="w-full py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-semibold text-xs cursor-pointer"
            >
              Lưu kết quả kiểm kê
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
