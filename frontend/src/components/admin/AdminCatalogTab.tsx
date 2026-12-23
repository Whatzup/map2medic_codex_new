import React, { useCallback, useEffect, useState } from 'react';
import { Plus, Search, Trash2, X } from 'lucide-react';
import { adminApi } from '../../api/client';
import { ConfirmModal } from '../modals/ConfirmModal';
import type { AdminCatalogCategory, AdminCatalogItem, AdminPrincipal } from '../../types/admin';

interface AdminCatalogTabProps {
  token: string;
  admin: AdminPrincipal;
  refreshSignal: number;
  onDataMutated: () => void;
  onNotify: (title: string, message: string, type?: 'success' | 'error' | 'info') => void;
}

export const AdminCatalogTab: React.FC<AdminCatalogTabProps> = ({
  token,
  admin,
  refreshSignal,
  onDataMutated,
  onNotify,
}) => {
  const canWrite =
    admin.adminRole === 'super_admin' || admin.permissions.includes('catalog:write');

  const [categoryFilter, setCategoryFilter] = useState('all');
  const [searchInput, setSearchInput] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');

  const [items, setItems] = useState<AdminCatalogItem[]>([]);
  const [categories, setCategories] = useState<AdminCatalogCategory[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isMutating, setIsMutating] = useState(false);

  // Inline edit
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editPrice, setEditPrice] = useState<number>(0);
  const [editLabel, setEditLabel] = useState('');
  const [editDuration, setEditDuration] = useState('');
  const [editRequiresRx, setEditRequiresRx] = useState(false);

  // Create modal
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newCategoryId, setNewCategoryId] = useState<number>(1);
  const [newPrice, setNewPrice] = useState(499);
  const [newLabel, setNewLabel] = useState('per visit');
  const [newDuration, setNewDuration] = useState('45 mins');
  const [newServiceType, setNewServiceType] = useState('Home Visit');
  const [newDescription, setNewDescription] = useState('');
  const [newRequiresRx, setNewRequiresRx] = useState(false);

  // Delete confirm
  const [deleteTarget, setDeleteTarget] = useState<AdminCatalogItem | null>(null);

  const loadCatalog = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await adminApi.getCatalogServices(token, {
        category: categoryFilter,
        search: appliedSearch,
        page: 1,
        limit: 100,
      });
      setItems(Array.isArray(res.items) ? res.items : []);
      const cats = Array.isArray(res.categories) ? res.categories : [];
      setCategories(cats);
      if (cats.length > 0 && !cats.some((c) => c.id === newCategoryId)) {
        setNewCategoryId(cats[0].id);
      }
    } catch (err: any) {
      onNotify('Catalog Error', err?.message || 'Unable to load catalog services.', 'error');
    } finally {
      setIsLoading(false);
    }
  }, [token, categoryFilter, appliedSearch, onNotify, newCategoryId]);

  useEffect(() => {
    loadCatalog();
  }, [loadCatalog, refreshSignal]);

  const startEdit = (srv: AdminCatalogItem) => {
    setEditingId(srv.id);
    setEditPrice(srv.price);
    setEditLabel(srv.baseAmountLabel);
    setEditDuration(srv.duration);
    setEditRequiresRx(srv.requiresPrescription);
  };

  const handleSaveEdit = async (serviceId: string) => {
    setIsMutating(true);
    try {
      await adminApi.updateCatalogService(token, serviceId, {
        price: editPrice,
        baseAmountLabel: editLabel,
        duration: editDuration,
        requiresPrescription: editRequiresRx,
      });
      setEditingId(null);
      onNotify('Catalog Updated', 'Service rate and clinical requirements saved.', 'success');
      await loadCatalog();
      onDataMutated();
    } catch (err: any) {
      onNotify('Save Failed', err?.message || 'Unable to update service pricing.', 'error');
    } finally {
      setIsMutating(false);
    }
  };

  const handleCreateService = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    setIsMutating(true);
    try {
      await adminApi.createCatalogService(token, {
        name: newName.trim(),
        categoryId: newCategoryId,
        price: newPrice,
        baseAmountLabel: newLabel.trim() || 'per visit',
        duration: newDuration.trim() || '45 mins',
        serviceType: newServiceType,
        description: newDescription.trim() || 'Licensed clinical care procedure.',
        requiresPrescription: newRequiresRx,
      });
      setIsAddOpen(false);
      setNewName('');
      setNewDescription('');
      setNewRequiresRx(false);
      onNotify('Service Added', 'New clinical procedure published to catalog.', 'success');
      await loadCatalog();
      onDataMutated();
    } catch (err: any) {
      onNotify('Create Failed', err?.message || 'Unable to add service.', 'error');
    } finally {
      setIsMutating(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setIsMutating(true);
    try {
      await adminApi.deleteCatalogService(token, deleteTarget.id);
      onNotify('Service Removed', `"${deleteTarget.name}" removed from catalog.`, 'success');
      setDeleteTarget(null);
      await loadCatalog();
      onDataMutated();
    } catch (err: any) {
      onNotify('Delete Failed', err?.message || 'Unable to remove service.', 'error');
    } finally {
      setIsMutating(false);
    }
  };

  const distinctCategoryCodes = Array.from(new Set(categories.map((c) => c.categoryCode)));

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 flex-wrap">
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="min-h-[40px] px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-semibold text-slate-800"
          >
            <option value="all">All Categories</option>
            {distinctCategoryCodes.map((code) => (
              <option key={code} value={code}>
                {code.replace(/_/g, ' ')}
              </option>
            ))}
          </select>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              setAppliedSearch(searchInput.trim());
            }}
            className="flex items-center gap-2"
          >
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search service title…"
                className="w-56 min-h-[40px] pl-9 pr-3 py-1.5 bg-white border border-slate-300 rounded-lg text-sm text-slate-900"
              />
            </div>
            <button
              type="submit"
              className="min-h-[40px] px-3 border border-slate-200 rounded-lg bg-slate-50 hover:bg-slate-100 text-xs font-bold text-slate-700 cursor-pointer"
            >
              Filter
            </button>
          </form>
        </div>

        {canWrite && (
          <button
            type="button"
            onClick={() => setIsAddOpen(true)}
            className="min-h-[40px] px-4 py-2 bg-[#084d3e] hover:bg-[#063f33] text-white rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>Add New Procedure</span>
          </button>
        )}
      </div>

      {/* Catalog Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                <th className="py-3 px-4">Procedure</th>
                <th className="py-3 px-4">Category</th>
                <th className="py-3 px-4">Rx Gate</th>
                <th className="py-3 px-4">Duration</th>
                <th className="py-3 px-4">Price &amp; Unit</th>
                {canWrite && <th className="py-3 px-4 text-right">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-xs">
              {isLoading ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-slate-500">
                    Loading catalog…
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-slate-500">
                    No catalog procedures match this filter.
                  </td>
                </tr>
              ) : (
                items.map((srv) => {
                  const isEditing = editingId === srv.id;
                  return (
                    <tr key={srv.id} className="hover:bg-slate-50/70">
                      <td className="py-3.5 px-4 max-w-xs">
                        <div className="font-bold text-slate-900">{srv.name}</div>
                        <div className="text-slate-500 truncate">{srv.description}</div>
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap text-slate-700 font-semibold">
                        <div>{srv.subCategoryName || srv.categoryCode}</div>
                        <div className="text-[11px] text-slate-400">{srv.serviceType}</div>
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        {isEditing ? (
                          <label className="inline-flex items-center gap-1.5 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={editRequiresRx}
                              onChange={(e) => setEditRequiresRx(e.target.checked)}
                              className="w-4 h-4 accent-[#084d3e]"
                            />
                            <span className="font-semibold">Rx Req</span>
                          </label>
                        ) : (
                          <span
                            className={`font-bold ${
                              srv.requiresPrescription ? 'text-amber-700' : 'text-slate-500'
                            }`}
                          >
                            {srv.requiresPrescription ? 'Required' : 'Optional'}
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        {isEditing ? (
                          <input
                            type="text"
                            value={editDuration}
                            onChange={(e) => setEditDuration(e.target.value)}
                            className="w-28 min-h-[36px] px-2 py-1 border border-[#084d3e] rounded-lg text-xs"
                          />
                        ) : (
                          <span className="font-mono-num text-slate-700">{srv.duration}</span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        {isEditing ? (
                          <div className="flex items-center gap-1.5">
                            <input
                              type="number"
                              min={0}
                              value={editPrice}
                              onChange={(e) => setEditPrice(Number(e.target.value))}
                              className="w-24 min-h-[36px] px-2 py-1 border border-[#084d3e] rounded-lg font-mono-num text-xs font-bold"
                            />
                            <input
                              type="text"
                              value={editLabel}
                              onChange={(e) => setEditLabel(e.target.value)}
                              className="w-28 min-h-[36px] px-2 py-1 border border-[#084d3e] rounded-lg text-xs"
                            />
                          </div>
                        ) : (
                          <span className="font-mono-num font-bold text-slate-900">
                            ₹{srv.price}{' '}
                            <span className="font-normal text-slate-500">{srv.baseAmountLabel}</span>
                          </span>
                        )}
                      </td>
                      {canWrite && (
                        <td className="py-3.5 px-4 text-right whitespace-nowrap">
                          {isEditing ? (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={isMutating}
                                onClick={() => handleSaveEdit(srv.id)}
                                className="min-h-[34px] px-3 bg-[#084d3e] text-white rounded-lg font-bold cursor-pointer"
                              >
                                Save
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingId(null)}
                                className="min-h-[34px] px-2.5 text-slate-600 hover:text-slate-900 cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => startEdit(srv)}
                                className="min-h-[34px] px-3 border border-slate-200 rounded-lg text-slate-700 hover:bg-slate-50 font-bold cursor-pointer"
                              >
                                Edit Rate
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeleteTarget(srv)}
                                className="min-w-[34px] min-h-[34px] rounded-lg border border-slate-200 text-slate-400 hover:text-rose-600 hover:border-rose-200 inline-flex items-center justify-center cursor-pointer"
                                aria-label={`Delete ${srv.name}`}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add Service Modal */}
      {isAddOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50">
          <form
            onSubmit={handleCreateService}
            className="bg-white border border-slate-200 rounded-xl max-w-lg w-full p-6 shadow-xl space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-base font-extrabold font-heading text-slate-900">
                Add Clinical Procedure
              </h3>
              <button
                type="button"
                onClick={() => setIsAddOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-slate-700 mb-1">Procedure Name</label>
                <input
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="e.g. Post-Surgical Dressing Care"
                  className="w-full min-h-[40px] px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Category</label>
                <select
                  value={newCategoryId}
                  onChange={(e) => setNewCategoryId(Number(e.target.value))}
                  className="w-full min-h-[40px] px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-sm"
                >
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.subCategoryName}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Delivery Mode</label>
                <select
                  value={newServiceType}
                  onChange={(e) => setNewServiceType(e.target.value)}
                  className="w-full min-h-[40px] px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-sm"
                >
                  <option value="Home Visit">Home Visit</option>
                  <option value="Teleconsult">Teleconsult</option>
                  <option value="Clinic Visit">Clinic Visit</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Base Price (INR)</label>
                <input
                  type="number"
                  min={0}
                  required
                  value={newPrice}
                  onChange={(e) => setNewPrice(Number(e.target.value))}
                  className="w-full min-h-[40px] px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-sm font-mono-num"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Billing Unit</label>
                <input
                  type="text"
                  value={newLabel}
                  onChange={(e) => setNewLabel(e.target.value)}
                  placeholder="per visit"
                  className="w-full min-h-[40px] px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Est. Duration</label>
                <input
                  type="text"
                  value={newDuration}
                  onChange={(e) => setNewDuration(e.target.value)}
                  placeholder="45 mins"
                  className="w-full min-h-[40px] px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-sm"
                />
              </div>

              <div className="flex items-end pb-2">
                <label className="inline-flex items-center gap-2 cursor-pointer text-xs font-bold text-slate-700">
                  <input
                    type="checkbox"
                    checked={newRequiresRx}
                    onChange={(e) => setNewRequiresRx(e.target.checked)}
                    className="w-4 h-4 accent-[#084d3e]"
                  />
                  <span>Requires Physician Rx Upload</span>
                </label>
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-slate-700 mb-1">Description</label>
                <textarea
                  rows={2}
                  value={newDescription}
                  onChange={(e) => setNewDescription(e.target.value)}
                  placeholder="Clinical scope and supplies included…"
                  className="w-full p-2.5 bg-white border border-slate-300 rounded-lg text-sm"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setIsAddOpen(false)}
                className="min-h-[40px] px-4 border border-slate-200 rounded-lg text-xs font-bold text-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isMutating}
                className="min-h-[40px] px-4 bg-[#084d3e] hover:bg-[#063f33] text-white rounded-lg text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                Publish Service
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmModal
        isOpen={Boolean(deleteTarget)}
        title="Delete Catalog Service?"
        message={
          deleteTarget
            ? `Remove "${deleteTarget.name}" from the active service catalog?`
            : ''
        }
        confirmLabel="Delete Service"
        variant="danger"
        isSubmitting={isMutating}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
};
