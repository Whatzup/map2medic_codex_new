export type ServiceCategory = 
  | 'all'
  | 'emergency_consult'
  | 'clinical_procedures'
  | 'daily_attendant'
  | 'recovery_physio'
  | 'diagnostics_pharmacy'
  | 'basic_nursing'
  | 'post_hospital_recovery'
  | 'elderly_care'
  | 'rehab_support'
  | 'diagnostic_assistance'
  | 'emergency_support'
  | 'add_on_services'
  | 'nursing' 
  | 'doctor' 
  | 'physiotherapy' 
  | 'diagnostics' 
  | 'equipment_mothercare'
  | string;

export type ServiceType = 'Home Visit' | 'Clinic Visit' | 'Teleconsult';

export interface ServiceCategoryGroup {
  id: number | string;
  categoryCode: string;
  subCategoryName: string;
  consumerGroupTitle: string;
  consumerGroupSubtitle?: string;
  iconSlug?: string;
  name: string;
  title: string;
  description?: string;
}

export interface CareDurationPlan {
  id: string;
  durationName: string;
  laymanLabel: string;
  useCaseBadge: string;
  pricingMode: 'base_price' | 'flat_surcharge' | 'percentage_discount';
  surchargeInr: number;
  discountPct: number;
  billingDaysMultiplier: number;
  sortOrder: number;
  isActive: boolean;
}

export interface ServiceItem {
  id: string;
  name: string;
  laymanTitle?: string;
  laymanSubtitle?: string;
  title?: string;
  subtitle?: string;
  category: ServiceCategory;
  categoryCode?: string;
  categoryId?: number;
  subCategory?: string;
  subCategoryName?: string;
  consumerGroupTitle?: string;
  consumerGroupSubtitle?: string;
  iconSlug?: string;
  searchSynonyms?: string;
  price: number;
  baseAmountLabel: string; // e.g. "per visit", "per session", "per 4-hr shift"
  duration: string;
  serviceType: ServiceType;
  description: string;
  includes: string[];
  popular?: boolean;
  requiresPrescription?: boolean;
  isPriceOnRequest?: boolean;
  priority?: string;
  iconName?: string;
  requiredSkills?: string[];
}

export interface ServiceBookingItem {
  service: ServiceItem;
  assignedProviderId?: string;
  assignedProviderName?: string;
  assignedProviderTitle?: string;
  price: number;
}

export interface MultiServiceCart {
  items: ServiceBookingItem[];
  isCombinedProviderMode: boolean;
  combinedProviderId?: string;
  combinedProviderName?: string;
  totalPrice: number;
  totalDurationMins: number;
}

export type BookingStatus = 
  | 'requested'
  | 'accepted'
  | 'enroute'
  | 'no_provider_available'
  | 'confirmed'
  | 'searching'
  | 'assigning'
  | 'awaiting_provider_approval'
  | 'reassigning'
  | 'provider_cancelled'
  | 'assigned'
  | 'on_the_way'
  | 'en_route'
  | 'arriving'
  | 'arrived'
  | 'service_started'
  | 'in_progress'
  | 'awaiting_completion_confirmation'
  | 'completed'
  | 'cancelled';

export interface BookingAddon {
  id: string;
  name: string;
  price: number;
  description: string;
}

export type PaymentMethod = 'package' | 'upi' | 'card' | 'net_banking' | 'wallet' | 'insurance' | 'cash';

export interface BookingItemRecord {
  completionSource?: 'provider'|'visit_closure';
  id: string;
  serviceId: string;
  title: string;
  subtitle?: string;
  price: number;
  quantity: number;
  status: 'pending' | 'in_progress' | 'completed';
  category?: string;
  unit?: string;
}

