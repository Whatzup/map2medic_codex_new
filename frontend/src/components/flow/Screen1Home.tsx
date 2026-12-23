import React, { useState, useMemo } from 'react';
import {
  Search,
  ChevronRight,
  ShieldCheck,
  Plus,
  ArrowRight,
  X,
  Check,
  Clock,
  HelpCircle,
  Info,
  AlertCircle,
  RotateCcw,
  Navigation,
  Activity,
  ShoppingCart
} from 'lucide-react';
import { HeaderBar } from './HeaderBar';
import { ServiceItem as FlowServiceItem } from '../../types/flowTypes';
import { Booking } from '../../types/carex';
import { useCareX } from '../../context/CareXContext';
import {
  MediaThumb,
  CARE_IMAGE_ASSETS,
  InjectionsCategoryIcon,
  WoundCareCategoryIcon,
  VitalsCategoryIcon,
  LabTestsCategoryIcon,
  PhysioCategoryIcon,
  ElderCareCategoryIcon,
} from './MedicalIllustrations';
import { SubcategoryMacroVisual } from './SubcategoryMacroVisual';

interface Screen1HomeProps {
  servicesOnly?: boolean;
  onSelectService?: (service: FlowServiceItem) => void;
  onViewServiceDetails?: (service: FlowServiceItem) => void;
  onNavigateToCart?: () => void;
  onNavigateToTracking?: (step?: 3 | 4 | 5) => void;
  onAddressClick?: () => void;
  onCallSupportClick?: () => void;
  onTabChange?: (tab: 'home' | 'book' | 'orders' | 'profile') => void;
  cartCount?: number;
  hasActiveBooking?: boolean;
  activeBooking?: Booking | null;
  deliveryAddress?: string;
}

// Feature flag: enable Tele category and 24/7 Doctor Tele-Consults
export const ENABLE_TELE_CATEGORY = true;

const isTeleCategory = (categoryCode?: string, title?: string): boolean => {
  const code = (categoryCode || '').trim().toLowerCase();
  const label = (title || '').trim().toLowerCase();
  return code === 'emergency_consult' || code === 'tele' || label === 'tele';
};

