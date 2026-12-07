'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CUSTOMER_TYPE_LABELS,
  Customer,
  TileLot,
  TileProduct,
  UserRole,
} from '@/types/domain';
import {
  buildSampleCustomerWorkbook,
  buildSampleProductWorkbook,
  type CustomerImportRow,
  type ImportPreviewResult,
  type ImportPreviewRow,
  type ImportRowStatus,
  mapCustomerImportRows,
  mapProductImportRows,
  normalizeHeaderKey,
  normalizeVietnamPhone,
  parsePdfTableRows,
  parseSpreadsheetRows,
  type ProductImportRow,
  type RawRow,
} from '@/lib/file-importer';
import {
  bulkImportTileLotsRpc,
  bulkUpsertCustomers,
  bulkUpsertProducts,
  formatSupabaseError,
  type BulkCustomerUpsertInput,
  type BulkImportTileLotRowInput,
  type BulkProductUpsertInput,
} from '@/lib/supabase/data-service';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Layers,
  Upload,
  Users,
  X,
} from 'lucide-react';

export type ImportMode = 'products' | 'customers';

interface ImportDataModalProps {
  isOpen: boolean;
  onClose: () => void;
  userRole: UserRole;
  branchId: string;
  products: TileProduct[];
  lots: TileLot[];
  customers: Customer[];
  currentUserId: string;
  onImportSuccess: () => Promise<void> | void;
  initialMode?: ImportMode;
}

const SKU_HEADER_ALIASES = new Set([
  'ma sku',
  'sku',
  'ma sp',
  'ma san pham',
  'ma gach',
  'ma hang',
  'product code',
  'code',
]);

const NAME_HEADER_ALIASES = new Set([
  'ten gach',
  'ten san pham',
  'ten sp',
  'ten hang',
  'ten',
  'san pham',
  'product name',
  'name',
]);

function formatVnd(amount: number): string {
  return new Intl.NumberFormat('vi-VN', {
    style: 'currency',
    currency: 'VND',
    maximumFractionDigits: 0,
  }).format(amount);
}

function getAllowedModes(role: UserRole): ImportMode[] {
  if (role === 'branch_manager') return ['products', 'customers'];
  if (role === 'warehouse') return ['products'];
  if (role === 'accountant') return ['customers'];
  return [];
}

