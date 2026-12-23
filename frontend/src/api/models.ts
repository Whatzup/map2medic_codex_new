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
export interface AuthCapabilities {
  emailPassword: boolean;
  mobilePassword: boolean;
  emailOtp: boolean;
  whatsappOtp: boolean;
  smsProvider: 'firebase' | 'msg91';
  msg91Configured: boolean;
  firebaseAdminConfigured: boolean;
}
export interface TrackingResponse {
  bookingId?: string;
  status: string;
  etaMinutes?: number | null;
  providerLat?: number | null;
  providerLng?: number | null;
  patientLat?: number | null;
  patientLng?: number | null;
  currentLocationName?: string | null;
  maskedCallEnabled?: boolean;
  provider?: Record<string, any> | null;
}
export interface ProviderVisitsResponse {
  visits: Booking[];
  counts: { active: number; completed: number; cancelled: number; all: number };
  totalEarningsMonth: number;
}
export interface IpGeocodeResponse {
  success: boolean;
  latitude?: number;
  longitude?: number;
  city?: string;
  region?: string;
  postal?: string;
  source?: string;
  error?: string;
}
export interface SavedCheckout {
  purpose?:'PACKAGE'|'VISIT';
  receipt:string;orderId:string|null;amount:number;state:string;createdAt:string;method:PaymentMethod;
  patientName:string;familyMemberId:string|null;address:string;timeSlot:string;
  assignmentMode:'AUTO'|'MANUAL';selectedProviderId:string|null;medicalNotes:string;
  items:Array<{title:string;quantity:number;serviceId:string}>;bookingDraft:Record<string,any>;canResume:boolean;
}
export interface SafetyAlert {
  status:'OPEN'|'ACKNOWLEDGED'; canResolve:boolean; assigned_admin_or_doctor:string|null;
  id:number; booking_id:string; provider_id:string; severity:string; escalation_type:string;
  latitude:string|null; longitude:string|null;
}