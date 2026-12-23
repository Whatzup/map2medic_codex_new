export type AdminRole =
  | 'super_admin'
  | 'clinical_verifier'
  | 'dispatch_ops'
  | 'finance_admin'
  | 'support_agent';

export type AdminTabKey =
  | 'operations'
  | 'finance'
  | 'overview'
  | 'verification'
  | 'bookings'
  | 'users'
  | 'catalog'
  | 'feedback'
  | 'audit';

export interface AdminPrincipal {
  uid: string;
  email: string;
  name: string;
  adminRole: AdminRole;
  is2faEnabled: boolean;
  permissions: string[];
}

export interface AdminBootstrapStatus {
  bootstrapRequired: boolean;
  passcodeConfigured: boolean;
  adminCount: number;
}

export interface AdminAuthResponse {
  requires2fa?: boolean;
  challengeToken?: string;
  accessToken?: string;
  expiresInSeconds?: number;
  admin?: AdminPrincipal;
  totpSetup?: {
    secret: string;
    otpauthUri: string;
    issuer: string;
  };
}

export interface AdminPagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface AdminStuckBookingItem {
  id: string;
  patientName: string;
  serviceName: string;
  status: string;
  assignmentMode: string;
  totalAmount: number;
  deliveryAddress: string;
  createdAt?: string | null;
}

export interface AdminPendingProviderSummary {
  id: string;
  name: string;
  email: string;
  title: string;
  verificationStatus: string;
  pendingDocs: number;
  createdAt?: string | null;
}

export interface AdminOverviewMetrics {
  kpis: {
    activeVisits: number;
    needsAttentionVisits: number;
    pendingProviderKyc: number;
    pendingDocuments: number;
    todayGmvInr: number;
    totalGmvInr: number;
    totalBookings: number;
    totalPatients: number;
    totalProviders: number;
    lowRatingAlerts: number;
  };
  actionQueue: {
    stuckBookings: AdminStuckBookingItem[];
    pendingProviders: AdminPendingProviderSummary[];
  };
}

export interface AdminProviderDocument {
  id: string;
  docType: string;
  fileName: string;
  uploadedAt?: string | null;
  status: 'pending_review' | 'verified' | 'rejected' | string;
  rejectionReason?: string | null;
  documentExpiryDate?: string | null;
  reviewedBy?: string | null;
  reviewedAt?: string | null;
  reviewNotes?: string | null;
}

export interface AdminProviderBankAccount {
  id: string;
  accountHolderName: string;
  accountNumberMasked: string;
  ifscCode: string;
  upiId?: string;
  panNumber: string;
  pennyDropStatus: 'pending' | 'verified' | 'failed' | string;
  verifiedBy?: string | null;
  verifiedAt?: string | null;
}

export interface AdminProviderSkill {
  skillId: string;
  skillName: string;
  proficiencyLevel: string;
  isVerified: boolean;
}

export interface AdminProviderVerificationLog {
  id: string;
  documentId?: string | null;
  previousStatus?: string | null;
  newStatus: string;
  actorUserId?: string | null;
  actorName?: string;
  notes?: string | null;
  createdAt?: string | null;
}

export interface AdminProviderItem {
  id: string;
  userId: string;
  name: string;
  email: string;
  phone: string;
  title: string;
  avatar: string;
  experienceYears: number;
  isAvailable: boolean;
  currentLocationName: string;
  hourlyRate: number;
  bio: string;
  averageRating?: number | null;
  totalReviews: number;
  accountStatus: 'active' | 'suspended' | 'deactivated' | string;
  verificationStatus:
    | 'unverified'
    | 'pending_review'
    | 'under_review'
    | 'approved'
    | 'rejected'
    | 'suspended'
    | string;
  verifiedBy?: string | null;
  verifiedAt?: string | null;
  rejectionReason?: string | null;
  licenseExpiresAt?: string | null;
  commissionRatePct: number;
  cashCreditLimitInr: number;
  profession: string;
  licenceNumber: string;
  issuingBody: string;
  qualifications: string;
  documents: AdminProviderDocument[];
  bankAccount?: AdminProviderBankAccount | null;
  skills: AdminProviderSkill[];
  verificationLogs: AdminProviderVerificationLog[];
  createdAt?: string | null;
}

