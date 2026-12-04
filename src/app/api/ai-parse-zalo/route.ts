import { NextResponse } from 'next/server';
import { parseZaloMessageLocally } from '@/lib/zalo-ai-parser';
import { TileProduct } from '@/types/domain';

export async function POST(request: Request) {
  try {
    const { message, products } = (await request.json()) as {
      message: string;
      products: TileProduct[];
    };

    if (!message || !message.trim()) {
      return NextResponse.json({ error: 'Vui lòng dán nội dung tin nhắn Zalo' }, { status: 400 });
    }

    const geminiKey = process.env.GEMINI_API_KEY;
    if (geminiKey) {
      try {
        const prompt = `Bạn là trợ lý bán gạch ốp tường. Hãy trích xuất thông tin đơn hàng từ tin nhắn Zalo sau thành JSON hợp lệ (chỉ trả về JSON, không markdown).
Danh sách sản phẩm hiện có: ${JSON.stringify(
          products.map((p) => ({
            id: p.id,
            sku: p.sku,
            name: p.name,
            size_label: p.size_label,
            sqm_per_box: p.sqm_per_box,
          }))
        )}
Tin nhắn Zalo: """${message}"""
Trả về JSON với các khóa: customerName, customerPhone, deliveryAddress, items (mảng gồm productId, sku, productName, qtyBoxes, requestedSqm, confidenceNote), notes.`;

        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${geminiKey}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              contents: [{ parts: [{ text: prompt }] }],
              generationConfig: { responseMimeType: 'application/json' },
            }),
          }
        );

        if (res.ok) {
          const data = await res.json();
          const rawJson = data?.candidates?.[0]?.content?.parts?.[0]?.text;
          if (rawJson) {
            const parsed = JSON.parse(rawJson);
            return NextResponse.json({ ...parsed, engine: 'gemini' });
          }
        }
      } catch {
        // Fallback to local NLP parser if external API fails
      }
    }

    const localResult = parseZaloMessageLocally(message, products);
    return NextResponse.json(localResult);
  } catch {
    return NextResponse.json({ error: 'Không thể phân tích tin nhắn Zalo' }, { status: 500 });
  }
}
