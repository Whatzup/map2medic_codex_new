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

export const identityApi={
getAuthCapabilities: () =>
    requestJson<{ success: boolean; capabilities: AuthCapabilities }>('/auth/capabilities', {
      noCache: true,
    }),
getMe: () =>
    requestJson<{ success: boolean; user: Record<string, any>; token?: string }>('/auth/me', {
      noCache: true,
    }),
signupUser: (payload: Record<string, any>) =>
    requestJson<any>('/auth/signup', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
loginWithPassword: (identifier: string, password: string) =>
    requestJson<any>('/auth/login/password', {
      method: 'POST',
      body: JSON.stringify({ identifier, password }),
    }),
requestOtp: (identifier: string, channel?: 'email' | 'whatsapp' | 'sms') =>
    requestJson<{
      success: boolean;
      channel: 'email' | 'whatsapp' | 'sms';
      mode: 'server_otp' | 'firebase_client';
      identifier: string;
      expiresInSeconds?: number;
      message?: string;
    }>('/auth/otp/request', {
      method: 'POST',
      body: JSON.stringify({ identifier, channel }),
    }),
sendOtp: (identifier: string, role?: UserRole, channel?: 'email' | 'whatsapp' | 'sms') =>
    requestJson<{
      success: boolean;
      channel?: 'email' | 'whatsapp' | 'sms';
      mode?: 'server_otp' | 'firebase_client';
      identifier?: string;
      message?: string;
    }>('/auth/otp/request', {
      method: 'POST',
      body: JSON.stringify({ identifier, role, channel }),
    }),
verifyOtp: (
    identifier: string,
    code: string,
    role?: UserRole,
    channel?: 'email' | 'whatsapp' | 'sms'
  ) =>
    requestJson<any>('/auth/otp/verify', {
      method: 'POST',
      body: JSON.stringify({ identifier, code, role, channel }),
    }),
exchangeFirebaseToken: (idToken: string, role?: UserRole) =>
    requestJson<any>('/auth/firebase/exchange', {
      method: 'POST',
      body: JSON.stringify({ idToken, role }),
    }),
forgotPassword: (identifier: string, channel?: 'email' | 'whatsapp' | 'sms') =>
    requestJson<{
      success: boolean;
      channel: 'email' | 'whatsapp' | 'sms';
      mode: 'server_otp' | 'firebase_client';
      identifier: string;
      message?: string;
    }>('/auth/password/forgot', {
      method: 'POST',
      body: JSON.stringify({ identifier, channel }),
    }),
resetPassword: (
    identifier: string,
    code: string,
    newPassword: string,
    channel?: 'email' | 'whatsapp' | 'sms'
  ) =>
    requestJson<{ success: boolean; message?: string }>('/auth/password/reset', {
      method: 'POST',
      body: JSON.stringify({ identifier, code, newPassword, channel }),
    }),
logout: (payload?: { userId?: string; providerId?: string; role?: UserRole }) =>
    requestJson<{ success: boolean }>('/auth/logout', {
      method: 'POST',
      body: JSON.stringify(payload || {}),
    }),
verifyCheckoutOtpAndComplete: (bookingId: string, otp: string, notes?: string) =>
    requestJson<any>(`/bookings/${encodeURIComponent(bookingId)}/verify-checkout-otp`, {
      method: 'POST',
      body: JSON.stringify({ otp, notes }),
    })
};
