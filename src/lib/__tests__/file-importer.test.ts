import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import type { BulkCustomerUpsertInput, BulkProductUpsertInput } from '../supabase/data-service';
import {
  buildSampleCustomerWorkbook,
  buildSampleProductWorkbook,
  extractRowsFromPdfPages,
  groupPdfTextItemsIntoRows,
  mapCustomerImportRows,
  mapProductImportRows,
  normalizeVietnamPhone,
  parsePdfTableRows,
  parseSpreadsheetRows,
  type PdfTextItemLike,
  type RawRow,
} from '../file-importer';

function buildXlsxBuffer(rows: unknown[][], sheetName = 'Sheet1'): ArrayBuffer {
  const worksheet = XLSX.utils.aoa_to_sheet(rows);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, sheetName);
  return XLSX.write(workbook, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
}

describe('parseSpreadsheetRows', () => {
  it('parses an in-memory xlsx product workbook with Vietnamese headers', async () => {
    const buffer = buildXlsxBuffer([
      [
        'Mã SKU',
        'Tên gạch',
        'Kích thước',
        'm2/thùng',
        'Viên/thùng',
        'Kg/thùng',
        'Giá lẻ',
        'Giá thợ',
        'Giá vốn',
        'Mã lô',
        'Số lượng',
      ],
      [
        'G3060-VM01',
        'Gạch Ốp Tường Vân Mây 30x60',
        '30x60',
        1.44,
        8,
        25,
        265000,
        240000,
        185000,
        'LOT-26A1',
        50,
      ],
      [
        'G6060-DA02',
        'Gạch Porcelain Vân Đá 60x60',
        '60x60',
        1.44,
        4,
        31.5,
        340000,
        310000,
        235000,
        'LOT-26C2',
        30,
      ],
    ]);

    const rows = await parseSpreadsheetRows(buffer);

    expect(rows).toHaveLength(2);
    expect(rows[0]['Mã SKU']).toBe('G3060-VM01');
    expect(rows[0]['Tên gạch']).toBe('Gạch Ốp Tường Vân Mây 30x60');
    expect(rows[0]['m2/thùng']).toBe(1.44);
    expect(rows[0]['Giá vốn']).toBe(185000);
    expect(rows[1]['Mã lô']).toBe('LOT-26C2');
    expect(rows[1]['Số lượng']).toBe(30);
  });

  it('parses an in-memory xlsx customer sheet and skips blank rows', async () => {
    const buffer = buildXlsxBuffer([
      ['BẢNG KHÁCH HÀNG KHO THỦ ĐỨC'],
      [],
      [' Tên khách hàng ', 'Số điện thoại', 'Địa chỉ', 'Loại khách'],
      ['Anh Minh', '+84 909 888 777', '88 Đường 12, Thủ Đức', 'Thầu xây dựng'],
      ['', '', '', ''],
      ['Chị Hương', '0918.222.333', '12 Đỗ Xuân Hợp', 'Chủ nhà'],
    ]);

    const rows = await parseSpreadsheetRows(buffer);

    expect(rows).toHaveLength(2);
    expect(rows[0]['Tên khách hàng']).toBe('Anh Minh');
    expect(rows[0]['Số điện thoại']).toBe('+84 909 888 777');
    expect(rows[1]['Loại khách']).toBe('Chủ nhà');
  });

  it('parses UTF-8 CSV buffers with Vietnamese characters cleanly', async () => {
    const csv = [
      'Tên khách hàng,Số điện thoại,Địa chỉ,Loại khách',
      'KTS Hoàng Tuấn,0938 555 666,"45 Thảo Điền, Thủ Đức",Thiết kế / KTS',
    ].join('\n');
    const encoded = new TextEncoder().encode(csv);
    const rows = await parseSpreadsheetRows(encoded.buffer);

    expect(rows).toHaveLength(1);
    expect(rows[0]['Tên khách hàng']).toBe('KTS Hoàng Tuấn');
    expect(rows[0]['Địa chỉ']).toBe('45 Thảo Điền, Thủ Đức');
  });

  it('preserves leading zeroes on landline and mobile phone numbers in CSV', async () => {
    const csv = [
      'Tên khách hàng,Số điện thoại,Địa chỉ,Loại khách',
      'Công ty An Phát,02838991234,210 Phạm Văn Đồng,Dự án',
      'Anh Minh,0909888777,88 Đường 12,Thầu',
    ].join('\n');
    const encoded = new TextEncoder().encode(csv);
    const rows = await parseSpreadsheetRows(encoded.buffer);

    expect(rows).toHaveLength(2);
    expect(rows[0]['Số điện thoại']).toBe('02838991234');
    expect(rows[1]['Số điện thoại']).toBe('0909888777');

    const preview = mapCustomerImportRows(rows, new Set());
    expect(preview.summary.errorCount).toBe(0);
    expect(preview.validRows[0].phone).toBe('02838991234');
    expect(preview.validRows[1].phone).toBe('0909888777');
    expect(normalizeVietnamPhone('2838991234')).toBe('02838991234');
  });
});

