import type {
  PaymentMethod,
  AddonCatalogService,
  AppFeedback,
  AppNotification,
  Booking,
  BookingAddonRequest,
  BookingAddonsResponse,
  CareDurationPlan,
  DispatchDeclineReasonCode,
  FamilyMemberProfile,
  HealthcareProvider,
  PatientPrescriptionRecord,
  PatientUser,
  PatientVitalRecord,
  ProviderAvailabilitySettings,
  ProviderBankAccount,
  ProviderComplianceSummary,
  ProviderCredentials,
  ProviderEarningsLedgerResponse,
  ProviderEarningsSummary,
  ProviderPayoutRecord,
  ProviderPayoutRequestResponse,
  ProviderProfileOverview,
  ProviderScheduleSlot,
  ProviderShiftWindow,
  ProviderVisitAudit,
  ProviderVisitsPaginatedResponse,
  RedactedDispatchOffer,
  SavedAddress,
  ServiceCategoryGroup,
  ServiceItem,
  UserRole,
  VisitBriefing,
  VisitEscalation,
  VisitKitChecklistItem,
  VisitReview,
} from '../types/carex';
import type {
  AdminAuditLogItem,
  AdminAuthResponse,
  AdminBookingItem,
  AdminBookingTimelineResponse,
  AdminBootstrapStatus,
  AdminCatalogCategory,
  AdminCatalogItem,
  AdminOverviewMetrics,
  AdminPagination,
  AdminPrincipal,
  AdminProviderItem,
  AdminRole,
  AdminUserItem,
} from '../types/admin';
import {requestJson,requestAdminJson} from './transport';
import type {AuthCapabilities,TrackingResponse,ProviderVisitsResponse,IpGeocodeResponse,SavedCheckout,SafetyAlert} from './models';

