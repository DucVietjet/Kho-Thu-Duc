import { beforeEach, describe, expect, it, vi } from 'vitest';

const { rpcMock } = vi.hoisted(() => ({
  rpcMock: vi.fn(),
}));

vi.mock('@/lib/supabase/client', () => ({
  createClient: () => ({
    rpc: rpcMock,
  }),
  isSupabaseConfigured: () => true,
}));

import { driverAcceptOrderRpc, exportOrderRpc } from '../supabase/data-service';

describe('exportOrderRpc & driverAcceptOrderRpc (driver self-claim workflow)', () => {
  beforeEach(() => {
    rpcMock.mockReset();
  });

  it('calls confirm_warehouse_export with specific driverId when assigned', async () => {
    rpcMock.mockResolvedValue({ error: null });

    await exportOrderRpc('ord-1', 'wh-1', 'drv-1');

    expect(rpcMock).toHaveBeenCalledWith('confirm_warehouse_export', {
      p_order_id: 'ord-1',
      p_actor_id: 'wh-1',
      p_driver_id: 'drv-1',
    });
  });

  it('calls confirm_warehouse_export with null p_driver_id when exporting for driver self-claim', async () => {
    rpcMock.mockResolvedValue({ error: null });

    await exportOrderRpc('ord-2', 'wh-1', null);
    await exportOrderRpc('ord-3', 'wh-1', '   ');

    expect(rpcMock).toHaveBeenNthCalledWith(1, 'confirm_warehouse_export', {
      p_order_id: 'ord-2',
      p_actor_id: 'wh-1',
      p_driver_id: null,
    });
    expect(rpcMock).toHaveBeenNthCalledWith(2, 'confirm_warehouse_export', {
      p_order_id: 'ord-3',
      p_actor_id: 'wh-1',
      p_driver_id: null,
    });
  });

  it('calls driver_accept_order RPC cleanly and propagates DB errors', async () => {
    rpcMock.mockResolvedValueOnce({ error: null });
    await driverAcceptOrderRpc('ord-2', 'drv-2');

    expect(rpcMock).toHaveBeenCalledWith('driver_accept_order', {
      p_order_id: 'ord-2',
      p_driver_id: 'drv-2',
    });

    rpcMock.mockResolvedValueOnce({
      error: { message: 'Đơn hàng đã có tài xế khác nhận hoặc không ở trạng thái Chờ tài xế nhận' },
    });

    await expect(driverAcceptOrderRpc('ord-2', 'drv-3')).rejects.toThrow(
      'Đơn hàng đã có tài xế khác nhận'
    );
  });
});
