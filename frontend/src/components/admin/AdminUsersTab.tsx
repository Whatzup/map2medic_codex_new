import React, { useCallback, useEffect, useState } from 'react';
import { Search, UserPlus, ChevronLeft, ChevronRight, X, ShieldAlert } from 'lucide-react';
import { adminApi } from '../../api/client';
import type { AdminPrincipal, AdminRole, AdminUserItem } from '../../types/admin';

interface AdminUsersTabProps {
  token: string;
  admin: AdminPrincipal;
  refreshSignal: number;
  onDataMutated: () => void;
  onNotify: (title: string, message: string, type?: 'success' | 'error' | 'info') => void;
}

const ROLE_TABS = [
  { key: 'all', label: 'All Accounts' },
  { key: 'patient', label: 'Patients' },
  { key: 'provider', label: 'Clinicians' },
  { key: 'admin', label: 'Admin Staff' },
] as const;

const ADMIN_ROLE_OPTIONS: { value: AdminRole; label: string }[] = [
  { value: 'super_admin', label: 'Super Admin (Full Governance)' },
  { value: 'clinical_verifier', label: 'Clinical Verifier (KYC & PHI)' },
  { value: 'dispatch_ops', label: 'Dispatch Ops (Live Bookings)' },
  { value: 'finance_admin', label: 'Finance Admin (Bank KYC & Catalog)' },
  { value: 'support_agent', label: 'Support Agent (Read Only & Feedback)' },
];