export const bookingsApi={
getBookings: () => requestJson<Booking[]>('/bookings', { noCache: true }),
getBooking: (bookingId: string) =>
    requestJson<Booking>(`/bookings/${encodeURIComponent(bookingId)}`, { noCache: true }),
savedCheckouts: () => requestJson<{gateway?:'mock'|'payu'|'razorpay';drafts:SavedCheckout[]}>('/checkout/drafts',{noCache:true}),
resumeCheckout: (receipt:string) => requestJson<Booking>('/checkout/resume',{method:'POST',body:JSON.stringify({receipt})}),
pendingCheckout: (payload: unknown) => requestJson<{captures?:Array<{receipt:string;amount:number}>;pending: null | {
    receipt:string; amount:number; orderId:string; resumable:boolean;
    method: 'upi' | 'wallet' | 'net_banking' | 'card' | null;
  }}>('/checkout/pending',{method:'POST',body:JSON.stringify(payload)}),
checkoutOrder: (payload: unknown) => requestJson<{key:string;mock?:boolean;receipt:string;orderId:string;amount:number;purpose?:'PACKAGE'|'VISIT';payu?:Record<string,string>}>('/payments/create-order',{method:'POST',body:JSON.stringify(payload)}),
confirmCheckout: (payload: unknown) => requestJson<{success:boolean;mock?:boolean;outcome?:string;paymentId?:string}>('/payments/verify',{method:'POST',body:JSON.stringify(payload)}),
createBooking: (payload: Record<string, any>) =>
    requestJson<Booking>('/bookings', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
getVisitVitals:(bookingId:string)=>requestJson<{success:boolean;booking:Booking}>(`/bookings/${encodeURIComponent(bookingId)}/vitals`,{noCache:true}),
saveVisitVitals:(bookingId:string,vitals:NonNullable<Booking['vitalsRecorded']>)=>requestJson<{success:boolean;booking:Booking}>(`/bookings/${encodeURIComponent(bookingId)}/vitals`,{method:'PUT',body:JSON.stringify(vitals)}),
updateBookingStatus: (
    bookingId: string,
    payload: {
      status: string;
      vitalsRecorded?: Booking['vitalsRecorded'];
      progressChecklist?: any;
      adminOverride?: boolean;
    }
  ) =>
    requestJson<Booking>(`/bookings/${encodeURIComponent(bookingId)}/status`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
cancelVisit: (visitId: string, payload: Record<string, any>) =>
    requestJson<{ success?: boolean; booking?: Booking; error?: string }>(
      `/visits/${encodeURIComponent(visitId)}/cancel`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),
acceptBooking: (bookingId: string, providerId: string) =>
    requestJson<Booking>(`/bookings/${encodeURIComponent(bookingId)}/accept`, {
      method: 'POST',
      body: JSON.stringify({ providerId }),
    }),
markBookingEnroute: (bookingId: string, etaMinutes?: number) =>
    requestJson<Booking>(`/bookings/${encodeURIComponent(bookingId)}/enroute`, {
      method: 'POST',
      body: JSON.stringify({ etaMinutes }),
    }),
markBookingArrived: (bookingId: string) =>
    requestJson<Booking>(`/bookings/${encodeURIComponent(bookingId)}/arrived`, {
      method: 'POST',
    }),
startBookingService: (bookingId: string, otp: string) =>
    requestJson<{ success: boolean; booking: Booking; error?: string }>(
      `/bookings/${encodeURIComponent(bookingId)}/start-service`,
      {
        method: 'POST',
        body: JSON.stringify({ otp }),
      }
    ),
updateBookingItemStatus: (
    bookingId: string,
    itemId: string,
    status: 'Pending' | 'In Progress' | 'Completed'
  ) =>
    requestJson<Booking>(
      `/bookings/${encodeURIComponent(bookingId)}/items/${encodeURIComponent(itemId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      }
    ),
getVisits: (params: { providerId?: string; status?: string; search?: string }) => {
    const qs = new URLSearchParams();
    if (params.providerId) qs.set('providerId', params.providerId);
    if (params.status) qs.set('status', params.status);
    if (params.search && params.search.trim()) qs.set('search', params.search.trim());
    return requestJson<ProviderVisitsResponse>(`/visits?${qs.toString()}`, { noCache: true });
  },
getVisitDetail: (visitId: string, providerId?: string) => {
    const qs = new URLSearchParams();
    if (providerId) qs.set('providerId', providerId);
    const query = qs.toString();
    return requestJson<{ visit?: Booking | null }>(
      `/visits/${encodeURIComponent(visitId)}${query ? `?${query}` : ''}`,
      { noCache: true }
    );
  },
getBookingRequestStatus: (bookingId: string) =>
    requestJson<any>(`/v1/bookings/${encodeURIComponent(bookingId)}/request-status`, {
      noCache: true,
    }),
respondToBookingRequest: (requestId: string, action: 'ACCEPT' | 'DECLINE', providerId?: string) =>
    requestJson<any>(`/v1/booking-requests/${encodeURIComponent(requestId)}/respond`, {
      method: 'POST',
      body: JSON.stringify({ action, providerId }),
    }),
switchBookingToAuto: (bookingId: string) =>
    requestJson<any>(`/v1/bookings/${encodeURIComponent(bookingId)}/switch-to-auto`, {
      method: 'POST',
    }),
retryBookingDispatch: (bookingId: string) =>
    requestJson<any>(`/v1/bookings/${encodeURIComponent(bookingId)}/retry-dispatch`, {
      method: 'POST',
    }),
getRedactedIncomingDispatches: (providerId?: string) => {
    const qs = providerId ? `?providerId=${encodeURIComponent(providerId)}` : '';
    return requestJson<{ success: boolean; requests: RedactedDispatchOffer[] }>(
      `/provider/dispatch/incoming${qs}`,
      { noCache: true }
    );
  },
acceptRedactedDispatch: (bookingId: string, requestId?: string | null, providerId?: string) => {
    const qs = providerId ? `?providerId=${encodeURIComponent(providerId)}` : '';
    return requestJson<any>(`/provider/dispatch/${encodeURIComponent(bookingId)}/accept${qs}`, {
      method: 'POST',
      body: JSON.stringify({ requestId: requestId || undefined, providerId }),
    });
  },
declineRedactedDispatch: (
    bookingId: string,
    payload: {
      requestId?: string | null;
      reasonCode?: DispatchDeclineReasonCode;
      reasonNotes?: string;
      isTimeout?: boolean;
      providerId?: string;
    },
    providerId?: string
  ) => {
    const qs = providerId ? `?providerId=${encodeURIComponent(providerId)}` : '';
    return requestJson<any>(`/provider/dispatch/${encodeURIComponent(bookingId)}/decline${qs}`, {
      method: 'POST',
      body: JSON.stringify({ ...payload, providerId }),
    });
  },
getLiveTracking: (bookingId: string) =>
    requestJson<TrackingResponse>(`/v1/tracking/${encodeURIComponent(bookingId)}`, {
      noCache: true,
    }),
escalateVisitToDoctor: (
    bookingId: string,
    payload: {
      severity: 'ROUTINE' | 'URGENT' | 'CRITICAL';
      note?: string;
      currentVitals?: Record<string, any> | null;
    }
  ) =>
    requestJson<{
      success: boolean;
      escalation: VisitEscalation;
      helplineNumber?: string;
    }>(
      `/provider/visits/${encodeURIComponent(bookingId)}/escalate-doctor`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),
getVisitEscalations: (bookingId: string) =>
    requestJson<{ success: boolean; bookingId: string; escalations: VisitEscalation[] }>(
      `/provider/visits/${encodeURIComponent(bookingId)}/escalations`,
      { noCache: true }
    ),
getCart: (userId: string) =>
    requestJson<any[]>(`/cart?userId=${encodeURIComponent(userId)}`, { noCache: true }),
addCartItem: (payload: { userId?: string; serviceId: string; quantity?: number }) =>
    requestJson<any>('/cart/items', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
updateCartItem: (itemId: string, payload: { delta?: number; quantity?: number; userId?: string }) =>
    requestJson<any>(`/cart/items/${encodeURIComponent(itemId)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
removeCartItem: (itemId: string, userId?: string) => {
    const qs = userId ? `?userId=${encodeURIComponent(userId)}` : '';
    return requestJson<{ success: boolean; id: string; deleted?: boolean }>(
      `/cart/items/${encodeURIComponent(itemId)}${qs}`,
      { method: 'DELETE' }
    );
  },
clearCart: (userId: string) =>
    requestJson<{ success: boolean; deletedCount: number }>(`/cart?userId=${encodeURIComponent(userId)}`, {
      method: 'DELETE',
    }),
submitVisitReview: (
    bookingId: string,
    payload: { rating: number; tags: string[]; reviewText?: string; patientId?: string },
    userId?: string
  ) =>
    requestJson<{
      success: boolean;
      review: VisitReview;
      providerStats?: { providerId: string; averageRating: number; totalReviews: number };
      booking?: Booking;
    }>(`/bookings/${encodeURIComponent(bookingId)}/review`, {
      method: 'POST',
      headers: userId ? { 'X-User-Id': userId } : undefined,
      body: JSON.stringify(payload),
    })
};
