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

export const catalogApi={
checkHealth: () =>
    requestJson<{ status: string; service?: string; database?: string }>('/health', { noCache: true }),
getDbStatus: () =>
    requestJson<{ isDbAvailable: boolean; error?: string }>('/db-status', { noCache: true }),
syncUser: (payload: Record<string, any>) =>
    requestJson<any>('/users/sync', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
registerUser: (payload: Record<string, any>) =>
    requestJson<any>('/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
getCategories: () =>
    requestJson<ServiceCategoryGroup[]>('/v1/categories', { noCache: true }),
getCareDurations: () =>
    requestJson<CareDurationPlan[]>('/v1/care-durations', { noCache: true }),
getServices: (categoryId?: string) => {
    const qs = categoryId ? `?categoryId=${encodeURIComponent(categoryId)}` : '';
    return requestJson<ServiceItem[]>(`/services${qs}`, { noCache: true });
  },
getServiceById: (serviceId: string) =>
    requestJson<ServiceItem>(`/v1/services/${encodeURIComponent(serviceId)}`, { noCache: true }),
createService: (service: ServiceItem) =>
    requestJson<ServiceItem>('/services', {
      method: 'POST',
      body: JSON.stringify(service),
    }),
updateServicePricing: (serviceId: string, price: number, baseAmountLabel: string) =>
    requestJson<any>(`/services/${encodeURIComponent(serviceId)}/pricing`, {
      method: 'PUT',
      body: JSON.stringify({ price, baseAmountLabel }),
    }),
deleteService: (serviceId: string) =>
    requestJson<{ success: boolean }>(`/services/${encodeURIComponent(serviceId)}`, {
      method: 'DELETE',
    }),
getStats: () => requestJson<any>('/stats', { noCache: true }),
getSpecialists: (params?: {
    serviceId?: string;
    patientLat?: number | null;
    patientLng?: number | null;
    patientId?: string;
  }) => {
    const qs = new URLSearchParams();
    if (params?.serviceId) qs.set('serviceId', params.serviceId);
    if (typeof params?.patientLat === 'number') qs.set('patientLat', String(params.patientLat));
    if (typeof params?.patientLng === 'number') qs.set('patientLng', String(params.patientLng));
    if (params?.patientId) qs.set('patientId', params.patientId);
    const query = qs.toString();
    return requestJson<any[] | { providers: any[]; count?: number }>(`/v1/specialists${query ? `?${query}` : ''}`, { noCache: true });
  },
triggerLoneWorkerSos: (
    bookingId: string,
    payload?: { latitude?: number | null; longitude?: number | null; note?: string }
  ) =>
    requestJson<{
      success: boolean;
      escalation: VisitEscalation;
      helplineNumber?: string;
    }>(
      `/provider/visits/${encodeURIComponent(bookingId)}/sos`,
      {
        method: 'POST',
        body: JSON.stringify(payload || {}),
      }
    ),
createReview: (payload: {
    bookingId?: string;
    patientId?: string;
    providerId: string;
    rating: number;
    comment?: string;
  }) =>
    requestJson<any>('/reviews', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
getNotifications: (userId: string) =>
    requestJson<{ notifications: AppNotification[] }>(
      `/users/${encodeURIComponent(userId)}/notifications`,
      { noCache: true }
    ),
markNotificationRead: (notifId: string) =>
    requestJson<any>(`/notifications/${encodeURIComponent(notifId)}/read`, {
      method: 'PATCH',
    }),
markAllNotificationsRead: (userId: string) =>
    requestJson<any>(`/users/${encodeURIComponent(userId)}/notifications/read-all`, {
      method: 'PATCH',
    }),
clearUserNotifications: (userId: string) =>
    requestJson<any>(`/users/${encodeURIComponent(userId)}/notifications`, {
      method: 'DELETE',
    }),
ipGeocode: () => requestJson<IpGeocodeResponse>('/geocode/ip', { noCache: true }),
createTeleconsultSession: (bookingId: string) =>
    requestJson('/teleconsult/sessions', {method:'POST',body:JSON.stringify({bookingId})}),
getTeleconsultSession: (bookingId: string) =>
    requestJson<any>(`/teleconsult/sessions/booking/${encodeURIComponent(bookingId)}`, { noCache: true }),
startTeleconsultSession: (sessionId: string) =>
    requestJson<any>(`/teleconsult/sessions/${encodeURIComponent(sessionId)}/start`, { method: 'PATCH' }),
completeTeleconsultSession: (sessionId: string, payload?: { clinicalDirectives?: string; prescriptionNotes?: string }) =>
    requestJson<any>(`/teleconsult/sessions/${encodeURIComponent(sessionId)}/complete`, {
      method: 'PATCH',
      body: JSON.stringify(payload || {}),
    }),
getMyAppFeedback: (role?: 'patient' | 'provider') => {
    const qs = role ? `?role=${encodeURIComponent(role)}` : '';
    return requestJson<{ success: boolean; feedback: AppFeedback | null }>(
      `/feedback/app/me${qs}`,
      { noCache: true }
    );
  },
submitAppFeedback: (payload: {
    userId?: string;
    userRole: 'patient' | 'provider';
    rating: number;
    category?: string;
    categories?: string[];
    comment?: string;
    appVersion?: string;
  }) =>
    requestJson<{ success: boolean; feedback: AppFeedback; isUpdated?: boolean }>('/feedback/app', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
getAdminAppFeedback: (
    params?: { role?: 'patient' | 'provider' | 'all'; rating?: number | 'all' },
    token?: string
  ) => {
    const query = new URLSearchParams();
    if (params?.role && params.role !== 'all') query.set('role', params.role);
    if (params?.rating && params.rating !== 'all') query.set('rating', String(params.rating));
    const qs = query.toString();
    return requestJson<{
      feedback: AppFeedback[];
      total: number;
      averageRating: number | null;
      byRole: { patient: number; provider: number };
    }>(`/admin/feedback/app${qs ? `?${qs}` : ''}`, {
      noCache: true,
      ...(token ? { headers: { Authorization: `Bearer ${token}` } } : {}),
    });
  }
};
