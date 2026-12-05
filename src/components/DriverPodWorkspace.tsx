'use client';

import { useState } from 'react';
import { Order, TileProduct } from '@/types/domain';
import { Truck, Camera, CheckCircle2, MapPin, Phone, Weight } from 'lucide-react';

interface DriverPodWorkspaceProps {
  orders: Order[];
  products: TileProduct[];
  onConfirmDelivery: (
    orderId: string,
    imageUrl: string,
    hasBreakage: boolean,
    breakageNote: string
  ) => void;
}

export default function DriverPodWorkspace({
  orders,
  products,
  onConfirmDelivery,
}: DriverPodWorkspaceProps) {
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string>(
    'https://images.unsplash.com/photo-1600585154340-be6161a56a0c?auto=format&fit=crop&w=600&q=80'
  );
  const [hasBreakage, setHasBreakage] = useState(false);
  const [breakageNote, setBreakageNote] = useState('');

  const activeDeliveries = orders.filter((o) => o.status === 'dispatched');
  const completedDeliveries = orders.filter((o) => o.status === 'delivered');

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setPreviewUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSubmitPod = (orderId: string) => {
    onConfirmDelivery(orderId, previewUrl, hasBreakage, breakageNote);
    setSelectedOrderId(null);
    setHasBreakage(false);
    setBreakageNote('');
  };

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Truck className="w-5 h-5 text-blue-600" />
            <h2 className="font-bold text-slate-900">Đơn hàng Tài xế cần giao & Chụp ảnh POD</h2>
          </div>
          <span className="text-xs px-2.5 py-1 rounded-full bg-blue-100 text-blue-800 font-semibold">
            {activeDeliveries.length} chuyến đang giao
          </span>
        </div>

        {activeDeliveries.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            Không có đơn hàng nào đang trên đường giao.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {activeDeliveries.map((ord) => (
              <div key={ord.id} className="p-4 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="font-bold font-mono text-slate-900">{ord.order_code}</span>
                      <span className="text-sm font-medium text-slate-700">{ord.customer_name}</span>
                    </div>
                    <div className="flex flex-wrap gap-3 text-xs text-slate-600">
                      <span className="inline-flex items-center gap-1">
                        <Phone className="w-3.5 h-3.5" /> {ord.customer_phone}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="w-3.5 h-3.5" /> {ord.delivery_address}
                      </span>
                      <span className="inline-flex items-center gap-1 font-semibold text-slate-800">
                        <Weight className="w-3.5 h-3.5" /> {ord.total_weight_kg} kg
                      </span>
                    </div>
                    <div className="text-xs text-slate-500">
                      Gạch:{' '}
                      {ord.items
                        .map((i) => {
                          const p = products.find((prod) => prod.id === i.product_id);
                          return `${p?.sku} (${i.qty_boxes} thùng)`;
                        })
                        .join(', ')}
                    </div>
                  </div>

                  <button
                    onClick={() =>
                      setSelectedOrderId(selectedOrderId === ord.id ? null : ord.id)
                    }
                    className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#334155] hover:bg-slate-800 text-white font-semibold text-sm transition-colors duration-150 cursor-pointer shrink-0"
                  >
                    <Camera className="w-4 h-4" aria-hidden="true" />
                    Báo cáo Giao hàng (POD)
                  </button>
                </div>

                {selectedOrderId === ord.id && (
                  <div className="mt-3 p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
                      <div className="space-y-2">
                        <label className="block text-xs font-semibold text-slate-700">
                          Tải ảnh chụp tại công trình (Lưu Supabase Storage)
                        </label>
                        <input
                          type="file"
                          accept="image/*"
                          onChange={handleFileChange}
                          className="block w-full text-xs text-slate-600 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:bg-slate-900 file:text-white file:font-semibold cursor-pointer"
                        />
                        <label className="flex items-center gap-2 text-xs font-medium text-red-700 pt-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={hasBreakage}
                            onChange={(e) => setHasBreakage(e.target.checked)}
                            className="rounded"
                          />
                          Có gạch bể vỡ khi vận chuyển / hạ hàng
                        </label>
                        {hasBreakage && (
                          <input
                            value={breakageNote}
                            onChange={(e) => setBreakageNote(e.target.value)}
                            placeholder="Ghi chú số thùng vỡ để NVKD xuất bù..."
                            className="w-full rounded-lg border border-red-300 px-3 py-2 text-xs bg-white"
                          />
                        )}
                      </div>

                      <div className="flex flex-col items-center">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={previewUrl}
                          alt="Ảnh xác nhận giao hàng"
                          className="w-full h-36 object-cover rounded-xl border border-slate-300"
                        />
                        <span className="text-[11px] text-slate-500 mt-1">
                          Xem trước ảnh xác nhận bàn giao (POD)
                        </span>
                      </div>
                    </div>

                    <button
                      onClick={() => handleSubmitPod(ord.id)}
                      className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm cursor-pointer"
                    >
                      Xác nhận Đã Giao Hàng Thành Công
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Lịch sử đã giao kèm ảnh POD */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-3">
        <h3 className="font-bold text-slate-900 flex items-center gap-2">
          <CheckCircle2 className="w-5 h-5 text-emerald-600" />
          Đơn đã giao thành công (Có ảnh POD)
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {completedDeliveries.map((ord) => (
            <div key={ord.id} className="rounded-xl border border-slate-200 p-3 space-y-2">
              {ord.pod_image_url && (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={ord.pod_image_url}
                  alt={`POD ${ord.order_code}`}
                  className="w-full h-32 object-cover rounded-lg"
                />
              )}
              <div className="flex items-center justify-between">
                <span className="font-bold text-sm text-slate-900">{ord.order_code}</span>
                <span className="text-[11px] px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-medium">
                  Đã giao
                </span>
              </div>
              <div className="text-xs text-slate-600">{ord.customer_name}</div>
              {ord.pod_has_breakage && (
                <div className="text-xs text-red-600 font-medium">
                  Báo vỡ: {ord.pod_breakage_note}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
