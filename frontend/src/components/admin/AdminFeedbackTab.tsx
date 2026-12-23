import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Star } from 'lucide-react';
import { api } from '../../api/client';
import type { AppFeedback } from '../../types/carex';

interface AdminFeedbackTabProps {
  token?: string;
  refreshSignal: number;
}

export const AdminFeedbackTab: React.FC<AdminFeedbackTabProps> = ({ token, refreshSignal }) => {
  const [feedbackList, setFeedbackList] = useState<AppFeedback[]>([]);
  const [stats, setStats] = useState<{
    total: number;
    averageRating: number | null;
    byRole: { patient: number; provider: number };
  }>({ total: 0, averageRating: null, byRole: { patient: 0, provider: 0 } });
  const [roleFilter, setRoleFilter] = useState<'all' | 'patient' | 'provider'>('all');
  const [ratingFilter, setRatingFilter] = useState<'all' | number>('all');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadFeedback = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await api.getAdminAppFeedback({ role: roleFilter, rating: ratingFilter }, token);
      setFeedbackList(Array.isArray(res?.feedback) ? res.feedback : []);
      setStats({
        total: res?.total ?? 0,
        averageRating: res?.averageRating ?? null,
        byRole: res?.byRole || { patient: 0, provider: 0 },
      });
    } catch (err: any) {
      setError(err?.message || 'Unable to load app feedback.');
    } finally {
      setIsLoading(false);
    }
  }, [roleFilter, ratingFilter, token]);

  useEffect(() => {
    loadFeedback();
  }, [loadFeedback, refreshSignal]);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            Total Submissions
          </span>
          <p className="text-2xl font-extrabold font-heading font-mono-num text-slate-900 mt-1">
            {stats.total}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            Average Rating
          </span>
          <p className="text-2xl font-extrabold font-heading font-mono-num text-amber-600 mt-1 flex items-center gap-1.5">
            <Star className="w-5 h-5 fill-amber-400 text-amber-500" />
            <span>{stats.averageRating ?? '—'}</span>
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            Patient Responses
          </span>
          <p className="text-2xl font-extrabold font-heading font-mono-num text-[#084d3e] mt-1">
            {stats.byRole.patient}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            Clinician Responses
          </span>
          <p className="text-2xl font-extrabold font-heading font-mono-num text-indigo-700 mt-1">
            {stats.byRole.provider}
          </p>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 flex-wrap">
          {(['all', 'patient', 'provider'] as const).map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setRoleFilter(r)}
              className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-bold border capitalize cursor-pointer ${
                roleFilter === r
                  ? 'bg-[#084d3e] text-white border-[#084d3e]'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              {r === 'all' ? 'All Roles' : `${r}s`}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          {(['all', 5, 4, 3, 2, 1] as const).map((rt) => (
            <button
              key={String(rt)}
              type="button"
              onClick={() => setRatingFilter(rt)}
              className={`min-h-[38px] px-2.5 py-1.5 rounded-lg text-xs font-bold border cursor-pointer ${
                ratingFilter === rt
                  ? 'bg-amber-600 text-white border-amber-600'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              {rt === 'all' ? 'All Stars' : `${rt}★`}
            </button>
          ))}

          <button
            type="button"
            onClick={loadFeedback}
            disabled={isLoading}
            className="min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-bold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            <span>Reload</span>
          </button>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {error ? (
          <div className="p-6 text-xs font-semibold text-rose-700">{error}</div>
        ) : isLoading ? (
          <div className="p-10 text-center text-xs text-slate-500">Loading feedback…</div>
        ) : feedbackList.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-500">
            No feedback submissions match the selected filters.
          </div>
        ) : (
          <div className="divide-y divide-slate-200">
            {feedbackList.map((fb) => (
              <div key={fb.id} className="p-4 space-y-1.5">
                <div className="flex items-center justify-between gap-3 flex-wrap text-xs">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span
                      className={`font-bold uppercase ${
                        fb.userRole === 'provider' ? 'text-indigo-700' : 'text-[#084d3e]'
                      }`}
                    >
                      {fb.userRole}
                    </span>
                    <span className="text-slate-300">·</span>
                    <span className="font-bold text-slate-900">{fb.userName || fb.userId}</span>
                    <span className="text-slate-300">·</span>
                    <span className="text-slate-600 font-semibold">{(fb.categories?.length?fb.categories:[fb.category]).join(', ')}</span>
                  </div>

                  <div className="flex items-center gap-3 font-mono-num">
                    <span className="font-extrabold text-amber-600 inline-flex items-center gap-1">
                      <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-500" />
                      {fb.rating}/5
                    </span>
                    {fb.createdAt && (
                      <span className="text-[11px] text-slate-400">
                        {new Date(fb.createdAt).toLocaleString()}
                      </span>
                    )}
                  </div>
                </div>
                {fb.comment && <p className="text-xs text-slate-700 leading-relaxed">{fb.comment}</p>}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