export const AdminUsersTab: React.FC<AdminUsersTabProps> = ({
  token,
  admin,
  refreshSignal,
  onDataMutated,
  onNotify,
}) => {
  const canWriteUsers =
    admin.adminRole === 'super_admin' || admin.permissions.includes('users:write');
  const isSuperAdmin = admin.adminRole === 'super_admin';

  const [roleFilter, setRoleFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [searchInput, setSearchInput] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalCount, setTotalCount] = useState(0);

  const [users, setUsers] = useState<AdminUserItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [selectedUser, setSelectedUser] = useState<AdminUserItem | null>(null);
  const [statusReason, setStatusReason] = useState('');
  const [isMutating, setIsMutating] = useState(false);

  // Add/Update Admin Staff modal
  const [isStaffModalOpen, setIsStaffModalOpen] = useState(false);
  const [staffName, setStaffName] = useState('');
  const [staffEmail, setStaffEmail] = useState('');
  const [staffRole, setStaffRole] = useState<AdminRole>('clinical_verifier');
  const [staffPassword, setStaffPassword] = useState('');

  const loadUsers = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await adminApi.getUsers(token, {
        role: roleFilter,
        status: statusFilter,
        search: appliedSearch,
        page,
        limit: 20,
      });
      const list = Array.isArray(res.items) ? res.items : [];
      setUsers(list);
      setTotalPages(res.totalPages || 1);
      setTotalCount(res.total || 0);
      setSelectedUser((prev) => (prev ? list.find((u) => u.uid === prev.uid) || null : null));
    } catch (err: any) {
      onNotify('Users Load Error', err?.message || 'Unable to load directory.', 'error');
    } finally {
      setIsLoading(false);
    }
  }, [token, roleFilter, statusFilter, appliedSearch, page, onNotify]);

  useEffect(() => {
    loadUsers();
  }, [loadUsers, refreshSignal]);

  const handleStatusChange = async (
    targetUser: AdminUserItem,
    nextStatus: 'active' | 'suspended' | 'deactivated'
  ) => {
    if (nextStatus !== 'active' && !statusReason.trim()) {
      onNotify('Reason Required', 'Provide an operational reason before suspending an account.', 'error');
      return;
    }
    setIsMutating(true);
    try {
      await adminApi.updateUserStatus(token, targetUser.uid, {
        accountStatus: nextStatus,
        reason: statusReason.trim() || 'Reactivated by governance team',
      });
      onNotify('Account Updated', `${targetUser.name} is now ${nextStatus}.`, 'success');
      setStatusReason('');
      await loadUsers();
      onDataMutated();
    } catch (err: any) {
      onNotify('Update Failed', err?.message || 'Unable to update user account status.', 'error');
    } finally {
      setIsMutating(false);
    }
  };

  const handleSaveStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsMutating(true);
    try {
      await adminApi.upsertStaff(token, {
        name: staffName.trim(),
        email: staffEmail.trim(),
        adminRole: staffRole,
        password: staffPassword.trim() || undefined,
      });
      onNotify('Admin Staff Saved', `${staffEmail.trim()} assigned role ${staffRole}.`, 'success');
      setIsStaffModalOpen(false);
      setStaffName('');
      setStaffEmail('');
      setStaffPassword('');
      setRoleFilter('admin');
      await loadUsers();
      onDataMutated();
    } catch (err: any) {
      onNotify('Staff Error', err?.message || 'Unable to provision admin staff.', 'error');
    } finally {
      setIsMutating(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 flex-wrap">
          {ROLE_TABS.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => {
                setRoleFilter(t.key);
                setPage(1);
              }}
              className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-bold border transition-colors cursor-pointer whitespace-nowrap ${
                roleFilter === t.key
                  ? 'bg-[#084d3e] text-white border-[#084d3e]'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              {t.label}
            </button>
          ))}

          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            className="min-h-[38px] px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-semibold text-slate-700"
          >
            <option value="all">All Statuses</option>
            <option value="active">Active</option>
            <option value="suspended">Suspended</option>
            <option value="deactivated">Deactivated</option>
          </select>
        </div>

        <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setPage(1);
              setAppliedSearch(searchInput.trim());
            }}
            className="flex items-center gap-2 flex-1 xl:w-72"
          >
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search name, email, UID…"
                className="w-full min-h-[40px] pl-9 pr-3 py-1.5 bg-white border border-slate-300 rounded-lg text-sm text-slate-900 focus:outline-none focus:border-[#084d3e]"
              />
            </div>
            <button
              type="submit"
              className="min-h-[40px] px-3 border border-slate-200 rounded-lg bg-slate-50 hover:bg-slate-100 text-xs font-bold text-slate-700 cursor-pointer whitespace-nowrap"
            >
              Search
            </button>
          </form>

          {isSuperAdmin && (
            <button
              type="button"
              onClick={() => setIsStaffModalOpen(true)}
              className="min-h-[40px] px-3.5 py-2 bg-[#084d3e] hover:bg-[#063f33] text-white rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>Add Admin Staff</span>
            </button>
          )}
        </div>
      </div>

      {/* Directory Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                <th className="py-3 px-4">User</th>
                <th className="py-3 px-4">Role &amp; Scope</th>
                <th className="py-3 px-4">Account Status</th>
                <th className="py-3 px-4">Visits</th>
                <th className="py-3 px-4">Joined</th>
                <th className="py-3 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-xs">
              {isLoading ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-slate-500">
                    Loading directory…
                  </td>
                </tr>
              ) : users.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-slate-500">
                    No users found.
                  </td>
                </tr>
              ) : (
                users.map((u) => (
                  <tr key={u.uid} className="hover:bg-slate-50/70">
                    <td className="py-3.5 px-4 max-w-xs">
                      <div className="font-bold text-slate-900 truncate">{u.name}</div>
                      <div className="text-slate-500 truncate font-mono-num">
                        {u.email}
                        {u.phone ? ` · ${u.phone}` : ''}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <span className="font-bold uppercase text-slate-800">{u.role}</span>
                      {u.adminRole && (
                        <span className="text-slate-500 ml-1">· {u.adminRole.replace(/_/g, ' ')}</span>
                      )}
                      {u.providerVerificationStatus && (
                        <span className="block text-[11px] text-slate-500">
                          KYC: {u.providerVerificationStatus.replace(/_/g, ' ')}
                        </span>
                      )}
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <span
                        className={`font-bold uppercase ${
                          u.accountStatus === 'active'
                            ? 'text-emerald-700'
                            : u.accountStatus === 'suspended'
                            ? 'text-amber-700'
                            : 'text-rose-700'
                        }`}
                      >
                        {u.accountStatus}
                      </span>
                      {u.role === 'admin' && (
                        <span className="block text-[11px] text-slate-500">
                          2FA: {u.is2faEnabled ? 'On' : 'Off'}
                        </span>
                      )}
                    </td>
                    <td className="py-3.5 px-4 font-mono-num font-semibold text-slate-700">
                      {u.bookingsCount}
                    </td>
                    <td className="py-3.5 px-4 font-mono-num text-slate-500 whitespace-nowrap">
                      {u.createdAt ? new Date(u.createdAt).toLocaleDateString() : '—'}
                    </td>
                    <td className="py-3.5 px-4 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => {
                          setStatusReason('');
                          setSelectedUser(u);
                        }}
                        className="min-h-[36px] px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-[#084d3e] cursor-pointer"
                      >
                        Manage
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="px-4 py-3 border-t border-slate-200 flex items-center justify-between text-xs text-slate-500">
          <span className="font-mono-num">
            {totalCount} accounts · Page {page} of {totalPages}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="min-w-[34px] min-h-[34px] border border-slate-200 rounded-lg flex items-center justify-center disabled:opacity-40 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="min-w-[34px] min-h-[34px] border border-slate-200 rounded-lg flex items-center justify-center disabled:opacity-40 cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* User 360 Drawer */}
      {selectedUser && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/40">
          <div className="w-full max-w-md bg-white h-full border-l border-slate-200 shadow-2xl flex flex-col">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Account 360° Control
                </p>
                <h3 className="text-base font-extrabold font-heading text-slate-900">
                  {selectedUser.name}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedUser(null)}
                className="min-w-[36px] min-h-[36px] rounded-lg border border-slate-200 flex items-center justify-center text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-5 text-xs">
              <div className="space-y-1.5 border-b border-slate-200 pb-4">
                <p className="font-mono-num text-slate-500">UID: {selectedUser.uid}</p>
                <p className="font-semibold text-slate-800">{selectedUser.email}</p>
                <p className="text-slate-600">Phone: {selectedUser.phone || 'Not provided'}</p>
                <p className="text-slate-600">
                  Role: <strong className="uppercase">{selectedUser.role}</strong>
                  {selectedUser.adminRole ? ` (${selectedUser.adminRole})` : ''}
                </p>
                <p className="text-slate-600">
                  Status: <strong className="uppercase">{selectedUser.accountStatus}</strong> ·{' '}
                  {selectedUser.bookingsCount} visits
                </p>
                {selectedUser.suspendedReason && (
                  <p className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 font-semibold mt-2">
                    Suspension Note: {selectedUser.suspendedReason}
                  </p>
                )}
              </div>

              {canWriteUsers && selectedUser.uid !== admin.uid && (
                <div className="space-y-3">
                  <div className="flex items-center gap-1.5 font-bold uppercase tracking-wider text-slate-600">
                    <ShieldAlert className="w-4 h-4 text-amber-600" />
                    <span>Enforcement Action</span>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      Audit Reason (mandatory for suspend / deactivate)
                    </label>
                    <textarea
                      rows={3}
                      value={statusReason}
                      onChange={(e) => setStatusReason(e.target.value)}
                      placeholder="e.g. Repeated no-show incidents or fraud hold"
                      className="w-full p-2.5 bg-white border border-slate-300 rounded-lg text-sm text-slate-900"
                    />
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {selectedUser.accountStatus !== 'active' && (
                      <button
                        type="button"
                        disabled={isMutating}
                        onClick={() => handleStatusChange(selectedUser, 'active')}
                        className="min-h-[40px] px-4 bg-[#084d3e] hover:bg-[#063f33] text-white rounded-lg font-bold cursor-pointer disabled:opacity-50"
                      >
                        Reactivate Account
                      </button>
                    )}
                    {selectedUser.accountStatus !== 'suspended' && (
                      <button
                        type="button"
                        disabled={isMutating}
                        onClick={() => handleStatusChange(selectedUser, 'suspended')}
                        className="min-h-[40px] px-4 border border-amber-300 text-amber-800 hover:bg-amber-50 rounded-lg font-bold cursor-pointer disabled:opacity-50"
                      >
                        Suspend Access
                      </button>
                    )}
                    {selectedUser.accountStatus !== 'deactivated' && (
                      <button
                        type="button"
                        disabled={isMutating}
                        onClick={() => handleStatusChange(selectedUser, 'deactivated')}
                        className="min-h-[40px] px-4 border border-rose-300 text-rose-700 hover:bg-rose-50 rounded-lg font-bold cursor-pointer disabled:opacity-50"
                      >
                        Deactivate Permanently
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Add / Update Admin Staff Modal */}
      {isStaffModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50">
          <form
            onSubmit={handleSaveStaff}
            className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 shadow-xl space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-base font-extrabold font-heading text-slate-900">
                Provision Admin Staff Account
              </h3>
              <button
                type="button"
                onClick={() => setIsStaffModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-700">Full Name</label>
              <input
                type="text"
                required
                value={staffName}
                onChange={(e) => setStaffName(e.target.value)}
                placeholder="Ananya Sharma"
                className="w-full min-h-[40px] px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-sm text-slate-900"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-700">Work Email</label>
              <input
                type="email"
                required
                value={staffEmail}
                onChange={(e) => setStaffEmail(e.target.value)}
                placeholder="ops@map2medic.com"
                className="w-full min-h-[40px] px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-sm text-slate-900"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-700">RBAC Sub-Role</label>
              <select
                value={staffRole}
                onChange={(e) => setStaffRole(e.target.value as AdminRole)}
                className="w-full min-h-[40px] px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-sm text-slate-900"
              >
                {ADMIN_ROLE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-700">
                Initial Password (min 8 chars for new staff)
              </label>
              <input
                type="password"
                value={staffPassword}
                onChange={(e) => setStaffPassword(e.target.value)}
                placeholder="Minimum 8 characters"
                className="w-full min-h-[40px] px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-sm text-slate-900"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setIsStaffModalOpen(false)}
                className="min-h-[40px] px-4 border border-slate-200 rounded-lg text-xs font-bold text-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isMutating}
                className="min-h-[40px] px-4 bg-[#084d3e] hover:bg-[#063f33] text-white rounded-lg text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                Save Staff Account
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
