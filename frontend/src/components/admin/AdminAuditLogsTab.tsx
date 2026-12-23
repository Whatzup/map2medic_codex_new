import React, { useCallback, useEffect, useState } from 'react';
import { Search, ChevronLeft, ChevronRight, ChevronDown, ChevronUp } from 'lucide-react';
import { adminApi } from '../../api/client';
import type { AdminAuditLogItem } from '../../types/admin';

interface AdminAuditLogsTabProps {
  token: string;
  refreshSignal: number;
  onNotify: (title: string, message: string, type?: 'success' | 'error' | 'info') => void;
}

const TARGET_TYPES = [
  { value: 'all', label: 'All Targets' },
  { value: 'provider', label: 'Provider KYC' },
  { value: 'provider_document', label: 'Documents' },
  { value: 'provider_bank_account', label: 'Bank KYC' },
  { value: 'booking', label: 'Bookings / PHI' },
  { value: 'user', label: 'Users & Staff' },
  { value: 'service_pricing', label: 'Catalog' },
];

export const AdminAuditLogsTab: React.FC<AdminAuditLogsTabProps> = ({
  token,
  refreshSignal,
  onNotify,
}) => {
  const [targetType, setTargetType] = useState('all');
  const [actionFilter, setActionFilter] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalCount, setTotalCount] = useState(0);

  const [logs, setLogs] = useState<AdminAuditLogItem[]>([]);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const loadLogs = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await adminApi.getAuditLogs(token, {
        targetType,
        action: actionFilter.trim(),
        search: appliedSearch,
        page,
        limit: 30,
      });
      setLogs(Array.isArray(res.items) ? res.items : []);
      setTotalPages(res.totalPages || 1);
      setTotalCount(res.total || 0);
    } catch (err: any) {
      onNotify('Audit Log Error', err?.message || 'Unable to load audit logs.', 'error');
    } finally {
      setIsLoading(false);
    }
  }, [token, targetType, actionFilter, appliedSearch, page, onNotify]);

  useEffect(() => {
    loadLogs();
  }, [loadLogs, refreshSignal]);

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 flex-wrap">
          <select
            value={targetType}
            onChange={(e) => {
              setTargetType(e.target.value);
              setPage(1);
            }}
            className="min-h-[40px] px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-semibold text-slate-800"
          >
            {TARGET_TYPES.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>

          <input
            type="text"
            value={actionFilter}
            onChange={(e) => {
              setActionFilter(e.target.value);
              setPage(1);
            }}
            placeholder="Action filter (e.g. PHI, APPROVED)"
            className="w-56 min-h-[40px] px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-sm text-slate-900"
          />
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            setPage(1);
            setAppliedSearch(searchInput.trim());
          }}
          className="flex items-center gap-2 w-full lg:w-80"
        >
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search actor, target ID, reason…"
              className="w-full min-h-[40px] pl-9 pr-3 py-1.5 bg-white border border-slate-300 rounded-lg text-sm text-slate-900"
            />
          </div>
          <button
            type="submit"
            className="min-h-[40px] px-3.5 border border-slate-200 rounded-lg bg-slate-50 hover:bg-slate-100 text-xs font-bold text-slate-700 cursor-pointer"
          >
            Search
          </button>
        </form>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                <th className="py-3 px-4">Timestamp</th>
                <th className="py-3 px-4">Actor</th>
                <th className="py-3 px-4">Action</th>
                <th className="py-3 px-4">Target</th>
                <th className="py-3 px-4">Reason</th>
                <th className="py-3 px-4 text-right">State Diff</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-xs">
              {isLoading ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-slate-500">
                    Loading immutable audit ledger…
                  </td>
                </tr>
              ) : logs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-slate-500">
                    No audit entries match this filter.
                  </td>
                </tr>
              ) : (
                logs.map((log) => {
                  const isExpanded = expandedId === log.id;
                  return (
                    <React.Fragment key={log.id}>
                      <tr className="hover:bg-slate-50/70">
                        <td className="py-3 px-4 font-mono-num text-slate-500 whitespace-nowrap">
                          {log.createdAt ? new Date(log.createdAt).toLocaleString() : '—'}
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-bold text-slate-900">{log.actorName}</div>
                          <div className="text-[11px] text-slate-500 font-mono-num">
                            {log.actorRole}
                            {log.ipAddress ? ` · ${log.ipAddress}` : ''}
                          </div>
                        </td>
                        <td className="py-3 px-4 font-mono-num font-bold text-[#084d3e] whitespace-nowrap">
                          {log.action}
                        </td>
                        <td className="py-3 px-4 font-mono-num text-slate-700 whitespace-nowrap">
                          {log.targetType}:{log.targetId}
                        </td>
                        <td className="py-3 px-4 text-slate-600 max-w-xs truncate">
                          {log.reason || '—'}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => setExpandedId(isExpanded ? null : log.id)}
                            className="min-h-[34px] px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 inline-flex items-center gap-1 cursor-pointer"
                          >
                            <span>Diff</span>
                            {isExpanded ? (
                              <ChevronUp className="w-3.5 h-3.5" />
                            ) : (
                              <ChevronDown className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </td>
                      </tr>
                      {isExpanded && (
                        <tr className="bg-slate-50">
                          <td colSpan={6} className="px-4 py-3">
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-[11px] font-mono-num">
                              <div>
                                <p className="font-bold uppercase text-slate-500 mb-1">Before State</p>
                                <pre className="p-2.5 bg-white border border-slate-200 rounded-lg overflow-x-auto text-slate-700">
                                  {JSON.stringify(log.beforeState ?? null, null, 2)}
                                </pre>
                              </div>
                              <div>
                                <p className="font-bold uppercase text-slate-500 mb-1">After State</p>
                                <pre className="p-2.5 bg-white border border-slate-200 rounded-lg overflow-x-auto text-slate-800">
                                  {JSON.stringify(log.afterState ?? null, null, 2)}
                                </pre>
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <div className="px-4 py-3 border-t border-slate-200 flex items-center justify-between text-xs text-slate-500">
          <span className="font-mono-num">
            {totalCount} ledger entries · Page {page} of {totalPages}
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
    </div>
  );
};