function triggerArrayBufferDownload(buffer: ArrayBuffer, fileName: string): void {
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

function getRowSku(raw: RawRow): string {
  for (const [key, value] of Object.entries(raw)) {
    if (SKU_HEADER_ALIASES.has(normalizeHeaderKey(key))) {
      return String(value ?? '').trim().toUpperCase();
    }
  }
  return '';
}

function hasRowName(raw: RawRow): boolean {
  for (const [key, value] of Object.entries(raw)) {
    if (NAME_HEADER_ALIASES.has(normalizeHeaderKey(key))) {
      return String(value ?? '').trim() !== '';
    }
  }
  return false;
}

function rebuildPreviewSummary<T>(rows: ImportPreviewRow<T>[]): ImportPreviewResult<T> {
  const validRows: T[] = [];
  const errorRows: ImportPreviewRow<T>[] = [];
  let createCount = 0;
  let updateCount = 0;

  for (const row of rows) {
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
    rows,
    validRows,
    errorRows,
    summary: {
      total: rows.length,
      createCount,
      updateCount,
      errorCount: errorRows.length,
    },
  };
}

function hasProductRowMutation(row: ProductImportRow, existing?: TileProduct): boolean {
  if (!existing) return true;
  if (row.name !== undefined && row.name.trim() !== existing.name.trim()) return true;
  if (
    row.product_category !== undefined &&
    row.product_category !== (existing.product_category || 'architectural_tile')
  ) {
    return true;
  }
  if (
    row.product_group !== undefined &&
    row.product_group !== (existing.product_group || 'I')
  ) {
    return true;
  }
  if (
    row.unit_label !== undefined &&
    row.unit_label.trim() !== (existing.unit_label || 'Thùng').trim()
  ) {
    return true;
  }
  if (row.size_label !== undefined && row.size_label.trim() !== existing.size_label.trim()) return true;
  if (row.material !== undefined && row.material.trim() !== existing.material.trim()) return true;
  if (row.surface !== undefined && row.surface.trim() !== existing.surface.trim()) return true;
  if (row.sqm_per_box !== undefined && row.sqm_per_box !== existing.sqm_per_box) return true;
  if (row.pieces_per_box !== undefined && row.pieces_per_box !== existing.pieces_per_box) return true;
  if (row.weight_kg_per_box !== undefined && row.weight_kg_per_box !== existing.weight_kg_per_box) return true;
  if (row.retail_price !== undefined && row.retail_price !== existing.retail_price) return true;
  if (row.contractor_price !== undefined && row.contractor_price !== existing.contractor_price) return true;
  if (row.cost_price !== undefined && row.cost_price !== existing.cost_price) return true;
  if (row.image_url !== undefined && row.image_url.trim() !== (existing.image_url || '').trim()) return true;
  if (
    row.external_ref_id !== undefined &&
    row.external_ref_id.trim() !== (existing.external_ref_id || '').trim()
  ) {
    return true;
  }
  if (row.is_active !== undefined && row.is_active !== existing.is_active) return true;
  return false;
}

function toBulkProductInput(row: ProductImportRow): BulkProductUpsertInput {
  return {
    sku: row.sku,
    ...(row.name !== undefined ? { name: row.name } : {}),
    ...(row.product_category !== undefined ? { product_category: row.product_category } : {}),
    ...(row.product_group !== undefined ? { product_group: row.product_group } : {}),
    ...(row.unit_label !== undefined ? { unit_label: row.unit_label } : {}),
    ...(row.size_label !== undefined ? { size_label: row.size_label } : {}),
    ...(row.material !== undefined ? { material: row.material } : {}),
    ...(row.surface !== undefined ? { surface: row.surface } : {}),
    ...(row.sqm_per_box !== undefined ? { sqm_per_box: row.sqm_per_box } : {}),
    ...(row.pieces_per_box !== undefined ? { pieces_per_box: row.pieces_per_box } : {}),
    ...(row.weight_kg_per_box !== undefined ? { weight_kg_per_box: row.weight_kg_per_box } : {}),
    ...(row.retail_price !== undefined ? { retail_price: row.retail_price } : {}),
    ...(row.contractor_price !== undefined ? { contractor_price: row.contractor_price } : {}),
    ...(row.cost_price !== undefined ? { cost_price: row.cost_price } : {}),
    ...(row.image_url !== undefined ? { image_url: row.image_url } : {}),
    ...(row.external_ref_id !== undefined ? { external_ref_id: row.external_ref_id } : {}),
    ...(row.is_active !== undefined ? { is_active: row.is_active } : {}),
  };
}

function StatusBadge({ status }: { status: ImportRowStatus }) {
  if (status === 'error') {
    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded border border-red-300 bg-red-50 text-red-800 text-xs font-medium">
        Lỗi
      </span>
    );
  }
  if (status === 'update') {
    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded border border-blue-200 bg-blue-50 text-blue-800 text-xs font-medium">
        Cập nhật
      </span>
    );
  }
  return (
    <span className="inline-flex items-center px-2 py-0.5 rounded border border-emerald-200 bg-emerald-50 text-emerald-800 text-xs font-medium">
      Tạo mới
    </span>
  );
}