export interface Booking {
  id: string; // e.g. "CX-2026-4821"
  patientId?: string;
  patientUserId?: string;
  familyMemberId?: string | null;
  patientRelationship?: string;
  isFamilyBooking?: boolean;
  serviceId: string;
  serviceName: string;
  category: ServiceCategory;
  serviceType: ServiceType;
  patientName: string;
  patientAge: number;
  patientPhone: string;
  patientAddress: string;
  addressId?: string | null;
  patientLat?: number | null;
  patientLng?: number | null;
  date: string;
  timeSlot: string;
  status: BookingStatus;
  basePrice: number;
  addons: BookingAddon[];
  platformFee: number;
  discount: number;
  baseTotalAmount?: number;
  addonTotalAmount?: number;
  finalTotalAmount?: number;
  totalAmount: number;
  paymentMethod: PaymentMethod;
  paymentStatus: 'paid' | 'pending' | 'refund_pending' | 'refunded' | 'insurance_claim_filed';
  cancelledBy?: string | null;
  cancelledAt?: string | null;
  cancelReason?: string | null;
  providerId?: string | null;
  providerName?: string | null;
  providerPhone?: string | null;
  providerTitle?: string | null;
  providerAvatar?: string | null;
  providerRating?: number | null;
  providerReviewCount?: number | null;
  providerExperienceYears?: number | null;
  providerSkills?: string[];
  providerQualifications?: string | null;
  maskedCallEnabled?: boolean;
  statusMessage?: string;
  requestExpiresAt?: string | null;
  medicalNotes?: string;
  prescriptionUrl?: string | null;
  prescriptionFileName?: string | null;
  prescriptions?: PatientPrescriptionRecord[];
  intakeIntent?: string;
  careDuration?: string;
  patientGender?: string;
  recentlyDischarged?: string;
  mobilityStatus?: string;
  liftAvailability?: string;
  landmark?: string;
  emergencyContactPhone?: string;
  otpCode?: string | null;
  startServiceOtp?: string | null;
  completeServiceOtp?: string | null;
  start_otp?: string | null;
  visit_otp?: string | null;
  has_review?: boolean;
  hasReview?: boolean;
  review?: VisitReview | null;
  isCompletedByProvider?: boolean;
  completedByProviderAt?: string;
  isCompletedByPatient?: boolean;
  completedByPatientAt?: string;
  serviceStartedAt?: string;
  checkinOtpVerifiedAt?:string|null;
  serviceEndedAt?: string | null;
  currentEtaMinutes?: number;
  assignmentMode?: 'AUTO' | 'MANUAL';
  approvalStatus?: 'pending' | 'approved' | 'rejected';
  isQueuedFollowup?: boolean;
  precedingBookingId?: string | null;
  estimatedQueueStartAt?: string | null;
  localityAreaName?: string | null;
  isPiiRedacted?: boolean;
  bookingItems?: BookingItemRecord[];
  progressChecklist?: {
    vitalsChecked: boolean;
    medicationAdministered: boolean;
    dressingCompleted: boolean;
  };
  createdAt: string;
  dispatchOutcome?: string;
  dispatchAttempts?: {
    id: string;
    providerId?: string | null;
    attemptNumber: number;
    passNumber: number;
    outcome: string;
    requestedAt?: string | null;
    expiresAt?: string | null;
    respondedAt?: string | null;
  }[];
  otpVerified?: boolean;
  otpVerifiedAt?: string | null;
  providerPayout?: number;
  vitalsRecorded?: {
    bloodPressure?: string;
    pulseRate?: string;
    temperature?: string;
    spO2?: string;
    bloodSugar?: string;
    nurseNotes?: string;
    recordedAt?: string;
  };
}

export type ProviderSpecialty = 
  | 'Registered Nurse (RN)' 
  | 'Senior Registered Nurse (RN)'
  | 'Critical Care Paramedic (EMT-P)'
  | 'Pediatric & Clinical Nurse (RN)'
  | 'Registered Nurse (RN) - Wound Care Specialist'
  | 'General Physician (MD)' 
  | 'Licensed Physiotherapist' 
  | 'Phlebotomist / Lab Tech'
  | 'Pediatric Nurse';

