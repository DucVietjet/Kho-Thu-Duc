'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  Clock,
  Lock,
  Mail,
  Pencil,
  Phone,
  Search,
  ShieldAlert,
  Truck,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { formatVND } from '@/lib/demo-data';
import type { StaffProfilePatch } from '@/lib/supabase/data-service';
import { ROLE_LABELS, type UserProfile, type UserRole } from '@/types/domain';

interface StaffWorkspaceProps {
  staffList: UserProfile[];
  branchId?: string;
  currentUserId: string;
  onUpdateStaff: (id: string, patch: StaffProfilePatch) => Promise<void> | void;
}

type AssignableRole = Exclude<UserRole, 'pending'>;
type DirectoryFilter = 'all' | AssignableRole | 'inactive';

const ASSIGNABLE_ROLES: AssignableRole[] = [
  'sales',
  'warehouse',
  'driver',
  'branch_manager',
];

const FILTER_OPTIONS: { key: DirectoryFilter; label: string }[] = [
  { key: 'all', label: 'Tất cả' },
  { key: 'branch_manager', label: 'Trưởng CN' },
  { key: 'sales', label: 'NVKD' },
  { key: 'warehouse', label: 'Thủ kho' },
  { key: 'driver', label: 'Tài xế' },
  { key: 'inactive', label: 'Đã khóa' },
];

const ROLE_BADGE_CLASSES: Record<UserRole, string> = {
  branch_manager: 'bg-slate-900 text-white border-slate-900',
  sales: 'bg-blue-50 text-blue-800 border-blue-200',
  warehouse: 'bg-amber-50 text-amber-800 border-amber-200',
  driver: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  pending: 'bg-amber-100 text-amber-900 border-amber-300',
};

function getInitials(fullName: string): string {
  const cleaned = fullName.replace(/\([^)]*\)/g, '').trim();
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'NV';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function formatWeightKg(capacityKg?: number | null): string {
  if (capacityKg === undefined || capacityKg === null || capacityKg <= 0) {
    return 'Chưa cập nhật';
  }
  return `${new Intl.NumberFormat('vi-VN').format(capacityKg)} kg`;
}

function isStaffActive(user: UserProfile): boolean {
  return user.is_active !== false;
}

interface PendingUserCardProps {
  user: UserProfile;
  branchId?: string;
  onApprove: (id: string, patch: StaffProfilePatch) => Promise<void> | void;
}

