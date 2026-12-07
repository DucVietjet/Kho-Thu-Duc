import { TileProduct } from '@/types/domain';

export interface ParsedZaloOrder {
  customerName: string;
  customerPhone: string;
  deliveryAddress: string;
  items: Array<{
    productId: string;
    sku: string;
    productName: string;
    qtyBoxes: number;
    requestedSqm?: number;
    confidenceNote?: string;
  }>;
  notes: string;
  engine: 'gemini' | 'local_nlp';
}

export function parseZaloMessageLocally(
  rawText: string,
  products: TileProduct[]
): ParsedZaloOrder {
  const text = rawText.trim();

  // 1. Trích xuất SĐT Việt Nam
  const phoneMatch = text.match(/(?:\+84|0)(?:3|5|7|8|9)\d{8,9}\b/);
  const customerPhone = phoneMatch ? phoneMatch[0] : '';

  // 2. Trích xuất tên khách hàng (Anh/Chị/Cô/Chú/Thầu...)
  const nameMatch = text.match(
    /(?:anh|chị|cô|chú|bác|em|thầu|nhà thầu|khách)\s+([A-ZÀ-Ỹa-zà-ỹ\s]{2,25}?)(?=[,.\n\-]|sđt|đt|giao|địa chỉ|\d|$)/i
  );
  const customerName = nameMatch ? nameMatch[0].trim() : 'Khách Zalo';

  // 3. Trích xuất địa chỉ giao hàng
  const addrMatch = text.match(
    /(?:giao|địa chỉ|đ\/c|tại|công trình)\s*[:\-]?\s*([^\n.;]+)/i
  );
  const deliveryAddress = addrMatch ? addrMatch[1].trim() : 'Chưa rõ địa chỉ - cần xác nhận';

  // 4. Tìm sản phẩm theo SKU hoặc kích thước (30x60, 60x60, 40x80, 80x80) hoặc từ khóa
  const items: ParsedZaloOrder['items'] = [];
  const lower = text.toLowerCase();

  for (const p of products) {
    const skuMatch = lower.includes(p.sku.toLowerCase());
    const sizeMatch = lower.includes(p.size_label.toLowerCase());
    const keywordMatch =
      (p.name.toLowerCase().includes('vân mây') && lower.includes('vân mây')) ||
      (p.name.toLowerCase().includes('vân đá') && lower.includes('vân đá')) ||
      (p.name.toLowerCase().includes('giả gỗ') && lower.includes('giả gỗ')) ||
      (p.name.toLowerCase().includes('marble') && lower.includes('marble'));

    if (skuMatch || sizeMatch || keywordMatch) {
      // Tìm số lượng (thùng/bộ/cái) hoặc số m2 gần nhất
      const boxMatch = text.match(/(\d+(?:[.,]\d+)?)\s*(?:thùng|thung|hộp|bộ|bo|cái|cai|chiếc|chiec)/i);
      const sqmMatch = text.match(/(\d+(?:[.,]\d+)?)\s*(?:m2|m²|mét vuông|met vuong|mét)/i);

      let qtyBoxes = 10;
      let requestedSqm: number | undefined;
      let confidenceNote: string | undefined;

      if (boxMatch) {
        qtyBoxes = Math.max(1, Math.ceil(parseFloat(boxMatch[1].replace(',', '.'))));
      } else if (sqmMatch && p.product_category !== 'sanitary_ware') {
        requestedSqm = parseFloat(sqmMatch[1].replace(',', '.'));
        qtyBoxes = Math.max(1, Math.ceil(requestedSqm / p.sqm_per_box));
        confidenceNote = `Quy đổi từ ${requestedSqm} m² (${p.sqm_per_box} m²/${p.unit_label || 'thùng'})`;
      } else {
        confidenceNote = `Chưa rõ số lượng trong tin nhắn, tạm tính 10 ${p.unit_label || 'đơn vị'}`;
      }

      items.push({
        productId: p.id,
        sku: p.sku,
        productName: p.name,
        qtyBoxes,
        requestedSqm,
        confidenceNote,
      });
      break; // Ưu tiên khớp chính xác nhất
    }
  }

  if (items.length === 0 && products.length > 0) {
    const fallback = products[0];
    items.push({
      productId: fallback.id,
      sku: fallback.sku,
      productName: fallback.name,
      qtyBoxes: 10,
      confidenceNote: 'Không nhận diện rõ mã gạch trong tin nhắn — vui lòng kiểm tra lại',
    });
  }

  return {
    customerName,
    customerPhone,
    deliveryAddress,
    items,
    notes: `Đơn tạo tự động từ tin nhắn Zalo`,
    engine: 'local_nlp',
  };
}