describe('mapProductImportRows', () => {
  it('auto-maps Vietnamese, unaccented, and English headers and classifies create vs update', () => {
    const rawRows: RawRow[] = [
      {
        'Mã SKU': 'g3060-vm01',
        'Tên gạch': 'Gạch Vân Mây 30x60',
        'Kích thước': '30x60',
        'm2/thùng': '1,44',
        'Viên/thùng': 8,
        'Kg/thùng': '25',
        'Giá lẻ': '265.000',
        'Giá thợ': '240,000',
        'Giá vốn': '185.000',
        'Mã lô': 'lot-26a1',
        'Tone màu': 'Tone S1',
        'Số lượng': 50,
      },
      {
        'Ma SKU': 'G6060-DA02',
        'Ten gach': 'Gach Van Da 60x60',
        'Kich thuoc': '60x60',
        'm2 thung': 1.44,
        'Vien thung': 4,
        'Kg thung': 31.5,
        'Gia le': 340000,
        'Gia tho': 310000,
        'Gia von': 235000,
      },
      {
        sku: 'G8080-CA04',
        name: 'Marble Kem 80x80',
        size_label: '80x80',
        sqm_per_box: 1.92,
        pieces_per_box: 3,
        weight_kg_per_box: 44,
        retail_price: 520000,
        contractor_price: 480000,
      },
    ];

    const existingSkus = new Set(['G3060-VM01']);
    const result = mapProductImportRows(rawRows, existingSkus, true);

    expect(result.summary).toEqual({
      total: 3,
      createCount: 2,
      updateCount: 1,
      errorCount: 0,
    });
    expect(result.rows[0].status).toBe('update');
    expect(result.rows[0].data.sku).toBe('G3060-VM01');
    expect(result.rows[0].data.sqm_per_box).toBe(1.44);
    expect(result.rows[0].data.retail_price).toBe(265000);
    expect(result.rows[0].data.contractor_price).toBe(240000);
    expect(result.rows[0].data.cost_price).toBe(185000);
    expect(result.rows[0].data.lot_code).toBe('LOT-26A1');
    expect(result.rows[0].data.shade_tone).toBe('Tone S1');
    expect(result.rows[0].data.qty).toBe(50);

    expect(result.rows[1].status).toBe('create');
    expect(result.rows[1].data.cost_price).toBe(235000);
    expect(result.rows[1].data.lot_code).toBeUndefined();

    expect(result.rows[2].status).toBe('create');
    expect(result.rows[2].data.cost_price).toBeUndefined();

    // Compatibility with BulkProductUpsertInput
    const bulkPayload: BulkProductUpsertInput[] = result.validRows;
    expect(bulkPayload).toHaveLength(3);
  });

  it('strips cost_price when allowCostPrice is false (warehouse imports)', () => {
    const rawRows: RawRow[] = [
      {
        'Mã SKU': 'G3060-VM01',
        'Tên gạch': 'Gạch Vân Mây 30x60',
        'Kích thước': '30x60',
        'Giá lẻ': 265000,
        'Giá thợ': 240000,
        'Giá vốn': 185000,
        'Mã lô': 'LOT-26A1',
        'Số lượng': 40,
      },
    ];

    const result = mapProductImportRows(rawRows, new Set(['G3060-VM01']), false);

    expect(result.summary.errorCount).toBe(0);
    expect(result.validRows[0].cost_price).toBeUndefined();
    expect('cost_price' in result.validRows[0]).toBe(false);
    expect(result.validRows[0].lot_code).toBe('LOT-26A1');
    expect(result.validRows[0].qty).toBe(40);
  });

  it('flags duplicate SKU in batch, missing required SKU/name, and negative numbers as error', () => {
    const rawRows: RawRow[] = [
      {
        'Mã SKU': 'G3060-VM01',
        'Tên gạch': 'Gạch Vân Mây',
        'Giá lẻ': 265000,
        'Giá thợ': 240000,
      },
      {
        'Mã SKU': 'g3060-vm01',
        'Tên gạch': 'Gạch Vân Mây (trùng dòng)',
        'Giá lẻ': 270000,
        'Giá thợ': 245000,
      },
      {
        'Mã SKU': '',
        'Tên gạch': 'Thiếu SKU',
        'Giá lẻ': 200000,
      },
      {
        'Mã SKU': 'G4080-GO03',
        'Tên gạch': '',
        'Giá lẻ': 385000,
      },
      {
        'Mã SKU': 'G8080-CA04',
        'Tên gạch': 'Marble Kem 80x80',
        'm2/thùng': -1.92,
        'Giá lẻ': -520000,
        'Số lượng': -5,
      },
    ];

    const result = mapProductImportRows(rawRows, new Set(), true);

    expect(result.summary).toEqual({
      total: 5,
      createCount: 1,
      updateCount: 0,
      errorCount: 4,
    });
    expect(result.rows[0].status).toBe('create');
    expect(result.rows[1].status).toBe('error');
    expect(result.rows[1].errors.join(' ')).toMatch(/trùng/i);
    expect(result.rows[2].status).toBe('error');
    expect(result.rows[3].status).toBe('error');
    expect(result.rows[4].status).toBe('error');
    expect(result.rows[4].errors.length).toBeGreaterThanOrEqual(3);
    expect(result.validRows).toHaveLength(1);
    expect(result.validRows[0].sku).toBe('G3060-VM01');
  });

  it('allows multiple distinct lots for the same SKU while rejecting duplicate (sku, lot_code) and partial lot rows', () => {
    const rawRows: RawRow[] = [
      {
        'Mã SKU': 'G3060-VM01',
        'Tên gạch': 'Gạch Vân Mây 30x60',
        'Giá lẻ': 265000,
        'Mã lô': 'LOT-26A1',
        'Số lượng': 50,
      },
      {
        'Mã SKU': 'G3060-VM01',
        'Tên gạch': 'Gạch Vân Mây 30x60',
        'Giá lẻ': 265000,
        'Mã lô': 'LOT-26B4',
        'Số lượng': 18,
      },
      {
        'Mã SKU': 'G3060-VM01',
        'Tên gạch': 'Gạch Vân Mây 30x60',
        'Giá lẻ': 265000,
        'Mã lô': 'lot-26a1',
        'Số lượng': 10,
      },
      {
        'Mã SKU': 'G6060-DA02',
        'Tên gạch': 'Gạch Vân Đá 60x60',
        'Giá lẻ': 340000,
        'Mã lô': 'LOT-26C2',
      },
      {
        'Mã SKU': 'G4080-GO03',
        'Tên gạch': 'Gạch Giả Gỗ 40x80',
        'Giá lẻ': 385000,
        'Số lượng': 25,
      },
    ];

    const result = mapProductImportRows(rawRows, new Set(['G3060-VM01']), false);

    expect(result.summary).toEqual({
      total: 5,
      createCount: 0,
      updateCount: 2,
      errorCount: 3,
    });
    expect(result.rows[0].status).toBe('update');
    expect(result.rows[0].data.lot_code).toBe('LOT-26A1');
    expect(result.rows[0].data.qty).toBe(50);

    expect(result.rows[1].status).toBe('update');
    expect(result.rows[1].data.lot_code).toBe('LOT-26B4');
    expect(result.rows[1].data.qty).toBe(18);

    expect(result.rows[2].status).toBe('error');
    expect(result.rows[2].errors.join(' ')).toMatch(/trùng/i);

    expect(result.rows[3].status).toBe('error');
    expect(result.rows[3].errors.join(' ')).toMatch(/số lượng/i);

    expect(result.rows[4].status).toBe('error');
    expect(result.rows[4].errors.join(' ')).toMatch(/mã lô/i);
  });

  it('keeps omitted price, spec, and URL fields undefined on partial updates for existing SKUs while applying defaults only to new SKUs', () => {
    const rawRows: RawRow[] = [
      {
        'Mã SKU': 'G3060-VM01',
        'Mã lô': 'LOT-26A1',
        'Tone màu': 'Tone S2',
        'Số lượng': 35,
      },
      {
        'Mã SKU': 'G6060-DA02',
        'Tên gạch': 'Gạch Đá Xám 60x60 (Đổi giá)',
        'Giá lẻ': '360.000',
      },
      {
        'Mã SKU': 'G9090-NEW',
        'Tên gạch': 'Gạch Mới 90x90',
        'Giá lẻ': '550.000',
      },
    ];

    const result = mapProductImportRows(rawRows, new Set(['G3060-VM01', 'G6060-DA02']), true);

    expect(result.summary).toEqual({
      total: 3,
      createCount: 1,
      updateCount: 2,
      errorCount: 0,
    });

    const lotOnlyUpdate = result.rows[0];
    expect(lotOnlyUpdate.status).toBe('update');
    expect(lotOnlyUpdate.data.sku).toBe('G3060-VM01');
    expect(lotOnlyUpdate.data.lot_code).toBe('LOT-26A1');
    expect(lotOnlyUpdate.data.shade_tone).toBe('Tone S2');
    expect(lotOnlyUpdate.data.qty).toBe(35);
    expect(lotOnlyUpdate.data.name).toBeUndefined();
    expect(lotOnlyUpdate.data.size_label).toBeUndefined();
    expect(lotOnlyUpdate.data.material).toBeUndefined();
    expect(lotOnlyUpdate.data.surface).toBeUndefined();
    expect(lotOnlyUpdate.data.sqm_per_box).toBeUndefined();
    expect(lotOnlyUpdate.data.pieces_per_box).toBeUndefined();
    expect(lotOnlyUpdate.data.weight_kg_per_box).toBeUndefined();
    expect(lotOnlyUpdate.data.retail_price).toBeUndefined();
    expect(lotOnlyUpdate.data.contractor_price).toBeUndefined();
    expect(lotOnlyUpdate.data.cost_price).toBeUndefined();
    expect(lotOnlyUpdate.data.image_url).toBeUndefined();
    expect(lotOnlyUpdate.data.external_ref_id).toBeUndefined();

    const priceOnlyUpdate = result.rows[1];
    expect(priceOnlyUpdate.status).toBe('update');
    expect(priceOnlyUpdate.data.name).toBe('Gạch Đá Xám 60x60 (Đổi giá)');
    expect(priceOnlyUpdate.data.retail_price).toBe(360000);
    expect(priceOnlyUpdate.data.contractor_price).toBeUndefined();
    expect(priceOnlyUpdate.data.size_label).toBeUndefined();
    expect(priceOnlyUpdate.data.weight_kg_per_box).toBeUndefined();
    expect(priceOnlyUpdate.data.sqm_per_box).toBeUndefined();
    expect(priceOnlyUpdate.data.pieces_per_box).toBeUndefined();
    expect(priceOnlyUpdate.data.material).toBeUndefined();
    expect(priceOnlyUpdate.data.surface).toBeUndefined();

    const newCreate = result.rows[2];
    expect(newCreate.status).toBe('create');
    expect(newCreate.data.size_label).toBe('90x90');
    expect(newCreate.data.material).toBe('Porcelain');
    expect(newCreate.data.surface).toBe('Bóng kiếng');
    expect(newCreate.data.sqm_per_box).toBe(1.44);
    expect(newCreate.data.pieces_per_box).toBe(4);
    expect(newCreate.data.weight_kg_per_box).toBe(28.5);
    expect(newCreate.data.retail_price).toBe(550000);
    expect(newCreate.data.contractor_price).toBe(550000);
  });
});