export interface ProviderDocument {
  id: string;
  docType: 'Medical License' | 'Government ID' | 'BLS / CPR Certification' | 'Malpractice Insurance';
  fileName: string;
  uploadedAt: string;
  status: 'verified' | 'pending_review' | 'rejected';
  rejectionReason?: string;
  expiryDate?: string;
}

export interface HealthcareProvider {
  id: string;
  name: string;
  title: ProviderSpecialty;
  avatar: string;
  rating: number;
  reviewCount: number;
  experienceYears: number;
  distanceKm: number;
  etaMinutes: number;
  isAvailable: boolean;
  isDispatchEligible?: boolean;
  verificationStatus?: string;
  credentialVerificationStatus?: CredentialVerificationStatus;
  daysToExpiry?: number | null;
  profilePhotoUrl?: string | null;
  yearsExperience?: number;
  currentLocationName: string;
  latitude?: number | null;
  longitude?: number | null;
  badges: string[];
  hourlyRate: number;
  completedVisits: number;
  phone: string;
  email: string;
  bio: string;
  dateOfBirth?: string;
  age?: number;
  documents: ProviderDocument[];
  pendingPayout: number;
  totalEarningsMonth: number;
  skills?: string[];
  matchedSkills?: string[];
  matchScore?: number;
  serviceRadiusKm?: number;
  pauseNewRequests?: boolean;
  acceptQueuedVisits?: boolean;
  baseLatitude?: number | null;
  baseLongitude?: number | null;
  baseLocalityLabel?: string | null;
  activeShiftDaysCount?: number;
  withinShiftWindow?: boolean;
  dispatchMode?: 'PRIMARY' | 'QUEUED_NEXT';
  precedingBookingId?: string | null;
  estimatedQueueStartMinutes?: number | null;
}

export interface PatientDemandPoint {
  id: string;
  lat?: number | null;
  lng?: number | null;
  isWithinRadius: boolean; // <= 10km vs > 10km
  areaName?: string;       // Explicit name for outer high-demand zones
  demandLevel: 'normal' | 'surge' | 'high';
  patientName?: string;
  requestedProcedure?: string;
  distanceKm?: number;
  etaMinutes?: number;
  surgeMultiplier?: string;
}

export type UserRole = 'patient' | 'provider' | 'admin';

export interface PatientVitalRecord {
  updatedAt?: string | null;
  id: string;
  patientId?: string;
  bookingId?: string | null;
  bloodPressureSys?: number | null;
  bloodPressureDia?: number | null;
  bloodPressure?: string | null;
  heartRate?: number | null;
  temperatureC?: number | null;
  temperatureF?: number | null;
  spO2?: number | null;
  glucoseMgDl?: number | null;
  notes?: string;
  recordedAt?: string | null;
}

export interface PatientPrescriptionRecord {
  id: string;
  bookingId?: string | null;
  patientId?: string;
  familyMemberId?: string | null;
  patientName?: string;
  relationship?: string;
  isSelf?: boolean;
  providerId?: string | null;
  name?: string;
  medicationName?: string;
  dosage?: string;
  frequency?: string;
  doctor: string;
  instructions?: string;
  durationDays?: number;
  issuedAt?: string | null;
  date: string;
  fileUrl?: string | null;
  fileName?: string | null;
}

export interface VisitMedicalNoteRecord {
  id: string;
  source: 'visit_note' | 'vitals' | string;
  bookingId?: string | null;
  serviceName?: string;
  providerName?: string;
  note: string;
  status?: string;
  recordedAt?: string | null;
  readOnly: true;
}

export interface FamilyMemberProfile {
  id: string;
  userId?: string;
  name: string;
  relationship: 'father' | 'mother' | 'spouse' | 'child' | 'sibling' | 'other' | string;
  gender?: string;
  dateOfBirth?: string | null;
  age?: number | null;
  bloodGroup?: string;
  allergies?: string;
  medicalHistory?: string;
  createdAt?: string | null;
}