export default function ImportDataModal({
  isOpen,
  onClose,
  userRole,
  branchId,
  products,
  lots,
  customers,
  currentUserId,
  onImportSuccess,
  initialMode,
}: ImportDataModalProps) {
  const allowedModes = useMemo(() => getAllowedModes(userRole), [userRole]);
  const defaultMode: ImportMode =
    initialMode && allowedModes.includes(initialMode)
      ? initialMode
      : allowedModes[0] || 'products';

  const [selectedMode, setSelectedMode] = useState<ImportMode>(defaultMode);
  const [lotMode, setLotMode] = useState<'add' | 'overwrite'>('add');
  const [importNote, setImportNote] = useState('');
  const [selectedFileName, setSelectedFileName] = useState('');
  const [rawRows, setRawRows] = useState<RawRow[] | null>(null);
  const [parsingFile, setParsingFile] = useState(false);
  const [importing, setImporting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lastOpenedKey, setLastOpenedKey] = useState<string>('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const openSessionKey = isOpen ? `${userRole}:${initialMode || ''}` : '';
  if (openSessionKey !== lastOpenedKey) {
    setLastOpenedKey(openSessionKey);
    if (isOpen) {
      setSelectedMode(defaultMode);
      setLotMode('add');
      setImportNote('');
      setSelectedFileName('');
      setRawRows(null);
      setErrorMsg(null);
    }
  }

  const mode: ImportMode = allowedModes.includes(selectedMode) ? selectedMode : defaultMode;
  const isManager = userRole === 'branch_manager';
  const isWarehouse = userRole === 'warehouse';
  const isSales = userRole === 'sales';
  const isAccountant = userRole === 'accountant';

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !importing && !parsingFile) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, importing, parsingFile, onClose]);

  const productsBySku = useMemo(() => {
    const map = new Map<string, TileProduct>();
    for (const p of products) {
      map.set(p.sku.trim().toUpperCase(), p);
    }
    return map;
  }, [products]);

  const existingLotsByKey = useMemo(() => {
    const map = new Map<string, TileLot>();
    for (const l of lots) {
      map.set(`${l.product_id}::${l.lot_code.trim().toUpperCase()}`, l);
    }
    return map;
  }, [lots]);

  const customersByPhone = useMemo(() => {
    const map = new Map<string, Customer>();
    for (const c of customers) {
      const normalized = normalizeVietnamPhone(c.phone);
      if (normalized) map.set(normalized, c);
    }
    return map;
  }, [customers]);

  const productPreview = useMemo<ImportPreviewResult<ProductImportRow> | null>(() => {
    if (!rawRows || mode !== 'products') return null;

    const existingSkus = new Set(productsBySku.keys());
    const preparedRows = isWarehouse
      ? rawRows.map((row) => {
          const sku = getRowSku(row);
          const matchedProd = sku ? productsBySku.get(sku) : undefined;
          if (matchedProd && !hasRowName(row)) {
            return { ...row, 'Tên gạch': matchedProd.name };
          }
          return row;
        })
      : rawRows;

    const baseResult = mapProductImportRows(preparedRows, existingSkus, isManager);

    const refinedRows = baseResult.rows.map((row) => {
      const errors = [...row.errors];
      const matchedProduct = row.data.sku ? productsBySku.get(row.data.sku) : undefined;

      if (isWarehouse) {
        if (row.data.sku && !matchedProduct) {
          errors.push(
            `Mã SKU "${row.data.sku}" chưa có trong danh mục. Chỉ Trưởng chi nhánh mới được thêm sản phẩm mới.`
          );
        }
        if (!row.data.lot_code || row.data.qty === undefined) {
          errors.push('Thủ kho bắt buộc phải nhập đủ Mã lô và Số lượng tồn.');
        }
      }

      if (lotMode === 'add' && row.data.lot_code && row.data.qty === 0) {
        errors.push(
          'Chế độ Cộng thêm vào tồn yêu cầu Số lượng > 0 (chọn Ghi đè kiểm kê nếu tồn bằng 0).'
        );
      }

      let status: ImportRowStatus = row.status;
      if (errors.length > 0) {
        status = 'error';
      } else if (isWarehouse && matchedProduct && row.data.lot_code) {
        const existingLot = existingLotsByKey.get(
          `${matchedProduct.id}::${row.data.lot_code.toUpperCase()}`
        );
        status = existingLot ? 'update' : 'create';
      }

      return {
        ...row,
        status,
        errors,
      };
    });

    return rebuildPreviewSummary(refinedRows);
  }, [rawRows, mode, productsBySku, existingLotsByKey, isWarehouse, isManager, lotMode]);

  const customerPreview = useMemo<ImportPreviewResult<CustomerImportRow> | null>(() => {
    if (!rawRows || mode !== 'customers') return null;

    const existingPhones = new Set(customersByPhone.keys());
    const baseResult = mapCustomerImportRows(rawRows, existingPhones);

    if (!isSales) return baseResult;

    const refinedRows = baseResult.rows.map((row) => {
      const errors = [...row.errors];
      const existing = row.data.phone ? customersByPhone.get(row.data.phone) : undefined;
      if (
        existing &&
        existing.assigned_sales_id &&
        existing.assigned_sales_id !== currentUserId
      ) {
        errors.push('Khách hàng này đang thuộc NVKD khác phụ trách, không thể ghi đè.');
      }
      return {
        ...row,
        status: errors.length > 0 ? ('error' as const) : row.status,
        errors,
      };
    });

    return rebuildPreviewSummary(refinedRows);
  }, [rawRows, mode, customersByPhone, isSales, currentUserId]);

  if (!isOpen) return null;

  const activePreview = mode === 'products' ? productPreview : customerPreview;
  const validCount = activePreview?.validRows.length ?? 0;

  const handleResetFile = () => {
    setRawRows(null);
    setSelectedFileName('');
    setErrorMsg(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleDownloadSample = () => {
    setErrorMsg(null);
    if (mode === 'products') {
      const buffer = buildSampleProductWorkbook(isManager);
      triggerArrayBufferDownload(
        buffer,
        isManager ? 'mau-san-pham-lo-gach.xlsx' : 'mau-ton-kho-lo-gach.xlsx'
      );
      return;
    }
    const buffer = buildSampleCustomerWorkbook();
    triggerArrayBufferDownload(buffer, 'mau-khach-hang-thau-tho.xlsx');
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setParsingFile(true);
    setErrorMsg(null);
    setRawRows(null);
    setSelectedFileName(file.name);

    try {
      const buffer = await file.arrayBuffer();
      const isPdf = file.name.toLowerCase().endsWith('.pdf') || file.type === 'application/pdf';
      const parsed = isPdf ? await parsePdfTableRows(buffer) : await parseSpreadsheetRows(buffer);

      if (parsed.length === 0) {
        setErrorMsg('Không tìm thấy dòng dữ liệu hợp lệ nào trong tệp đã chọn.');
        return;
      }

      setRawRows(parsed);
    } catch (err) {
      setErrorMsg(
        formatSupabaseError(err, 'Không thể đọc tệp dữ liệu. Vui lòng kiểm tra định dạng Excel/CSV/PDF.')
      );
    } finally {
      setParsingFile(false);
    }
  };

  const handleConfirmImport = async () => {
    if (!branchId) {
      setErrorMsg('Chưa xác định chi nhánh để nhập dữ liệu.');
      return;
    }
    if (!activePreview || activePreview.validRows.length === 0) {
      setErrorMsg('Không có dòng hợp lệ nào để nhập lên hệ thống.');
      return;
    }

    setImporting(true);
    setErrorMsg(null);

    try {
      if (mode === 'products' && productPreview) {
        const validRows = productPreview.validRows;

        if (isManager) {
          const productInputs: BulkProductUpsertInput[] = validRows
            .filter((row) => hasProductRowMutation(row, productsBySku.get(row.sku)))
            .map(toBulkProductInput);
          if (productInputs.length > 0) {
            await bulkUpsertProducts(productInputs);
          }
        }

        const lotRows: BulkImportTileLotRowInput[] = validRows
          .filter((row) => Boolean(row.lot_code) && row.qty !== undefined)
          .map((row) => {
            const matchedProd = productsBySku.get(row.sku);
            return {
              ...(isWarehouse && matchedProd ? { product_id: matchedProd.id } : {}),
              sku: row.sku,
              lot_code: row.lot_code!,
              shade_tone: row.shade_tone,
              qty: row.qty!,
            };
          });

        if (lotRows.length > 0) {
          await bulkImportTileLotsRpc(
            branchId,
            lotMode,
            lotRows,
            currentUserId,
            importNote.trim() || `Import ${selectedFileName || 'Excel/PDF'}`
          );
        }
      } else if (mode === 'customers' && customerPreview) {
        const customerInputs: BulkCustomerUpsertInput[] = customerPreview.validRows.map((row) => ({
          name: row.name,
          phone: row.phone,
          ...(row.address !== undefined ? { address: row.address } : {}),
          ...(row.tax_code !== undefined ? { tax_code: row.tax_code } : {}),
          ...(row.contact_name !== undefined ? { contact_name: row.contact_name } : {}),
          customer_type: row.customer_type || 'contractor',
          ...(isSales ? { assigned_sales_id: currentUserId } : {}),
          ...(row.external_ref_id !== undefined ? { external_ref_id: row.external_ref_id } : {}),
        }));
        await bulkUpsertCustomers(branchId, customerInputs);
      }

      await onImportSuccess();
      onClose();
    } catch (err) {
      setErrorMsg(formatSupabaseError(err, 'Không thể nhập dữ liệu lên Supabase'));
    } finally {
      setImporting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={() => {
        if (!importing && !parsingFile) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="import-modal-title"
        onClick={(e) => e.stopPropagation()}
        className="bg-white w-full sm:max-w-5xl rounded-t-xl sm:rounded-xl border border-slate-200 max-h-[92vh] flex flex-col overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center shrink-0">
              <FileSpreadsheet className="w-5 h-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h3 id="import-modal-title" className="text-base font-bold text-slate-900 truncate">
                {isWarehouse
                  ? 'Nhập tồn kho theo lô từ Excel / PDF'
                  : isSales || isAccountant
                    ? 'Nhập danh sách Cửa hàng từ Excel / PDF'
                    : 'Nhập dữ liệu hàng loạt từ Excel / PDF'}
              </h3>
              <p className="text-xs text-slate-500 truncate mt-0.5">
                Hỗ trợ .xlsx, .xls, .csv (UTF-8) và .pdf có văn bản bảng
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={importing || parsingFile}
            aria-label="Đóng hộp thoại nhập dữ liệu"
            className="min-h-[44px] min-w-[44px] rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 flex items-center justify-center cursor-pointer disabled:opacity-50"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {allowedModes.length === 0 ? (
          <div className="p-6 text-center text-sm text-slate-600">
            Vai trò hiện tại không có quyền nhập dữ liệu hàng loạt.
          </div>
        ) : (
          <>
            <div className="p-5 space-y-4 overflow-y-auto flex-1">
              {/* Chọn loại dữ liệu & Chế độ lô */}
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                {allowedModes.length > 1 ? (
                  <div
                    role="tablist"
                    aria-label="Chọn loại dữ liệu nhập"
                    className="flex flex-wrap gap-2"
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={mode === 'products'}
                      disabled={importing || parsingFile}
                      onClick={() => {
                        setSelectedMode('products');
                        handleResetFile();
                      }}
                      className={`min-h-[44px] px-4 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                        mode === 'products'
                          ? 'bg-slate-900 border-slate-900 text-white'
                          : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <Layers className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>Sản phẩm & Lô tồn kho</span>
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={mode === 'customers'}
                      disabled={importing || parsingFile}
                      onClick={() => {
                        setSelectedMode('customers');
                        handleResetFile();
                      }}
                      className={`min-h-[44px] px-4 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                        mode === 'customers'
                          ? 'bg-slate-900 border-slate-900 text-white'
                          : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <Users className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>Danh sách Cửa hàng</span>
                    </button>
                  </div>
                ) : (
                  <div className="text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
                    {isWarehouse
                      ? 'Chế độ Thủ kho: chỉ cập nhật tồn kho lô (tile_lots) cho các mã SKU đã có trong hệ thống.'
                      : 'Nhập hoặc cập nhật danh bạ Cửa hàng đối tác của chi nhánh.'}
                  </div>
                )}

                <button
                  type="button"
                  onClick={handleDownloadSample}
                  disabled={importing || parsingFile}
                  className="min-h-[44px] px-4 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer shrink-0"
                >
                  <Download className="w-4 h-4 text-emerald-700 shrink-0" aria-hidden="true" />
                  <span>Tải file Excel mẫu</span>
                </button>
              </div>

              {mode === 'products' && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 grid grid-cols-1 lg:grid-cols-12 gap-3 items-center">
                  <div className="lg:col-span-7 space-y-1.5">
                    <span className="block text-xs font-semibold text-slate-700">
                      Chế độ cập nhật số lượng Lô gạch (nếu file có cột Mã lô & Số lượng)
                    </span>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <button
                        type="button"
                        aria-pressed={lotMode === 'add'}
                        disabled={importing}
                        onClick={() => setLotMode('add')}
                        className={`min-h-[44px] px-3 rounded-lg border text-xs font-semibold text-left cursor-pointer ${
                          lotMode === 'add'
                            ? 'bg-slate-900 border-slate-900 text-white'
                            : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <div>Cộng thêm vào tồn</div>
                        <div
                          className={`text-[11px] font-normal ${
                            lotMode === 'add' ? 'text-slate-300' : 'text-slate-500'
                          }`}
                        >
                          Nhập hàng mới về kho
                        </div>
                      </button>
                      <button
                        type="button"
                        aria-pressed={lotMode === 'overwrite'}
                        disabled={importing}
                        onClick={() => setLotMode('overwrite')}
                        className={`min-h-[44px] px-3 rounded-lg border text-xs font-semibold text-left cursor-pointer ${
                          lotMode === 'overwrite'
                            ? 'bg-slate-900 border-slate-900 text-white'
                            : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <div>Ghi đè kiểm kê</div>
                        <div
                          className={`text-[11px] font-normal ${
                            lotMode === 'overwrite' ? 'text-slate-300' : 'text-slate-500'
                          }`}
                        >
                          Đặt lại đúng số lượng đếm thực tế
                        </div>
                      </button>
                    </div>
                  </div>
                  <div className="lg:col-span-5 space-y-1">
                    <label htmlFor="import-lot-note" className="block text-xs font-medium text-slate-700">
                      Ghi chú chứng từ nhập kho (tùy chọn)
                    </label>
                    <input
                      id="import-lot-note"
                      type="text"
                      value={importNote}
                      disabled={importing}
                      onChange={(e) => setImportNote(e.target.value)}
                      placeholder="VD: Phiếu nhập Kho Tổng ngày 06/12..."
                      className="w-full min-h-[44px] px-3 rounded-lg border border-slate-300 bg-white text-xs text-slate-900"
                    />
                  </div>
                </div>
              )}

              {/* Bước 1: Chọn tệp */}
              <div className="rounded-xl border border-dashed border-slate-300 bg-white p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <div className="text-xs font-semibold text-slate-900">
                    1. Chọn tệp Excel, CSV hoặc PDF bảng giá / tồn kho
                  </div>
                  <div className="text-xs text-slate-500 truncate">
                    {selectedFileName
                      ? `Đã chọn: ${selectedFileName}`
                      : 'Chấp nhận .xlsx, .xls, .csv, .pdf (không nhận PDF scan ảnh)'}
                  </div>
                </div>
                <div className="flex flex-wrap gap-2 shrink-0">
                  <input
                    ref={fileInputRef}
                    id="import-data-file-input"
                    type="file"
                    accept=".xlsx,.xls,.csv,.pdf"
                    disabled={parsingFile || importing}
                    onChange={handleFileChange}
                    className="sr-only peer"
                  />
                  <label
                    htmlFor="import-data-file-input"
                    className={`min-h-[44px] px-4 rounded-lg text-xs font-semibold inline-flex items-center gap-2 peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-slate-900 ${
                      parsingFile || importing
                        ? 'bg-slate-200 text-slate-500 cursor-not-allowed'
                        : 'bg-[#334155] hover:bg-slate-800 text-white cursor-pointer'
                    }`}
                  >
                    <Upload className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>{parsingFile ? 'Đang đọc tệp...' : 'Chọn tệp từ máy'}</span>
                  </label>
                </div>
              </div>

              {errorMsg && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-lg border border-red-300 bg-red-50 p-3.5 text-xs text-red-800"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" aria-hidden="true" />
                  <span>{errorMsg}</span>
                </div>
              )}

              {/* Bước 2: Xem trước & Báo lỗi từng dòng */}
              {activePreview && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs font-semibold text-slate-800">
                      2. Xem trước dữ liệu & Kiểm tra lỗi ({activePreview.summary.total} dòng)
                    </div>
                    <div className="flex flex-wrap gap-2 text-xs font-mono tabular-nums">
                      <span className="px-2.5 py-1 rounded border border-emerald-200 bg-emerald-50 text-emerald-800 font-semibold">
                        Tạo mới: {activePreview.summary.createCount}
                      </span>
                      <span className="px-2.5 py-1 rounded border border-blue-200 bg-blue-50 text-blue-800 font-semibold">
                        Cập nhật: {activePreview.summary.updateCount}
                      </span>
                      <span
                        className={`px-2.5 py-1 rounded border font-semibold ${
                          activePreview.summary.errorCount > 0
                            ? 'border-red-300 bg-red-50 text-red-800'
                            : 'border-slate-200 bg-slate-50 text-slate-600'
                        }`}
                      >
                        Lỗi: {activePreview.summary.errorCount}
                      </span>
                    </div>
                  </div>

                  {activePreview.summary.errorCount > 0 && (
                    <div
                      role="status"
                      className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900"
                    >
                      Có {activePreview.summary.errorCount} dòng lỗi sẽ được bỏ qua khi bấm xác nhận. Bạn có thể sửa lại tệp hoặc chỉ nhập {validCount} dòng hợp lệ.
                    </div>
                  )}

                  <div className="border border-slate-200 rounded-xl overflow-hidden">
                    <div className="overflow-x-auto max-h-80">
                      {mode === 'products' && productPreview ? (
                        <table className="w-full text-left border-collapse text-xs">
                          <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold sticky top-0">
                            <tr>
                              <th className="px-3 py-2.5">Dòng</th>
                              <th className="px-3 py-2.5">Trạng thái</th>
                              <th className="px-3 py-2.5">Mã SKU</th>
                              <th className="px-3 py-2.5">Tên sản phẩm</th>
                              <th className="px-3 py-2.5">Mã lô & Tone</th>
                              <th className="px-3 py-2.5 text-right">SL (đơn vị)</th>
                              {isManager && (
                                <>
                                  <th className="px-3 py-2.5 text-right">Giá lẻ</th>
                                  <th className="px-3 py-2.5 text-right">Giá vốn</th>
                                </>
                              )}
                              <th className="px-3 py-2.5">Kiểm tra</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {productPreview.rows.map((row) => (
                              <tr
                                key={row.rowIndex}
                                className={row.status === 'error' ? 'bg-red-50/40' : 'bg-white'}
                              >
                                <td className="px-3 py-2 font-mono tabular-nums text-slate-500">
                                  {row.rowIndex}
                                </td>
                                <td className="px-3 py-2">
                                  <StatusBadge status={row.status} />
                                </td>
                                <td className="px-3 py-2 font-mono font-semibold text-slate-900">
                                  {row.data.sku || '-'}
                                </td>
                                <td className="px-3 py-2 text-slate-800 max-w-[200px] truncate">
                                  {row.data.name || productsBySku.get(row.data.sku)?.name || '-'}
                                </td>
                                <td className="px-3 py-2 font-mono text-slate-700">
                                  {row.data.lot_code
                                    ? `${row.data.lot_code}${row.data.shade_tone ? ` (${row.data.shade_tone})` : ''}`
                                    : '-'}
                                </td>
                                <td className="px-3 py-2 text-right font-mono tabular-nums font-semibold">
                                  {row.data.qty !== undefined ? row.data.qty : '-'}
                                </td>
                                {isManager && (
                                  <>
                                    <td className="px-3 py-2 text-right font-mono tabular-nums">
                                      {row.data.retail_price !== undefined
                                        ? formatVnd(row.data.retail_price)
                                        : '-'}
                                    </td>
                                    <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-600">
                                      {row.data.cost_price !== undefined
                                        ? formatVnd(row.data.cost_price)
                                        : '-'}
                                    </td>
                                  </>
                                )}
                                <td className="px-3 py-2 text-red-700 max-w-[260px]">
                                  {row.errors.length > 0 ? (
                                    <span>{row.errors.join('; ')}</span>
                                  ) : (
                                    <span className="text-emerald-700">Hợp lệ</span>
                                  )}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      ) : customerPreview ? (
                        <table className="w-full text-left border-collapse text-xs">
                          <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold sticky top-0">
                            <tr>
                              <th className="px-3 py-2.5">Dòng</th>
                              <th className="px-3 py-2.5">Trạng thái</th>
                              <th className="px-3 py-2.5">Tên khách hàng</th>
                              <th className="px-3 py-2.5">Số điện thoại</th>
                              <th className="px-3 py-2.5">Nhóm khách</th>
                              <th className="px-3 py-2.5">Địa chỉ</th>
                              <th className="px-3 py-2.5">Kiểm tra</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {customerPreview.rows.map((row) => (
                              <tr
                                key={row.rowIndex}
                                className={row.status === 'error' ? 'bg-red-50/40' : 'bg-white'}
                              >
                                <td className="px-3 py-2 font-mono tabular-nums text-slate-500">
                                  {row.rowIndex}
                                </td>
                                <td className="px-3 py-2">
                                  <StatusBadge status={row.status} />
                                </td>
                                <td className="px-3 py-2 font-medium text-slate-900">
                                  {row.data.name || '-'}
                                </td>
                                <td className="px-3 py-2 font-mono tabular-nums text-slate-800">
                                  {row.data.phone || '-'}
                                </td>
                                <td className="px-3 py-2 text-slate-700">
                                  {row.data.customer_type
                                    ? CUSTOMER_TYPE_LABELS[row.data.customer_type]
                                    : customersByPhone.get(row.data.phone)
                                      ? CUSTOMER_TYPE_LABELS[
                                          customersByPhone.get(row.data.phone)!.customer_type
                                        ]
                                      : '-'}
                                </td>
                                <td className="px-3 py-2 text-slate-600 max-w-[200px] truncate">
                                  {row.data.address || '-'}
                                </td>
                                <td className="px-3 py-2 text-red-700 max-w-[260px]">
                                  {row.errors.length > 0 ? (
                                    <span>{row.errors.join('; ')}</span>
                                  ) : (
                                    <span className="text-emerald-700">Hợp lệ</span>
                                  )}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      ) : null}
                    </div>
                  </div>
                </div>
              )}
            </div>

            <div className="px-5 py-4 border-t border-slate-200 bg-slate-50 flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-between gap-2">
              <button
                type="button"
                onClick={onClose}
                disabled={importing || parsingFile}
                className="min-h-[44px] px-4 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 font-medium text-sm cursor-pointer disabled:opacity-50"
              >
                Đóng
              </button>

              <button
                type="button"
                onClick={handleConfirmImport}
                disabled={importing || parsingFile || validCount === 0}
                className="min-h-[44px] px-5 rounded-lg bg-[#059669] hover:bg-emerald-700 disabled:bg-slate-300 disabled:text-slate-600 text-white font-semibold text-sm inline-flex items-center justify-center gap-2 cursor-pointer disabled:cursor-not-allowed"
              >
                <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>
                  {importing
                    ? 'Đang nhập lên Supabase...'
                    : `Xác nhận nhập ${validCount} dòng hợp lệ`}
                </span>
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
