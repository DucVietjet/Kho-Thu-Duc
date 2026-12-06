import { beforeEach, describe, expect, it, vi } from 'vitest';

const { fromMock } = vi.hoisted(() => ({
  fromMock: vi.fn(),
}));

vi.mock('@/lib/supabase/client', () => ({
  createClient: () => ({
    from: fromMock,
  }),
  isSupabaseConfigured: () => true,
}));

import { bulkUpsertCustomers, bulkUpsertProducts } from '../supabase/data-service';

describe('bulkUpsertProducts', () => {
  beforeEach(() => {
    fromMock.mockReset();
  });

  it('patches only provided fields on existing SKUs without overwriting omitted prices/specs/URLs, and inserts new SKUs with defaults', async () => {
    const existingProduct = {
      id: 'prod-1',
      sku: 'G3060-VM01',
      name: 'Gạch Vân Mây 30x60',
      size_label: '30x60',
      material: 'Ceramic',
      surface: 'Bóng kiếng',
      sqm_per_box: 1.44,
      pieces_per_box: 8,
      weight_kg_per_box: 25,
      retail_price: 265000,
      contractor_price: 240000,
      image_url: 'https://cdn.example.com/vm01.jpg',
      external_ref_id: 'ERP-001',
      is_active: true,
    };

    const insertedNewProduct = {
      id: 'prod-2',
      sku: 'G8080-NEW',
      name: 'Gạch Mới 80x80',
      size_label: '80x80',
      material: 'Porcelain',
      surface: 'Bóng kiếng',
      sqm_per_box: 1.44,
      pieces_per_box: 4,
      weight_kg_per_box: 28.5,
      retail_price: 510000,
      contractor_price: 510000,
      image_url: null,
      external_ref_id: null,
      is_active: true,
    };

    const productUpdateCalls: Array<Record<string, unknown>> = [];
    const productInsertCalls: Array<Array<Record<string, unknown>>> = [];
    const costUpsertCalls: Array<Array<Record<string, unknown>>> = [];

    fromMock.mockImplementation((table: string) => {
      if (table === 'products') {
        return {
          select: () => Promise.resolve({ data: [existingProduct], error: null }),
          insert: (rows: Array<Record<string, unknown>>) => {
            productInsertCalls.push(rows);
            return {
              select: () => Promise.resolve({ data: [insertedNewProduct], error: null }),
            };
          },
          update: (patch: Record<string, unknown>) => {
            productUpdateCalls.push(patch);
            return {
              eq: () => ({
                select: () => ({
                  single: () =>
                    Promise.resolve({
                      data: { ...existingProduct, ...patch },
                      error: null,
                    }),
                }),
              }),
            };
          },
        };
      }

      if (table === 'product_costs') {
        return {
          select: () => ({
            in: () =>
              Promise.resolve({
                data: [{ product_id: 'prod-1', cost_price: 185000 }],
                error: null,
              }),
          }),
          upsert: (rows: Array<Record<string, unknown>>) => {
            costUpsertCalls.push(rows);
            return Promise.resolve({ error: null });
          },
        };
      }

      throw new Error(`Unexpected table ${table}`);
    });

    const result = await bulkUpsertProducts([
      { sku: 'g3060-vm01', retail_price: 279000 },
      { sku: 'G8080-NEW', name: 'Gạch Mới 80x80', size_label: '80x80', retail_price: 510000 },
    ]);

    expect(productUpdateCalls).toEqual([{ retail_price: 279000 }]);
    expect(productInsertCalls).toHaveLength(1);
    expect(productInsertCalls[0][0]).toMatchObject({
      sku: 'G8080-NEW',
      name: 'Gạch Mới 80x80',
      retail_price: 510000,
      contractor_price: 510000,
      weight_kg_per_box: 28.5,
    });
    expect(costUpsertCalls).toEqual([
      [
        expect.objectContaining({
          product_id: 'prod-2',
          cost_price: 0,
        }),
      ],
    ]);

    const updated = result.find((p) => p.sku === 'G3060-VM01');
    expect(updated?.retail_price).toBe(279000);
    expect(updated?.contractor_price).toBe(240000);
    expect(updated?.weight_kg_per_box).toBe(25);
    expect(updated?.image_url).toBe('https://cdn.example.com/vm01.jpg');
    expect(updated?.external_ref_id).toBe('ERP-001');
    expect(updated?.cost_price).toBe(185000);
  });
});

describe('bulkUpsertCustomers', () => {
  beforeEach(() => {
    fromMock.mockReset();
  });

  it('preserves existing address/assigned_sales_id/external_ref_id on partial updates and inserts new customers with uniform keys and zero debt_balance', async () => {
    const existingCustomer = {
      id: 'cust-1',
      branch_id: 'branch-1',
      name: 'Anh Minh',
      phone: '0909888777',
      address: '88 Đường 12, Thủ Đức',
      customer_type: 'contractor',
      assigned_sales_id: 'sales-1',
      debt_balance: 5000000,
      external_ref_id: 'CRM-99',
      created_at: '2026-12-01T00:00:00Z',
    };

    const insertedCustomer = {
      id: 'cust-2',
      branch_id: 'branch-1',
      name: 'Chị Lan',
      phone: '0911222333',
      address: null,
      customer_type: 'homeowner',
      assigned_sales_id: null,
      debt_balance: 0,
      external_ref_id: 'CRM-100',
      created_at: '2026-12-06T00:00:00Z',
    };

    const updateCalls: Array<Record<string, unknown>> = [];
    const insertCalls: Array<Array<Record<string, unknown>>> = [];

    fromMock.mockImplementation((table: string) => {
      if (table === 'customers') {
        return {
          select: () => ({
            eq: () => Promise.resolve({ data: [existingCustomer], error: null }),
          }),
          insert: (rows: Array<Record<string, unknown>>) => {
            insertCalls.push(rows);
            return {
              select: () => Promise.resolve({ data: [insertedCustomer], error: null }),
            };
          },
          update: (patch: Record<string, unknown>) => {
            updateCalls.push(patch);
            return {
              eq: () => ({
                select: () => ({
                  single: () =>
                    Promise.resolve({
                      data: { ...existingCustomer, ...patch },
                      error: null,
                    }),
                }),
              }),
            };
          },
        };
      }

      throw new Error(`Unexpected table ${table}`);
    });

    const result = await bulkUpsertCustomers('branch-1', [
      { name: 'Anh Minh (Cập nhật)', phone: '+84 909 888 777' },
      { name: 'Chị Lan', phone: '0911 222 333', external_ref_id: 'CRM-100' },
      { name: 'Anh Hùng', phone: '0988777666' },
    ]);

    expect(updateCalls).toEqual([{ name: 'Anh Minh (Cập nhật)' }]);
    expect(insertCalls).toHaveLength(1);
    expect(insertCalls[0]).toHaveLength(2);
    const firstKeys = Object.keys(insertCalls[0][0]).sort();
    const secondKeys = Object.keys(insertCalls[0][1]).sort();
    expect(firstKeys).toEqual(secondKeys);
    expect(insertCalls[0][0].debt_balance).toBe(0);
    expect(insertCalls[0][1].debt_balance).toBe(0);

    const updated = result.find((c) => c.id === 'cust-1');
    expect(updated?.address).toBe('88 Đường 12, Thủ Đức');
    expect(updated?.assigned_sales_id).toBe('sales-1');
    expect(updated?.external_ref_id).toBe('CRM-99');
    expect(updated?.debt_balance).toBe(5000000);
  });
});
