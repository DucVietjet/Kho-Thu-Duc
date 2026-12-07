import * as XLSX from 'xlsx';
import { describe, expect, it } from 'vitest';
import {
  buildBranchReportWorkbook,
  resolvePeriodTargetForBranch,
  resolvePeriodTargetForStaff,
} from '@/lib/report-exporter';
import type {
  BranchExpense,
  CashflowTransaction,
  MonthlySalesTarget,
  Order,
  ReturnRecord,
  TileLot,
  TileProduct,
  UserProfile,
} from '@/types/domain';

const staffSalesA: UserProfile = {
  id: 'sales-a',
  branch_id: 'branch-1',
  full_name: 'Nguyen Van A',
  email: 'nva@example.com',
  role: 'sales',
  monthly_sales_target: 100_000_000,
};

const staffSalesB: UserProfile = {
  id: 'sales-b',
  branch_id: 'branch-1',
  full_name: 'Tran Thi B',
  email: 'ttb@example.com',
  role: 'sales',
  monthly_sales_target: 80_000_000,
};

const staffManager: UserProfile = {
  id: 'mgr-1',
  branch_id: 'branch-1',
  full_name: 'Truong Chi Nhanh',
  email: 'mgr@example.com',
  role: 'branch_manager',
  monthly_sales_target: 0,
};

const monthlyTargets: MonthlySalesTarget[] = [
  {
    id: 'mt-branch-12',
    branch_id: 'branch-1',
    target_month: '2026-12',
    target_amount: 350_000_000,
  },
  {
    id: 'mt-a-12',
    branch_id: 'branch-1',
    target_month: '2026-12',
    sales_id: 'sales-a',
    target_amount: 150_000_000,
  },
];

const prodTileGroupI: TileProduct = {
  id: 'prod-1',
  sku: 'G6060-01',
  name: 'Gạch Marble 60x60',
  product_category: 'architectural_tile',
  product_group: 'I',
  unit_label: 'Thùng',
  size_label: '60x60',
  material: 'Porcelain',
  surface: 'Bóng kính',
  sqm_per_box: 1.44,
  pieces_per_box: 4,
  weight_kg_per_box: 28,
  retail_price: 250_000,
  contractor_price: 220_000,
  cost_price: 160_000,
};

const prodTileGroupIII: TileProduct = {
  id: 'prod-2',
  sku: 'G8080-03',
  name: 'Gạch Nhóm III 80x80',
  product_category: 'architectural_tile',
  product_group: 'III',
  unit_label: 'Thùng',
  size_label: '80x80',
  material: 'Granite',
  surface: 'Mờ nhám',
  sqm_per_box: 1.92,
  pieces_per_box: 3,
  weight_kg_per_box: 36,
  retail_price: 380_000,
  contractor_price: 340_000,
  cost_price: 240_000,
};

const prodSanitary: TileProduct = {
  id: 'prod-3',
  sku: 'TBVS-B01',
  name: 'Bồn cầu 1 khối men Nano',
  product_category: 'sanitary_ware',
  product_group: 'TBVS',
  unit_label: 'Bộ',
  size_label: '70x40x68 cm',
  material: 'Sứ vệ sinh',
  surface: 'Men nano',
  sqm_per_box: 1,
  pieces_per_box: 1,
  weight_kg_per_box: 42,
  retail_price: 3_500_000,
  contractor_price: 3_000_000,
  cost_price: 2_100_000,
};

const lots: TileLot[] = [
  {
    id: 'lot-1',
    branch_id: 'branch-1',
    product_id: 'prod-1',
    lot_code: 'LOT-I-01',
    shade_tone: 'A1',
    qty_on_hand: 50,
    qty_reserved: 5,
  },
  {
    id: 'lot-2',
    branch_id: 'branch-1',
    product_id: 'prod-2',
    lot_code: 'LOT-III-01',
    shade_tone: 'B1',
    qty_on_hand: 30,
    qty_reserved: 0,
  },
  {
    id: 'lot-3',
    branch_id: 'branch-1',
    product_id: 'prod-3',
    lot_code: 'LOT-TBVS-01',
    shade_tone: 'Trắng',
    qty_on_hand: 10,
    qty_reserved: 2,
  },
];

