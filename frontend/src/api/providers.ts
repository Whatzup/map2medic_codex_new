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

export const providersApi={
getProviders: () => requestJson<HealthcareProvider[]>('/providers', { noCache: true }),
getEligibleProviders: (params: {
    serviceIds?: string[];
    patientLat?: number | null;
    patientLng?: number | null;
    bookingId?: string;
    patientId?: string;
    mode?: 'choose' | 'auto';
  }) => {
    const qs = new URLSearchParams();
    if (params.serviceIds && params.serviceIds.length > 0) {
      qs.set('serviceIds', params.serviceIds.join(','));
    }
    qs.set('mode', params.mode || 'choose');
    if (typeof params.patientLat === 'number') qs.set('patientLat', String(params.patientLat));
    if (typeof params.patientLng === 'number') qs.set('patientLng', String(params.patientLng));
    if (params.bookingId) qs.set('bookingId', params.bookingId);
    if (params.patientId) qs.set('patientId', params.patientId);
    return requestJson<any[] | { providers: any[]; count?: number }>(`/providers/eligible?${qs.toString()}`, { noCache: true });
  },
toggleProviderAvailability: (providerId: string, isAvailable: boolean) =>
    requestJson<any>(`/providers/${encodeURIComponent(providerId)}/availability`, {
      method: 'PATCH',
      body: JSON.stringify({ isAvailable }),
    }),
updateProviderProfile: (providerId: string, payload: Partial<HealthcareProvider>) =>
    requestJson<any>(`/providers/${encodeURIComponent(providerId)}/profile`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
updateProviderSkills: (providerId: string, badges: string[]) =>
    requestJson<any>('/provider/skills', {
      method: 'PATCH',
      body: JSON.stringify({ providerId, badges }),
    }),
uploadProviderDocument: (providerId: string, docType: string, fileName: string) =>
    requestJson<any>(`/providers/${encodeURIComponent(providerId)}/documents`, {
      method: 'POST',
      body: JSON.stringify({ docType, fileName }),
    }),
verifyProviderDocument: (docId: string, status: 'verified' | 'rejected', rejectionReason?: string) =>
    requestJson<any>(`/provider-documents/${encodeURIComponent(docId)}/verify`, {
      method: 'PATCH',
      body: JSON.stringify({ status, rejectionReason }),
    }),
getProviderOverview: (providerId?: string) => {
    const qs = providerId ? `?providerId=${encodeURIComponent(providerId)}` : '';
    return requestJson<{ success: boolean; overview: ProviderProfileOverview }>(
      `/provider/profile/overview${qs}`,
      { noCache: true }
    );
  },
getProviderCredentials: (providerId?: string) => {
    const qs = providerId ? `?providerId=${encodeURIComponent(providerId)}` : '';
    return requestJson<{
      success: boolean;
      credentials: ProviderCredentials;
      compliance: ProviderComplianceSummary;
      documents: any[];
    }>(`/provider/credentials${qs}`, { noCache: true });
  },
updateProviderCredentials: (
    payload: {
      qualification_title: string;
      council_name: string;
      registration_number: string;
      government_id_type: string;
      government_id_masked?: string;
      issue_date?: string | null;
      expiry_date?: string | null;
    },
    providerId?: string
  ) => {
    const qs = providerId ? `?providerId=${encodeURIComponent(providerId)}` : '';
    return requestJson<{
      success: boolean;
      credentials: ProviderCredentials;
      compliance: ProviderComplianceSummary;
    }>(`/provider/credentials${qs}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },
uploadProviderCredentialFile: (formData: FormData, providerId?: string) => {
    const qs = providerId ? `?providerId=${encodeURIComponent(providerId)}` : '';
    return requestJson<{
      success: boolean;
      docType: string;
      fileUrl: string;
      fileName: string;
      credentials: ProviderCredentials;
      compliance: ProviderComplianceSummary;
    }>(`/provider/credentials/upload${qs}`, {
      method: 'POST',
      body: formData,
    });
  },
toggleProviderStatus: (isAvailable: boolean, providerId?: string) => {
    const qs = providerId ? `?providerId=${encodeURIComponent(providerId)}` : '';
    return requestJson<{
      success: boolean;
      id: string;
      isAvailable: boolean;
      isDispatchEligible: boolean;
      compliance: ProviderComplianceSummary;
    }>(`/provider/status${qs}`, {
      method: 'PATCH',
      body: JSON.stringify({ isAvailable, status: isAvailable ? 'ONLINE' : 'OFFLINE' }),
    });
  },
getProviderBankAccount: (providerId?: string) => {
    const qs = providerId ? `?providerId=${encodeURIComponent(providerId)}` : '';
    return requestJson<{ success: boolean; bankAccount: ProviderBankAccount | null }>(
      `/provider/bank-account${qs}`,
      { noCache: true }
    );
  },
upsertProviderBankAccount: (
    payload: {
      accountHolderName: string;
      bankName?: string;
      accountNumber?: string;
      ifscCode?: string;
      upiId?: string;
      panNumber?: string;
    },
    providerId?: string
  ) => {
    const qs = providerId ? `?providerId=${encodeURIComponent(providerId)}` : '';
    return requestJson<{ success: boolean; bankAccount: ProviderBankAccount }>(
      `/provider/bank-details${qs}`,
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      }
    );
  },
getProviderBankDetails: (providerId?: string) => {
    const qs = providerId ? `?providerId=${encodeURIComponent(providerId)}` : '';
    return requestJson<{ success: boolean; bankAccount: ProviderBankAccount | null }>(
      `/provider/bank-details${qs}`,
      { noCache: true }
    );
  },
upsertProviderBankDetails: (
    payload: {
      accountHolderName: string;
      bankName?: string;
      accountNumber?: string;
      ifscCode?: string;
      upiId?: string;
      panNumber?: string;
    },
    providerId?: string
  ) => {
    const qs = providerId ? `?providerId=${encodeURIComponent(providerId)}` : '';
    return requestJson<{ success: boolean; bankAccount: ProviderBankAccount }>(
      `/provider/bank-details${qs}`,
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      }
    );
  },
getProviderAvailabilitySettings: (providerId?: string) => {
    const qs = providerId ? `?providerId=${encodeURIComponent(providerId)}` : '';
    return requestJson<{ success: boolean; settings: ProviderAvailabilitySettings }>(
      `/provider/availability-settings${qs}`,
      { noCache: true }
    );
  },
updateProviderAvailabilitySettings: (
    payload: {
      serviceRadiusKm?: number;
      pauseNewRequests?: boolean;
      acceptQueuedVisits?: boolean;
      baseLatitude?: number | null;
      baseLongitude?: number | null;
      baseLocalityLabel?: string | null;
      hourlyRate?: number;
      shifts?: Array<Pick<ProviderShiftWindow, 'dayOfWeek' | 'isActive' | 'startTime' | 'endTime'>>;
    },
    providerId?: string
  ) => {
    const qs = providerId ? `?providerId=${encodeURIComponent(providerId)}` : '';
    return requestJson<{ success: boolean; settings: ProviderAvailabilitySettings }>(
      `/provider/availability-settings${qs}`,
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      }
    );
  },
toggleProviderPauseRequests: (pauseNewRequests: boolean, providerId?: string) => {
    const qs = providerId ? `?providerId=${encodeURIComponent(providerId)}` : '';
    return requestJson<{ success: boolean; providerId: string; pauseNewRequests: boolean }>(
      `/provider/pause-toggle${qs}`,
      {
        method: 'PATCH',
        body: JSON.stringify({
          pauseNewRequests,
          pause_new_requests: pauseNewRequests,
        }),
      }
    );
  },
getProviderSchedules: (providerId: string) =>
    requestJson<{ success: boolean; schedules: ProviderScheduleSlot[] }>(
      `/providers/${encodeURIComponent(providerId)}/schedules`,
      { noCache: true }
    ),
upsertProviderSchedule: (payload: {
    id?: string;
    providerId: string;
    dayOfWeek: number;
    startTime: string;
    endTime: string;
    isActive: boolean;
  }) =>
    requestJson<{ success: boolean; schedule: ProviderScheduleSlot }>('/schedules', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
getProviderPayouts: (providerId: string) =>
    requestJson<{ success: boolean; payouts: ProviderPayoutRecord[] }>(
      `/providers/${encodeURIComponent(providerId)}/payouts`,
      { noCache: true }
    ),
providerCancelBooking: (bookingId: string, reason: string) =>
    requestJson<{ booking: Booking }>(`/bookings/${encodeURIComponent(bookingId)}/provider-cancel`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),
completeBookingByProvider: (bookingId: string) =>
    requestJson<Booking>(`/bookings/${encodeURIComponent(bookingId)}/complete-provider`, {
      method: 'POST',
    }),
requestProviderForBooking: (bookingId: string, providerId: string) =>
    requestJson<any>(`/v1/bookings/${encodeURIComponent(bookingId)}/request-provider`, {
      method: 'POST',
      body: JSON.stringify({ providerId }),
    }),
getProviderIncomingRequests: (providerId: string) =>
    requestJson<RedactedDispatchOffer[]>(
      `/v1/providers/${encodeURIComponent(providerId)}/incoming-requests`,
      {
        noCache: true,
      }
    ),
getProviderVisitBriefing: (bookingId: string) =>
    requestJson<VisitBriefing>(
      `/provider/visits/${encodeURIComponent(bookingId)}/briefing`,
      { noCache: true }
    ),
toggleProviderKitChecklistItem: (bookingId: string, itemKey: string, isConfirmed?: boolean) =>
    requestJson<{
      success: boolean;
      bookingId: string;
      item: VisitKitChecklistItem | null;
      kitChecklist: VisitKitChecklistItem[];
      confirmedCount: number;
      totalCount: number;
    }>(
      `/provider/visits/${encodeURIComponent(bookingId)}/kit-checklist/${encodeURIComponent(itemKey)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(
          typeof isConfirmed === 'boolean' ? { isConfirmed } : {}
        ),
      }
    ),
getProviderAddonCatalog: (bookingId?: string) => {
    const qs = bookingId ? `?bookingId=${encodeURIComponent(bookingId)}` : '';
    return requestJson<{ success: boolean; bookingId: string | null; services: AddonCatalogService[] }>(
      `/provider/addons/catalog${qs}`,
      { noCache: true }
    );
  },
requestProviderVisitAddon: (
    bookingId: string,
    payload: { serviceId: string; quantity?: number; clinicalReason?: string }
  ) =>
    requestJson<{ success: boolean; addon: BookingAddonRequest }>(
      `/provider/visits/${encodeURIComponent(bookingId)}/addons`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),
getProviderVisitAddons: (bookingId: string) =>
    requestJson<BookingAddonsResponse>(
      `/provider/visits/${encodeURIComponent(bookingId)}/addons`,
      { noCache: true }
    ),
getProviderVisitsPaginated: (params: {
    status?: 'active' | 'completed' | 'cancelled';
    limit?: number;
    offset?: number;
    search?: string;
    providerId?: string;
  }) => {
    const qs = new URLSearchParams();
    if (params.status) qs.set('status', params.status);
    if (params.limit) qs.set('limit', String(params.limit));
    if (typeof params.offset === 'number') qs.set('offset', String(params.offset));
    if (params.search && params.search.trim()) qs.set('search', params.search.trim());
    if (params.providerId) qs.set('providerId', params.providerId);
    return requestJson<ProviderVisitsPaginatedResponse>(
      `/provider/visits?${qs.toString()}`,
      { noCache: true }
    );
  },
getProviderVisitAudit: (bookingId: string) =>
    requestJson<{ success: boolean; audit: ProviderVisitAudit }>(
      `/provider/visits/${encodeURIComponent(bookingId)}/audit`,
      { noCache: true }
    ),
getProviderEarningsSummary: (range: '7d' | '30d' | '90d' = '7d', providerId?: string) => {
    const qs = new URLSearchParams({ range });
    if (providerId) qs.set('providerId', providerId);
    return requestJson<ProviderEarningsSummary>(
      `/provider/earnings/summary?${qs.toString()}`,
      { noCache: true }
    );
  },
getProviderEarningsLedger: (params: {
    limit?: number;
    offset?: number;
    filter?: 'all' | 'visits' | 'payouts';
    providerId?: string;
  } = {}) => {
    const qs = new URLSearchParams();
    if (params.limit) qs.set('limit', String(params.limit));
    if (typeof params.offset === 'number') qs.set('offset', String(params.offset));
    if (params.filter) qs.set('filter', params.filter);
    if (params.providerId) qs.set('providerId', params.providerId);
    return requestJson<ProviderEarningsLedgerResponse>(
      `/provider/earnings/ledger?${qs.toString()}`,
      { noCache: true }
    );
  },
requestProviderPayout: (
    payload: { amount: number; payoutMethod?: 'UPI' | 'BANK_TRANSFER' },
    providerId?: string
  ) => {
    const qs = providerId ? `?providerId=${encodeURIComponent(providerId)}` : '';
    return requestJson<ProviderPayoutRequestResponse>(
      `/provider/earnings/payout-request${qs}`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  },
createPayout: (payload: { providerId: string; amount: number; payoutMethod?: string }) =>
    requestJson<any>('/payouts', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
};