describe('mapCustomerImportRows', () => {
  it('normalizes Vietnamese phone numbers and maps customer types cleanly', () => {
    const rawRows: RawRow[] = [
      {
        'Tên khách hàng': 'Anh Minh',
        'Số điện thoại': '+84 909 888 777',
        'Địa chỉ': '88 Đường 12, Thủ Đức',
        'Loại khách': 'Thầu xây dựng',
      },
      {
        'Tên khách hàng': 'KTS Hoàng Tuấn',
        'Số điện thoại': '84.938.555.666',
        'Địa chỉ': '45 Thảo Điền',
        'Loại khách': 'KTS / Thiết kế',
      },
      {
        'Tên khách hàng': 'Công ty An Phát',
        'Số điện thoại': '028-3899-1234',
        'Địa chỉ': '210 Phạm Văn Đồng',
        'Loại khách': 'Dự án / Công ty',
      },
      {
        'Tên khách hàng': 'Chị Hương',
        'Số điện thoại': '0918 222 333',
        'Địa chỉ': '12 Đỗ Xuân Hợp',
        'Loại khách': '',
      },
    ];

    const existingPhones = new Set(['+84 909 888 777']);
    const result = mapCustomerImportRows(rawRows, existingPhones);

    expect(result.summary).toEqual({
      total: 4,
      createCount: 3,
      updateCount: 1,
      errorCount: 0,
    });
    expect(result.rows[0].status).toBe('update');
    expect(result.rows[0].data.phone).toBe('0909888777');
    expect(result.rows[0].data.customer_type).toBe('contractor');

    expect(result.rows[1].data.phone).toBe('0938555666');
    expect(result.rows[1].data.customer_type).toBe('designer');

    expect(result.rows[2].data.phone).toBe('02838991234');
    expect(result.rows[2].data.customer_type).toBe('project');

    expect(result.rows[3].data.phone).toBe('0918222333');
    expect(result.rows[3].data.customer_type).toBe('homeowner');

    const bulkPayload: BulkCustomerUpsertInput[] = result.validRows;
    expect(bulkPayload).toHaveLength(4);
  });

  it('flags duplicate phones in batch, empty phones, invalid phones, and missing names as error', () => {
    const rawRows: RawRow[] = [
      {
        'Tên khách hàng': 'Anh Minh',
        'Số điện thoại': '0909888777',
        'Loại khách': 'Thầu',
      },
      {
        'Tên khách hàng': 'Anh Minh Bản Sao',
        'Số điện thoại': '+84 909 888 777',
        'Loại khách': 'Thầu',
      },
      {
        'Tên khách hàng': 'Khách Thiếu SĐT',
        'Số điện thoại': '',
      },
      {
        'Tên khách hàng': 'Khách SĐT Sai',
        'Số điện thoại': '12345',
      },
      {
        'Tên khách hàng': '',
        'Số điện thoại': '0912345678',
      },
    ];

    const result = mapCustomerImportRows(rawRows, new Set());

    expect(result.summary).toEqual({
      total: 5,
      createCount: 1,
      updateCount: 0,
      errorCount: 4,
    });
    expect(result.rows[0].status).toBe('create');
    expect(result.rows[1].status).toBe('error');
    expect(result.rows[1].errors.join(' ')).toMatch(/trùng/i);
    expect(result.rows[2].status).toBe('error');
    expect(result.rows[3].status).toBe('error');
    expect(result.rows[4].status).toBe('error');
    expect(result.validRows).toHaveLength(1);
  });

  it('keeps omitted address, external_ref_id, and blank customer_type undefined on existing customer updates', () => {
    const rawRows: RawRow[] = [
      {
        'Tên khách hàng': 'Anh Minh (Sửa tên)',
        'Số điện thoại': '0909 888 777',
      },
      {
        'Tên khách hàng': 'Khách Mới',
        'Số điện thoại': '0987654321',
      },
    ];

    const result = mapCustomerImportRows(rawRows, new Set(['0909888777']));

    expect(result.summary).toEqual({
      total: 2,
      createCount: 1,
      updateCount: 1,
      errorCount: 0,
    });
    expect(result.rows[0].status).toBe('update');
    expect(result.rows[0].data.address).toBeUndefined();
    expect(result.rows[0].data.external_ref_id).toBeUndefined();
    expect(result.rows[0].data.customer_type).toBeUndefined();

    expect(result.rows[1].status).toBe('create');
    expect(result.rows[1].data.address).toBeUndefined();
    expect(result.rows[1].data.customer_type).toBe('homeowner');
  });
});