const orders: Order[] = [
  {
    id: 'ord-1',
    branch_id: 'branch-1',
    order_code: 'DH-2612-001',
    customer_name: 'CH Minh Phat',
    customer_phone: '0909111222',
    delivery_address: 'Thu Duc',
    sales_id: 'sales-a',
    sales_name: 'Nguyen Van A',
    status: 'delivered',
    source: 'manual',
    invoice_type: 'store',
    total_amount: 5_200_000, // 10 * 220k + 1 * 3,000k
    deposit_amount: 1_000_000,
    paid_amount: 5_200_000,
    total_weight_kg: 322,
    created_at: '2026-12-05T09:00:00Z',
    items: [
      {
        id: 'oi-1',
        product_id: 'prod-1',
        lot_id: 'lot-1',
        qty_boxes: 10,
        unit_price: 220_000,
        line_total: 2_200_000,
        item_type: 'normal',
      },
      {
        id: 'oi-2',
        product_id: 'prod-3',
        lot_id: 'lot-3',
        qty_boxes: 1,
        unit_price: 3_000_000,
        line_total: 3_000_000,
        item_type: 'normal',
      },
      {
        id: 'oi-3-brk',
        product_id: 'prod-1',
        lot_id: 'lot-1',
        qty_boxes: 1,
        unit_price: 0,
        line_total: 0,
        item_type: 'breakage_replacement',
      },
    ],
  },
  {
    id: 'ord-2-nov',
    branch_id: 'branch-1',
    order_code: 'DH-2611-002',
    customer_name: 'CH Hung Thinh',
    customer_phone: '0909333444',
    delivery_address: 'Quan 9',
    sales_id: 'sales-b',
    sales_name: 'Tran Thi B',
    status: 'delivered',
    source: 'manual',
    invoice_type: 'store',
    total_amount: 3_400_000,
    deposit_amount: 0,
    paid_amount: 3_400_000,
    total_weight_kg: 360,
    created_at: '2026-11-20T10:00:00Z',
    items: [
      {
        id: 'oi-4',
        product_id: 'prod-2',
        lot_id: 'lot-2',
        qty_boxes: 10,
        unit_price: 340_000,
        line_total: 3_400_000,
        item_type: 'normal',
      },
    ],
  },
  {
    id: 'ord-3-cancelled',
    branch_id: 'branch-1',
    order_code: 'DH-2612-003',
    customer_name: 'CH Huy',
    customer_phone: '0909555666',
    delivery_address: 'Binh Thanh',
    sales_id: 'sales-a',
    sales_name: 'Nguyen Van A',
    status: 'cancelled',
    source: 'manual',
    invoice_type: 'consumer',
    total_amount: 9_999_000,
    deposit_amount: 0,
    paid_amount: 0,
    total_weight_kg: 100,
    created_at: '2026-12-06T10:00:00Z',
    items: [],
  },
];

const returns: ReturnRecord[] = [
  {
    id: 'ret-1',
    branch_id: 'branch-1',
    order_id: 'ord-1',
    order_code: 'DH-2612-001',
    product_id: 'prod-1',
    lot_id: 'lot-1',
    qty_boxes: 2,
    original_value: 440_000,
    refund_amount_80: 352_000,
    profit_fee_20: 88_000,
    note: 'Khach tra du 2 thung',
    created_at: '2026-12-06T12:00:00Z',
  },
];

const cashflow: CashflowTransaction[] = [
  {
    id: 'cf-1',
    branch_id: 'branch-1',
    direction: 'in',
    category: 'Thu nợ đơn hàng',
    payment_method: 'bank_transfer',
    amount: 5_200_000,
    order_id: 'ord-1',
    note: 'CH Minh Phat CK thanh toan',
    tx_date: '2026-12-05',
  },
  {
    id: 'cf-2',
    branch_id: 'branch-1',
    direction: 'out',
    category: 'Chi phí vận hành',
    payment_method: 'cash',
    amount: 450_000,
    note: 'Do dau xe tai giao hang',
    tx_date: '2026-12-05',
  },
  {
    id: 'cf-3-nov',
    branch_id: 'branch-1',
    direction: 'in',
    category: 'Thu nợ đơn hàng',
    payment_method: 'cash',
    amount: 3_400_000,
    order_id: 'ord-2-nov',
    note: 'Thu tien mat thang 11',
    tx_date: '2026-11-20',
  },
];

const expenses: BranchExpense[] = [
  {
    id: 'exp-1',
    branch_id: 'branch-1',
    expense_type: 'delivery_fuel',
    amount: 450_000,
    description: 'Do dau xe tai giao hang',
    expense_date: '2026-12-05',
  },
];