export interface PatientUser {
  id: string;
  name: string;
  email: string;
  phone: string;
  avatar: string;
  address: string;
  landmark?: string;
  latitude?: number | null;
  longitude?: number | null;
  age?: number;
  gender?: string;
  dateOfBirth?: string;
  bloodGroup?: string;
  allergies?: string;
  medicalHistory?: string;
  visitMedicalHistory?: VisitMedicalNoteRecord[];
  emergencyContact: {
    name: string;
    relationship: string;
    phone: string;
  };
  insuranceProvider?: string;
  insurancePolicyNumber?: string;
  prescriptions?: PatientPrescriptionRecord[];
}

export interface AppNotification {
  id: string;
  userId?: string;
  title: string;
  body: string;
  type?: 'dispatch' | 'vitals' | 'booking' | 'emergency' | 'general' | string;
  isRead: boolean;
  createdAt?: string;
  bookingId?: string;
}

export interface SavedAddress {
  id: string;
  label: 'HOME' | 'WORK' | 'OTHER' | string;
  address: string;
  fullAddress?: string;
  landmark?: string;
  latitude?: number | null;
  longitude?: number | null;
  isDefault?: boolean;
  isPrimary?: boolean;
}

export interface VisitReview {
  id: string;
  bookingId: string;
  patientId?: string;
  providerId?: string;
  rating: number;
  tags: string[];
  reviewText?: string | null;
  createdAt?: string | null;
}

export interface AppFeedback {
  id: string;
  userId: string;
  userRole: 'patient' | 'provider' | string;
  userName?: string | null;
  userEmail?: string | null;
  userPhone?: string | null;
  rating: number;
  category: string;
  categories?: string[];
  comment?: string | null;
  appVersion?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
}

export type CredentialVerificationStatus =
  | 'UNVERIFIED'
  | 'PENDING_REVIEW'
  | 'VERIFIED'
  | 'EXPIRING_SOON'
  | 'EXPIRED'
  | 'REJECTED';

export type GovernmentIdType = 'AADHAAR' | 'PAN' | 'PASSPORT' | 'DRIVING_LICENSE';

export type PoliceVerificationStatus = 'NOT_SUBMITTED' | 'PENDING' | 'VERIFIED' | 'REJECTED';

export type ProviderSubRoute =
  | 'credentials'
  | 'services'
  | 'availability'
  | 'bank-details'
  | 'feedback';

export interface ProviderComplianceSummary {
  providerId: string;
  verificationStatus: CredentialVerificationStatus;
  isDispatchEligible: boolean;
  isAvailable: boolean;
  hasActiveBooking: boolean;
  activeBookingId: string | null;
  daysToExpiry: number | null;
  expiryDate: string | null;
  warning: string | null;
  blockReason: string | null;
}

export interface ProviderCredentials {
  id?: number | string | null;
  providerId: string;
  qualificationTitle: string;
  councilName: string;
  registrationNumber: string;
  governmentIdType: GovernmentIdType;
  governmentIdMasked: string;
  policeVerificationStatus: PoliceVerificationStatus;
  licenseDocUrl: string | null;
  govIdDocUrl: string | null;
  policeDocUrl: string | null;
  issueDate: string | null;
  expiryDate: string | null;
  verificationStatus: CredentialVerificationStatus;
  adminRemarks: string | null;
  verifiedAt: string | null;
  updatedAt: string | null;
  daysToExpiry: number | null;
  isDispatchEligible: boolean;
  warning: string | null;
  blockReason: string | null;
}

export interface ProviderBankAccount {
  id: string;
  providerId?: string;
  accountHolderName: string;
  bankName?: string;
  accountNumberMasked: string | null;
  ifscCode: string | null;
  upiId?: string;
  panNumber?: string | null;
  panNumberMasked?: string | null;
  hasPan?: boolean;
  pennyDropStatus: 'pending' | 'verified' | 'failed' | string;
  verificationStatus?: 'NOT_ADDED' | 'PENDING_REVIEW' | 'VERIFIED' | 'REJECTED' | string;
  verifiedAt?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
}

