import {patientBookingScreen} from './navigation/patientBooking';
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { CareXProvider, useCareX } from './context/CareXContext';
import { Header } from './components/Header';
import { Footer } from './components/Footer';
import { ToastContainer } from './components/ToastContainer';
import { AuthModal } from './components/modals/AuthModal';
import { RateVisitModal } from './components/modals/RateVisitModal';
import { ProviderIncomingDispatchModal } from './components/modals/ProviderIncomingDispatchModal';
import { OfflineIndicator } from './components/OfflineIndicator';
import { BottomNavBar } from './components/flow/BottomNavBar';

import { Screen1Home } from './components/flow/Screen1Home';
import { Screen2Cart } from './components/flow/Screen2Cart';
import { ServiceDetailsScreen } from './components/flow/ServiceDetailsScreen';
import { FlowServiceItem } from './types/flowTypes';
import {ScreenErrorBoundary} from './components/ScreenErrorBoundary';
import {SavedVisitsBanner} from './components/flow/SavedVisitsBanner';
import {buildBookingDraft} from './lib/bookingDraft';
import { PaymentScreen } from './components/flow/PaymentScreen';
import { Screen3Assignment } from './components/flow/Screen3Assignment';
import { Screen4Tracking } from './components/flow/Screen4Tracking';
import { Screen5ServiceStarted } from './components/flow/Screen5ServiceStarted';
import { CallModal, ChatModal, SpecialistDetailsModal, AddressModal } from './components/flow/Modals';

import { NearbyView } from './components/views/NearbyView';
import { PatientPortalView } from './components/views/PatientPortalView';
import { ProviderHomeView } from './components/views/ProviderHomeView';
import { ProviderPortalView } from './components/views/ProviderPortalView';
import { ProviderVisitsView } from './components/views/ProviderVisitsView';
import { ProviderEarningsView } from './components/views/ProviderEarningsView';
import { ProviderNotificationsView } from './components/views/ProviderNotificationsView';
import { AllScreensView } from './components/views/AllScreensView';

import { OnboardingContainer } from './components/onboarding/OnboardingContainer';

