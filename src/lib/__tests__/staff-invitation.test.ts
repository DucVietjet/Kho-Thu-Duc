import { beforeEach, describe, expect, it, vi } from 'vitest';

const { rpcMock, fromMock } = vi.hoisted(() => ({
  rpcMock: vi.fn(),
  fromMock: vi.fn(),
}));

vi.mock('@/lib/supabase/client', () => ({
  createClient: () => ({
    rpc: rpcMock,
    from: fromMock,
  }),
  isSupabaseConfigured: () => true,
}));

import {
  addOrInviteBranchStaff,
  deleteStaffInvitation,
} from '../supabase/data-service';

describe('addOrInviteBranchStaff & deleteStaffInvitation', () => {
  beforeEach(() => {
    rpcMock.mockReset();
    fromMock.mockReset();
  });

  it('rejects empty name or malformed email before calling Supabase', async () => {
    await expect(
      addOrInviteBranchStaff({
        branchId: 'br-1',
        actorId: 'mgr-1',
        full_name: '   ',
        email: 'nv@example.com',
        role: 'sales',
      })
    ).rejects.toThrow('họ và tên');

    await expect(
      addOrInviteBranchStaff({
        branchId: 'br-1',
        actorId: 'mgr-1',
        full_name: 'Nguyễn Văn An',
        email: 'not-an-email',
        role: 'sales',
      })
    ).rejects.toThrow('email Google');

    expect(rpcMock).not.toHaveBeenCalled();
  });

  it('normalizes email and role-specific fields when calling add_or_invite_branch_staff RPC', async () => {
    rpcMock.mockResolvedValue({
      data: { status: 'invited', id: 'inv-1', email: 'nvkd@gmail.com' },
      error: null,
    });

    const res = await addOrInviteBranchStaff({
      branchId: 'br-1',
      actorId: 'mgr-1',
      full_name: '  Lê Minh  ',
      email: '  NVKD@GMAIL.COM ',
      role: 'warehouse',
      phone: '0901234567',
      monthly_sales_target: 500000000,
      vehicle_plate: '51C-999.99',
      vehicle_capacity_kg: 2500,
    });

    expect(rpcMock).toHaveBeenCalledWith('add_or_invite_branch_staff', {
      p_branch_id: 'br-1',
      p_actor_id: 'mgr-1',
      p_email: 'nvkd@gmail.com',
      p_full_name: 'Lê Minh',
      p_role: 'warehouse',
      p_phone: '0901234567',
      p_monthly_sales_target: 0,
      p_vehicle_plate: null,
      p_vehicle_capacity_kg: 1500,
      p_invitation_id: null,
    });
    expect(res).toEqual({
      status: 'invited',
      id: 'inv-1',
      email: 'nvkd@gmail.com',
    });
  });

  it('activates an existing pending user_profiles record directly when RPC is not yet installed (PGRST202)', async () => {
    rpcMock.mockResolvedValue({
      data: null,
      error: { code: 'PGRST202', message: 'Could not find function add_or_invite_branch_staff' },
    });

    const updatePayloads: Array<Record<string, unknown>> = [];
    fromMock.mockImplementation((table: string) => {
      if (table !== 'user_profiles') {
        throw new Error(`Unexpected table ${table}`);
      }
      return {
        select: () => ({
          ilike: () => ({
            maybeSingle: () =>
              Promise.resolve({
                data: {
                  id: 'user-pending-1',
                  branch_id: null,
                  full_name: 'Old Name',
                  email: 'driver1@gmail.com',
                  role: 'pending',
                  monthly_sales_target: 0,
                  is_active: true,
                },
                error: null,
              }),
          }),
        }),
        update: (payload: Record<string, unknown>) => {
          updatePayloads.push(payload);
          return {
            eq: () => ({
              select: () => ({
                single: () =>
                  Promise.resolve({
                    data: {
                      id: 'user-pending-1',
                      branch_id: 'br-1',
                      full_name: 'Tài Xế Hùng',
                      email: 'driver1@gmail.com',
                      phone: '0988777666',
                      role: 'driver',
                      monthly_sales_target: 0,
                      vehicle_plate: '51C-888.88',
                      vehicle_capacity_kg: 2000,
                      is_active: true,
                    },
                    error: null,
                  }),
              }),
            }),
          };
        },
      };
    });

    const res = await addOrInviteBranchStaff({
      branchId: 'br-1',
      actorId: 'mgr-1',
      full_name: 'Tài Xế Hùng',
      email: 'driver1@gmail.com',
      role: 'driver',
      phone: '0988777666',
      vehicle_plate: '51C-888.88',
      vehicle_capacity_kg: 2000,
    });

    expect(res).toEqual({
      status: 'activated',
      id: 'user-pending-1',
      email: 'driver1@gmail.com',
    });
    expect(updatePayloads[0]).toMatchObject({
      branch_id: 'br-1',
      full_name: 'Tài Xế Hùng',
      role: 'driver',
      vehicle_plate: '51C-888.88',
      vehicle_capacity_kg: 2000,
      is_active: true,
    });
  });

  it('calls delete_staff_invitation RPC and falls back cleanly on PGRST202', async () => {
    rpcMock.mockResolvedValueOnce({ data: null, error: null });
    await deleteStaffInvitation('inv-1', 'mgr-1');
    expect(rpcMock).toHaveBeenCalledWith('delete_staff_invitation', {
      p_invitation_id: 'inv-1',
      p_actor_id: 'mgr-1',
    });

    rpcMock.mockResolvedValueOnce({
      data: null,
      error: { code: 'PGRST202', message: 'Could not find function delete_staff_invitation' },
    });
    const eqMock = vi.fn().mockResolvedValue({ error: null });
    fromMock.mockReturnValue({
      delete: () => ({
        eq: eqMock,
      }),
    });

    await deleteStaffInvitation('inv-2', 'mgr-1');
    expect(eqMock).toHaveBeenCalledWith('id', 'inv-2');
  });
});
