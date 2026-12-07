import * as XLSX from 'xlsx';
import type { CustomerType, ProductCategory, ProductGroupCode } from '@/types/domain';
import type {
  BulkCustomerUpsertInput,
  BulkProductUpsertInput,
} from '@/lib/supabase/data-service';

export type RawCellValue = string | number | boolean | null | undefined;
export type RawRow = Record<string, RawCellValue>;

export type ImportRowStatus = 'create' | 'update' | 'error';

export interface ProductImportRow extends BulkProductUpsertInput {
  lot_code?: string;
  shade_tone?: string;
  qty?: number;
}

export interface CustomerImportRow extends BulkCustomerUpsertInput {
  customer_type?: CustomerType;
}

export interface ImportPreviewRow<T> {
  rowIndex: number;
  status: ImportRowStatus;
  errors: string[];
  data: T;
  raw: RawRow;
}

export interface ImportPreviewResult<T> {
  rows: ImportPreviewRow<T>[];
  validRows: T[];
  errorRows: ImportPreviewRow<T>[];
  summary: {
    total: number;
    createCount: number;
    updateCount: number;
    errorCount: number;
  };
}

export interface PdfTextItemLike {
  str: string;
  transform: number[];
  width?: number;
  height?: number;
  hasEOL?: boolean;
}

interface PdfGroupedCell {
  x: number;
  text: string;
}

interface PdfGroupedRow {
  y: number;
  cells: PdfGroupedCell[];
}

export const PDF_NO_TEXT_ERROR =
  'File PDF không có lớp văn bản (có thể là bản scan ảnh). Vui lòng dùng file Excel hoặc PDF xuất từ phần mềm.';

const PRODUCT_FIELD_ALIASES = {
  sku: ['ma sku', 'sku', 'ma sp', 'ma san pham', 'ma gach', 'ma hang', 'product code', 'code'],
  name: ['ten gach', 'ten san pham', 'ten sp', 'ten hang', 'ten', 'san pham', 'product name', 'name'],
  product_category: ['dang hang', 'dang san pham', 'loai hang', 'loai hang hoa', 'nganh hang', 'category'],
  product_group: ['nhom hang', 'nhom gach', 'nhom', 'group'],
  unit_label: ['don vi tinh', 'don vi', 'dvt', 'unit'],
  size_label: ['kich thuoc', 'quy cach', 'kho gach', 'size', 'size label', 'dimension'],
  material: ['chat lieu', 'vat lieu', 'xuong gach', 'loai xuong', 'material'],
  surface: ['be mat', 'men', 'loai men', 'surface', 'finish'],
  sqm_per_box: ['m2 thung', 'm2 hop', 'dien tich thung', 'sqm per box', 'sqm', 'm2'],
  pieces_per_box: ['vien thung', 'vien hop', 'so vien', 'pieces per box', 'pieces', 'pcs'],
  weight_kg_per_box: ['kg thung', 'trong luong', 'can nang', 'khoi luong', 'weight kg per box', 'weight', 'kg'],
  retail_price: ['gia le', 'gia ban le', 'gia niem yet', 'don gia', 'retail price', 'retail'],
  contractor_price: ['gia tho', 'gia cua hang', 'gia si', 'gia thau', 'gia dai ly', 'contractor price', 'contractor'],
  cost_price: ['gia von', 'gia nhap', 'gia goc', 'cost price', 'cost'],
  lot_code: ['ma lo', 'so lo', 'lo', 'lot code', 'lot'],
  shade_tone: ['tone mau', 'ma mau', 'sac do', 'cal', 'shade tone', 'shade', 'tone'],
  qty: ['so luong', 'ton kho', 'sl', 'so thung', 'qty', 'qty on hand', 'quantity'],
  image_url: ['hinh anh', 'link anh', 'anh', 'image url', 'image'],
  external_ref_id: ['ma he thong', 'ma ngoai', 'external ref id', 'external id'],
} as const;

const CUSTOMER_FIELD_ALIASES = {
  name: ['ten cua hang', 'cua hang', 'ten khach hang', 'ten kh', 'khach hang', 'ho ten', 'ho va ten', 'ten', 'customer name', 'name'],
  phone: ['so dien thoai', 'dien thoai', 'sdt', 'dt', 'phone', 'mobile', 'tel'],
  address: ['dia chi', 'noi giao', 'cong trinh', 'address'],
  tax_code: ['ma so thue', 'mst', 'tax code'],
  contact_name: ['nguoi lien he', 'lien he', 'chu cua hang', 'contact name'],
  customer_type: ['loai khach', 'loai khach hang', 'nhom khach', 'nhom kh', 'phan loai', 'customer type', 'type'],
  external_ref_id: ['ma kh', 'ma khach hang', 'ma he thong', 'external ref id', 'external id'],
} as const;