function PendingUserCard({ user, branchId, onApprove }: PendingUserCardProps) {
  const [role, setRole] = useState<AssignableRole>('sales');
  const [phone, setPhone] = useState(user.phone || '');
  const [monthlyTarget, setMonthlyTarget] = useState(
    user.monthly_sales_target > 0 ? String(user.monthly_sales_target) : ''
  );
  const [vehiclePlate, setVehiclePlate] = useState(user.vehicle_plate || '');
  const [vehicleCapacityKg, setVehicleCapacityKg] = useState(
    user.vehicle_capacity_kg ? String(user.vehicle_capacity_kg) : ''
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const showTargetField = role === 'sales' || role === 'branch_manager';
  const showDriverFields = role === 'driver';
  const parsedTarget = Math.max(0, Number(monthlyTarget) || 0);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (showTargetField && monthlyTarget.trim() !== '' && Number(monthlyTarget) < 0) {
      setError('Chỉ tiêu doanh số không được nhỏ hơn 0.');
      return;
    }

    if (
      showDriverFields &&
      vehicleCapacityKg.trim() !== '' &&
      Number(vehicleCapacityKg) < 0
    ) {
      setError('Tải trọng xe không được nhỏ hơn 0.');
      return;
    }

    setSubmitting(true);
    try {
      const resolvedBranchId = branchId?.trim() || user.branch_id?.trim() || '';
      const patch: StaffProfilePatch = {
        ...(resolvedBranchId ? { branch_id: resolvedBranchId } : {}),
        role,
        phone: phone.trim() || null,
        is_active: true,
        monthly_sales_target: showTargetField ? parsedTarget : 0,
        vehicle_plate: showDriverFields ? vehiclePlate.trim() || null : null,
        vehicle_capacity_kg:
          showDriverFields && vehicleCapacityKg.trim() !== ''
            ? Math.max(0, Number(vehicleCapacityKg) || 0)
            : null,
      };
      await onApprove(user.id, patch);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể duyệt tài khoản này.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="bg-white border border-amber-300 rounded-xl p-4 space-y-4"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-lg bg-amber-100 border border-amber-300 text-amber-900 font-semibold text-sm flex items-center justify-center shrink-0">
            {getInitials(user.full_name)}
          </div>
          <div className="min-w-0">
            <div className="font-semibold text-slate-900 truncate">
              {user.full_name}
            </div>
            <div className="text-xs text-slate-600 flex items-center gap-1.5 truncate">
              <Mail className="w-3.5 h-3.5 shrink-0 text-slate-400" aria-hidden="true" />
              <span className="truncate">{user.email}</span>
            </div>
          </div>
        </div>

        <span className="inline-flex items-center gap-1.5 self-start sm:self-center px-2.5 py-1 rounded-md border text-xs font-medium bg-amber-100 text-amber-900 border-amber-300 shrink-0">
          <Clock className="w-3.5 h-3.5" aria-hidden="true" />
          Chờ duyệt quyền
        </span>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs"
        >
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="space-y-1">
          <label
            htmlFor={`pending-role-${user.id}`}
            className="block text-xs font-medium text-slate-700"
          >
            Vai trò phân công
          </label>
          <select
            id={`pending-role-${user.id}`}
            value={role}
            onChange={(e) => setRole(e.target.value as AssignableRole)}
            className="w-full min-h-[44px] px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 cursor-pointer"
          >
            {ASSIGNABLE_ROLES.map((r) => (
              <option key={r} value={r}>
                {ROLE_LABELS[r]}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1">
          <label
            htmlFor={`pending-phone-${user.id}`}
            className="block text-xs font-medium text-slate-700"
          >
            Số điện thoại
          </label>
          <input
            id={`pending-phone-${user.id}`}
            type="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="0901234567"
            className="w-full min-h-[44px] px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 font-mono tabular-nums"
          />
        </div>

        {showTargetField && (
          <div className="space-y-1 sm:col-span-2 lg:col-span-2">
            <label
              htmlFor={`pending-target-${user.id}`}
              className="block text-xs font-medium text-slate-700"
            >
              Chỉ tiêu doanh số tháng (VNĐ)
            </label>
            <div className="flex flex-col sm:flex-row sm:items-center gap-2">
              <input
                id={`pending-target-${user.id}`}
                type="number"
                min={0}
                step={1000000}
                value={monthlyTarget}
                onChange={(e) => setMonthlyTarget(e.target.value)}
                placeholder="500000000"
                className="w-full min-h-[44px] px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 font-mono tabular-nums"
              />
              <span className="text-xs text-slate-600 font-mono tabular-nums shrink-0">
                {formatVND(parsedTarget)}
              </span>
            </div>
          </div>
        )}

        {showDriverFields && (
          <>
            <div className="space-y-1">
              <label
                htmlFor={`pending-plate-${user.id}`}
                className="block text-xs font-medium text-slate-700"
              >
                Biển số xe
              </label>
              <input
                id={`pending-plate-${user.id}`}
                type="text"
                value={vehiclePlate}
                onChange={(e) => setVehiclePlate(e.target.value)}
                placeholder="51C-123.45"
                className="w-full min-h-[44px] px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 font-mono tabular-nums"
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor={`pending-capacity-${user.id}`}
                className="block text-xs font-medium text-slate-700"
              >
                Tải trọng tối đa (kg)
              </label>
              <input
                id={`pending-capacity-${user.id}`}
                type="number"
                min={0}
                step={100}
                value={vehicleCapacityKg}
                onChange={(e) => setVehicleCapacityKg(e.target.value)}
                placeholder="1500"
                className="w-full min-h-[44px] px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 font-mono tabular-nums"
              />
            </div>
          </>
        )}
      </div>

      <div className="flex justify-end">
        <button
          type="submit"
          disabled={submitting}
          className="w-full sm:w-auto min-h-[44px] px-5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <UserCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{submitting ? 'Đang kích hoạt...' : 'Duyệt & Kích hoạt'}</span>
        </button>
      </div>
    </form>
  );
}

interface StaffEditModalProps {
  user: UserProfile;
  isSelf: boolean;
  onClose: () => void;
  onSave: (id: string, patch: StaffProfilePatch) => Promise<void> | void;
}

function StaffEditModal({ user, isSelf, onClose, onSave }: StaffEditModalProps) {
  const initialRole: AssignableRole =
    user.role === 'pending' ? 'sales' : user.role;

  const [role, setRole] = useState<AssignableRole>(initialRole);
  const [phone, setPhone] = useState(user.phone || '');
  const [monthlyTarget, setMonthlyTarget] = useState(
    user.monthly_sales_target ? String(user.monthly_sales_target) : '0'
  );
  const [vehiclePlate, setVehiclePlate] = useState(user.vehicle_plate || '');
  const [vehicleCapacityKg, setVehicleCapacityKg] = useState(
    user.vehicle_capacity_kg ? String(user.vehicle_capacity_kg) : ''
  );
  const [isActive, setIsActive] = useState<boolean>(isStaffActive(user));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose, saving]);

  const showTargetField = role === 'sales' || role === 'branch_manager';
  const showDriverFields = role === 'driver';
  const parsedTarget = Math.max(0, Number(monthlyTarget) || 0);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (showTargetField && monthlyTarget.trim() !== '' && Number(monthlyTarget) < 0) {
      setError('Chỉ tiêu doanh số không được nhỏ hơn 0.');
      return;
    }

    if (
      showDriverFields &&
      vehicleCapacityKg.trim() !== '' &&
      Number(vehicleCapacityKg) < 0
    ) {
      setError('Tải trọng xe không được nhỏ hơn 0.');
      return;
    }

    setSaving(true);
    try {
      const patch: StaffProfilePatch = {
        role: isSelf ? user.role : role,
        phone: phone.trim() || null,
        is_active: isSelf ? true : isActive,
        monthly_sales_target: showTargetField ? parsedTarget : 0,
        vehicle_plate: showDriverFields ? vehiclePlate.trim() || null : null,
        vehicle_capacity_kg:
          showDriverFields && vehicleCapacityKg.trim() !== ''
            ? Math.max(0, Number(vehicleCapacityKg) || 0)
            : null,
      };
      await onSave(user.id, patch);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể lưu thay đổi hồ sơ.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={() => {
        if (!saving) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="staff-edit-modal-title"
        onClick={(e) => e.stopPropagation()}
        className="bg-white w-full sm:max-w-lg rounded-t-xl sm:rounded-xl border border-slate-200 max-h-[90vh] flex flex-col overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h3
              id="staff-edit-modal-title"
              className="text-base font-bold text-slate-900 truncate"
            >
              Chỉnh sửa hồ sơ nhân sự
            </h3>
            <p className="text-xs text-slate-600 truncate mt-0.5">
              {user.full_name} ({user.email})
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            aria-label="Đóng hộp thoại"
            className="min-h-[44px] min-w-[44px] rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 flex items-center justify-center cursor-pointer disabled:opacity-50"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 overflow-y-auto">
          {error && (
            <div
              role="alert"
              className="flex items-start gap-2 p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs"
            >
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          <div className="space-y-1">
            <label
              htmlFor="edit-staff-role"
              className="block text-xs font-medium text-slate-700"
            >
              Vai trò
            </label>
            <select
              id="edit-staff-role"
              value={role}
              disabled={isSelf}
              onChange={(e) => setRole(e.target.value as AssignableRole)}
              className="w-full min-h-[44px] px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 cursor-pointer disabled:bg-slate-100 disabled:text-slate-600 disabled:cursor-not-allowed"
            >
              {ASSIGNABLE_ROLES.map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABELS[r]}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label
              htmlFor="edit-staff-phone"
              className="block text-xs font-medium text-slate-700"
            >
              Số điện thoại
            </label>
            <input
              id="edit-staff-phone"
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="0901234567"
              className="w-full min-h-[44px] px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 font-mono tabular-nums"
            />
          </div>

          {showTargetField && (
            <div className="space-y-1">
              <label
                htmlFor="edit-staff-target"
                className="block text-xs font-medium text-slate-700"
              >
                Chỉ tiêu doanh số tháng (VNĐ)
              </label>
              <input
                id="edit-staff-target"
                type="number"
                min={0}
                step={1000000}
                value={monthlyTarget}
                onChange={(e) => setMonthlyTarget(e.target.value)}
                className="w-full min-h-[44px] px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 font-mono tabular-nums"
              />
              <p className="text-xs text-slate-500 font-mono tabular-nums">
                Hiển thị: {formatVND(parsedTarget)}
              </p>
            </div>
          )}

          {showDriverFields && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label
                  htmlFor="edit-staff-plate"
                  className="block text-xs font-medium text-slate-700"
                >
                  Biển số xe
                </label>
                <input
                  id="edit-staff-plate"
                  type="text"
                  value={vehiclePlate}
                  onChange={(e) => setVehiclePlate(e.target.value)}
                  placeholder="51C-123.45"
                  className="w-full min-h-[44px] px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 font-mono tabular-nums"
                />
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="edit-staff-capacity"
                  className="block text-xs font-medium text-slate-700"
                >
                  Tải trọng tối đa (kg)
                </label>
                <input
                  id="edit-staff-capacity"
                  type="number"
                  min={0}
                  step={100}
                  value={vehicleCapacityKg}
                  onChange={(e) => setVehicleCapacityKg(e.target.value)}
                  placeholder="1500"
                  className="w-full min-h-[44px] px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 font-mono tabular-nums"
                />
              </div>
            </div>
          )}

          <div className="space-y-2 pt-1">
            <span className="block text-xs font-medium text-slate-700">
              Trạng thái tài khoản
            </span>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={isSelf}
                onClick={() => setIsActive(true)}
                className={`min-h-[44px] px-3 rounded-lg border text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:cursor-not-allowed ${
                  isActive
                    ? 'bg-emerald-50 border-emerald-500 text-emerald-800'
                    : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                }`}
              >
                <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Đang hoạt động</span>
              </button>

              <button
                type="button"
                disabled={isSelf}
                onClick={() => setIsActive(false)}
                className={`min-h-[44px] px-3 rounded-lg border text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                  !isActive
                    ? 'bg-red-50 border-red-500 text-red-800'
                    : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                }`}
              >
                <Lock className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Khóa tài khoản</span>
              </button>
            </div>
            {isSelf && (
              <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Bạn không thể tự thay đổi vai trò hoặc tự khóa tài khoản đang đăng nhập.</span>
              </p>
            )}
          </div>

          <div className="pt-2 border-t border-slate-200 flex flex-col-reverse sm:flex-row justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="w-full sm:w-auto min-h-[44px] px-4 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-medium text-sm cursor-pointer disabled:opacity-50"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={saving}
              className="w-full sm:w-auto min-h-[44px] px-5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-semibold text-sm cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {saving ? 'Đang lưu...' : 'Lưu thay đổi'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default function StaffWorkspace({
  staffList,
  branchId,
  currentUserId,
  onUpdateStaff,
}: StaffWorkspaceProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<DirectoryFilter>('all');
  const [editingUser, setEditingUser] = useState<UserProfile | null>(null);

  const pendingUsers = useMemo(
    () => staffList.filter((u) => u.role === 'pending'),
    [staffList]
  );

  const directoryUsers = useMemo(
    () => staffList.filter((u) => u.role !== 'pending'),
    [staffList]
  );

  const filterCounts = useMemo(() => {
    const counts: Record<DirectoryFilter, number> = {
      all: directoryUsers.length,
      branch_manager: 0,
      sales: 0,
      warehouse: 0,
      driver: 0,
      inactive: 0,
    };

    for (const user of directoryUsers) {
      if (user.role !== 'pending') {
        counts[user.role] += 1;
      }
      if (!isStaffActive(user)) {
        counts.inactive += 1;
      }
    }
    return counts;
  }, [directoryUsers]);

  const filteredDirectory = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return directoryUsers
      .filter((user) => {
        if (roleFilter === 'inactive') {
          if (isStaffActive(user)) return false;
        } else if (roleFilter !== 'all') {
          if (user.role !== roleFilter) return false;
        }

        if (!q) return true;
        return (
          user.full_name.toLowerCase().includes(q) ||
          user.email.toLowerCase().includes(q) ||
          (user.phone || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const aActive = isStaffActive(a) ? 0 : 1;
        const bActive = isStaffActive(b) ? 0 : 1;
        if (aActive !== bActive) return aActive - bActive;
        return a.full_name.localeCompare(b.full_name, 'vi');
      });
  }, [directoryUsers, roleFilter, searchQuery]);

  const activeCount = directoryUsers.length - filterCounts.inactive;

  const renderRoleMetric = (user: UserProfile) => {
    if (user.role === 'sales' || user.role === 'branch_manager') {
      return (
        <div className="space-y-0.5">
          <div className="text-xs text-slate-500">Chỉ tiêu tháng</div>
          <div className="text-sm font-semibold text-slate-900 font-mono tabular-nums">
            {formatVND(user.monthly_sales_target || 0)}
          </div>
        </div>
      );
    }

    if (user.role === 'driver') {
      return (
        <div className="space-y-0.5">
          <div className="text-xs text-slate-500 flex items-center gap-1">
            <Truck className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
            <span>Phương tiện giao hàng</span>
          </div>
          <div className="text-sm font-medium text-slate-900 font-mono tabular-nums">
            {user.vehicle_plate || 'Chưa có biển số'}
          </div>
          <div className="text-xs text-slate-600 font-mono tabular-nums">
            Tải trọng: {formatWeightKg(user.vehicle_capacity_kg)}
          </div>
        </div>
      );
    }

    return <span className="text-xs text-slate-500">Theo phân quyền kho</span>;
  };

  return (
    <div className="space-y-6">
      {/* Thống kê tổng quan nhân sự */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="bg-white border border-slate-200 rounded-xl p-3.5">
          <div className="text-xs text-slate-500">Nhân sự chính thức</div>
          <div className="text-xl font-bold text-slate-900 mt-0.5 font-mono tabular-nums">
            {directoryUsers.length}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-3.5">
          <div className="text-xs text-slate-500">Đang hoạt động</div>
          <div className="text-xl font-bold text-emerald-700 mt-0.5 font-mono tabular-nums">
            {activeCount}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-3.5">
          <div className="text-xs text-slate-500">Chờ duyệt quyền</div>
          <div className="text-xl font-bold text-amber-700 mt-0.5 font-mono tabular-nums">
            {pendingUsers.length}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-3.5">
          <div className="text-xs text-slate-500">Đã khóa</div>
          <div className="text-xl font-bold text-red-700 mt-0.5 font-mono tabular-nums">
            {filterCounts.inactive}
          </div>
        </div>
      </div>

      {/* Khối 1: Tài khoản chờ duyệt */}
      {pendingUsers.length > 0 && (
        <section
          aria-labelledby="pending-staff-heading"
          className="bg-amber-50/60 border border-amber-300 rounded-xl p-4 sm:p-5 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-lg bg-amber-100 border border-amber-300 text-amber-900 flex items-center justify-center shrink-0">
                <UserCheck className="w-5 h-5" aria-hidden="true" />
              </div>
              <div>
                <h2
                  id="pending-staff-heading"
                  className="text-base font-bold text-slate-900"
                >
                  Tài khoản chờ duyệt
                </h2>
                <p className="text-xs text-slate-600">
                  Phân công vai trò và thiết lập định mức trước khi kích hoạt truy cập chi nhánh.
                </p>
              </div>
            </div>

            <span className="px-2.5 py-1 rounded-md border border-amber-300 bg-white text-amber-900 text-xs font-semibold font-mono tabular-nums">
              {pendingUsers.length} tài khoản
            </span>
          </div>

          <div className="space-y-3">
            {pendingUsers.map((user) => (
              <PendingUserCard
                key={user.id}
                user={user}
                branchId={branchId}
                onApprove={onUpdateStaff}
              />
            ))}
          </div>
        </section>
      )}

      {/* Khối 2: Danh sách nhân sự chi nhánh */}
      <section
        aria-labelledby="staff-directory-heading"
        className="space-y-4"
      >
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-lg bg-slate-100 border border-slate-200 text-slate-700 flex items-center justify-center shrink-0">
                <Users className="w-5 h-5" aria-hidden="true" />
              </div>
              <div>
                <h2
                  id="staff-directory-heading"
                  className="text-base font-bold text-slate-900"
                >
                  Danh sách nhân sự chi nhánh
                </h2>
                <p className="text-xs text-slate-500">
                  Cập nhật vai trò, số điện thoại, chỉ tiêu doanh số và phương tiện giao hàng.
                </p>
              </div>
            </div>

            <div className="relative w-full sm:w-80">
              <Search
                className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm theo tên, email, số điện thoại..."
                aria-label="Tìm nhân sự theo tên, email hoặc số điện thoại"
                className="w-full min-h-[44px] pl-9 pr-10 rounded-lg border border-slate-300 bg-white text-sm text-slate-900"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Xóa từ khóa tìm kiếm"
                  className="absolute right-0 top-0 min-h-[44px] min-w-[44px] flex items-center justify-center text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>

          <div
            role="group"
            aria-label="Lọc nhân sự theo vai trò"
            className="flex flex-wrap gap-2"
          >
            {FILTER_OPTIONS.map((opt) => {
              const selected = roleFilter === opt.key;
              return (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setRoleFilter(opt.key)}
                  aria-pressed={selected}
                  className={`min-h-[44px] px-3.5 rounded-lg border text-sm font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                    selected
                      ? 'bg-slate-900 border-slate-900 text-white'
                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <span>{opt.label}</span>
                  <span
                    className={`text-xs font-mono tabular-nums ${
                      selected ? 'text-slate-300' : 'text-slate-500'
                    }`}
                  >
                    ({filterCounts[opt.key]})
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {filteredDirectory.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-2">
            <Users className="w-8 h-8 text-slate-400 mx-auto" aria-hidden="true" />
            <p className="text-sm font-medium text-slate-700">
              Không tìm thấy nhân sự phù hợp
            </p>
            <p className="text-xs text-slate-500">
              Thử đổi bộ lọc vai trò hoặc xóa từ khóa tìm kiếm.
            </p>
          </div>
        ) : (
          <>
            {/* Mobile Card View (< 768px) */}
            <div className="md:hidden space-y-3">
              {filteredDirectory.map((user) => {
                const active = isStaffActive(user);
                const isSelf = user.id === currentUserId;
                return (
                  <article
                    key={user.id}
                    className="bg-white border border-slate-200 rounded-xl p-4 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-10 h-10 rounded-lg bg-slate-100 border border-slate-200 text-slate-700 font-semibold text-sm flex items-center justify-center shrink-0">
                          {getInitials(user.full_name)}
                        </div>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-semibold text-slate-900 break-words">
                              {user.full_name}
                            </span>
                            {isSelf && (
                              <span className="px-2 py-0.5 rounded border border-slate-300 bg-slate-100 text-slate-700 text-xs font-medium">
                                Bạn
                              </span>
                            )}
                          </div>
                          <span
                            className={`mt-1 inline-flex items-center px-2 py-0.5 rounded-md border text-xs font-medium ${ROLE_BADGE_CLASSES[user.role]}`}
                          >
                            {ROLE_LABELS[user.role]}
                          </span>
                        </div>
                      </div>

                      <span
                        className={`px-2 py-1 rounded-md border text-xs font-medium shrink-0 ${
                          active
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                            : 'bg-red-50 text-red-700 border-red-200'
                        }`}
                      >
                        {active ? 'Hoạt động' : 'Đã khóa'}
                      </span>
                    </div>

                    <div className="space-y-1.5 text-xs text-slate-600">
                      <div className="flex items-center gap-2 min-w-0">
                        <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                        <span className="truncate">{user.email}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <Phone className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                        {user.phone ? (
                          <span className="font-mono tabular-nums">{user.phone}</span>
                        ) : (
                          <span className="text-slate-500">Chưa cập nhật số điện thoại</span>
                        )}
                      </div>
                    </div>

                    <div className="bg-slate-50 border border-slate-200 rounded-lg p-3">
                      {renderRoleMetric(user)}
                    </div>

                    <button
                      type="button"
                      onClick={() => setEditingUser(user)}
                      className="w-full min-h-[44px] px-4 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 font-medium text-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                    >
                      <Pencil className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>Chỉnh sửa</span>
                    </button>
                  </article>
                );
              })}
            </div>

            {/* Desktop Table View (>= 768px) */}
            <div className="hidden md:block bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                      <th className="py-3 px-4">Nhân sự</th>
                      <th className="py-3 px-4">Vai trò</th>
                      <th className="py-3 px-4">Liên hệ</th>
                      <th className="py-3 px-4">Chỉ tiêu / Phương tiện</th>
                      <th className="py-3 px-4">Trạng thái</th>
                      <th className="py-3 px-4 text-right">Thao tác</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 text-sm">
                    {filteredDirectory.map((user) => {
                      const active = isStaffActive(user);
                      const isSelf = user.id === currentUserId;
                      return (
                        <tr
                          key={user.id}
                          className={active ? 'hover:bg-slate-50/70' : 'bg-slate-50/60'}
                        >
                          <td className="py-3.5 px-4">
                            <div className="flex items-center gap-3 min-w-0">
                              <div className="w-9 h-9 rounded-lg bg-slate-100 border border-slate-200 text-slate-700 font-semibold text-xs flex items-center justify-center shrink-0">
                                {getInitials(user.full_name)}
                              </div>
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <span className="font-semibold text-slate-900 truncate">
                                    {user.full_name}
                                  </span>
                                  {isSelf && (
                                    <span className="px-2 py-0.5 rounded border border-slate-300 bg-slate-100 text-slate-700 text-xs font-medium shrink-0">
                                      Bạn
                                    </span>
                                  )}
                                </div>
                                <div className="text-xs text-slate-500 truncate">
                                  {user.email}
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="py-3.5 px-4 whitespace-nowrap">
                            <span
                              className={`inline-flex items-center px-2.5 py-1 rounded-md border text-xs font-medium ${ROLE_BADGE_CLASSES[user.role]}`}
                            >
                              {ROLE_LABELS[user.role]}
                            </span>
                          </td>
                          <td className="py-3.5 px-4 whitespace-nowrap text-xs text-slate-700">
                            {user.phone ? (
                              <span className="font-mono tabular-nums">{user.phone}</span>
                            ) : (
                              <span className="text-slate-500">Chưa cập nhật</span>
                            )}
                          </td>
                          <td className="py-3.5 px-4">
                            {renderRoleMetric(user)}
                          </td>
                          <td className="py-3.5 px-4 whitespace-nowrap">
                            <span
                              className={`inline-flex items-center px-2.5 py-1 rounded-md border text-xs font-medium ${
                                active
                                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                  : 'bg-red-50 text-red-700 border-red-200'
                              }`}
                            >
                              {active ? 'Hoạt động' : 'Đã khóa'}
                            </span>
                          </td>
                          <td className="py-3.5 px-4 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => setEditingUser(user)}
                              className="min-h-[44px] px-3.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 font-medium text-xs inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                              <span>Chỉnh sửa</span>
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}
      </section>

      {editingUser && (
        <StaffEditModal
          key={editingUser.id}
          user={editingUser}
          isSelf={editingUser.id === currentUserId}
          onClose={() => setEditingUser(null)}
          onSave={onUpdateStaff}
        />
      )}
    </div>
  );
}