describe('report-exporter', () => {
  it('resolves monthly and yearly targets for staff and branch with monthly overrides', () => {
    expect(resolvePeriodTargetForStaff(staffSalesA, 'month', '2026', 12, monthlyTargets)).toBe(
      150_000_000
    );
    expect(resolvePeriodTargetForStaff(staffSalesA, 'month', '2026', 11, monthlyTargets)).toBe(
      100_000_000
    );
    // 11 default months * 100M + Dec override 150M = 1,250M
    expect(resolvePeriodTargetForStaff(staffSalesA, 'year', '2026', 1, monthlyTargets)).toBe(
      1_250_000_000
    );

    expect(
      resolvePeriodTargetForBranch(
        200_000_000,
        [staffSalesA, staffSalesB],
        'month',
        '2026',
        12,
        monthlyTargets
      )
    ).toBe(350_000_000);
    // Fallback when defaultBranchTarget is 0 uses sum of staff targets (180M) for non-overridden months
    expect(
      resolvePeriodTargetForBranch(
        0,
        [staffSalesA, staffSalesB],
        'year',
        '2026',
        1,
        monthlyTargets
      )
    ).toBe(11 * 180_000_000 + 350_000_000);
  });

  it('builds a 3-sheet Excel workbook for a selected month with accurate group revenue, cashflow, and inventory', () => {
    const wb = buildBranchReportWorkbook({
      branchName: 'Kho Thủ Đức',
      branchCode: 'CN-HCM-TD',
      periodMode: 'month',
      selectedYear: '2026',
      selectedMonth: '12',
      staffList: [staffManager, staffSalesA, staffSalesB],
      products: [prodTileGroupI, prodTileGroupIII, prodSanitary],
      lots,
      orders,
      returns,
      expenses,
      cashflow,
      monthlySalesTargets: monthlyTargets,
      defaultBranchTarget: 250_000_000,
    });

    expect(wb.SheetNames).toEqual([
      'Doanh so NVKD theo nhom hang',
      'Dong tien chi nhanh',
      'Ton kho & Hang da ban',
    ]);

    // Verify Sheet 1: NVKD breakdown across groups I..V and TBVS
    const s1 = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets['Doanh so NVKD theo nhom hang'], {
      header: 1,
    });
    const rowManager = s1.find((r) => r[0] === 'Truong Chi Nhanh');
    expect(rowManager).toBeDefined();

    const rowSalesA = s1.find((r) => r[0] === 'Nguyen Van A')!;
    expect(rowSalesA).toBeDefined();
    expect(rowSalesA[2]).toBe(150_000_000); // Override target Dec 2026
    expect(rowSalesA[3]).toBe(1); // 1 non-cancelled order in Dec 2026
    expect(rowSalesA[4]).toBe(10); // Group I qty (excludes breakage_replacement!)
    expect(rowSalesA[5]).toBe(2_200_000); // Group I revenue
    expect(rowSalesA[14]).toBe(1); // TBVS qty
    expect(rowSalesA[15]).toBe(3_000_000); // TBVS revenue
    expect(rowSalesA[16]).toBe(11); // Total qty = 10 + 1
    expect(rowSalesA[17]).toBe(5_200_000); // Booked total
    expect(rowSalesA[18]).toBe(4_760_000); // Realized = 5,200k - 440k return

    const totalRow = s1[s1.length - 1];
    expect(totalRow[0]).toBe('TỔNG TOÀN CHI NHÁNH');
    expect(totalRow[2]).toBe(350_000_000); // Branch Dec override
    expect(totalRow[18]).toBe(4_760_000);

    // Verify Sheet 2: Cashflow summary row for Dec only (excludes Nov 3.4M)
    const s2 = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets['Dong tien chi nhanh'], {
      header: 1,
    });
    expect(s2[1]).toEqual([
      'Tổng Thu (VNĐ)',
      5_200_000,
      'Tổng Chi (VNĐ)',
      450_000,
      'Dòng tiền thuần (VNĐ)',
      4_750_000,
    ]);
    expect(s2[2]).toEqual(['Tổng Chi phí vận hành kỳ (VNĐ)', 450_000]);

    // Verify Sheet 3: Stock & Sold items for Dec
    const s3 = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets['Ton kho & Hang da ban'], {
      header: 1,
    });
    const prod1Row = s3.find((r) => r[0] === 'G6060-01')!;
    expect(prod1Row[2]).toBe('Gạch kiến trúc');
    expect(prod1Row[3]).toBe('Nhóm I');
    expect(prod1Row[8]).toBe(50); // onHand
    expect(prod1Row[9]).toBe(5); // reserved
    expect(prod1Row[10]).toBe(45); // available
    expect(prod1Row[11]).toBe(50 * 160_000); // Stock cost value
    expect(prod1Row[12]).toBe(50 * 220_000); // Stock sale value (store price)
    expect(prod1Row[13]).toBe(8); // Sold qty = 10 - 2 returned
    expect(prod1Row[14]).toBe(1_760_000); // Sold rev = 2,200k - 440k
    expect(prod1Row[15]).toBe(8 * 160_000); // Sold cost

    const sanitaryRow = s3.find((r) => r[0] === 'TBVS-B01')!;
    expect(sanitaryRow[2]).toBe('Thiết bị vệ sinh');
    expect(sanitaryRow[3]).toBe('Thiết bị vệ sinh');
    expect(sanitaryRow[4]).toBe('Bộ');
    expect(sanitaryRow[13]).toBe(1);
    expect(sanitaryRow[14]).toBe(3_000_000);
  });

  it('aggregates across the entire year when periodMode is year', () => {
    const wbYear = buildBranchReportWorkbook({
      branchName: 'Kho Thủ Đức',
      branchCode: 'CN-HCM-TD',
      periodMode: 'year',
      selectedYear: '2026',
      selectedMonth: '1',
      staffList: [staffManager, staffSalesA, staffSalesB],
      products: [prodTileGroupI, prodTileGroupIII, prodSanitary],
      lots,
      orders,
      returns,
      expenses,
      cashflow,
      monthlySalesTargets: monthlyTargets,
      defaultBranchTarget: 200_000_000,
    });

    const s2 = XLSX.utils.sheet_to_json<unknown[]>(wbYear.Sheets['Dong tien chi nhanh'], {
      header: 1,
    });
    // Year total includes Nov +3.4M and Dec +5.2M = 8.6M in, 450k out
    expect(s2[1]).toEqual([
      'Tổng Thu (VNĐ)',
      8_600_000,
      'Tổng Chi (VNĐ)',
      450_000,
      'Dòng tiền thuần (VNĐ)',
      8_150_000,
    ]);

    const s1 = XLSX.utils.sheet_to_json<unknown[]>(
      wbYear.Sheets['Doanh so NVKD theo nhom hang'],
      { header: 1 }
    );
    const totalRow = s1[s1.length - 1];
    expect(totalRow[3]).toBe(2); // Both Nov & Dec non-cancelled orders
    expect(totalRow[8]).toBe(10); // Group III qty from Nov order
    expect(totalRow[9]).toBe(3_400_000); // Group III rev from Nov order
  });

  it('includes anyone who generated sales orders in Sheet 1 regardless of role', () => {
    const warehouseStaff: UserProfile = {
      id: 'wh-1',
      branch_id: 'branch-1',
      full_name: 'Thu Kho Ban Hang',
      email: 'wh@example.com',
      role: 'warehouse',
      monthly_sales_target: 0,
    };

    const customOrders: Order[] = [
      {
        id: 'ord-wh',
        branch_id: 'branch-1',
        order_code: 'DH-WH-01',
        customer_name: 'CH Thu Duc',
        customer_phone: '0909000999',
        delivery_address: 'Thu Duc',
        sales_id: 'wh-1',
        sales_name: 'Thu Kho Ban Hang',
        status: 'delivered',
        source: 'manual',
        total_amount: 9_585_000,
        deposit_amount: 0,
        paid_amount: 9_585_000,
        total_weight_kg: 500,
        created_at: '2026-12-07T08:00:00Z',
        items: [
          {
            id: 'oi-wh',
            product_id: 'prod-1',
            lot_id: 'lot-1',
            qty_boxes: 27,
            unit_price: 355_000,
            line_total: 9_585_000,
            item_type: 'normal',
          },
        ],
      },
    ];

    const wb = buildBranchReportWorkbook({
      branchName: 'Kho Thủ Đức',
      branchCode: 'CN-HCM-TD',
      periodMode: 'month',
      selectedYear: '2026',
      selectedMonth: '12',
      staffList: [staffManager, warehouseStaff],
      products: [prodTileGroupI],
      lots,
      orders: customOrders,
      returns: [],
      expenses: [],
      cashflow: [],
      monthlySalesTargets: [],
      defaultBranchTarget: 0,
    });

    const s1 = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets['Doanh so NVKD theo nhom hang'], {
      header: 1,
    });
    const whRow = s1.find((r) => r[0] === 'Thu Kho Ban Hang');
    expect(whRow).toBeDefined();
    expect(whRow![3]).toBe(1);
    expect(whRow![4]).toBe(27);
    expect(whRow![5]).toBe(9_585_000);
    expect(whRow![17]).toBe(9_585_000);
    expect(whRow![18]).toBe(9_585_000);
  });
});