const AppContent: React.FC = () => {
  const { 
    patientUser,
    isLoggedIn,
    isAuthResolved,
    setIsLoggedIn,
    activeTab, 
    setActiveTab,
    activeRole,
    flowCurrentScreen,
    setFlowCurrentScreen,
    cartItems,
    addToCart,
    updateCartQuantity,
    removeFromCart,
    clearCart,
    selectedAddress,
    deliveryAddress,
    setDeliveryAddress,
    isAddressModalOpen,
    addressModalStartInAddMode,
    openAddressModal,
    closeAddressModal,
    submitOrderFromCart,
    assignSpecialistToActiveBooking,
    resetBookingFlow,
    activeBooking,
    bookings,
    hasActiveBooking,
    providers,
    showToast,
    isDbAvailable,
    isLoadingDb,
    dbError,
    refreshData,
  } = useCareX();

  const showDbDownBanner = Boolean(dbError) || (!isLoadingDb && !isDbAvailable);
  const dbDownBanner = showDbDownBanner ? (
    <div
      role="alert"
      data-testid="db-down-banner"
      className="bg-rose-600 text-white px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs font-bold shadow-md z-40 border-b border-rose-700"
    >
      <div className="flex items-start gap-2 min-w-0 flex-1">
        <AlertTriangle className="w-4 h-4 shrink-0 text-amber-200 mt-0.5" />
        <span className="break-words">
          {dbError || 'Database Connection Error / Service Unavailable (HTTP 503)'}
        </span>
      </div>
      <button
        type="button"
        onClick={() => refreshData(true)}
        disabled={isLoadingDb}
        className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-white text-rose-700 hover:bg-rose-50 font-extrabold text-[11px] shrink-0 cursor-pointer disabled:opacity-60"
      >
        <RefreshCw className={`w-3.5 h-3.5 ${isLoadingDb ? 'animate-spin' : ''}`} />
        <span>Retry</span>
      </button>
    </div>
  ) : null;

  const preAcceptanceStatuses = [
    'requested',
    'searching',
    'assigning',
    'awaiting_provider_approval',
    'reassigning',
    'provider_cancelled',
    'pending',
    'no_provider_available'
  ];
  const isPreAcceptance = Boolean(
    activeBooking && preAcceptanceStatuses.includes((activeBooking.status || '').toLowerCase())
  );
  const assignedProvider = !isPreAcceptance && activeBooking?.providerId
    ? providers.find(p => p.id === activeBooking.providerId)
    : undefined;
  const activeSpecialistName = !isPreAcceptance && activeBooking?.providerId
    ? (activeBooking?.providerName || assignedProvider?.name || 'Care Specialist')
    : 'Finding Care Provider...';
  const activeSpecialistAvatar = !isPreAcceptance && activeBooking?.providerId
    ? (activeBooking?.providerAvatar || assignedProvider?.avatar || '/assets/generated/home_vitals_checkup.jpg')
    : '/assets/generated/home_vitals_checkup.jpg';
  const activeSpecialistRole = !isPreAcceptance && activeBooking?.providerId
    ? (activeBooking?.providerTitle || assignedProvider?.title || 'Care Specialist • RN')
    : 'Care Dispatch';

  // Modals state
  const [isCallOpen, setIsCallOpen] = useState(false);
  const [callTarget, setCallTarget] = useState<{ name: string; role: string; avatar: string }>({ 
    name: activeSpecialistName, 
    role: activeSpecialistRole,
    avatar: activeSpecialistAvatar 
  });
  const [isChatOpen, setIsChatOpen] = useState(false);
  const [isSpecialistDetailsOpen, setIsSpecialistDetailsOpen] = useState(false);
  const [isPaymentStep, setIsPaymentStep] = useState(false);

  const handleOpenSpecialistCall = () => {
    setCallTarget({
      name: activeSpecialistName,
      role: activeSpecialistRole,
      avatar: activeSpecialistAvatar
    });
    setIsCallOpen(true);
  };

  const handleOpenSupportCall = () => {
    setCallTarget({
      name: 'Map2Medic 24/7 Helpline',
      role: 'Clinical Triage & Support • 1-800-MAP2MEDIC',
      avatar: '/map2medic_logo.jpeg'
    });
    setIsCallOpen(true);
  };

  const [cartBookingMeta, setCartBookingMeta] = useState<any>(null);
  const [viewingServiceDetails, setViewingServiceDetails] = useState<FlowServiceItem | null>(null);
  const [autoRatingBookingId, setAutoRatingBookingId] = useState<string | null>(null);
  const prevBookingStatusesRef = useRef<Map<string, string>>(new Map());
  const promptedReviewIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!isLoggedIn || activeRole !== 'patient') return;
    if (!Array.isArray(bookings) || bookings.length === 0) return;

    const prevMap = prevBookingStatusesRef.current;
    const isFirstSnapshot = prevMap.size === 0;

    for (const b of bookings) {
      if (!b || !b.id) continue;
      const nextStatus = (b.status || '').toLowerCase();
      const prevStatus = prevMap.get(b.id);
      const alreadyReviewed = Boolean(b.has_review || b.hasReview || b.review);

      if (
        !isFirstSnapshot &&
        prevStatus &&
        prevStatus !== 'completed' &&
        nextStatus === 'completed' &&
        !alreadyReviewed &&
        !promptedReviewIdsRef.current.has(b.id)
      ) {
        promptedReviewIdsRef.current.add(b.id);
        setAutoRatingBookingId(b.id);
      }

      prevMap.set(b.id, nextStatus);
    }
  }, [bookings, activeRole, isLoggedIn]);

  const autoRatingBooking = autoRatingBookingId
    ? bookings.find(
        (b) =>
          b.id === autoRatingBookingId &&
          (b.status || '').toLowerCase() === 'completed' &&
          !b.has_review &&
          !b.hasReview &&
          !b.review
      ) || null
    : null;

  const handleBottomTabChange = (tab: 'home' | 'book' | 'orders' | 'profile') => {
    setIsPaymentStep(false);
    setViewingServiceDetails(null);
    if (tab === 'home') {
      setFlowCurrentScreen(1);
      setActiveTab('home');
    } else if (tab === 'book') {
      setFlowCurrentScreen(patientBookingScreen(activeBooking));
      setActiveTab('services');
    } else if (tab === 'orders') {
      setFlowCurrentScreen(4);
      setActiveTab('orders');
    } else if (tab === 'profile') {
      setActiveTab('patient-portal');
    }
  };

  const isPatientMobileFlow = activeRole === 'patient' && (activeTab === 'home' || activeTab === 'services' || activeTab === 'booking' || activeTab === 'orders' || activeTab === 'patient-portal');

  React.useEffect(() => {
    if (activeTab === 'booking' && flowCurrentScreen !== 2) {
      setFlowCurrentScreen(2);
    }
  }, [activeTab, flowCurrentScreen, setFlowCurrentScreen]);

  const renderPatientFlowScreen = () => {
    if (viewingServiceDetails) {
      return (
        <ServiceDetailsScreen
          service={viewingServiceDetails}
          onBack={() => setViewingServiceDetails(null)}
          onAddToCart={(serv) => {
            addToCart(serv);
          }}
          onGoToCart={() => {
            setViewingServiceDetails(null);
            setFlowCurrentScreen(2);
            setActiveTab('booking');
          }}
          isInCart={cartItems.some(c => c.service.id === viewingServiceDetails.id)}
          deliveryAddress={deliveryAddress}
          onAddressClick={() => openAddressModal(false)}
          onCallSupportClick={handleOpenSupportCall}
        />
      );
    }

    if (isPaymentStep) {
      const subTotal = cartBookingMeta?.customBasePrice ?? cartItems.reduce((acc, item) => acc + item.service.price * item.quantity, 0);
      const totalAmount = cartBookingMeta?.customTotalAmount ?? (subTotal + (cartItems.length > 0 ? 30 : 0));
      return (
        <PaymentScreen key={patientUser?.id}
          cartItems={cartItems}
          bookingDraft={buildBookingDraft({patientUser,selectedAddress,deliveryAddress,cartItems,
            customMeta:cartBookingMeta,method:cartBookingMeta?.preferredPaymentMethod||'upi'})}
          totalAmount={totalAmount}
          deliveryAddress={deliveryAddress}
          prescriptionIds={cartBookingMeta?.prescriptionIds}
          rxPrescriptionId={cartBookingMeta?.rxPrescriptionId}
          familyMemberId={cartBookingMeta?.familyMemberId}
          items={cartBookingMeta?.customBookingItems}
          initialMethod={cartBookingMeta?.preferredPaymentMethod}
          initialGateway={cartBookingMeta?.preferredGateway}
          onAddressClick={() => openAddressModal(false)}
          onCallSupportClick={handleOpenSupportCall}
          onBackToCart={() => setIsPaymentStep(false)}
          onPaymentSuccess={async (method, details) => {
            {
              const created = await submitOrderFromCart(method, details, cartBookingMeta);
              if (created) {
                const s = (created.status || '').toLowerCase();
                if (s === 'in_progress' || s === 'service_started') {
                  setFlowCurrentScreen(5);
                } else if (['accepted', 'assigned', 'enroute', 'en_route', 'on_the_way', 'arrived', 'arriving'].includes(s)) {
                  setFlowCurrentScreen(4);
                } else {
                  setFlowCurrentScreen(3);
                }
                setActiveTab('orders');
              } else {
                throw new Error('Booking could not be confirmed. Check My Bookings before retrying.');
              }
              setIsPaymentStep(false);
            }
          }}
        />
      );
    }

    // Determine current screen
    const screenToRender = activeTab === 'services' ? patientBookingScreen(activeBooking) : activeTab === 'booking' ? 2 : flowCurrentScreen;

    switch (screenToRender) {
      case 1:
        return (
          <Screen1Home
            servicesOnly={activeTab === 'services'}
            onSelectService={(service) => {
              addToCart(service);
              setFlowCurrentScreen(2);
              setActiveTab('booking');
            }}
            onViewServiceDetails={(service) => {
              setViewingServiceDetails(service);
            }}
            onNavigateToCart={() => {
              setFlowCurrentScreen(2);
              setActiveTab('booking');
            }}
            onNavigateToTracking={(step?: 3 | 4 | 5) => {
              const s = (activeBooking?.status || '').toLowerCase();
              const targetStep = step || (
                s === 'in_progress' || s === 'service_started' || s === 'awaiting_completion_confirmation'
                  ? 5
                  : 4
              );
              setFlowCurrentScreen(targetStep);
              setActiveTab('orders');
            }}
            onAddressClick={() => openAddressModal(false)}
            onCallSupportClick={handleOpenSupportCall}
            onTabChange={handleBottomTabChange}
            cartCount={cartItems.reduce((acc, i) => acc + i.quantity, 0)}
            hasActiveBooking={hasActiveBooking}
            activeBooking={activeBooking}
            deliveryAddress={deliveryAddress}
          />
        );

      case 2:
        return (
          <Screen2Cart
            cartItems={cartItems}
            onUpdateQuantity={updateCartQuantity}
            onRemoveItem={removeFromCart}
            onClearCart={clearCart}
            onAddMore={() => {
              setFlowCurrentScreen(1);
              setActiveTab('home');
            }}
            onProceedToBooking={(meta) => {
              setCartBookingMeta(meta);
              setIsPaymentStep(true);
            }}
            onBackToHome={() => {
              setFlowCurrentScreen(1);
              setActiveTab('home');
            }}
            onAddressClick={() => openAddressModal(false)}
            onCallSupportClick={handleOpenSupportCall}
            onTabChange={handleBottomTabChange}
            deliveryAddress={deliveryAddress}
          />
        );

      case 3:
        return (
          <Screen3Assignment
            bookingId={activeBooking?.id?.replace(/^booking-/, '') || ''}
            onSpecialistAssigned={() => {
              setFlowCurrentScreen(4);
              setActiveTab('orders');
            }}
            onAddressClick={() => openAddressModal(false)}
            onCallSupportClick={handleOpenSupportCall}
            onTabChange={handleBottomTabChange}
            deliveryAddress={deliveryAddress}
          />
        );

      case 4:
        return (
          <Screen4Tracking
            onCallSpecialist={handleOpenSpecialistCall}
            onChatSpecialist={() => setIsChatOpen(true)}
            onViewDetails={() => setIsSpecialistDetailsOpen(true)}
            onManageBooking={() => {
              showToast('Manage Booking', 'You can contact your Care Specialist or 24/7 Helpline anytime.', 'info');
            }}
            onAddressClick={() => openAddressModal(false)}
            onCallSupportClick={handleOpenSupportCall}
            onTabChange={handleBottomTabChange}
            deliveryAddress={deliveryAddress}
          />
        );

      case 5:
        return (
          <Screen5ServiceStarted
            onCallSpecialist={handleOpenSpecialistCall}
            onChatSpecialist={() => setIsChatOpen(true)}
            onViewDetails={() => setIsSpecialistDetailsOpen(true)}
            onAddressClick={() => openAddressModal(false)}
            onCallSupportClick={handleOpenSupportCall}
            onResetFlow={() => {
              resetBookingFlow();
            }}
            onTabChange={handleBottomTabChange}
            deliveryAddress={deliveryAddress}
          />
        );

      default:
        return (
          <Screen1Home
            onSelectService={(service) => {
              addToCart(service);
              setFlowCurrentScreen(2);
              setActiveTab('booking');
            }}
            onNavigateToCart={() => {
              setFlowCurrentScreen(2);
              setActiveTab('booking');
            }}
            onNavigateToTracking={(step?: 3 | 4 | 5) => {
              setFlowCurrentScreen(step || 4);
              setActiveTab('orders');
            }}
            onAddressClick={() => openAddressModal(false)}
            onCallSupportClick={handleOpenSupportCall}
            onTabChange={handleBottomTabChange}
            cartCount={cartItems.reduce((acc, i) => acc + i.quantity, 0)}
            hasActiveBooking={hasActiveBooking}
            activeBooking={activeBooking}
            deliveryAddress={deliveryAddress}
          />
        );
    }
  };

  if (!isAuthResolved && isLoggedIn) {
    return (
      <div className="min-h-screen bg-[#f6f8f7] text-slate-800 flex items-center justify-center p-6">
        <div className="bg-white rounded-2xl border border-slate-200/80 p-6 shadow-2xs text-center space-y-3 max-w-xs w-full">
          <div className="w-10 h-10 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center mx-auto">
            <RefreshCw className="w-5 h-5 animate-spin" />
          </div>
          <p className="text-sm font-bold text-slate-900">Restoring your session...</p>
          <p className="text-xs text-slate-500">Verifying credentials with Map2Medic.</p>
        </div>
      </div>
    );
  }

  if (!isLoggedIn) {
    return (
      <div className="min-h-screen bg-[#021b14] text-white flex justify-center sm:items-center sm:py-6 sm:px-4 selection:bg-emerald-500 selection:text-slate-950">
        <div className="w-full sm:max-w-md min-h-screen sm:min-h-0 bg-[#03261d] sm:rounded-3xl sm:shadow-2xl sm:border sm:border-emerald-400/20 relative flex flex-col overflow-hidden">
          {dbDownBanner}
          <OnboardingContainer onComplete={(isNewSignUp, role) => {
            setIsLoggedIn(true);
            const effectiveRole = role || (localStorage.getItem('carex_active_role') as any) || 'patient';
            if (isNewSignUp) {
              if (effectiveRole === 'provider') {
                setActiveTab('provider-portal');
              } else {
                setActiveTab('patient-portal');
              }
            } else if (effectiveRole === 'provider') {
              setActiveTab('provider-home');
            } else {
              setActiveTab('home');
              setFlowCurrentScreen(1);
            }
          }} />
          <ToastContainer />
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#f6f8f7] text-slate-900 flex justify-center selection:bg-teal-600 selection:text-white">
      <div className={`w-full ${isPatientMobileFlow ? 'max-w-5xl' : 'max-w-7xl'} min-h-screen bg-[#f6f8f7] text-slate-900 relative flex flex-col overflow-x-hidden transition-all duration-200`}>
        <Header />
        {dbDownBanner}
        {activeRole==='patient' && !isPaymentStep && <SavedVisitsBanner key={patientUser.id} onOpen={()=>{
          setActiveTab('booking'); setIsPaymentStep(true);
        }}/>} 

        
        <main className={`flex-1 flex flex-col ${isPatientMobileFlow ? '' : 'pb-20'}`}>
          <ScreenErrorBoundary key={`${patientUser?.id}:${activeRole}:${activeTab}:${isPaymentStep}:${flowCurrentScreen}`}
            onHome={()=>{setIsPaymentStep(false);setActiveTab(activeRole==='provider'?'provider-home':'home')}}>
          {isPatientMobileFlow ? (
            activeTab === 'patient-portal' ? <PatientPortalView /> : renderPatientFlowScreen()
          ) : (
            <>
              {activeTab === 'home' && renderPatientFlowScreen()}
              {(activeTab === 'booking' || activeTab === 'services') && renderPatientFlowScreen()}
              {activeTab === 'orders' && renderPatientFlowScreen()}
              {activeTab === 'nearby' && <NearbyView />}
              {activeTab === 'patient-portal' && <PatientPortalView />}
              {activeTab === 'provider-home' && <ProviderHomeView />}
              {activeTab === 'provider-portal' && <ProviderPortalView />}
              {activeTab === 'provider-visits' && <ProviderVisitsView />}
              {activeTab === 'provider-earnings' && <ProviderEarningsView />}
              {activeTab === 'provider-notifications' && <ProviderNotificationsView />}
              {activeTab === 'all-screens' && <AllScreensView />}
            </>
          )}
          </ScreenErrorBoundary>
        </main>

        {isPatientMobileFlow && (
          <BottomNavBar
            activeTab={
              activeTab === 'home' ? 'home' :
              activeTab === 'booking' || activeTab === 'services' ? 'book' :
              activeTab === 'orders' ? 'orders' :
              activeTab === 'patient-portal' ? 'profile' : 'home'
            }
            onTabChange={handleBottomTabChange}
            badgeCount={cartItems.reduce((acc, i) => acc + i.quantity, 0)}
          />
        )}

        {!isPatientMobileFlow && <Footer />}
        <ToastContainer />
        <AuthModal />
        <OfflineIndicator />

        {/* Global Interactive Modals */}
        <CallModal
          isOpen={isCallOpen}
          onClose={() => setIsCallOpen(false)}
          callerName={callTarget.name}
          callerRole={callTarget.role}
          callerAvatar={callTarget.avatar}
        />
        <ChatModal
          isOpen={isChatOpen}
          onClose={() => setIsChatOpen(false)}
          onCallSpecialist={handleOpenSpecialistCall}
        />
        <SpecialistDetailsModal
          isOpen={isSpecialistDetailsOpen}
          onClose={() => setIsSpecialistDetailsOpen(false)}
          onCall={handleOpenSpecialistCall}
          onChat={() => {
            setIsSpecialistDetailsOpen(false);
            setIsChatOpen(true);
          }}
        />
        <AddressModal
          isOpen={isAddressModalOpen}
          onClose={closeAddressModal}
          selectedAddress={deliveryAddress}
          onSelectAddress={(addr) => setDeliveryAddress(addr)}
          initialAddMode={addressModalStartInAddMode}
        />
        <RateVisitModal
          booking={autoRatingBooking}
          isOpen={Boolean(autoRatingBooking)}
          onClose={() => setAutoRatingBookingId(null)}
        />
        <ProviderIncomingDispatchModal />
      </div>
    </div>
  );
};

export default function App() {
  return (
    <CareXProvider>
      <AppContent />
    </CareXProvider>
  );
}
