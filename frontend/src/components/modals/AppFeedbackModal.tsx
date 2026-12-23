import React, { useState, useEffect } from 'react';
import { Star, MessageSquarePlus, X, Loader2, CheckCircle2, AlertCircle, Edit3 } from 'lucide-react';
import { api } from '../../api/client';
import { useCareX } from '../../context/CareXContext';

const FEEDBACK_CATEGORIES = [
  'Booking Experience',
  'App Speed',
  'UI/Navigation',
  'Payments',
  'Other',
] as const;

interface AppFeedbackModalProps {
  isOpen: boolean;
  onClose: () => void;
  userId: string;
  userRole: 'patient' | 'provider';
}

export const AppFeedbackModal: React.FC<AppFeedbackModalProps> = ({
  isOpen,
  onClose,
  userId,
  userRole,
}) => {
  const { showToast } = useCareX();
  const [rating, setRating] = useState<number>(0);
  const [hoveredStar, setHoveredStar] = useState<number>(0);
  const [categories, setCategories] = useState<string[]>([]);
  const [comment, setComment] = useState<string>('');
  const [isLoadingExisting, setIsLoadingExisting] = useState(false);
  const [isEditMode, setIsEditMode] = useState(false);
  const [existingUpdatedAt, setExistingUpdatedAt] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    setRating(0);
    setHoveredStar(0);
    setCategories([]);
    setComment('');
    setIsEditMode(false);
    setExistingUpdatedAt(null);
    setErrorMsg(null);
    setIsLoadingExisting(true);

    api
      .getMyAppFeedback(userRole)
      .then((res) => {
        if (!active) return;
        const fb = res?.feedback;
        if (fb) {
          setRating(Number(fb.rating || 0));
          setCategories(fb.categories?.length?fb.categories:fb.category?[fb.category]:[]);
          setComment(fb.comment || '');
          setIsEditMode(true);
          setExistingUpdatedAt(fb.updatedAt || fb.createdAt || null);
        }
      })
      .catch(error => {if(active)setErrorMsg(error?.message || 'Unable to load your saved feedback. Please retry.');})
      .finally(() => {
        if (active) setIsLoadingExisting(false);
      });

    return () => {
      active = false;
    };
  }, [isOpen, userRole]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSubmitting) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, isSubmitting, onClose]);

  if (!isOpen) return null;

  const activeStarDisplay = hoveredStar || rating;
  const canSubmit = rating >= 1 && rating <= 5 && categories.length > 0 && !isSubmitting && !isLoadingExisting;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    if (!userId.trim()) {
      setErrorMsg('Please sign in first to submit feedback.');
      return;
    }

    setIsSubmitting(true);
    setErrorMsg(null);
    try {
      const res = await api.submitAppFeedback({
        userId: userId.trim(),
        userRole,
        rating,
        categories,
        comment: comment.trim() || undefined,
        appVersion: '1.0.0',
      });
      const updated = Boolean(res?.isUpdated || isEditMode);
      showToast(
        updated ? 'Feedback Updated' : 'Feedback Received',
        updated
          ? 'Your Map2Medic app feedback has been updated.'
          : 'Thank you for helping improve Map2Medic!',
        'success'
      );
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to submit feedback right now. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget && !isSubmitting) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="app-feedback-modal-title"
      className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-150"
    >
      <div className="bg-white rounded-3xl shadow-2xl max-w-md w-full border border-slate-200 overflow-hidden text-left">
        <div className="p-4 px-5 bg-[#084d3e] text-white relative">
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onClose}
            aria-label="Close app feedback dialog"
            className="absolute top-3.5 right-3.5 min-w-[36px] min-h-[36px] flex items-center justify-center text-emerald-200 hover:text-white rounded-xl hover:bg-white/10 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
          <div className="flex items-center gap-2.5 pr-10">
            <div className="w-9 h-9 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
              {isEditMode ? (
                <Edit3 className="w-5 h-5 text-emerald-200" />
              ) : (
                <MessageSquarePlus className="w-5 h-5 text-emerald-200" />
              )}
            </div>
            <div>
              <h3 id="app-feedback-modal-title" className="text-sm sm:text-base font-bold font-heading">
                {isEditMode ? 'Update App Feedback' : 'Send App Feedback'}
              </h3>
              <p className="text-[11px] text-emerald-100 mt-0.5">
                Share your experience using Map2Medic ({userRole === 'provider' ? 'Care Specialist' : 'Patient'})
              </p>
            </div>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="p-4 sm:p-5 space-y-4">
          {isLoadingExisting ? (
            <div className="py-8 flex items-center justify-center gap-2 text-xs text-slate-500">
              <Loader2 className="w-4 h-4 animate-spin text-emerald-700" />
              <span>Loading your feedback...</span>
            </div>
          ) : (
            <>
              {isEditMode && (
                <div className="px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-[11px] font-semibold flex items-center justify-between gap-2">
                  <span>Editing your submitted feedback</span>
                  {existingUpdatedAt && (
                    <span className="text-[10px] font-mono-num text-emerald-700">
                      {new Date(existingUpdatedAt).toLocaleDateString()}
                    </span>
                  )}
                </div>
              )}

              {/* Star Rating */}
              <div className="space-y-1.5">
                <label className="block text-[11px] font-bold text-slate-600 uppercase tracking-wider">
                  Overall Experience *
                </label>
                <div className="flex items-center justify-between gap-2 bg-slate-50 border border-slate-200 rounded-2xl px-4 py-3">
                  <div className="flex items-center gap-1.5">
                    {[1, 2, 3, 4, 5].map((star) => {
                      const filled = star <= activeStarDisplay;
                      return (
                        <button
                          key={star}
                          type="button"
                          onMouseEnter={() => setHoveredStar(star)}
                          onMouseLeave={() => setHoveredStar(0)}
                          onClick={() => setRating(star)}
                          aria-label={`Rate ${star} star${star > 1 ? 's' : ''}`}
                          className="p-1 rounded-lg transition-transform active:scale-90 cursor-pointer"
                        >
                          <Star
                            className={`w-7 h-7 transition-colors ${
                              filled ? 'fill-amber-400 text-amber-500' : 'text-slate-300'
                            }`}
                          />
                        </button>
                      );
                    })}
                  </div>
                  <span className="font-mono-num text-xs font-extrabold text-slate-700">
                    {rating > 0 ? `${rating} / 5` : 'Tap stars'}
                  </span>
                </div>
              </div>

              {/* Category Chips */}
              <div className="space-y-1.5">
                <label className="block text-[11px] font-bold text-slate-600 uppercase tracking-wider">
                  Feedback Categories * (select all that apply)
                </label>
                <div className="flex flex-wrap gap-2">
                  {FEEDBACK_CATEGORIES.map((cat) => {
                    const selected = categories.includes(cat);
                    return (
                      <button
                        key={cat}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => setCategories(prev=>prev.includes(cat)?prev.filter(value=>value!==cat):[...prev,cat])}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                          selected
                            ? 'bg-[#084d3e] text-white border-[#084d3e] shadow-2xs'
                            : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {cat}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Optional Comment */}
              <div className="space-y-1.5">
                <label className="block text-[11px] font-bold text-slate-600 uppercase tracking-wider">
                  Comments or Suggestions (Optional)
                </label>
                <textarea
                  rows={3}
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  maxLength={1000}
                  placeholder="Tell us what works well or what we can improve..."
                  className="w-full p-3 bg-slate-50 border border-slate-200 rounded-2xl text-xs text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600 resize-none"
                />
              </div>
            </>
          )}

          {errorMsg && (
            <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              disabled={isSubmitting}
              onClick={onClose}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer disabled:opacity-60"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!canSubmit}
              className="min-h-[44px] px-5 py-2 rounded-xl bg-[#084d3e] hover:bg-[#063f33] disabled:opacity-50 text-white text-xs font-bold shadow-sm cursor-pointer active:scale-[0.98] inline-flex items-center gap-1.5"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>{isEditMode ? 'Updating...' : 'Submitting...'}</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>{isEditMode ? 'Update Feedback' : 'Submit Feedback'}</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
