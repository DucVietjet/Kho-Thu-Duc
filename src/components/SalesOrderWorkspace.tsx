'use client';

import { useState } from 'react';
import {
  Order,
  TileLot,
  TileProduct,
  UserProfile,
} from '@/types/domain';
import { formatVND } from '@/lib/demo-data';
import { parseZaloMessageLocally } from '@/lib/zalo-ai-parser';
import {
  Sparkles,
  Plus,
  Edit3,
  RotateCcw,
  AlertTriangle,
  CheckCircle2,
  Calculator,
  PackagePlus,
} from 'lucide-react';

interface SalesOrderWorkspaceProps {
  currentUser: UserProfile;
  products: TileProduct[];
  lots: TileLot[];
  orders: Order[];
  onCreateOrder: (newOrder: Omit<Order, 'id' | 'order_code' | 'created_at'>) => void;
  onAddExtraToOrder: (orderId: string, productId: string, lotId: string, qtyBoxes: number) => void;
  onRecordBreakage: (orderId: string, productId: string, lotId: string, qtyBoxes: number, note: string) => void;
  onProcessReturn80: (orderId: string, productId: string, lotId: string, qtyBoxes: number, note: string) => void;
}

const SAMPLE_ZALO_MESSAGES = [
  'Anh Minh đặt 45m2 gạch 60x60 vân đá xám giao công trình 88 Nguyễn Thị Thập Q7, SĐT 0909888777',
  'Chị Hương lấy 25 thùng gạch giả gỗ 40x80 giao 12 Lê Văn Lương Nhà Bè, 0918222333',
];