export interface AdminBookingItem {
  id: string;
  patientId?: string | null;
  patientName: string;
  patientPhone: string;
  providerId?: string | null;
  providerName?: string | null;
  providerTitle?: string | null;
  serviceName: string;
  deliveryAddress: string;
  status: string;
  assignmentMode: string;
  totalAmount: number;
  paymentMethod: string;
  paymentStatus: string;
  startServiceOtp?: string | null;
  isCompletedByPatient: boolean;
  isCompletedByProvider: boolean;
  rxCount: number;
  scheduledDate?: string | null;
  timeSlot: string;
  createdAt?: string | null;
}

export interface AdminBookingTimelineResponse {
  booking: {
    id: string;
    patientId?: string | null;
    patientName: string;
    patientPhone: string;
    deliveryAddress: string;
    providerId?: string | null;
    providerName?: string | null;
    providerTitle?: string | null;
    serviceName: string;
    status: string;
    assignmentMode: string;
    totalAmount: number;
    subtotal: number;
    platformFee: number;
    discount: number;
    paymentMethod: string;
    paymentStatus: string;
    medicalNotes: string;
    startServiceOtp?: string | null;
    isCompletedByPatient: boolean;
    isCompletedByProvider: boolean;
    cancelReason?: string | null;
    cancelledBy?: string | null;
    bookingItems: any[];
    createdAt?: string | null;
  };
  statusHistory: {
    id: number;
    fromStatus?: string | null;
    toStatus: string;
    changedByUserId?: string | null;
    changedByRole: string;
    reasonNotes?: string | null;
    createdAt?: string | null;
  }[];
  dispatchAttempts: {
    id: string;
    providerId?: string | null;
    providerName?: string | null;
    attemptNumber: number;
    passNumber: number;
    outcome: string;
    requestedAt?: string | null;
    respondedAt?: string | null;
  }[];
  prescriptions: {
    id: string;
    medicationName?: string | null;
    doctor?: string | null;
    dosage?: string | null;
    frequency?: string | null;
    instructions?: string | null;
    fileUrl?: string | null;
    fileName?: string | null;
    issuedAt?: string | null;
  }[];
  vitalsHistory: {
    id: string;
    bpSystolic?: number | null;
    bpDiastolic?: number | null;
    heartRateBpm?: number | null;
    temperatureCelsius?: number | null;
    spo2Pct?: number | null;
    bloodGlucoseMgdl?: number | null;
    recordedAt?: string | null;
  }[];
  eligibleProviders: {
    id: string;
    name: string;
    title: string;
    isAvailable: boolean;
    location: string;
  }[];
}

export interface AdminUserItem {
  uid: string;
  name: string;
  email: string;
  phone: string;
  role: 'patient' | 'provider' | 'admin' | string;
  adminRole?: AdminRole | null;
  accountStatus: 'active' | 'suspended' | 'deactivated' | string;
  is2faEnabled: boolean;
  suspendedReason?: string | null;
  suspendedAt?: string | null;
  lastLoginAt?: string | null;
  providerId?: string | null;
  providerVerificationStatus?: string | null;
  providerTitle?: string | null;
  bookingsCount: number;
  createdAt?: string | null;
}

export interface AdminCatalogItem {
  id: string;
  categoryId: number;
  categoryCode: string;
  subCategoryName: string;
  name: string;
  laymanTitle: string;
  price: number;
  baseAmountLabel: string;
  duration: string;
  serviceType: string;
  description: string;
  requiresPrescription: boolean;
  popular: boolean;
}

export interface AdminCatalogCategory {
  id: number;
  categoryCode: string;
  subCategoryName: string;
  consumerGroupTitle: string;
}

export interface AdminAuditLogItem {
  id: string;
  actorUserId?: string | null;
  actorName: string;
  actorEmail: string;
  actorRole: string;
  action: string;
  targetType: string;
  targetId: string;
  beforeState?: Record<string, any> | null;
  afterState?: Record<string, any> | null;
  reason?: string | null;
  ipAddress?: string | null;
  createdAt?: string | null;
}
