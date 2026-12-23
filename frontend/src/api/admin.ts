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

import {financeApi} from './finance';
export const adminApi={
...financeApi,
reviewSkill: (token:string,provider:string,skill:string,verified:boolean,proficiency:string,reason:string) =>
    requestAdminJson('/admin/providers/'+encodeURIComponent(provider)+'/skills/'+encodeURIComponent(skill)+'/review',
      token,{method:'PATCH',body:JSON.stringify({verified,proficiency,reason})}),
openAlerts: (token:string) => requestAdminJson<{items:SafetyAlert[]}>('/admin/safety/escalations',token),
resolveAlert: (token:string,id:number,note?:string) =>
    requestAdminJson('/admin/safety/escalations/'+id+'/resolve',token,{method:'POST',body:JSON.stringify({note})}),
acknowledgeAlert: (token:string,id:number) =>
    requestAdminJson('/admin/safety/escalations/'+id+'/acknowledge',token,{method:'POST'}),
getBootstrapStatus: () =>
    requestJson<AdminBootstrapStatus>('/admin/auth/bootstrap-status', { noCache: true }),
bootstrap: (payload: {
    name: string;
    email: string;
    password: string;
    passcode?: string;
    enable2fa?: boolean;
  }) =>
    requestJson<AdminAuthResponse>('/admin/auth/bootstrap', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
login: (payload: { identifier?: string; username?: string; email?: string; password: string }) =>
    requestJson<AdminAuthResponse>('/admin/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
requestEmailOtp: (email: string) =>
    requestJson<{ success: boolean; channel?: string; identifier?: string; message?: string }>(
      '/admin/auth/otp/request',
      {
        method: 'POST',
        body: JSON.stringify({ email }),
      }
    ),
verifyEmailOtp: (email: string, code: string) =>
    requestJson<AdminAuthResponse>('/admin/auth/otp/verify', {
      method: 'POST',
      body: JSON.stringify({ email, code }),
    }),
verify2fa: (payload: { challengeToken: string; code: string }) =>
    requestJson<AdminAuthResponse>('/admin/auth/2fa/verify', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
logout: () =>
    requestJson<{ success: boolean }>('/admin/auth/logout', {
      method: 'POST',
    }),
getMe: (token: string) => requestAdminJson<AdminPrincipal>('/admin/auth/me', token),
setup2fa: (token: string) =>
    requestAdminJson<{ secret: string; otpauthUri: string; issuer: string }>(
      '/admin/auth/2fa/setup',
      token,
      { method: 'POST' }
    ),
enable2fa: (token: string, code: string) =>
    requestAdminJson<{ success: boolean; is2faEnabled: boolean }>(
      '/admin/auth/2fa/enable',
      token,
      { method: 'POST', body: JSON.stringify({ code }) }
    ),
disable2fa: (token: string, code: string) =>
    requestAdminJson<{ success: boolean; is2faEnabled: boolean }>(
      '/admin/auth/2fa/disable',
      token,
      { method: 'POST', body: JSON.stringify({ code }) }
    ),
getOverviewMetrics: (token: string) =>
    requestAdminJson<AdminOverviewMetrics>('/admin/overview/metrics', token),
getVerificationQueue: (
    token: string,
    params?: { status?: string; search?: string; page?: number; limit?: number }
  ) => {
    const qs = new URLSearchParams();
    if (params?.status) qs.set('status', params.status);
    if (params?.search) qs.set('search', params.search);
    if (params?.page) qs.set('page', String(params.page));
    if (params?.limit) qs.set('limit', String(params.limit));
    return requestAdminJson<{ items: AdminProviderItem[] } & AdminPagination>(
      `/admin/providers/verification-queue?${qs.toString()}`,
      token
    );
  },
verifyProvider: (
    token: string,
    providerId: string,
    payload: {
      verificationStatus: string;
      rejectionReason?: string;
      licenseExpiresAt?: string;
      commissionRatePct?: number;
      notes?: string;
    }
  ) =>
    requestAdminJson<{ success: boolean; providerId: string; verificationStatus: string }>(
      `/admin/providers/${encodeURIComponent(providerId)}/verify`,
      token,
      { method: 'POST', body: JSON.stringify(payload) }
    ),
verifyProviderDocument: (
    token: string,
    providerId: string,
    docId: string,
    payload: {
      status: 'verified' | 'rejected' | 'pending_review';
      rejectionReason?: string;
      documentExpiryDate?: string;
      reviewNotes?: string;
    }
  ) =>
    requestAdminJson<{ success: boolean; documentId: string; status: string }>(
      `/admin/providers/${encodeURIComponent(providerId)}/documents/${encodeURIComponent(docId)}`,
      token,
      { method: 'PATCH', body: JSON.stringify(payload) }
    ),
verifyProviderBank: (
    token: string,
    providerId: string,
    payload: {
      accountHolderName: string;
      accountNumber?: string;
      ifscCode: string;
      upiId?: string;
      panNumber: string;
      pennyDropStatus?: 'pending' | 'verified' | 'failed';
    }
  ) =>
    requestAdminJson<{ success: boolean; bankAccount: any }>(
      `/admin/providers/${encodeURIComponent(providerId)}/verify-bank`,
      token,
      { method: 'POST', body: JSON.stringify(payload) }
    ),
getBookings: (
    token: string,
    params?: { bucket?: string; search?: string; page?: number; limit?: number }
  ) => {
    const qs = new URLSearchParams();
    if (params?.bucket) qs.set('bucket', params.bucket);
    if (params?.search) qs.set('search', params.search);
    if (params?.page) qs.set('page', String(params.page));
    if (params?.limit) qs.set('limit', String(params.limit));
    return requestAdminJson<{ items: AdminBookingItem[] } & AdminPagination>(
      `/admin/bookings?${qs.toString()}`,
      token
    );
  },
getBookingTimeline: (token: string, bookingId: string) =>
    requestAdminJson<AdminBookingTimelineResponse>(
      `/admin/bookings/${encodeURIComponent(bookingId)}/timeline`,
      token
    ),
reassignBooking: (
    token: string,
    bookingId: string,
    payload: { providerId?: string; mode: 'AUTO' | 'MANUAL'; reason?: string }
  ) =>
    requestAdminJson<any>(
      `/admin/bookings/${encodeURIComponent(bookingId)}/reassign`,
      token,
      { method: 'POST', body: JSON.stringify(payload) }
    ),
overrideBookingStatus: (
    token: string,
    bookingId: string,
    payload: { status: string; reason: string }
  ) =>
    requestAdminJson<{ success: boolean; bookingId: string; previousStatus: string; status: string }>(
      `/admin/bookings/${encodeURIComponent(bookingId)}/override-status`,
      token,
      { method: 'PATCH', body: JSON.stringify(payload) }
    ),
getUsers: (
    token: string,
    params?: { role?: string; status?: string; search?: string; page?: number; limit?: number }
  ) => {
    const qs = new URLSearchParams();
    if (params?.role) qs.set('role', params.role);
    if (params?.status) qs.set('status', params.status);
    if (params?.search) qs.set('search', params.search);
    if (params?.page) qs.set('page', String(params.page));
    if (params?.limit) qs.set('limit', String(params.limit));
    return requestAdminJson<{ items: AdminUserItem[] } & AdminPagination>(
      `/admin/users?${qs.toString()}`,
      token
    );
  },
updateUserStatus: (
    token: string,
    uid: string,
    payload: { accountStatus: 'active' | 'suspended' | 'deactivated'; reason?: string }
  ) =>
    requestAdminJson<{ success: boolean; uid: string; accountStatus: string }>(
      `/admin/users/${encodeURIComponent(uid)}/status`,
      token,
      { method: 'PATCH', body: JSON.stringify(payload) }
    ),
upsertStaff: (
    token: string,
    payload: { name: string; email: string; adminRole: AdminRole; password?: string }
  ) =>
    requestAdminJson<{ success: boolean; staff: any }>('/admin/staff', token, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
getCatalogServices: (
    token: string,
    params?: { category?: string; search?: string; page?: number; limit?: number }
  ) => {
    const qs = new URLSearchParams();
    if (params?.category) qs.set('category', params.category);
    if (params?.search) qs.set('search', params.search);
    if (params?.page) qs.set('page', String(params.page));
    if (params?.limit) qs.set('limit', String(params.limit));
    return requestAdminJson<
      { items: AdminCatalogItem[]; categories: AdminCatalogCategory[] } & AdminPagination
    >(`/admin/catalog/services?${qs.toString()}`, token);
  },
createCatalogService: (token: string, payload: Record<string, any>) =>
    requestAdminJson<{ success: boolean; id: string; name: string; price: number }>(
      '/admin/catalog/services',
      token,
      { method: 'POST', body: JSON.stringify(payload) }
    ),
updateCatalogService: (token: string, serviceId: string, payload: Record<string, any>) =>
    requestAdminJson<{
      success: boolean;
      id: string;
      price: number;
      baseAmountLabel: string;
      duration: string;
      requiresPrescription: boolean;
    }>(`/admin/catalog/services/${encodeURIComponent(serviceId)}`, token, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
deleteCatalogService: (token: string, serviceId: string) =>
    requestAdminJson<{ success: boolean; id: string; deleted: boolean }>(
      `/admin/catalog/services/${encodeURIComponent(serviceId)}`,
      token,
      { method: 'DELETE' }
    ),
getAuditLogs: (
    token: string,
    params?: { targetType?: string; action?: string; search?: string; page?: number; limit?: number }
  ) => {
    const qs = new URLSearchParams();
    if (params?.targetType) qs.set('targetType', params.targetType);
    if (params?.action) qs.set('action', params.action);
    if (params?.search) qs.set('search', params.search);
    if (params?.page) qs.set('page', String(params.page));
    if (params?.limit) qs.set('limit', String(params.limit));
    return requestAdminJson<{ items: AdminAuditLogItem[] } & AdminPagination>(
      `/admin/audit-logs?${qs.toString()}`,
      token
    );
  }
};