export default function SalesOrderWorkspace({
  currentUser,
  products,
  lots,
  orders,
  onCreateOrder,
  onAddExtraToOrder,
  onRecordBreakage,
  onProcessReturn80,
}: SalesOrderWorkspaceProps) {
  const [zaloText, setZaloText] = useState('');
  const [parsing, setParsing] = useState(false);
  const [aiNote, setAiNote] = useState<string | null>(null);

  // Form tạo đơn
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [selectedProductId, setSelectedProductId] = useState(products[0]?.id || '');
  const [selectedLotId, setSelectedLotId] = useState(
    lots.find((l) => l.product_id === products[0]?.id)?.id || ''
  );
  const [qtyBoxes, setQtyBoxes] = useState(10);
  const [depositAmount, setDepositAmount] = useState(0);
  const [orderSource, setOrderSource] = useState<'manual' | 'zalo_ai'>('manual');

  // Bộ tính m² -> thùng
  const [calcSqm, setCalcSqm] = useState(30);
  const [wastagePct, setWastagePct] = useState(5);

  // Tìm kiếm & lọc danh sách đơn
  const [orderSearch, setOrderSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending_warehouse' | 'dispatched' | 'delivered'>('all');

  // Modal xử lý sau xuất kho (Mua thêm / Bể vỡ / Hoàn hàng 80%)
  const [editingOrder, setEditingOrder] = useState<Order | null>(null);
  const [editAction, setEditAction] = useState<'addon' | 'breakage' | 'return80'>('addon');
  const [actionQty, setActionQty] = useState(2);
  const [actionNote, setActionNote] = useState('');

  const selectedProduct = products.find((p) => p.id === selectedProductId) || products[0];
  const availableLots = lots.filter((l) => l.product_id === selectedProductId);
  const filteredOrders = orders.filter((o) => {
    if (statusFilter !== 'all' && o.status !== statusFilter) return false;
    if (!orderSearch.trim()) return true;
    const q = orderSearch.trim().toLowerCase();
    return (
      o.order_code.toLowerCase().includes(q) ||
      o.customer_name.toLowerCase().includes(q) ||
      o.customer_phone.toLowerCase().includes(q)
    );
  });

  const handleProductChange = (prodId: string) => {
    setSelectedProductId(prodId);
    const firstLot = lots.find((l) => l.product_id === prodId);
    setSelectedLotId(firstLot?.id || '');
  };

  const handleApplySqmCalc = () => {
    if (!selectedProduct) return;
    const totalSqm = calcSqm * (1 + wastagePct / 100);
    const boxes = Math.ceil(totalSqm / selectedProduct.sqm_per_box);
    setQtyBoxes(boxes);
  };

  const handleParseZalo = async () => {
    if (!zaloText.trim()) return;
    setParsing(true);
    setAiNote(null);
    try {
      const data = parseZaloMessageLocally(zaloText, products);
      setCustomerName(data.customerName || '');
      setCustomerPhone(data.customerPhone || '');
      setDeliveryAddress(data.deliveryAddress || '');
      setOrderSource('zalo_ai');

      const firstItem = data.items?.[0];
      if (firstItem) {
        setSelectedProductId(firstItem.productId);
        const matchingLot = lots.find((l) => l.product_id === firstItem.productId);
        setSelectedLotId(matchingLot?.id || '');
        setQtyBoxes(firstItem.qtyBoxes || 10);
        setAiNote(
          `AI (NLP Tiếng Việt) đã trích xuất thành công${
            firstItem.confidenceNote ? `: ${firstItem.confidenceNote}` : '.'
          }`
        );
      }
    } finally {
      setParsing(false);
    }
  };

  const handleSubmitOrder = (e: React.FormEvent) => {
    e.preventDefault();
    if (!customerName.trim() || !selectedProduct || !selectedLotId) return;
    const lineTotal = qtyBoxes * selectedProduct.retail_price;
    const totalWeight = qtyBoxes * selectedProduct.weight_kg_per_box;

    onCreateOrder({
      branch_id: currentUser.branch_id,
      customer_name: customerName,
      customer_phone: customerPhone,
      delivery_address: deliveryAddress,
      sales_id: currentUser.id,
      sales_name: currentUser.full_name,
      status: 'pending_warehouse',
      source: orderSource,
      zalo_raw_message: orderSource === 'zalo_ai' ? zaloText : undefined,
      total_amount: lineTotal,
      deposit_amount: depositAmount,
      paid_amount: depositAmount,
      total_weight_kg: totalWeight,
      notes: orderSource === 'zalo_ai' ? 'Lên đơn từ AI Zalo' : 'Lên đơn trực tiếp',
      items: [
        {
          id: `oi-${Date.now()}`,
          product_id: selectedProduct.id,
          lot_id: selectedLotId,
          qty_boxes: qtyBoxes,
          unit_price: selectedProduct.retail_price,
          line_total: lineTotal,
          item_type: 'normal',
        },
      ],
    });

    setCustomerName('');
    setCustomerPhone('');
    setDeliveryAddress('');
    setZaloText('');
    setDepositAmount(0);
    setOrderSource('manual');
    setAiNote(null);
  };

  const handleConfirmEditAction = () => {
    if (!editingOrder || actionQty <= 0) return;
    const firstItem = editingOrder.items[0];
    if (!firstItem) return;

    if (editAction === 'addon') {
      onAddExtraToOrder(editingOrder.id, firstItem.product_id, firstItem.lot_id, actionQty);
    } else if (editAction === 'breakage') {
      onRecordBreakage(
        editingOrder.id,
        firstItem.product_id,
        firstItem.lot_id,
        actionQty,
        actionNote || 'Xuất bù bể vỡ cho khách'
      );
    } else if (editAction === 'return80') {
      onProcessReturn80(
        editingOrder.id,
        firstItem.product_id,
        firstItem.lot_id,
        actionQty,
        actionNote || 'Khách trả hàng dư nguyên thùng (hoàn 80%)'
      );
    }
    setEditingOrder(null);
    setActionNote('');
  };

  return (
    <div className="space-y-6">
      {/* Khu vực AI đọc tin nhắn Zalo + Form lên đơn */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Cột trái: Tạo nhanh từ Zalo */}
        <div className="lg:col-span-5 bg-white rounded-xl border border-slate-200 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="p-2 rounded-lg bg-slate-100 text-slate-700">
                <Sparkles className="w-4 h-4" aria-hidden="true" />
              </div>
              <div>
                <h2 className="font-bold text-sm text-slate-900">Tạo nhanh từ tin nhắn Zalo</h2>
                <p className="text-xs text-slate-500">Dán tin nhắn khách để tự động điền đơn</p>
              </div>
            </div>
          </div>

          <textarea
            rows={4}
            value={zaloText}
            onChange={(e) => setZaloText(e.target.value)}
            placeholder="Ví dụ: Anh Tuấn lấy 45m2 gạch 60x60 vân đá giao 88 Nguyễn Thị Thập Q7, SĐT 0909888777..."
            className="w-full rounded-xl border border-slate-300 p-3 text-sm focus:ring-2 focus:ring-amber-500 focus:border-amber-500 outline-none"
          />

          <div className="flex flex-wrap gap-2">
            {SAMPLE_ZALO_MESSAGES.map((msg, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => setZaloText(msg)}
                className="text-xs px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
              >
                Mẫu Zalo #{idx + 1}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={handleParseZalo}
            disabled={parsing || !zaloText.trim()}
            className="w-full py-2.5 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
          >
            <Sparkles className="w-4 h-4 text-amber-400" />
            {parsing ? 'AI đang phân tích...' : 'Phân tích tin nhắn & Điền đơn'}
          </button>

          {aiNote && (
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{aiNote}</span>
            </div>
          )}

          {/* Công cụ tính m2 -> thùng */}
          <div className="border-t border-slate-200 pt-4 space-y-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-700 uppercase">
              <Calculator className="w-4 h-4 text-amber-600" />
              <span>Tính nhanh m² → Số thùng (kèm hao hụt)</span>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="text-xs text-slate-500">Diện tích (m²)</label>
                <input
                  type="number"
                  value={calcSqm}
                  onChange={(e) => setCalcSqm(Number(e.target.value))}
                  className="w-full mt-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                />
              </div>
              <div>
                <label className="text-xs text-slate-500">Hao hụt (%)</label>
                <input
                  type="number"
                  value={wastagePct}
                  onChange={(e) => setWastagePct(Number(e.target.value))}
                  className="w-full mt-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                />
              </div>
              <div className="flex items-end">
                <button
                  type="button"
                  onClick={handleApplySqmCalc}
                  className="w-full py-1.5 px-2 rounded-lg bg-amber-500 hover:bg-amber-600 text-slate-950 font-semibold text-xs cursor-pointer"
                >
                  Áp dụng
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Cột phải: Form Lên Đơn Hàng */}
        <form
          onSubmit={handleSubmitOrder}
          className="lg:col-span-7 bg-white rounded-xl border border-slate-200 p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="font-bold text-sm text-slate-900 flex items-center gap-2">
              <Plus className="w-4 h-4 text-slate-700" aria-hidden="true" />
              Lên đơn hàng mới
            </h2>
            {orderSource === 'zalo_ai' && (
              <span className="text-xs px-2.5 py-0.5 rounded bg-slate-100 text-slate-700 font-medium">
                Từ tin nhắn Zalo
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-medium text-slate-600">Tên khách hàng / Thầu *</label>
              <input
                required
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="VD: Anh Minh (Nhà thầu)"
                className="w-full mt-1 rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-slate-600">Số điện thoại</label>
              <input
                value={customerPhone}
                onChange={(e) => setCustomerPhone(e.target.value)}
                placeholder="0909..."
                className="w-full mt-1 rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div>
            <label className="text-xs font-medium text-slate-600">Địa chỉ công trình giao hàng</label>
            <input
              value={deliveryAddress}
              onChange={(e) => setDeliveryAddress(e.target.value)}
              placeholder="Số nhà, đường, quận/huyện..."
              className="w-full mt-1 rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-medium text-slate-600">Mã gạch ốp tường *</label>
              <select
                value={selectedProductId}
                onChange={(e) => handleProductChange(e.target.value)}
                className="w-full mt-1 rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
              >
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    [{p.sku}] {p.name} ({formatVND(p.retail_price)}/thùng)
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-xs font-medium text-slate-600">Chọn Lô màu (Lot / Shade) *</label>
              <select
                value={selectedLotId}
                onChange={(e) => setSelectedLotId(e.target.value)}
                className="w-full mt-1 rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
              >
                {availableLots.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.lot_code} ({l.shade_tone}) — Khả dụng: {Math.max(0, l.qty_on_hand - l.qty_reserved)} thùng
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="text-xs font-medium text-slate-600">Số lượng (Thùng)</label>
              <input
                type="number"
                min={1}
                value={qtyBoxes}
                onChange={(e) => setQtyBoxes(Math.max(1, Number(e.target.value)))}
                className="w-full mt-1 rounded-xl border border-slate-300 px-3 py-2 text-sm font-semibold"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-slate-600">Khách đặt cọc (VNĐ)</label>
              <input
                type="number"
                min={0}
                step={100000}
                value={depositAmount}
                onChange={(e) => setDepositAmount(Math.max(0, Number(e.target.value)))}
                className="w-full mt-1 rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="bg-slate-50 rounded-xl p-2.5 border border-slate-200 flex flex-col justify-center">
              <span className="text-xs text-slate-500">Thành tiền và trọng lượng</span>
              <span className="text-sm font-bold font-mono tabular-nums text-slate-900">
                {selectedProduct ? formatVND(qtyBoxes * selectedProduct.retail_price) : '0đ'}
              </span>
              <span className="text-xs font-mono tabular-nums text-slate-500">
                {selectedProduct ? `${(qtyBoxes * selectedProduct.sqm_per_box).toFixed(2)} m² / ${qtyBoxes * selectedProduct.weight_kg_per_box} kg` : ''}
              </span>
            </div>
          </div>

          <button
            type="submit"
            className="w-full min-h-[44px] py-2.5 rounded-lg bg-[#059669] hover:bg-emerald-700 text-white font-semibold text-sm transition-colors duration-150 cursor-pointer"
          >
            Tạo đơn hàng
          </button>
        </form>
      </div>

      {/* Danh sách đơn hàng & Nút Sửa đơn (Mua thêm / Bể vỡ / Hoàn hàng 80%) */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <h3 className="font-bold text-slate-900">Danh sách Đơn hàng ({filteredOrders.length})</h3>
          <div className="flex flex-wrap items-center gap-2">
            <input
              value={orderSearch}
              onChange={(e) => setOrderSearch(e.target.value)}
              placeholder="Tìm mã đơn, tên, SĐT..."
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs w-48"
            />
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | 'pending_warehouse' | 'dispatched' | 'delivered')}
              className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs bg-white"
            >
              <option value="all">Tất cả trạng thái</option>
              <option value="pending_warehouse">Chờ xuất kho</option>
              <option value="dispatched">Đang giao</option>
              <option value="delivered">Đã giao</option>
            </select>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-slate-600 text-xs uppercase">
              <tr>
                <th className="px-4 py-3">Mã đơn</th>
                <th className="px-4 py-3">Khách hàng</th>
                <th className="px-4 py-3">Gạch & Lô</th>
                <th className="px-4 py-3">Tổng tiền</th>
                <th className="px-4 py-3">Trạng thái</th>
                <th className="px-4 py-3 text-right">Thao tác NVKD</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredOrders.map((ord) => {
                const firstItem = ord.items[0];
                const prod = products.find((p) => p.id === firstItem?.product_id);
                const lot = lots.find((l) => l.id === firstItem?.lot_id);
                return (
                  <tr key={ord.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 font-semibold text-slate-900">
                      {ord.order_code}
                      {ord.source === 'zalo_ai' && (
                        <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">
                          AI Zalo
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-800">{ord.customer_name}</div>
                      <div className="text-xs text-slate-500">{ord.customer_phone}</div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="text-slate-800">{prod?.sku} ({ord.items.reduce((s, i) => s + i.qty_boxes, 0)} thùng)</div>
                      <div className="text-xs text-slate-500">Lô: {lot?.lot_code || 'N/A'}</div>
                    </td>
                    <td className="px-4 py-3 font-semibold text-slate-900">
                      {formatVND(ord.total_amount)}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`text-xs px-2.5 py-1 rounded-full font-medium ${
                          ord.status === 'delivered'
                            ? 'bg-emerald-100 text-emerald-800'
                            : ord.status === 'dispatched'
                            ? 'bg-blue-100 text-blue-800'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {ord.status === 'pending_warehouse'
                          ? 'Chờ xuất kho'
                          : ord.status === 'dispatched'
                          ? 'Đang giao'
                          : 'Đã giao'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        onClick={() => {
                          setEditingOrder(ord);
                          setEditAction('addon');
                          setActionQty(2);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        Sửa / Phát sinh
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal xử lý Mua thêm / Bể vỡ / Hoàn hàng 80% */}
      {editingOrder && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-lg text-slate-900">
                Xử lý phát sinh: {editingOrder.order_code}
              </h3>
              <button
                onClick={() => setEditingOrder(null)}
                className="text-sm text-slate-500 hover:text-slate-800 cursor-pointer"
              >
                Đóng
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => setEditAction('addon')}
                className={`p-2.5 rounded-xl border text-xs font-semibold flex flex-col items-center gap-1 cursor-pointer ${
                  editAction === 'addon'
                    ? 'border-amber-500 bg-amber-50 text-amber-900'
                    : 'border-slate-200 text-slate-600'
                }`}
              >
                <PackagePlus className="w-4 h-4" />
                Mua thêm hàng
              </button>
              <button
                type="button"
                onClick={() => setEditAction('breakage')}
                className={`p-2.5 rounded-xl border text-xs font-semibold flex flex-col items-center gap-1 cursor-pointer ${
                  editAction === 'breakage'
                    ? 'border-red-500 bg-red-50 text-red-900'
                    : 'border-slate-200 text-slate-600'
                }`}
              >
                <AlertTriangle className="w-4 h-4" />
                Bể vỡ (Xuất bù)
              </button>
              <button
                type="button"
                onClick={() => setEditAction('return80')}
                className={`p-2.5 rounded-xl border text-xs font-semibold flex flex-col items-center gap-1 cursor-pointer ${
                  editAction === 'return80'
                    ? 'border-emerald-500 bg-emerald-50 text-emerald-900'
                    : 'border-slate-200 text-slate-600'
                }`}
              >
                <RotateCcw className="w-4 h-4" />
                Hoàn hàng (80%)
              </button>
            </div>

            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700">
              {editAction === 'addon' &&
                'Khách mua thêm: Hệ thống sẽ cộng thêm số thùng vào đơn hàng và trừ tồn kho tương ứng.'}
              {editAction === 'breakage' &&
                'Bể vỡ: Xuất bù thùng mới từ kho (tự động trừ kho) và ghi nhận thiệt hại theo GIÁ VỐN vào Chi phí vận hành.'}
              {editAction === 'return80' &&
                'Hoàn hàng 80%: Nhập lại số thùng vào kho, hoàn 80% giá trị cho khách, giữ lại 20% tính vào Lợi nhuận chi nhánh.'}
            </div>

            <div className="space-y-3">
              <div>
                <label className="text-xs font-medium text-slate-600">Số lượng (Thùng)</label>
                <input
                  type="number"
                  min={1}
                  value={actionQty}
                  onChange={(e) => setActionQty(Math.max(1, Number(e.target.value)))}
                  className="w-full mt-1 rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-slate-600">Lý do / Ghi chú (Lưu Audit Log)</label>
                <input
                  value={actionNote}
                  onChange={(e) => setActionNote(e.target.value)}
                  placeholder="Nhập lý do chi tiết..."
                  className="w-full mt-1 rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>

            <button
              onClick={handleConfirmEditAction}
              className="w-full py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-semibold text-sm cursor-pointer"
            >
              Xác nhận thực hiện
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