export interface ProviderProfileOverview {
  providerId: string;
  userId: string;
  name: string;
  title: string;
  email: string;
  phone: string;
  bio: string;
  hourlyRate: number;
  rating: number | null;
  reviewCount: number;
  yearsExperience: number;
  experienceYears: number;
  profilePhotoUrl: string | null;
  avatar: string;
  currentLocationName: string;
  isAvailable: boolean;
  isDispatchEligible: boolean;
  verificationStatus: CredentialVerificationStatus;
  credentialVerificationStatus: CredentialVerificationStatus;
  daysToExpiry: number | null;
  expiryDate: string | null;
  complianceWarning: string | null;
  blockReason: string | null;
  adminRemarks: string | null;
  hasActiveBooking: boolean;
  activeBookingId: string | null;
  activeServicesCount: number;
  completedVisits: number;
  totalEarningsMonth: number;
  schedulesCount: number;
  bankLinked: boolean;
  bankAccount: ProviderBankAccount | null;
  credentials: ProviderCredentials;
  serviceRadiusKm?: number;
  pauseNewRequests?: boolean;
  acceptQueuedVisits?: boolean;
  baseLatitude?: number | null;
  baseLongitude?: number | null;
  baseLocalityLabel?: string | null;
  activeShiftDaysCount?: number;
  withinShiftWindow?: boolean;
  shifts?: ProviderShiftWindow[];
}

export interface ProviderShiftWindow {
  dayOfWeek: number; // 0 = Monday .. 6 = Sunday
  dayLabel: string;
  isActive: boolean;
  startTime: string; // HH:MM
  endTime: string;   // HH:MM
}

export interface ProviderAvailabilitySettings {
  providerId: string;
  serviceRadiusKm: number;
  pauseNewRequests: boolean;
  acceptQueuedVisits: boolean;
  baseLatitude: number | null;
  baseLongitude: number | null;
  baseLocalityLabel: string;
  hourlyRate: number;
  isAvailable: boolean;
  isDispatchEligible: boolean;
  shifts: ProviderShiftWindow[];
}

export type DispatchDeclineReasonCode =
  | 'TOO_FAR'
  | 'MISSING_EQUIPMENT'
  | 'UNAVAILABLE'
  | 'OTHER'
  | 'TIMER_EXPIRED';

export interface RedactedDispatchOffer {
  requestId: string;
  bookingId: string;
  providerId: string;
  attemptNumber: number;
  passNumber: number;
  dispatchMode: 'PRIMARY' | 'QUEUED_NEXT' | string;
  precedingBookingId?: string | null;
  remainingSeconds: number;
  expiresAt?: string | null;
  assignmentMode: string;
  category: string;
  serviceName: string;
  subcategories: string[];
  servicesSummary: string | Array<{ name: string; quantity?: number }>;
  localityAreaName: string;
  distanceKm: number | null;
  etaMinutes: number | null;
  estimatedNetPayout: number;
  totalAmount: number;
  timeSlot: string;
  careDuration?: string;
}

export interface ProviderScheduleSlot {
  id: string;
  provider_id?: string;
  providerId?: string;
  day_of_week?: number;
  dayOfWeek?: number;
  start_time?: string;
  startTime?: string;
  end_time?: string;
  endTime?: string;
  is_active?: number | boolean;
  isActive?: boolean;
}

export interface ProviderPayoutRecord {
  id: string;
  provider_id?: string;
  providerId?: string;
  amount: number;
  status: string;
  payout_method?: string;
  payoutMethod?: string;
  payout_date?: string | null;
  payoutDate?: string | null;
  transaction_ref?: string | null;
  transactionRef?: string | null;
}

export interface VisitKitChecklistItem {
  id: number;
  bookingId: string;
  providerId: string;
  itemKey: string;
  itemLabel: string;
  isConfirmed: boolean;
  confirmedAt?: string | null;
}

export interface VisitBriefingPrescription {
  id: string;
  bookingId?: string | null;
  fileUrl?: string | null;
  fileName: string;
  medicationName: string;
  dosage: string;
  doctor?: string | null;
  issuedAt?: string | null;
}

