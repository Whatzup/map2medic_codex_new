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

export const patientsApi={
getPatientProfile: (params?: { uid?: string; email?: string; phone?: string }) => {
    const search = new URLSearchParams();
    if (params?.uid) search.set('uid', params.uid);
    if (params?.email) search.set('email', params.email);
    if (params?.phone) search.set('phone', params.phone);
    const qs = search.toString();
    return requestJson<Partial<PatientUser>>(`/patient/profile${qs ? `?${qs}` : ''}`, {
      noCache: true,
    });
  },
updatePatientProfile: (payload: Record<string, any>) =>
    requestJson<any>('/users/profile', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
getPatientPrescriptions: (patientId: string, familyMemberId?: string) => {
    const qs = familyMemberId ? `?familyMemberId=${encodeURIComponent(familyMemberId)}` : '';
    return requestJson<{ success: boolean; prescriptions: PatientPrescriptionRecord[] }>(
      `/patients/${encodeURIComponent(patientId)}/prescriptions${qs}`,
      { noCache: true }
    );
  },
createPatientPrescription: (
    patientId: string,
    payload: {
      medicationName: string;
      doctor?: string;
      dosage?: string;
      frequency?: string;
      durationDays?: number;
      instructions?: string;
      bookingId?: string;
      familyMemberId?: string;
    }
  ) =>
    requestJson<{ success: boolean; prescription: PatientPrescriptionRecord }>(
      `/patients/${encodeURIComponent(patientId)}/prescriptions`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),
deletePatientPrescription: (patientId: string, rxId: string) =>
    requestJson<{ success: boolean }>(
      `/patients/${encodeURIComponent(patientId)}/prescriptions/${encodeURIComponent(rxId)}`,
      { method: 'DELETE' }
    ),
getPatientVitals: (patientId: string) =>
    requestJson<{ success: boolean; vitals: PatientVitalRecord[] }>(
      `/patients/${encodeURIComponent(patientId)}/vitals`,
      { noCache: true }
    ),
getFamilyMembers: (uid: string) =>
    requestJson<{ success: boolean; familyMembers: FamilyMemberProfile[] }>(
      `/users/${encodeURIComponent(uid)}/family-members`,
      { noCache: true }
    ),
createFamilyMember: (
    uid: string,
    payload: {
      name: string;
      relationship: string;
      gender?: string;
      dateOfBirth?: string;
      age?: number;
      bloodGroup?: string;
      allergies?: string;
      medicalHistory?: string;
    }
  ) =>
    requestJson<{ success: boolean; familyMember: FamilyMemberProfile }>(
      `/users/${encodeURIComponent(uid)}/family-members`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),
updateFamilyMember: (
    uid: string,
    memberId: string,
    payload: Partial<{
      name: string;
      relationship: string;
      gender: string;
      dateOfBirth: string;
      age: number;
      bloodGroup: string;
      allergies: string;
      medicalHistory: string;
    }>
  ) =>
    requestJson<{ success: boolean; familyMember: FamilyMemberProfile }>(
      `/users/${encodeURIComponent(uid)}/family-members/${encodeURIComponent(memberId)}`,
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      }
    ),
deleteFamilyMember: (uid: string, memberId: string) =>
    requestJson<{ success: boolean }>(
      `/users/${encodeURIComponent(uid)}/family-members/${encodeURIComponent(memberId)}`,
      { method: 'DELETE' }
    ),
getUserAddresses: (uid: string) =>
    requestJson<SavedAddress[]>(`/users/${encodeURIComponent(uid)}/addresses`, { noCache: true }),
addUserAddress: (uid: string, payload: Omit<SavedAddress, 'id'>) =>
    requestJson<SavedAddress>(`/users/${encodeURIComponent(uid)}/addresses`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
setDefaultUserAddress: (uid: string, addressId: string) =>
    requestJson<{ success: boolean; isPrimary?: boolean; isDefault?: boolean }>(
      `/users/${encodeURIComponent(uid)}/addresses/${encodeURIComponent(addressId)}/primary`,
      { method: 'PUT' }
    ),
setPrimaryUserAddress: (uid: string, addressId: string) =>
    requestJson<{ success: boolean; isPrimary?: boolean; isDefault?: boolean }>(
      `/users/${encodeURIComponent(uid)}/addresses/${encodeURIComponent(addressId)}/primary`,
      { method: 'PUT' }
    ),
deleteUserAddress: (uid: string, addressId: string) =>
    requestJson<{ success: boolean }>(
      `/users/${encodeURIComponent(uid)}/addresses/${encodeURIComponent(addressId)}`,
      { method: 'DELETE' }
    ),
completeBookingByPatient: (bookingId: string) =>
    requestJson<Booking>(`/bookings/${encodeURIComponent(bookingId)}/complete-patient`, {
      method: 'POST',
    }),
getPatientBookingAddons: (bookingId: string) =>
    requestJson<BookingAddonsResponse>(
      `/patient/bookings/${encodeURIComponent(bookingId)}/addons`,
      { noCache: true }
    ),
respondToPatientBookingAddon: (
    bookingId: string,
    addonId: number,
    decision: 'APPROVED' | 'REJECTED'
  ) =>
    requestJson<{
      success: boolean;
      addon: BookingAddonRequest;
      baseTotalAmount: number;
      addonTotalAmount: number;
      finalTotalAmount: number;
      booking?: Booking;
    }>(
      `/patient/bookings/${encodeURIComponent(bookingId)}/addons/${encodeURIComponent(String(addonId))}/respond`,
      {
        method: 'POST',
        body: JSON.stringify({ decision }),
      }
    ),
uploadPrescriptionFile: (formData: FormData) =>
    requestJson<{ success: boolean; prescription: PatientPrescriptionRecord; fileUrl?: string; fileName?: string }>(
      '/prescriptions/upload',
      {
        method: 'POST',
        body: formData,
      }
    )
};