const ALL_KNOWN_HEADERS = new Set<string>([
  ...Object.values(PRODUCT_FIELD_ALIASES).flat(),
  ...Object.values(CUSTOMER_FIELD_ALIASES).flat(),
]);

/**
 * Chuẩn hóa tên cột về chữ thường không dấu, giữ nguyên ký tự m2.
 */
export function normalizeHeaderKey(header: string): string {
  return header
    .replace(/²/g, '2')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function isBlankValue(value: RawCellValue): boolean {
  if (value === null || value === undefined) return true;
  return String(value).trim() === '';
}

function stringifyValue(value: RawCellValue): string {
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

function buildNormalizedRowLookup(row: RawRow): Map<string, RawCellValue> {
  const lookup = new Map<string, RawCellValue>();
  for (const [key, value] of Object.entries(row)) {
    const normalized = normalizeHeaderKey(key);
    if (!normalized) continue;
    if (!lookup.has(normalized) || isBlankValue(lookup.get(normalized))) {
      lookup.set(normalized, value);
    }
  }
  return lookup;
}

function pickField(lookup: Map<string, RawCellValue>, aliases: readonly string[]): RawCellValue {
  for (const alias of aliases) {
    if (lookup.has(alias)) {
      const value = lookup.get(alias);
      if (!isBlankValue(value)) {
        return value;
      }
    }
  }
  for (const alias of aliases) {
    if (lookup.has(alias)) {
      return lookup.get(alias);
    }
  }
  return undefined;
}

/**
 * Chuyển đổi giá trị số linh hoạt theo định dạng Việt Nam (265.000 / 1,44) và quốc tế (265,000 / 1.44).
 */
function parseFlexibleNumber(value: RawCellValue): number | undefined {
  if (value === null || value === undefined) return undefined;
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : Number.NaN;
  }
  const raw = String(value)
    .trim()
    .replace(/(?:vnđ|vnd|đ|m2|m²|kg|thùng|thung|viên|vien)$/gi, '')
    .replace(/\s+/g, '');

  if (raw === '') return undefined;

  let normalized = raw;
  const hasComma = normalized.includes(',');
  const hasDot = normalized.includes('.');

  if (hasComma && hasDot) {
    const lastComma = normalized.lastIndexOf(',');
    const lastDot = normalized.lastIndexOf('.');
    if (lastComma > lastDot) {
      normalized = normalized.replace(/\./g, '').replace(',', '.');
    } else {
      normalized = normalized.replace(/,/g, '');
    }
  } else if (hasComma) {
    if (/^-?\d{1,3}(,\d{3})+$/.test(normalized)) {
      normalized = normalized.replace(/,/g, '');
    } else {
      normalized = normalized.replace(',', '.');
    }
  } else if (hasDot) {
    if (/^-?\d{1,3}(\.\d{3})+$/.test(normalized)) {
      normalized = normalized.replace(/\./g, '');
    }
  }

  if (!/^-?\d+(?:\.\d+)?$/.test(normalized)) {
    return Number.NaN;
  }

  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : Number.NaN;
}

function findHeaderRowIndex(rows: string[][]): number {
  let bestIdx = -1;
  let bestScore = 0;
  const scanLimit = Math.min(rows.length, 10);

  for (let i = 0; i < scanLimit; i++) {
    const cells = rows[i].map((c) => c.trim()).filter(Boolean);
    if (cells.length === 0) continue;

    let score = 0;
    for (const cell of cells) {
      if (ALL_KNOWN_HEADERS.has(normalizeHeaderKey(cell))) {
        score += 1;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }

  if (bestIdx !== -1 && bestScore > 0) {
    return bestIdx;
  }

  const multiCellIdx = rows.findIndex((row) => row.filter((c) => c.trim() !== '').length >= 2);
  if (multiCellIdx !== -1) {
    return multiCellIdx;
  }

  return rows.findIndex((row) => row.some((c) => c.trim() !== ''));
}

function isZipOrOleSpreadsheet(bytes: Uint8Array): boolean {
  const isZip = bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b;
  const isOle = bytes.length >= 4 && bytes[0] === 0xd0 && bytes[1] === 0xcf;
  return isZip || isOle;
}

/**
 * Đọc file Excel (.xlsx/.xls) hoặc CSV UTF-8 từ ArrayBuffer thành danh sách dòng thô.
 */
export async function parseSpreadsheetRows(buffer: ArrayBuffer): Promise<RawRow[]> {
  if (!buffer || buffer.byteLength === 0) {
    throw new Error('File bảng tính đang trống hoặc không hợp lệ.');
  }

  const bytes = new Uint8Array(buffer);
  const workbook = isZipOrOleSpreadsheet(bytes)
    ? XLSX.read(bytes, { type: 'array' })
    : XLSX.read(new TextDecoder('utf-8').decode(bytes).replace(/^\uFEFF/, ''), {
        type: 'string',
        raw: true,
      });

  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) {
    throw new Error('File bảng tính không có trang dữ liệu nào.');
  }

  const worksheet = workbook.Sheets[firstSheetName];
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(worksheet, { header: 1, defval: '' });
  const textMatrix = matrix.map((row) =>
    row.map((cell) => (cell === null || cell === undefined ? '' : String(cell).trim()))
  );

  const headerIdx = findHeaderRowIndex(textMatrix);
  if (headerIdx === -1) {
    return [];
  }

  const headers = matrix[headerIdx].map((cell) =>
    cell === null || cell === undefined ? '' : String(cell).trim()
  );

  const result: RawRow[] = [];
  for (let r = headerIdx + 1; r < matrix.length; r++) {
    const rawCells = matrix[r];
    const hasContent = rawCells.some((cell) => cell !== null && cell !== undefined && String(cell).trim() !== '');
    if (!hasContent) continue;

    const record: RawRow = {};
    for (let c = 0; c < headers.length; c++) {
      const header = headers[c];
      if (!header) continue;
      const cellValue = rawCells[c];
      record[header] =
        typeof cellValue === 'string'
          ? cellValue.trim()
          : (cellValue as RawCellValue);
    }
    result.push(record);
  }

  return result;
}

function clusterPdfTextItemsIntoRows(items: PdfTextItemLike[], yTolerance = 4): PdfGroupedRow[] {
  const validItems = items
    .filter((item) => item && typeof item.str === 'string' && item.str.trim() !== '')
    .map((item) => ({
      str: item.str,
      x: Number(item.transform?.[4] ?? 0),
      y: Number(item.transform?.[5] ?? 0),
      width: Number(item.width ?? 0),
    }))
    .sort((a, b) => (b.y !== a.y ? b.y - a.y : a.x - b.x));

  const rowClusters: Array<{ y: number; items: typeof validItems }> = [];
  for (const item of validItems) {
    const targetCluster = rowClusters.find((cluster) => Math.abs(cluster.y - item.y) <= yTolerance);
    if (targetCluster) {
      targetCluster.items.push(item);
    } else {
      rowClusters.push({ y: item.y, items: [item] });
    }
  }

  return rowClusters
    .sort((a, b) => b.y - a.y)
    .map((cluster) => {
      const sorted = [...cluster.items].sort((a, b) => a.x - b.x);
      const cells: Array<{ x: number; endX: number; text: string; hasTrailingSpace: boolean }> = [];

      for (const item of sorted) {
        const prev = cells[cells.length - 1];
        const gap = prev
          ? prev.endX > prev.x
            ? item.x - prev.endX
            : item.x - prev.x
          : Number.POSITIVE_INFINITY;
        const mergeThreshold = prev && prev.endX > prev.x ? 6 : 4;

        if (prev && gap <= mergeThreshold) {
          const hasBoundarySpace = prev.hasTrailingSpace || /^\s/.test(item.str);
          const joiner = hasBoundarySpace || gap > 1 ? ' ' : '';
          const nextChunk = item.str.trim();
          if (nextChunk) {
            prev.text = prev.text
              ? `${prev.text}${joiner}${nextChunk}`.replace(/\s+/g, ' ').trim()
              : nextChunk;
          }
          prev.hasTrailingSpace = /\s$/.test(item.str);
          prev.endX = item.width > 0 ? Math.max(prev.endX, item.x + item.width) : prev.endX;
        } else {
          cells.push({
            x: item.x,
            endX: item.width > 0 ? item.x + item.width : item.x,
            text: item.str.trim(),
            hasTrailingSpace: /\s$/.test(item.str),
          });
        }
      }

      return {
        y: cluster.y,
        cells: cells.map((c) => ({ x: c.x, text: c.text })),
      };
    });
}

/**
 * Gom nhóm các mảnh text PDF thành từng dòng bảng theo tọa độ Y và thứ tự trái-phải X.
 */
export function groupPdfTextItemsIntoRows(items: PdfTextItemLike[], yTolerance = 4): string[][] {
  return clusterPdfTextItemsIntoRows(items, yTolerance).map((row) =>
    row.cells.map((cell) => cell.text)
  );
}

function assignCellsToHeaders(cells: PdfGroupedCell[], headers: string[], headerAnchors: number[]): RawRow {
  const row: RawRow = {};
  for (const header of headers) {
    row[header] = '';
  }

  if (cells.length === headers.length) {
    headers.forEach((header, idx) => {
      row[header] = cells[idx].text;
    });
    return row;
  }

  const usedIndices = new Set<number>();
  for (const cell of cells) {
    let bestIdx = 0;
    let bestDist = Number.POSITIVE_INFINITY;

    for (let i = 0; i < headerAnchors.length; i++) {
      if (cells.length < headers.length && usedIndices.has(i)) continue;
      const dist = Math.abs(cell.x - headerAnchors[i]);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = i;
      }
    }

    usedIndices.add(bestIdx);
    const header = headers[bestIdx];
    const existing = stringifyValue(row[header]);
    row[header] = existing ? `${existing} ${cell.text}` : cell.text;
  }

  return row;
}

/**
 * Tái cấu trúc bảng dữ liệu từ danh sách TextItem của các trang PDF.
 */
export function extractRowsFromPdfPages(pagesTextItems: PdfTextItemLike[][]): RawRow[] {
  const groupedPages = pagesTextItems.map((pageItems) => clusterPdfTextItemsIntoRows(pageItems));
  const allRows = groupedPages.flat();

  if (allRows.length === 0) {
    throw new Error(PDF_NO_TEXT_ERROR);
  }

  const stringMatrix = allRows.map((row) => row.cells.map((cell) => cell.text));
  const headerIdx = findHeaderRowIndex(stringMatrix);
  if (headerIdx === -1) {
    return [];
  }

  const headerRow = allRows[headerIdx];
  const headers = headerRow.cells.map((c) => c.text.trim()).filter(Boolean);
  if (headers.length === 0) {
    return [];
  }

  const headerAnchors = headerRow.cells
    .filter((c) => c.text.trim() !== '')
    .map((c) => c.x);
  const normalizedHeaderSignature = headers.map((h) => normalizeHeaderKey(h)).join('|');

  const records: RawRow[] = [];
  for (let i = headerIdx + 1; i < allRows.length; i++) {
    const candidate = allRows[i];
    if (candidate.cells.length === 0) continue;

    const candidateSignature = candidate.cells
      .map((c) => normalizeHeaderKey(c.text))
      .filter(Boolean)
      .join('|');
    if (candidateSignature === normalizedHeaderSignature) {
      continue;
    }

    records.push(assignCellsToHeaders(candidate.cells, headers, headerAnchors));
  }

  return records;
}

/**
 * Đọc bảng văn bản từ file PDF bằng pdfjs-dist hoàn toàn trên trình duyệt.
 */
export async function parsePdfTableRows(buffer: ArrayBuffer): Promise<RawRow[]> {
  if (!buffer || buffer.byteLength === 0) {
    throw new Error(PDF_NO_TEXT_ERROR);
  }

  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  if (typeof window !== 'undefined' && pdfjs.GlobalWorkerOptions) {
    const basePath = process.env.NEXT_PUBLIC_BASE_PATH || '';
    pdfjs.GlobalWorkerOptions.workerSrc = `${basePath}/pdf.worker.min.mjs`;
  }

  const loadingTask = pdfjs.getDocument({ data: new Uint8Array(buffer) });
  let doc: Awaited<typeof loadingTask.promise> | null = null;

  try {
    doc = await loadingTask.promise;
    const pages: PdfTextItemLike[][] = [];

    for (let pageNo = 1; pageNo <= doc.numPages; pageNo++) {
      const page = await doc.getPage(pageNo);
      const textContent = await page.getTextContent();
      const textItems: PdfTextItemLike[] = [];

      for (const item of textContent.items) {
        if ('str' in item && 'transform' in item && Array.isArray(item.transform)) {
          textItems.push({
            str: item.str,
            transform: item.transform as number[],
            width: item.width,
            height: item.height,
            hasEOL: item.hasEOL,
          });
        }
      }
      pages.push(textItems);
    }

    return extractRowsFromPdfPages(pages);
  } finally {
    if (doc) {
      try {
        await doc.cleanup();
      } catch {
        // Ignore cleanup errors so parse errors remain visible
      }
    }
    try {
      await loadingTask.destroy();
    } catch {
      // Ignore destroy errors
    }
  }
}

/**
 * Chuẩn hóa số điện thoại Việt Nam (+84 / 84 / dấu chấm / khoảng trắng -> 0...).
 */
export function normalizeVietnamPhone(rawPhone: RawCellValue): string {
  const cleaned = stringifyValue(rawPhone).replace(/[\s.\-()/]/g, '');
  if (!cleaned) return '';

  if (cleaned.startsWith('+84')) {
    return `0${cleaned.slice(3)}`;
  }
  if (cleaned.startsWith('0084')) {
    return `0${cleaned.slice(4)}`;
  }
  if (cleaned.startsWith('84') && (cleaned.length === 11 || cleaned.length === 12)) {
    return `0${cleaned.slice(2)}`;
  }
  if (/^(?:2\d{9}|[35789]\d{8})$/.test(cleaned)) {
    return `0${cleaned}`;
  }

  return cleaned;
}

function isValidVietnamPhone(normalizedPhone: string): boolean {
  return /^0(?:2\d{9}|[35789]\d{8})$/.test(normalizedPhone);
}

/**
 * Ánh xạ nhãn nhóm khách hàng tiếng Việt/Anh sang CustomerType chuẩn.
 */
export function mapCustomerType(rawType: RawCellValue): CustomerType {
  const normalized = normalizeHeaderKey(stringifyValue(rawType));
  if (!normalized) return 'homeowner';

  if (/\b(?:thau|tho|contractor|builder)\b/.test(normalized)) {
    return 'contractor';
  }
  if (/\b(?:thiet ke|kts|kien truc|designer|architect|noi that)\b/.test(normalized)) {
    return 'designer';
  }
  if (/\b(?:du an|cong ty|cty|doanh nghiep|chu dau tu|project|company|enterprise)\b/.test(normalized)) {
    return 'project';
  }

  return 'homeowner';
}

function extractSizeLabelFromName(name: string): string {
  const match = name.match(/\b(\d{2,3})\s*[xX×*]\s*(\d{2,3})\b/);
  return match ? `${match[1]}x${match[2]}` : 'Chưa rõ';
}

function buildPreviewResult<T>(previewRows: ImportPreviewRow<T>[]): ImportPreviewResult<T> {
  const validRows: T[] = [];
  const errorRows: ImportPreviewRow<T>[] = [];
  let createCount = 0;
  let updateCount = 0;

  for (const row of previewRows) {
    if (row.status === 'error') {
      errorRows.push(row);
    } else {
      validRows.push(row.data);
      if (row.status === 'update') {
        updateCount += 1;
      } else {
        createCount += 1;
      }
    }
  }

  return {
    rows: previewRows,
    validRows,
    errorRows,
    summary: {
      total: previewRows.length,
      createCount,
      updateCount,
      errorCount: errorRows.length,
    },
  };
}

interface NumericRule {
  errorMessage: string;
  positiveOnly?: boolean;
  integer?: boolean;
}

function readOptionalValidatedNumber(
  lookup: Map<string, RawCellValue>,
  aliases: readonly string[],
  rule: NumericRule,
  errors: string[]
): number | undefined {
  const parsed = parseFlexibleNumber(pickField(lookup, aliases));
  if (parsed === undefined) {
    return undefined;
  }

  const invalid = Number.isNaN(parsed) || (rule.positiveOnly ? parsed <= 0 : parsed < 0);
  if (invalid) {
    errors.push(rule.errorMessage);
    return undefined;
  }

  return rule.integer ? Math.trunc(parsed) : parsed;
}

function parseProductCategoryAndGroup(
  rawCat: string,
  rawGroup: string
): { category?: ProductCategory; group?: ProductGroupCode } {
  const normCat = normalizeHeaderKey(rawCat);
  const normGrp = normalizeHeaderKey(rawGroup).toUpperCase().replace(/^NHOM\s+/, '').trim();

  let category: ProductCategory | undefined;
  if (normCat.includes('ve sinh') || normCat.includes('tbvs') || normCat.includes('sanitary')) {
    category = 'sanitary_ware';
  } else if (normCat.includes('gach') || normCat.includes('tile')) {
    category = 'architectural_tile';
  }

  let group: ProductGroupCode | undefined;
  if (normGrp === 'TBVS' || normGrp.includes('VE SINH')) {
    category = 'sanitary_ware';
    group = 'TBVS';
  } else if (normGrp === 'I' || normGrp === '1') {
    group = 'I';
  } else if (normGrp === 'II' || normGrp === '2') {
    group = 'II';
  } else if (normGrp === 'III' || normGrp === '3') {
    group = 'III';
  } else if (normGrp === 'IV' || normGrp === '4') {
    group = 'IV';
  } else if (normGrp === 'V' || normGrp === '5') {
    group = 'V';
  }

  return { category, group };
}

/**
 * Ánh xạ và kiểm lỗi danh sách sản phẩm (+ tùy chọn lô gạch) từ Excel/PDF.
 */
export function mapProductImportRows(
  rows: RawRow[],
  existingSkus: Set<string>,
  allowCostPrice: boolean
): ImportPreviewResult<ProductImportRow> {
  const normalizedExistingSkus = new Set(
    Array.from(existingSkus)
      .map((sku) => sku.trim().toUpperCase())
      .filter(Boolean)
  );
  const seenEntries = new Map<string, number>();
  const seenNewSkus = new Set<string>();

  const previewRows: ImportPreviewRow<ProductImportRow>[] = rows.map((raw, idx) => {
    const rowIndex = idx + 1;
    const errors: string[] = [];
    const lookup = buildNormalizedRowLookup(raw);

    const sku = stringifyValue(pickField(lookup, PRODUCT_FIELD_ALIASES.sku)).toUpperCase();
    const isExistingSku = Boolean(sku && normalizedExistingSkus.has(sku));
    const name = stringifyValue(pickField(lookup, PRODUCT_FIELD_ALIASES.name));
    const rawSize = stringifyValue(pickField(lookup, PRODUCT_FIELD_ALIASES.size_label));
    const rawMaterial = stringifyValue(pickField(lookup, PRODUCT_FIELD_ALIASES.material));
    const rawSurface = stringifyValue(pickField(lookup, PRODUCT_FIELD_ALIASES.surface));
    const rawCategory = stringifyValue(pickField(lookup, PRODUCT_FIELD_ALIASES.product_category));
    const rawGroup = stringifyValue(pickField(lookup, PRODUCT_FIELD_ALIASES.product_group));
    const rawUnit = stringifyValue(pickField(lookup, PRODUCT_FIELD_ALIASES.unit_label));
    const parsedCatGroup = parseProductCategoryAndGroup(rawCategory, rawGroup);
    const lotCode = stringifyValue(pickField(lookup, PRODUCT_FIELD_ALIASES.lot_code)).toUpperCase();
    const shadeTone = stringifyValue(pickField(lookup, PRODUCT_FIELD_ALIASES.shade_tone));

    if (!sku) {
      errors.push('Thiếu mã SKU sản phẩm');
    } else {
      const uniquenessKey = lotCode ? `${sku}::${lotCode}` : sku;
      if (seenEntries.has(uniquenessKey)) {
        const firstRow = seenEntries.get(uniquenessKey);
        errors.push(
          lotCode
            ? `Trùng mã SKU "${sku}" và mã lô "${lotCode}" trong file (đã xuất hiện ở dòng ${firstRow})`
            : `Trùng mã SKU "${sku}" trong file (đã xuất hiện ở dòng ${firstRow})`
        );
      } else {
        seenEntries.set(uniquenessKey, rowIndex);
      }
    }

    const isFirstAppearanceOfNewSku = Boolean(sku && !isExistingSku && !seenNewSkus.has(sku));
    if (isFirstAppearanceOfNewSku && sku) {
      seenNewSkus.add(sku);
    }

    if (!isExistingSku && isFirstAppearanceOfNewSku && !name) {
      errors.push('Thiếu tên gạch');
    }

    const parsedSqmPerBox = readOptionalValidatedNumber(
      lookup,
      PRODUCT_FIELD_ALIASES.sqm_per_box,
      { positiveOnly: true, errorMessage: 'm2/thùng phải là số lớn hơn 0' },
      errors
    );

    const parsedPiecesPerBox = readOptionalValidatedNumber(
      lookup,
      PRODUCT_FIELD_ALIASES.pieces_per_box,
      { positiveOnly: true, integer: true, errorMessage: 'Viên/thùng phải là số nguyên lớn hơn 0' },
      errors
    );

    const parsedWeightKgPerBox = readOptionalValidatedNumber(
      lookup,
      PRODUCT_FIELD_ALIASES.weight_kg_per_box,
      { positiveOnly: true, errorMessage: 'Kg/thùng phải là số lớn hơn 0' },
      errors
    );

    const parsedRetailPrice = readOptionalValidatedNumber(
      lookup,
      PRODUCT_FIELD_ALIASES.retail_price,
      { errorMessage: 'Giá lẻ không hợp lệ hoặc bị âm' },
      errors
    );

    const parsedContractorPrice = readOptionalValidatedNumber(
      lookup,
      PRODUCT_FIELD_ALIASES.contractor_price,
      { errorMessage: 'Giá thợ không hợp lệ hoặc bị âm' },
      errors
    );

    const costPrice = allowCostPrice
      ? readOptionalValidatedNumber(
          lookup,
          PRODUCT_FIELD_ALIASES.cost_price,
          { errorMessage: 'Giá vốn không hợp lệ hoặc bị âm' },
          errors
        )
      : undefined;

    const rawQtyField = pickField(lookup, PRODUCT_FIELD_ALIASES.qty);
    const hasRawQty = !isBlankValue(rawQtyField);
    const qty = readOptionalValidatedNumber(
      lookup,
      PRODUCT_FIELD_ALIASES.qty,
      { integer: true, errorMessage: 'Số lượng tồn không hợp lệ (phải >= 0)' },
      errors
    );

    if (lotCode && !hasRawQty) {
      errors.push(`Mã lô "${lotCode}" thiếu số lượng tồn (Số lượng)`);
    } else if (!lotCode && hasRawQty) {
      errors.push('Có số lượng tồn nhưng thiếu mã lô (Mã lô)');
    }

    const imageUrl = stringifyValue(pickField(lookup, PRODUCT_FIELD_ALIASES.image_url));
    const externalRefId = stringifyValue(pickField(lookup, PRODUCT_FIELD_ALIASES.external_ref_id));

    // Chỉ điền giá trị mặc định ở dòng đầu tiên của SKU tạo mới; các dòng lô tiếp theo hoặc SKU đã tồn tại chỉ giữ các trường thực sự có trong dòng đó.
    const isSanitary = parsedCatGroup.category === 'sanitary_ware';
    const data: ProductImportRow =
      isExistingSku || !isFirstAppearanceOfNewSku
        ? {
            sku,
            ...(name ? { name } : {}),
            ...(parsedCatGroup.category !== undefined
              ? { product_category: parsedCatGroup.category }
              : {}),
            ...(parsedCatGroup.group !== undefined
              ? { product_group: parsedCatGroup.group }
              : {}),
            ...(rawUnit ? { unit_label: rawUnit } : {}),
            ...(rawSize ? { size_label: rawSize } : {}),
            ...(rawMaterial ? { material: rawMaterial } : {}),
            ...(rawSurface ? { surface: rawSurface } : {}),
            ...(parsedSqmPerBox !== undefined ? { sqm_per_box: parsedSqmPerBox } : {}),
            ...(parsedPiecesPerBox !== undefined ? { pieces_per_box: parsedPiecesPerBox } : {}),
            ...(parsedWeightKgPerBox !== undefined
              ? { weight_kg_per_box: parsedWeightKgPerBox }
              : {}),
            ...(parsedRetailPrice !== undefined ? { retail_price: parsedRetailPrice } : {}),
            ...(parsedContractorPrice !== undefined
              ? { contractor_price: parsedContractorPrice }
              : {}),
          }
        : {
            sku,
            name,
            ...(parsedCatGroup.category !== undefined
              ? { product_category: parsedCatGroup.category }
              : {}),
            ...(parsedCatGroup.group !== undefined
              ? { product_group: parsedCatGroup.group }
              : {}),
            ...(rawUnit
              ? { unit_label: rawUnit }
              : isSanitary
                ? { unit_label: 'Bộ' }
                : {}),
            size_label: rawSize || extractSizeLabelFromName(name),
            material: rawMaterial || (isSanitary ? 'Sứ vệ sinh' : 'Porcelain'),
            surface: rawSurface || (isSanitary ? 'Men nano' : 'Bóng kiếng'),
            sqm_per_box: parsedSqmPerBox ?? (isSanitary ? 1 : 1.44),
            pieces_per_box: parsedPiecesPerBox ?? (isSanitary ? 1 : 4),
            weight_kg_per_box: parsedWeightKgPerBox ?? 28.5,
            retail_price: parsedRetailPrice ?? 0,
            contractor_price: parsedContractorPrice ?? parsedRetailPrice ?? 0,
          };

    if (allowCostPrice && costPrice !== undefined) {
      data.cost_price = costPrice;
    }
    if (imageUrl) {
      data.image_url = imageUrl;
    }
    if (externalRefId) {
      data.external_ref_id = externalRefId;
    }
    if (lotCode) {
      data.lot_code = lotCode;
    }
    if (shadeTone) {
      data.shade_tone = shadeTone;
    }
    if (qty !== undefined) {
      data.qty = qty;
    }

    const status: ImportRowStatus =
      errors.length > 0 ? 'error' : isExistingSku ? 'update' : 'create';

    return {
      rowIndex,
      status,
      errors,
      data,
      raw,
    };
  });

  return buildPreviewResult(previewRows);
}

/**
 * Ánh xạ và chuẩn hóa danh sách khách hàng từ Excel/PDF.
 */
export function mapCustomerImportRows(
  rows: RawRow[],
  existingPhones: Set<string>
): ImportPreviewResult<CustomerImportRow> {
  const normalizedExistingPhones = new Set(
    Array.from(existingPhones)
      .map((phone) => normalizeVietnamPhone(phone))
      .filter(Boolean)
  );
  const seenPhones = new Map<string, number>();

  const previewRows: ImportPreviewRow<CustomerImportRow>[] = rows.map((raw, idx) => {
    const rowIndex = idx + 1;
    const errors: string[] = [];
    const lookup = buildNormalizedRowLookup(raw);

    const name = stringifyValue(pickField(lookup, CUSTOMER_FIELD_ALIASES.name));
    const normalizedPhone = normalizeVietnamPhone(pickField(lookup, CUSTOMER_FIELD_ALIASES.phone));
    const isExistingPhone = Boolean(normalizedPhone && normalizedExistingPhones.has(normalizedPhone));
    const address = stringifyValue(pickField(lookup, CUSTOMER_FIELD_ALIASES.address));
    const taxCode = stringifyValue(pickField(lookup, CUSTOMER_FIELD_ALIASES.tax_code));
    const contactName = stringifyValue(pickField(lookup, CUSTOMER_FIELD_ALIASES.contact_name));
    const rawCustomerType = pickField(lookup, CUSTOMER_FIELD_ALIASES.customer_type);
    const customerType = !isBlankValue(rawCustomerType)
      ? mapCustomerType(rawCustomerType)
      : isExistingPhone
        ? undefined
        : 'homeowner';
    const externalRefId = stringifyValue(pickField(lookup, CUSTOMER_FIELD_ALIASES.external_ref_id));

    if (!name) {
      errors.push('Thiếu tên khách hàng');
    }

    if (!normalizedPhone) {
      errors.push('Thiếu số điện thoại');
    } else if (!isValidVietnamPhone(normalizedPhone)) {
      errors.push('Số điện thoại không hợp lệ (cần 10-11 số Việt Nam)');
    } else if (seenPhones.has(normalizedPhone)) {
      errors.push(
        `Trùng số điện thoại "${normalizedPhone}" trong file (đã xuất hiện ở dòng ${seenPhones.get(normalizedPhone)})`
      );
    } else {
      seenPhones.set(normalizedPhone, rowIndex);
    }

    const data: CustomerImportRow = {
      name,
      phone: normalizedPhone,
    };
    if (customerType !== undefined) {
      data.customer_type = customerType;
    }
    if (address) {
      data.address = address;
    }
    if (taxCode) {
      data.tax_code = taxCode;
    }
    if (contactName) {
      data.contact_name = contactName;
    }
    if (externalRefId) {
      data.external_ref_id = externalRefId;
    }

    const status: ImportRowStatus =
      errors.length > 0 ? 'error' : isExistingPhone ? 'update' : 'create';

    return {
      rowIndex,
      status,
      errors,
      data,
      raw,
    };
  });

  return buildPreviewResult(previewRows);
}

/**
 * Tạo file Excel mẫu (.xlsx) cho danh mục gạch và tồn kho lô.
 */
export function buildSampleProductWorkbook(includeCostPrice = true): ArrayBuffer {
  const headers = [
    'Mã SKU',
    'Tên sản phẩm',
    'Dạng hàng',
    'Nhóm hàng',
    'Đơn vị tính',
    'Kích thước',
    'Chất liệu',
    'Bề mặt',
    'm2/thùng',
    'Viên/thùng',
    'Kg/đơn vị',
    'Giá lẻ',
    'Giá thợ',
    ...(includeCostPrice ? ['Giá vốn'] : []),
    'Mã lô',
    'Tone màu',
    'Số lượng',
  ];

  const rows = [
    [
      'G3060-VM01',
      'Gạch Ốp Tường Vân Mây Trắng 30x60',
      'Gạch kiến trúc',
      'I',
      'Thùng',
      '30x60',
      'Ceramic',
      'Bóng kiếng',
      1.44,
      8,
      25,
      265000,
      240000,
      ...(includeCostPrice ? [185000] : []),
      'LOT-26A1',
      'Tone S1 / Cal 02',
      50,
    ],
    [
      'G6060-DA02',
      'Gạch Porcelain Vân Đá Xám 60x60',
      'Gạch kiến trúc',
      'III',
      'Thùng',
      '60x60',
      'Porcelain',
      'Mờ Matt',
      1.44,
      4,
      31.5,
      340000,
      310000,
      ...(includeCostPrice ? [235000] : []),
      'LOT-26C2',
      'Tone M1 / Cal 03',
      30,
    ],
    [
      'TBVS-BC01',
      'Bồn cầu 1 khối Men Nano',
      'Thiết bị vệ sinh',
      'TBVS',
      'Bộ',
      '70x40x68 cm',
      'Sứ vệ sinh',
      'Men nano',
      1,
      1,
      42,
      3850000,
      3400000,
      ...(includeCostPrice ? [2500000] : []),
      'LOT-VS01',
      'Trắng sứ',
      12,
    ],
  ];

  const worksheet = XLSX.utils.aoa_to_sheet([headers, ...rows]);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'SanPham_LoHang');
  return XLSX.write(workbook, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
}

/**
 * Tạo file Excel mẫu (.xlsx) cho danh sách khách hàng / nhà thầu.
 */
export function buildSampleCustomerWorkbook(): ArrayBuffer {
  const headers = ['Tên cửa hàng', 'Số điện thoại', 'Địa chỉ', 'Mã số thuế', 'Người liên hệ'];
  const rows = [
    ['Cửa hàng VLXD Minh Phát', '0909888777', '88 Đường Số 12, P. Trường Thọ, TP. Thủ Đức', '0312345678', 'Anh Minh'],
    ['Cửa hàng Gạch Men Hoàng Anh', '0918222333', '12 Đỗ Xuân Hợp, P. Phước Long B, TP. Thủ Đức', '0309876543', 'Chị Hương'],
    ['Showroom Nội thất Thủ Đức', '0938555666', '45 Thảo Điền, TP. Thủ Đức', '', 'Anh Tuấn'],
  ];

  const worksheet = XLSX.utils.aoa_to_sheet([headers, ...rows]);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'DanhSachCuaHang');
  return XLSX.write(workbook, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
}