export interface VisitBriefingEmergencyContact {
  name: string;
  relationship: string;
  phone: string;
}

export interface VisitBriefingOrderedService {
  serviceId: string;
  name: string;
  quantity: number;
  price: number;
}

export interface VisitBriefing {
  success?: boolean;
  bookingId: string;
  scopedMemberId?: string | null;
  patientDisplayName: string;
  age?: number | null;
  gender?: string | null;
  bloodGroup?: string | null;
  relationshipLabel: string;
  allergies: string[];
  medicalConditions: string[];
  uploadedPrescriptions: VisitBriefingPrescription[];
  emergencyContact: VisitBriefingEmergencyContact | null;
  orderedServices: VisitBriefingOrderedService[];
  kitChecklist: VisitKitChecklistItem[];
  kitConfirmedCount: number;
  kitTotalCount: number;
}

export interface AddonCatalogService {
  id: string;
  name: string;
  clinicalName: string;
  subtitle?: string;
  categoryCode?: string;
  subCategoryName?: string;
  price: number;
  duration?: string;
  serviceType?: string;
  requiresPrescription?: boolean;
}

export interface BookingAddonRequest {
  id: number;
  bookingId: string;
  requestedByProviderId: string;
  serviceId: string;
  serviceName: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  clinicalReason: string;
  status: 'PENDING_PATIENT' | 'APPROVED' | 'REJECTED' | string;
  respondedAt?: string | null;
  createdAt?: string | null;
}

export interface BookingAddonsResponse {
  success?: boolean;
  bookingId: string;
  baseTotalAmount: number;
  addonTotalAmount: number;
  finalTotalAmount: number;
  addons: BookingAddonRequest[];
}

export interface VisitEscalation {
  id: number;
  bookingId: string;
  providerId: string;
  escalationType: 'DOCTOR_CONSULT' | 'LONE_WORKER_SOS' | string;
  severity: 'ROUTINE' | 'URGENT' | 'CRITICAL' | string;
  vitalsSnapshot?: Record<string, any> | null;
  providerNote: string;
  latitude?: number | null;
  longitude?: number | null;
  status: 'OPEN' | 'ACKNOWLEDGED' | 'RESOLVED' | string;
  assignedAdminOrDoctor?: string | null;
  resolvedAt?: string | null;
  createdAt?: string | null;
}

export interface ProviderVisitSummaryItem {
  bookingId: string;
  status: string;
  dispatchOutcome?: string | null;
  scheduledOrCreatedAt?: string | null;
  date: string;
  timeSlot: string;
  localityAreaName: string;
  patientDisplayName: string;
  orderedServices: Array<{ name: string; quantity: number; price: number }>;
  serviceName: string;
  baseAmount: number;
  addonAmount: number;
  netPayoutEarned: number;
  patientRating: number | null;
  reviewSnippet?: string | null;
  cancelReason?: string | null;
  completedAt?: string | null;
}

export interface ProviderVisitsPaginatedResponse {
  success: boolean;
  status: 'active' | 'completed' | 'cancelled' | string;
  visits: ProviderVisitSummaryItem[];
  counts: {
    active: number;
    completed: number;
    cancelled: number;
  };
  pagination: {
    limit: number;
    offset: number;
    total: number;
    hasMore: boolean;
  };
}

