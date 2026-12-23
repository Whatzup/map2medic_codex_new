import React, { useState, useEffect } from 'react';
import { Star, X, Loader2, CheckCircle2, AlertCircle, Award } from 'lucide-react';
import { Booking } from '../../types/carex';
import { useCareX } from '../../context/CareXContext';
import { MediaThumb, CARE_IMAGE_ASSETS } from '../flow/MedicalIllustrations';

const QUICK_REVIEW_TAGS = [
  'Punctual',
  'Professional',
  'Hygienic',
  'Clear Guidance',
] as const;

interface RateVisitModalProps {
  booking: Booking | null;
  isOpen: boolean;
  onClose: () => void;
  onSubmitted?: (updatedBooking?: Booking) => void;
}

export const RateVisitModal: React.FC<RateVisitModalProps> = ({
  booking,
  isOpen,
  onClose,
  onSubmitted,
}) => {
  const { submitVisitReview, providers } = useCareX();
  const [rating, setRating] = useState<number>(0);
  const [hoveredStar, setHoveredStar] = useState<number>(0);
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [reviewText, setReviewText] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen || !booking) return;
    setRating(booking.review?.rating || 0);
    setHoveredStar(0);
    setSelectedTags(Array.isArray(booking.review?.tags) ? booking.review!.tags : []);
    setReviewText(booking.review?.reviewText || '');
    setErrorMsg(null);
  }, [isOpen, booking]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSubmitting) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, isSubmitting, onClose]);

  if (!isOpen || !booking) return null;

  const assignedProv = booking.providerId ? providers.find((p) => p.id === booking.providerId) : undefined;
  const specialistName = booking.providerName || assignedProv?.name || 'Care Specialist';
  const specialistTitle = booking.providerTitle || assignedProv?.title || 'Registered Nurse (RN)';
  const specialistAvatar = booking.providerAvatar || assignedProv?.avatar || CARE_IMAGE_ASSETS.vitalsCheckup;

  const alreadyReviewed = Boolean(booking.has_review || booking.hasReview || booking.review);
  const activeStarDisplay = hoveredStar || rating;
  const canSubmit = rating >= 1 && rating <= 5 && !isSubmitting && !alreadyReviewed;

  const toggleTag = (tag: string) => {
    setSelectedTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    setIsSubmitting(true);
    setErrorMsg(null);
    try {
      const res = await submitVisitReview(booking.id, {
        rating,
        tags: selectedTags,
        reviewText: reviewText.trim() || undefined,
      });
      if (res.success) {
        onSubmitted?.(res.booking);
        onClose();
      } else if (res.status === 409) {
        setErrorMsg(res.error || 'You have already submitted a review for this visit.');
      } else {
        setErrorMsg(res.error || 'Could not submit your visit review. Please try again.');
      }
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
      aria-labelledby="rate-visit-modal-title"
      className="fixed inset-0 z-[90] flex items-center justify-center p-4 bg-slate-900/65 backdrop-blur-xs animate-in fade-in duration-150"
    >
      <div className="bg-white rounded-3xl shadow-2xl max-w-md w-full border border-slate-200 overflow-hidden text-left">
        <div className="p-4 px-5 bg-gradient-to-r from-[#073b34] to-[#0a4a40] text-white relative">
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onClose}
            aria-label="Close rate medic modal"
            className="absolute top-3.5 right-3.5 min-w-[36px] min-h-[36px] flex items-center justify-center text-emerald-200 hover:text-white rounded-xl hover:bg-white/10 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
          <div className="flex items-center gap-2 pr-10">
            <Award className="w-5 h-5 text-amber-300 shrink-0" />
            <div>
              <h3 id="rate-visit-modal-title" className="text-sm sm:text-base font-bold font-heading">
                Rate Your Care Specialist
              </h3>
              <p className="font-mono-num text-[11px] text-emerald-100 mt-0.5">
                Visit #{booking.id.replace(/^booking-/, '')} • {booking.serviceName}
              </p>
            </div>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="p-4 sm:p-5 space-y-4">
          {/* Specialist Header */}
          <div className="flex items-center gap-3 p-3 rounded-2xl bg-slate-50 border border-slate-200/80">
            <MediaThumb
              src={specialistAvatar}
              alt={specialistName}
              className="w-12 h-12 rounded-2xl border border-teal-200 shrink-0"
              imgClassName="object-top"
            />
            <div className="min-w-0">
              <h4 className="text-sm font-bold text-slate-900 truncate">{specialistName}</h4>
              <p className="text-[11px] text-slate-500 truncate">{specialistTitle}</p>
              <p className="text-[10px] text-teal-700 font-semibold mt-0.5 truncate">
                {booking.date} • {booking.timeSlot}
              </p>
            </div>
          </div>

          {alreadyReviewed ? (
            <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 space-y-2 text-xs text-emerald-950">
              <div className="flex items-center justify-between">
                <span className="font-bold flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  <span>Review Recorded</span>
                </span>
                <span className="font-mono-num font-extrabold text-amber-600 flex items-center gap-1">
                  <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-500" />
                  <span>{booking.review?.rating || rating}/5</span>
                </span>
              </div>
              {booking.review?.tags && booking.review.tags.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {booking.review.tags.map((t) => (
                    <span
                      key={t}
                      className="px-2 py-0.5 rounded-lg bg-white border border-emerald-200 text-[10px] font-bold text-emerald-800"
                    >
                      {t}
                    </span>
                  ))}
                </div>
              )}
              {booking.review?.reviewText && (
                <p className="text-[11px] text-slate-700 italic">&ldquo;{booking.review.reviewText}&rdquo;</p>
              )}
            </div>
          ) : (
            <>
              {/* 1-5 Star Selector */}
              <div className="space-y-1.5">
                <label className="block text-[11px] font-bold text-slate-600 uppercase tracking-wider">
                  How was your bedside care? *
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
                    {rating > 0 ? `${rating} / 5` : 'Required'}
                  </span>
                </div>
              </div>

              {/* Multi-Select Quick Tags */}
              <div className="space-y-1.5">
                <label className="block text-[11px] font-bold text-slate-600 uppercase tracking-wider">
                  What stood out? (Optional)
                </label>
                <div className="flex flex-wrap gap-2">
                  {QUICK_REVIEW_TAGS.map((tag) => {
                    const selected = selectedTags.includes(tag);
                    return (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => toggleTag(tag)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                          selected
                            ? 'bg-teal-800 text-white border-teal-800 shadow-2xs'
                            : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {tag}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Written Review */}
              <div className="space-y-1.5">
                <label className="block text-[11px] font-bold text-slate-600 uppercase tracking-wider">
                  Written Review (Optional)
                </label>
                <textarea
                  rows={3}
                  value={reviewText}
                  onChange={(e) => setReviewText(e.target.value)}
                  maxLength={1000}
                  placeholder="Share details about bedside care, hygiene, or punctuality..."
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
              {alreadyReviewed ? 'Close' : 'Later'}
            </button>
            {!alreadyReviewed && (
              <button
                type="submit"
                disabled={!canSubmit}
                className="min-h-[44px] px-5 py-2 rounded-xl bg-[#084d3e] hover:bg-[#063f33] disabled:opacity-50 text-white text-xs font-bold shadow-sm cursor-pointer active:scale-[0.98] inline-flex items-center gap-1.5"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Submitting...</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Submit Rating</span>
                  </>
                )}
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
};