export const Screen1Home: React.FC<Screen1HomeProps> = ({
  servicesOnly = false,
  onNavigateToCart,
  onNavigateToTracking,
  onAddressClick,
  onCallSupportClick,
  hasActiveBooking = false,
  activeBooking = null,
  deliveryAddress
}) => {
  const { services: dbServices, categories: dbCategories, isLoadingDb, dbError, refreshData, cartItems, addToCart, showToast } = useCareX();
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('');
  const [expandedServiceId, setExpandedServiceId] = useState<string | null>(null);

  // Dynamic Categories List strictly from MySQL (excluding Tele while disabled)
  const categoriesList = useMemo(() => {
    if (dbCategories && dbCategories.length > 0) {
      return dbCategories
        .filter(c => ENABLE_TELE_CATEGORY || !isTeleCategory(c.categoryCode, c.consumerGroupTitle || c.name || c.title))
        .map(c => ({
          id: c.categoryCode,
          code: c.categoryCode,
          name: c.consumerGroupTitle || c.name || c.title,
          title: c.consumerGroupTitle || c.title,
          subtitle: c.consumerGroupSubtitle || c.description,
          iconSlug: c.iconSlug
        }));
    }
    return [];
  }, [dbCategories]);

  React.useEffect(() => {
    if (categoriesList.length && !categoriesList.some(category => category.id === selectedCategory)) setSelectedCategory(categoriesList[0].id);
  }, [categoriesList, selectedCategory]);

  // Image-Driven Category Renderer
  const renderCategoryIcon = (catCode: string) => {
    switch (catCode) {
      case 'emergency_consult':
      case 'ic_emergency_sos':
        return <VitalsCategoryIcon fullBleed priority />;
      case 'clinical_procedures':
      case 'ic_clinical_proc':
      case 'injections':
        return <InjectionsCategoryIcon fullBleed priority />;
      case 'daily_attendant':
      case 'ic_daily_care':
      case 'elder':
        return <ElderCareCategoryIcon fullBleed priority />;
      case 'recovery_physio':
      case 'ic_recovery_physio':
      case 'physio':
        return <PhysioCategoryIcon fullBleed priority />;
      case 'diagnostics_pharmacy':
      case 'ic_diagnostics_addons':
      case 'lab':
        return <LabTestsCategoryIcon fullBleed priority />;
      case 'wound':
        return <WoundCareCategoryIcon fullBleed priority />;
      case 'vitals':
        return <VitalsCategoryIcon fullBleed priority />;
      default:
        return <InjectionsCategoryIcon fullBleed priority />;
    }
  };

  // Subcategory Macro Visual Renderer (tight close-up clinical action visuals)
  const renderProcedureIllustration = (serv?: FlowServiceItem | null, priority = false) => (
    <SubcategoryMacroVisual
      serviceId={serv?.id}
      category={serv?.category}
      title={serv?.title}
      priority={priority}
    />
  );

  // Convert DB services into FlowServiceItems (strictly live MySQL, zero mock fallback)
  const catalogList: FlowServiceItem[] = useMemo(() => {
    if (dbServices && dbServices.length > 0) {
      return dbServices
        .filter(s => ENABLE_TELE_CATEGORY || !isTeleCategory(s.categoryCode || s.category, s.consumerGroupTitle))
        .map(s => ({
          id: s.id,
          title: s.laymanTitle || s.name || 'Healthcare Service',
          subtitle: s.laymanSubtitle || s.subCategoryName || 'Home Visit Care',
          laymanTitle: s.laymanTitle,
          laymanSubtitle: s.laymanSubtitle,
          consumerGroupTitle: s.consumerGroupTitle,
          searchSynonyms: s.searchSynonyms,
          price: s.price,
          unit: s.baseAmountLabel?.replace('per ', '') || 'visit',
          category: s.categoryCode || s.category || 'clinical_procedures',
          imageType: s.id.includes('wound') || (s.laymanTitle || s.name || '').toLowerCase().includes('wound')
            ? 'wound'
            : s.id.includes('iv')
            ? 'iv-drip'
            : s.id.includes('vac')
            ? 'vaccine'
            : s.id.includes('im')
            ? 'im-injection'
            : s.id.includes('blood') || s.id.includes('lab') || s.categoryCode === 'diagnostics_pharmacy'
            ? 'blood-test'
            : s.id.includes('physio') || s.categoryCode === 'recovery_physio'
            ? 'physio'
            : s.categoryCode === 'daily_attendant'
            ? 'elder'
            : 'injection',
          duration: s.duration || '30 mins',
          description: s.description,
          includes: s.includes
        }));
    }
    return [];
  }, [dbServices]);

  // Filter services by search or category
  const displayedServices = useMemo(() => {
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      return catalogList.filter(
        (s) =>
          s.title.toLowerCase().includes(q) ||
          s.subtitle.toLowerCase().includes(q) ||
          (s.laymanTitle && s.laymanTitle.toLowerCase().includes(q)) ||
          (s.laymanSubtitle && s.laymanSubtitle.toLowerCase().includes(q)) ||
          (s.searchSynonyms && s.searchSynonyms.toLowerCase().includes(q)) ||
          (s.consumerGroupTitle && s.consumerGroupTitle.toLowerCase().includes(q)) ||
          (s.description && s.description.toLowerCase().includes(q))
      );
    }
    return catalogList.filter((s) => s.category === selectedCategory || (selectedCategory === 'clinical_procedures' && s.category === 'injections'));
  }, [catalogList, searchQuery, selectedCategory]);

  const activeCategoryObj = categoriesList.find((c) => c.id === selectedCategory || c.code === selectedCategory);
  const activeCategoryName = activeCategoryObj?.title || activeCategoryObj?.name || 'Care Services';

  const handleTrackBookingClick = () => {
    const s = (activeBooking?.status || '').toLowerCase();
    if (s === 'in_progress' || s === 'service_started' || s === 'awaiting_completion_confirmation') {
      onNavigateToTracking?.(5);
    } else {
      onNavigateToTracking?.(4);
    }
  };

  const totalCartCount = cartItems.reduce((acc, i) => acc + i.quantity, 0);
  const cartSubtotal = cartItems.reduce((sum, i) => sum + (Number(i.service.price) || 0) * i.quantity, 0);
  const cartItemsSummary = cartItems
    .map((i) => (i.quantity > 1 ? `${i.service.title} ×${i.quantity}` : i.service.title))
    .join(', ');
  const activeStatusLower = (activeBooking?.status || '').toLowerCase();
  const hasCurrentVisitBanner = Boolean(
    hasActiveBooking && activeBooking && !['completed', 'cancelled'].includes(activeStatusLower)
  );
  const isBannerPreAcceptance = ['requested', 'searching', 'assigning', 'awaiting_provider_approval', 'reassigning', 'provider_cancelled', 'pending', 'no_provider_available'].includes(activeStatusLower);
  const isBannerExhausted = activeStatusLower === 'no_provider_available';

  const currentVisitStatusLabel = (() => {
    if (isBannerExhausted) return 'No Providers Available';
    if (isBannerPreAcceptance) {
      return activeBooking?.assignmentMode === 'MANUAL'
        ? 'Awaiting Chosen Specialist'
        : 'Confirming Specialist';
    }
    if (activeStatusLower === 'in_progress' || activeStatusLower === 'service_started' || activeStatusLower === 'awaiting_completion_confirmation') {
      return 'Care In Progress';
    }
    if (activeStatusLower === 'arrived' || activeStatusLower === 'arriving') {
      return 'Arrived at Doorstep';
    }
    if (activeStatusLower === 'enroute' || activeStatusLower === 'en_route' || activeStatusLower === 'on_the_way') {
      return 'Specialist En Route';
    }
    return 'Visit Confirmed';
  })();

  const scrollBottomPadding =
    hasCurrentVisitBanner && totalCartCount > 0
      ? 'pb-56'
      : hasCurrentVisitBanner || totalCartCount > 0
      ? 'pb-40'
      : 'pb-24';

  return (
    <div className="flex-1 flex flex-col bg-[#f6f8f7] text-slate-900 text-left relative min-h-screen">
      {/* Top Header */}
      <HeaderBar
        currentAddress={deliveryAddress}
        onAddressClick={onAddressClick}
        onCallSupportClick={onCallSupportClick}
      />

      {/* Scrollable Content */}
      <div className={`flex-1 overflow-y-auto px-3 sm:px-5 py-3.5 space-y-4 ${scrollBottomPadding}`}>

        {/* Editorial Hero Card */}
        {!servicesOnly && <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-teal-900 via-teal-800 to-emerald-800 text-white p-4 sm:p-5 shadow-md">
          <div className="flex items-center justify-between gap-3">
            <div className="space-y-1 flex-1 min-w-0">
              <p className="text-[11px] font-semibold text-emerald-200 uppercase tracking-wider">
                Doorstep Care • 18 Min ETA
              </p>
              <h2 className="text-base sm:text-xl font-bold tracking-tight text-white leading-snug">
                Certified Nursing &amp; Clinical Visits at Home
              </h2>
              <p className="text-xs text-teal-100/85 whitespace-normal leading-snug">
                Verified clinicians with sealed single-use sterile kits.
              </p>
            </div>
            <MediaThumb
              src={CARE_IMAGE_ASSETS.nurseIv}
              alt="Registered Nurse Home Care"
              priority
              aspectClass="aspect-[4/3]"
              className="w-24 sm:w-32 shrink-0 rounded-xl ring-1 ring-white/20 shadow-sm"
            />
          </div>
        </div>}

        {/* Search Bar */}
        <div className="relative flex items-center">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search injections, dressing, vitals..."
            className="w-full bg-white border border-slate-200 rounded-2xl pl-10 pr-10 min-h-[44px] py-2 text-sm placeholder:text-slate-400 text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600 shadow-2xs"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear search"
              className="absolute right-2 min-w-[36px] min-h-[36px] flex items-center justify-center text-slate-400 hover:text-slate-700 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* 1. Care Categories: Full-Bleed Rounded Square Photo Tiles in Single Row */}
        <section className="space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="text-sm sm:text-base font-bold text-slate-900">Care Specialities</h3>
          </div>

          <div className="grid grid-flow-col auto-cols-fr gap-2 sm:gap-3 w-full">
            {categoriesList.map((cat) => {
              const catCode = cat.code || cat.id;
              const isSelected = selectedCategory === catCode && !searchQuery;
              return (
                <button
                  key={catCode}
                  type="button"
                  onClick={() => {
                    setSelectedCategory(catCode);
                    setSearchQuery('');
                  }}
                  className={`group relative aspect-square w-full rounded-2xl overflow-hidden bg-slate-200 transition-all duration-200 ease-out active:scale-[0.97] cursor-pointer min-w-0 ${
                    isSelected
                      ? 'ring-2 ring-teal-600 ring-offset-2 ring-offset-[#f6f8f7] shadow-md'
                      : 'ring-1 ring-slate-200/90 hover:ring-teal-500/60 shadow-xs'
                  }`}
                  title={cat.title || cat.name}
                >
                  <div className="absolute inset-0 w-full h-full transition-transform duration-300 ease-out group-hover:scale-105">
                    {renderCategoryIcon(cat.iconSlug || catCode)}
                  </div>
                  <div
                    className={`absolute inset-0 pointer-events-none transition-colors duration-200 ${
                      isSelected
                        ? 'bg-gradient-to-t from-teal-950/90 via-slate-950/30 to-transparent'
                        : 'bg-gradient-to-t from-slate-950/88 via-slate-950/28 to-transparent'
                    }`}
                  />
                  <div className="absolute inset-x-0 bottom-0 p-1.5 sm:p-2.5 flex items-end justify-center pointer-events-none">
                    <span
                      className={`text-[11px] sm:text-xs leading-tight text-center line-clamp-2 w-full drop-shadow-[0_1px_3px_rgba(0,0,0,0.9)] ${
                        isSelected ? 'font-extrabold text-emerald-200' : 'font-bold text-white'
                      }`}
                    >
                      {cat.name}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* 2. Clinical Services: 3-Column Rounded Square Macro Subcategory Grid */}
        <section className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm sm:text-base font-bold text-slate-900 truncate">
              {searchQuery ? `Results (${displayedServices.length})` : activeCategoryName}
            </h3>
            {totalCartCount > 0 && (
              <button
                type="button"
                onClick={onNavigateToCart}
                className="text-xs font-bold text-teal-800 hover:bg-teal-100 flex items-center gap-1 bg-teal-50 px-3 min-h-[36px] rounded-xl border border-teal-200 transition-all duration-200 ease-out active:scale-[0.97] shrink-0 cursor-pointer"
              >
                <span>Cart ({totalCartCount})</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {dbError && catalogList.length === 0 ? (
            <div className="bg-rose-50 rounded-2xl p-5 text-center border border-rose-200 space-y-2.5 text-rose-900">
              <AlertCircle className="w-6 h-6 text-rose-600 mx-auto" />
              <p className="text-xs font-bold">Database Connection Error / Service Unavailable</p>
              <p className="text-xs text-rose-700">
                Unable to load live clinical services from Hostinger MySQL.
              </p>
              <button
                type="button"
                onClick={() => refreshData(true)}
                className="px-4 min-h-[40px] bg-rose-700 hover:bg-rose-800 text-white rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Retry</span>
              </button>
            </div>
          ) : isLoadingDb && catalogList.length === 0 ? (
            <div className="grid grid-cols-3 lg:grid-cols-4 gap-2.5 sm:gap-3">
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <div key={n} className="flex flex-col gap-1.5">
                  <div className="w-full aspect-square rounded-2xl border border-slate-200/80 shadow-xs skeleton-shimmer" />
                  <div className="h-3.5 w-5/6 rounded skeleton-shimmer" />
                  <div className="h-6 w-full rounded skeleton-shimmer" />
                </div>
              ))}
            </div>
          ) : displayedServices.length === 0 ? (
            <div className="bg-white rounded-2xl p-6 text-center border border-slate-200/80 space-y-2 text-slate-800">
              <ShieldCheck className="w-6 h-6 text-teal-700 mx-auto" />
              <p className="text-sm font-bold text-slate-900">No services found</p>
              <p className="text-xs text-slate-500">Try searching for injections, vitals, or wound care.</p>
              <button
                type="button"
                onClick={() => { setSearchQuery(''); setSelectedCategory(categoriesList[0]?.id || ''); }}
                className="text-xs font-bold text-teal-700 hover:underline pt-1 min-h-[36px] cursor-pointer"
              >
                Reset Filters
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-3 lg:grid-cols-4 gap-2.5 sm:gap-3">
              {displayedServices.map((serv, idx) => {
                const cartItem = cartItems.find((c) => c.service.id === serv.id);
                const qty = cartItem ? cartItem.quantity : 0;

                return (
                  <div
                    key={serv.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => setExpandedServiceId(serv.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setExpandedServiceId(serv.id);
                      }
                    }}
                    className="group flex flex-col text-left cursor-pointer focus:outline-hidden focus-visible:ring-2 focus-visible:ring-teal-600 rounded-2xl"
                    title={`Click to view details for ${serv.title}`}
                  >
                    {/* Outer Rounded-Square Card (80% Image / 20% Price & + Strip) */}
                    <div className="w-full aspect-[1/1.05] rounded-2xl overflow-hidden border border-slate-200/90 group-hover:border-teal-600/70 bg-white shadow-xs group-hover:shadow-md transition-all duration-200 ease-out active:scale-[0.98] flex flex-col">
                      {/* Upper 80% Unobstructed Image Zone */}
                      <div className="h-[80%] flex-[4] min-h-0 w-full overflow-hidden bg-[#f0f7f4] relative">
                        <div className="w-full h-full transition-transform duration-300 ease-out group-hover:scale-105">
                          {renderProcedureIllustration(serv, idx < 6)}
                        </div>
                      </div>

                      {/* Bottom 20% Integrated Price & + Strip */}
                      <div className="h-[20%] min-h-[28px] px-2 bg-white border-t border-slate-100 flex items-center justify-between shrink-0">
                        <div className="min-w-0">
                          <span className="font-mono-num text-[11px] sm:text-xs font-bold text-slate-900 tabular-nums">
                            ₹{serv.price}
                          </span>
                        </div>

                        {qty > 0 ? (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onNavigateToCart?.();
                            }}
                            aria-label={`View ${serv.title} in cart`}
                            className="w-6 h-6 rounded-md bg-emerald-700 hover:bg-emerald-800 text-white flex items-center justify-center shrink-0 cursor-pointer shadow-2xs active:scale-95 transition-all"
                            title="Added to cart"
                          >
                            <Check className="w-3.5 h-3.5 stroke-[2.75]" />
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              if (hasActiveBooking && activeBooking && !['completed', 'cancelled'].includes(activeBooking.status || '')) {
                                showToast('Active Visit In Progress', 'You cannot book another visit until your current visit is completed or cancelled.', 'warning');
                                onNavigateToTracking?.();
                                return;
                              }
                              addToCart(serv);
                            }}
                            aria-label={`Add ${serv.title} to cart`}
                            className="w-6 h-6 rounded-md bg-teal-800 hover:bg-teal-900 text-white flex items-center justify-center shrink-0 cursor-pointer shadow-2xs active:scale-95 transition-all"
                            title="Add to cart"
                          >
                            <Plus className="w-3.5 h-3.5 stroke-[2.75]" />
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Subcategory Label Directly Underneath Card */}
                    <h4 className="mt-1 text-center text-[11px] font-medium text-slate-800 leading-tight line-clamp-2 px-0.5">
                      {serv.title}
                    </h4>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* 3. SERVICE DETAILS MODAL */}
        {expandedServiceId && (() => {
          const modalServ = catalogList.find((s) => s.id === expandedServiceId);
          if (!modalServ) return null;
          const cartItem = cartItems.find((c) => c.service.id === modalServ.id);
          const qty = cartItem ? cartItem.quantity : 0;

          return (
            <div
              className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-slate-950/60 backdrop-blur-xs"
              onClick={() => setExpandedServiceId(null)}
            >
              <div
                className="relative w-full max-w-md bg-white border border-slate-200 rounded-3xl shadow-2xl text-slate-900 max-h-[86vh] flex flex-col overflow-hidden"
                onClick={(e) => e.stopPropagation()}
              >
                {/* Modal Header */}
                <div className="px-4 py-3 flex items-center justify-between border-b border-slate-100 shrink-0 bg-white sticky top-0 z-20">
                  <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                    Service Details
                  </span>
                  <button
                    type="button"
                    onClick={() => setExpandedServiceId(null)}
                    className="min-w-[36px] min-h-[36px] rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center transition-colors cursor-pointer"
                    title="Close popup"
                  >
                    <X className="w-4 h-4 stroke-[2.5]" />
                  </button>
                </div>

                {/* Scrollable Content */}
                <div className="overflow-y-auto p-4 space-y-3.5 flex-1 scrollbar-transparent">
                  <div className="w-full max-w-[220px] mx-auto aspect-square rounded-2xl overflow-hidden border border-slate-200/80 shadow-xs bg-[#f0f7f4]">
                    {renderProcedureIllustration(modalServ)}
                  </div>

                  <div>
                    <h3 className="text-lg font-bold text-slate-900 leading-snug">
                      {modalServ.title}
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {modalServ.subtitle || 'Doorstep Clinical Visit'}
                    </p>
                  </div>

                  <p className="text-xs text-slate-600 leading-relaxed bg-slate-50 p-3 rounded-2xl border border-slate-100">
                    {modalServ.description || 'Doorstep clinical care administered by certified registered nurses with hospital-grade sterile equipment.'}
                  </p>

                  {/* 2-Column Specs Grid */}
                  <div className="grid grid-cols-2 gap-2.5 text-xs">
                    <div className="bg-teal-50/70 p-3 rounded-2xl border border-teal-100 space-y-1">
                      <span className="text-teal-900 font-bold flex items-center gap-1.5">
                        <ShieldCheck className="w-4 h-4 text-teal-700 shrink-0" />
                        <span>Sterile Kit</span>
                      </span>
                      <span className="text-[11px] text-slate-600 block">Single-use unsealed at bedside</span>
                    </div>

                    <div className="bg-teal-50/70 p-3 rounded-2xl border border-teal-100 space-y-1">
                      <span className="text-teal-900 font-bold flex items-center gap-1.5">
                        <Clock className="w-4 h-4 text-teal-700 shrink-0" />
                        <span>Duration</span>
                      </span>
                      <span className="text-[11px] text-slate-600 block">{modalServ.duration || '20–30 mins'}</span>
                    </div>
                  </div>

                  {/* Guidelines */}
                  <div className="p-3 rounded-2xl border border-slate-200/80 space-y-1.5">
                    <span className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                      <Info className="w-3.5 h-3.5 text-teal-700" />
                      <span>Preparation</span>
                    </span>
                    <ul className="text-xs text-slate-600 space-y-1 list-disc list-inside">
                      <li>Keep doctor&apos;s prescription ready (if applicable).</li>
                      <li>Provide a well-lit, clean seated space.</li>
                    </ul>
                  </div>

                  {/* FAQs */}
                  <div className="p-3 rounded-2xl border border-slate-200/80 space-y-1.5">
                    <span className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                      <HelpCircle className="w-3.5 h-3.5 text-teal-700" />
                      <span>Common Questions</span>
                    </span>
                    <div className="space-y-1.5 text-xs">
                      <div>
                        <p className="font-semibold text-slate-800">Is prescription mandatory?</p>
                        <p className="text-slate-500">Nurse verifies Rx on arrival or arranges tele-consultation.</p>
                      </div>
                      <div>
                        <p className="font-semibold text-slate-800">Arrival window?</p>
                        <p className="text-slate-500">Assigned specialist reaches within 15–30 minutes.</p>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Sticky Modal Footer */}
                <div className="px-4 py-3 border-t border-slate-100 flex items-center justify-between gap-3 shrink-0 bg-white">
                  <div>
                    <span className="font-mono-num text-lg font-bold text-slate-900">₹{modalServ.price}</span>
                    <span className="text-xs text-slate-500"> /{modalServ.unit}</span>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      if (hasActiveBooking && activeBooking && !['completed', 'cancelled'].includes(activeBooking.status || '')) {
                        showToast('Active Visit In Progress', 'You cannot book another visit until your current visit is completed or cancelled.', 'warning');
                        setExpandedServiceId(null);
                        onNavigateToTracking?.();
                        return;
                      }
                      addToCart(modalServ);
                      setExpandedServiceId(null);
                    }}
                    className="bg-teal-800 hover:bg-teal-900 text-white font-bold text-xs px-5 min-h-[44px] rounded-xl transition-all duration-200 ease-out active:scale-[0.97] flex items-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-4 h-4 stroke-[2.5]" />
                    <span>{qty > 0 ? 'Add Again' : 'Add to Cart'}</span>
                  </button>
                </div>
              </div>
            </div>
          );
        })()}

        {/* Clean Trust Note */}
        <div className="bg-white border border-slate-200/80 rounded-2xl p-3 flex items-center gap-3 shadow-2xs">
          <div className="w-9 h-9 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h5 className="text-xs font-bold text-slate-900 leading-tight">
              Verified Clinicians • Single-Use Sterile Kits
            </h5>
            <p className="text-[11px] text-slate-500 truncate mt-0.5">
              State-licensed nurses &amp; paramedics tracked live to your home.
            </p>
          </div>
        </div>
      </div>

      {/* Persistent Floating "View Cart" Bar Above Bottom Navigation Bar */}
      {totalCartCount > 0 && (
        <div
          className={`fixed ${
            hasCurrentVisitBanner ? 'bottom-[138px]' : 'bottom-[68px]'
          } inset-x-0 max-w-5xl mx-auto px-3 sm:px-5 z-40 pointer-events-none`}
        >
          <div
            role="button"
            tabIndex={0}
            onClick={() => onNavigateToCart?.()}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onNavigateToCart?.();
              }
            }}
            data-testid="sticky-view-cart-bar"
            className="pointer-events-auto rounded-2xl p-2.5 sm:p-3 bg-[#084d3e] hover:bg-[#063f33] text-white shadow-xl border border-emerald-400/40 flex items-center justify-between gap-2.5 cursor-pointer transition-all duration-200 ease-out active:scale-[0.99]"
          >
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              <div className="w-9 h-9 rounded-xl bg-white/15 flex items-center justify-center shrink-0 relative">
                <ShoppingCart className="w-4 h-4 text-emerald-200" />
                <span className="font-mono-num absolute -top-1 -right-1 bg-emerald-400 text-teal-950 text-[9px] font-extrabold rounded-full min-w-[16px] h-4 px-1 flex items-center justify-center shadow-xs">
                  {totalCartCount}
                </span>
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-xs font-extrabold text-white">
                    {totalCartCount} {totalCartCount === 1 ? 'Service' : 'Services'}
                  </span>
                  <span className="text-emerald-200/80 text-xs">•</span>
                  <span className="text-xs font-extrabold text-emerald-200 font-mono-num">
                    ₹{cartSubtotal.toLocaleString()}
                  </span>
                </div>
                <p className="text-[11px] text-teal-100/90 truncate mt-0.5">
                  {cartItemsSummary}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onNavigateToCart?.();
              }}
              className="shrink-0 bg-white hover:bg-emerald-50 text-teal-950 font-extrabold text-xs px-3.5 min-h-[38px] rounded-xl shadow-sm inline-flex items-center gap-1.5 cursor-pointer transition-all duration-200 ease-out active:scale-[0.97]"
            >
              <span>View Cart</span>
              <ArrowRight className="w-3.5 h-3.5 stroke-[2.5]" />
            </button>
          </div>
        </div>
      )}

      {/* Pinned Floating "Current Visit" Banner Above Bottom Navigation Bar */}
      {hasCurrentVisitBanner && activeBooking && (
        <div className="fixed bottom-[64px] inset-x-0 max-w-5xl mx-auto px-3 sm:px-5 z-40 pointer-events-none">
          <div
            onClick={handleTrackBookingClick}
            className={`pointer-events-auto rounded-2xl p-3 text-white shadow-xl border flex items-center justify-between gap-2.5 cursor-pointer transition-all duration-200 ease-out active:scale-[0.99] ${
              isBannerExhausted
                ? 'bg-gradient-to-r from-amber-800 to-rose-900 border-amber-500/60'
                : 'bg-gradient-to-r from-teal-900 to-emerald-800 border-emerald-500/40'
            }`}
          >
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              <div className="w-9 h-9 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
                {isBannerPreAcceptance ? (
                  <Activity className="w-4 h-4 text-emerald-200" />
                ) : (
                  <Navigation className="w-4 h-4 text-emerald-200" />
                )}
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="text-[10px] font-bold uppercase tracking-wider bg-white/20 text-white px-1.5 py-0.5 rounded">
                    Active Visit
                  </span>
                  <span className="text-[11px] font-semibold text-emerald-200 truncate">
                    {currentVisitStatusLabel}
                  </span>
                </div>
                <p className="text-xs font-bold text-white truncate mt-0.5">
                  {activeBooking.serviceName || 'Home Healthcare Visit'}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handleTrackBookingClick();
              }}
              className="shrink-0 bg-white hover:bg-emerald-50 text-teal-950 font-bold text-xs px-3.5 min-h-[40px] rounded-xl shadow-sm inline-flex items-center gap-1 cursor-pointer transition-all duration-200 ease-out active:scale-[0.97]"
            >
              <span>Track</span>
              <ChevronRight className="w-3.5 h-3.5 stroke-[2.5]" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