export interface ProviderVisitAudit {
  readOnly: true;
  bookingId: string;
  status: string;
  assignmentMode: string;
  serviceName: string;
  orderedServices: Array<{ procedureStatus?:string; name: string; quantity: number; price: number }>;
  date: string;
  timeSlot: string;
  localityAreaName: string;
  patientDisplayName: string;
  familyRelation?: string | null;
  cancelReason?: string | null;
  cancelledBy?: string | null;
  timeline: {
    createdAt?: string | null;
    acceptedAt?: string | null;
    enRouteAt?: string | null;
    arrivedAt?: string | null;
    checkinOtpVerifiedAt?: string | null;
    checkoutOtpVerifiedAt?: string | null;
    completedAt?: string | null;
    cancelledAt?: string | null;
    durationMinutes?: number | null;
    events: Array<{
      id: number | string;
      fromStatus?: string | null;
      toStatus: string;
      actorRole: string;
      notes: string;
      timestamp?: string | null;
    }>;
  };
  addons: Array<{
    id: number;
    serviceId: string;
    serviceName: string;
    quantity: number;
    unitPrice: number;
    totalPrice: number;
    clinicalReason: string;
    status: string;
    respondedAt?: string | null;
    createdAt?: string | null;
  }>;
  vitalsLog: Array<{
    id: string;
    bloodPressureSys?: number | null;
    bloodPressureDia?: number | null;
    heartRate?: number | null;
    temperatureC?: number | null;
    spO2?: number | null;
    glucoseMgDl?: number | null;
    notes: string;
    recordedAt?: string | null;
  }>;
  observationNotes: string;
  escalations: {
    doctorConsultCount: number;
    sosCount: number;
    items: Array<{
      id: number;
      escalationType: string;
      severity: string;
      status: string;
      providerNote: string;
      assignedAdminOrDoctor?: string | null;
      resolvedAt?: string | null;
      createdAt?: string | null;
    }>;
  };
  review: {
    id: string;
    rating: number;
    tags: string[];
    reviewText: string;
    createdAt?: string | null;
  } | null;
  financial: {
    baseAmount: number;
    approvedAddonAmount: number;
    grossAmount: number;
    commissionRatePct: number;
    commissionAmount: number;
    netPayout: number;
    settlementStatus: string;
    ledgerEntries: Array<{
      id: number;
      entryType: string;
      grossAmount: number;
      commissionRatePct: number;
      netAmount: number;
      settlementStatus: string;
      description: string;
      createdAt?: string | null;
    }>;
  };
}

export interface ProviderEarningsSummary {
  success: boolean;
  range: '7d' | '30d' | '90d' | string;
  availableBalance: number;
  pendingSettlement: number;
  totalWithdrawn: number;
  pendingWithdrawal?: number;
  minPayoutAmount: number;
  commissionRatePct: number;
  periodGross: number;
  periodCommission: number;
  periodNet: number;
  periodVisitCount: number;
  dailySeries: Array<{
    date: string;
    label: string;
    netEarned: number;
    visitCount: number;
  }>;
  payoutDestination: {
    configured: boolean;
    hasBank: boolean;
    hasUpi: boolean;
    accountHolderName: string;
    bankName: string;
    accountNumberMasked: string | null;
    ifscCode: string | null;
    upiId: string;
    verificationStatus: string;
  };
}

export interface ProviderEarningsLedgerItem {
  rowKey: string;
  itemType: 'VISIT_SETTLEMENT' | 'PAYOUT';
  bookingId: string | null;
  payoutRequestId: number | null;
  title: string;
  localityAreaName?: string | null;
  eventAt?: string | null;
  baseAmount: number;
  addonAmount: number;
  grossAmount: number;
  commissionRatePct: number;
  commissionAmount: number;
  netAmount: number;
  status: string;
  payoutMethod?: 'UPI' | 'BANK_TRANSFER' | string | null;
  destinationMasked?: string | null;
  utrReference?: string | null;
  failureReason?: string | null;
}

export interface ProviderEarningsLedgerResponse {
  success: boolean;
  filter: 'all' | 'visits' | 'payouts' | string;
  items: ProviderEarningsLedgerItem[];
  pagination: {
    limit: number;
    offset: number;
    total: number;
    hasMore: boolean;
  };
}

export interface ProviderPayoutRequestResponse {
  success: boolean;
  payout: {
    id: number;
    providerId: string;
    amount: number;
    payoutMethod: 'UPI' | 'BANK_TRANSFER' | string;
    destinationMasked: string;
    status: string;
    utrReference?: string | null;
    requestedAt?: string | null;
  };
  summary: {
    availableBalance: number;
    pendingSettlement: number;
    totalWithdrawn: number;
    pendingWithdrawal?: number;
  };
}