describe('PDF table reconstruction and empty/scanned PDF handling', () => {
  it('groups unordered PDF text items into rows sorted top-to-bottom and left-to-right', () => {
    const items: PdfTextItemLike[] = [
      // Row 2 (y ~ 680) added out of order
      { str: '265000', transform: [1, 0, 0, 1, 400, 680], width: 45 },
      { str: 'G3060-VM01', transform: [1, 0, 0, 1, 40, 681.5], width: 70 },
      { str: 'Gạch', transform: [1, 0, 0, 1, 140, 680], width: 28 },
      { str: 'Vân Mây', transform: [1, 0, 0, 1, 171, 680], width: 52 },
      { str: '30x60', transform: [1, 0, 0, 1, 310, 679.5], width: 35 },
      // Row 1 Header (y ~ 720)
      { str: 'Mã SKU', transform: [1, 0, 0, 1, 40, 720], width: 50 },
      { str: 'Tên gạch', transform: [1, 0, 0, 1, 140, 720], width: 60 },
      { str: 'Kích thước', transform: [1, 0, 0, 1, 310, 720], width: 65 },
      { str: 'Giá lẻ', transform: [1, 0, 0, 1, 400, 720], width: 40 },
    ];

    const grouped = groupPdfTextItemsIntoRows(items);

    expect(grouped).toEqual([
      ['Mã SKU', 'Tên gạch', 'Kích thước', 'Giá lẻ'],
      ['G3060-VM01', 'Gạch Vân Mây', '30x60', '265000'],
    ]);
  });

  it('joins tightly kerned PDF tokens (gap <= 1) without injecting spaces while preserving boundary spaces', () => {
    const items: PdfTextItemLike[] = [
      // Tightly kerned SKU: 'G3060' (40..75) + '-VM01' (75.4..105) -> gap = 0.4 <= 1
      { str: 'G3060', transform: [1, 0, 0, 1, 40, 700], width: 35 },
      { str: '-VM01', transform: [1, 0, 0, 1, 75.4, 700], width: 30 },
      // Boundary trailing whitespace at zero gap: 'Gạch ' (140..170) + 'Vân Mây' (170..220) -> gap = 0, keeps single space
      { str: 'Gạch ', transform: [1, 0, 0, 1, 140, 700], width: 30 },
      { str: 'Vân Mây', transform: [1, 0, 0, 1, 170, 700], width: 50 },
      // Tightly kerned price: '265' (400..420) + '.000' (420..442) -> gap = 0 <= 1
      { str: '265', transform: [1, 0, 0, 1, 400, 700], width: 20 },
      { str: '.000', transform: [1, 0, 0, 1, 420, 700], width: 22 },
    ];

    const grouped = groupPdfTextItemsIntoRows(items);

    expect(grouped).toEqual([['G3060-VM01', 'Gạch Vân Mây', '265.000']]);
  });

  it('extracts RawRow[] from multi-page PDF items and aligns missing middle cells by X position', () => {
    const page1: PdfTextItemLike[] = [
      { str: 'BẢNG BÁO GIÁ KHO THỦ ĐỨC', transform: [1, 0, 0, 1, 180, 760], width: 200 },
      { str: 'Mã SKU', transform: [1, 0, 0, 1, 40, 720], width: 50 },
      { str: 'Tên gạch', transform: [1, 0, 0, 1, 140, 720], width: 60 },
      { str: 'Kích thước', transform: [1, 0, 0, 1, 310, 720], width: 65 },
      { str: 'Giá lẻ', transform: [1, 0, 0, 1, 420, 720], width: 40 },
      // Data row missing Kích thước cell at x=310
      { str: 'G3060-VM01', transform: [1, 0, 0, 1, 40, 690], width: 70 },
      { str: 'Gạch Vân Mây 30x60', transform: [1, 0, 0, 1, 140, 690], width: 120 },
      { str: '265000', transform: [1, 0, 0, 1, 420, 690], width: 45 },
    ];

    const rows = extractRowsFromPdfPages([page1]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toEqual({
      'Mã SKU': 'G3060-VM01',
      'Tên gạch': 'Gạch Vân Mây 30x60',
      'Kích thước': '',
      'Giá lẻ': '265000',
    });
  });

  it('throws clear Vietnamese error when PDF has 0 text items (scanned/image PDF)', async () => {
    const emptyTextPdf = [
      '%PDF-1.4',
      '1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj',
      '2 0 obj<</Type/Pages/Count 1/Kids[3 0 R]>>endobj',
      '3 0 obj<</Type/Page/MediaBox[0 0 612 792]/Parent 2 0 R>>endobj',
      'xref',
      '0 4',
      '0000000000 65535 f ',
      '0000000009 00000 n ',
      '0000000056 00000 n ',
      '0000000112 00000 n ',
      'trailer<</Size 4/Root 1 0 R>>',
      'startxref',
      '182',
      '%%EOF',
    ].join('\n');
    const bytes = new TextEncoder().encode(emptyTextPdf);

    await expect(parsePdfTableRows(bytes.buffer)).rejects.toThrow(
      'File PDF không có lớp văn bản (có thể là bản scan ảnh). Vui lòng dùng file Excel hoặc PDF xuất từ phần mềm.'
    );
    expect(() => extractRowsFromPdfPages([[]])).toThrow(
      'File PDF không có lớp văn bản (có thể là bản scan ảnh). Vui lòng dùng file Excel hoặc PDF xuất từ phần mềm.'
    );
  });
});

describe('sample workbook builders', () => {
  it('builds a sample product workbook that round-trips cleanly with zero errors', async () => {
    const buffer = buildSampleProductWorkbook();
    const rawRows = await parseSpreadsheetRows(buffer);
    const preview = mapProductImportRows(rawRows, new Set(), true);

    expect(rawRows.length).toBeGreaterThanOrEqual(2);
    expect(preview.summary.errorCount).toBe(0);
    expect(preview.validRows.length).toBe(rawRows.length);
  });

  it('builds a sample customer workbook that round-trips cleanly with zero errors', async () => {
    const buffer = buildSampleCustomerWorkbook();
    const rawRows = await parseSpreadsheetRows(buffer);
    const preview = mapCustomerImportRows(rawRows, new Set());

    expect(rawRows.length).toBeGreaterThanOrEqual(2);
    expect(preview.summary.errorCount).toBe(0);
    expect(preview.validRows.length).toBe(rawRows.length);
  });
});
