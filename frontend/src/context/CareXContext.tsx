import {parseProviderRoute,buildProviderPath} from '../navigation/providerRoutes';
import {DomainProviders} from './DomainContexts';
import {buildBookingDraft} from '../lib/bookingDraft';
import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { 
  UserRole, 
  ServiceItem, 
  ServiceCategoryGroup,
  CareDurationPlan,
  FamilyMemberProfile,
  HealthcareProvider, 
  Booking, 
  BookingStatus, 
  BookingAddon, 
  PaymentMethod,
  PatientUser,
  PatientVitalRecord,
  AppNotification,
  SavedAddress,
  VisitReview,
  ProviderSubRoute,
  ProviderAvailabilitySettings,
  RedactedDispatchOffer,
  DispatchDeclineReasonCode
} from '../types/carex';
import { calculateAgeFromDob, getDisplayAge } from '../lib/dateUtils';
import { ActiveBookingGuardModal } from '../components/modals/ActiveBookingGuardModal';
import { FlowCartItem, FlowServiceItem, FlowSpecialist, ScreenId } from '../types/flowTypes';
import { api, ApiError, isServiceUnavailableError, setAuthToken, type AuthCapabilities } from '../api/client';
import { auth as firebaseAuth } from '../lib/firebase';
import { RealtimeEvent, RealtimeEventClient } from '../services/realtimeClient';

const EMPTY_PATIENT: PatientUser = {
  id: '',
  name: '',
  email: '',
  phone: '',
  avatar: '',
  address: '',
  landmark: '',
  age: 0,
  gender: '',
  dateOfBirth: '',
  bloodGroup: '',
  allergies: '',
  medicalHistory: '',
  emergencyContact: {
    name: '',
    relationship: '',
    phone: '',
  },
  insuranceProvider: '',
  insurancePolicyNumber: '',
  prescriptions: [],
};

export type NavigationTab = 
  | 'home'
  | 'services' 
  | 'booking' 
  | 'orders'
  | 'nearby' 
  | 'patient-portal' 
  | 'provider-home'
  | 'provider-portal'
  | 'provider-visits'
  | 'provider-earnings'
  | 'provider-notifications'
  | 'all-screens';

const syncProviderBrowserUrl = (tab: NavigationTab, subView: ProviderSubRoute | null) => {
  if (typeof window === 'undefined') return;
  const target = buildProviderPath(tab, subView);
  if (!target) {
    if (window.location.pathname.startsWith('/provider')) {
      window.history.replaceState({}, '', '/');
    }
    return;
  }
  if (window.location.pathname !== target) {
    window.history.pushState({}, '', target);
  }
};

export interface ToastMessage {
  id: string;
  title: string;
  message: string;
  type: 'success' | 'info' | 'warning' | 'error';
}

export interface DbStats {
  totalServices: number;
  totalProviders: number;
  availableProviders: number;
  totalBookings: number;
  activeDispatches: number;
  completedVisits: number;
  totalRevenue: number;
  verifiedDocs: number;
  pendingDocs: number;
}

export type { SavedAddress };

export const ACTIVE_BOOKING_STATUSES = [
  'requested',
  'pending',
  'confirmed',
  'searching',
  'assigning',
  'awaiting_provider_approval',
  'reassigning',
  'provider_cancelled',
  'no_provider_available',
  'scheduled',
  'accepted',
  'assigned',
  'enroute',
  'on_the_way',
  'en_route',
  'arriving',
  'arrived',
  'service_started',
  'in_progress',
  'awaiting_completion_confirmation'
];
export const TERMINAL_BOOKING_STATUSES = ['completed', 'cancelled'];

interface CareXContextType {
  activeRole: UserRole;
  setActiveRole: (role: UserRole, navigateToPortal?: boolean) => void;
  activeTab: NavigationTab;
  setActiveTab: (tab: NavigationTab) => void;
  providerProfileSubView: ProviderSubRoute | null;
  setProviderProfileSubView: (sub: ProviderSubRoute | null) => void;
  openProviderSubRoute: (sub: ProviderSubRoute | null) => void;
  services: ServiceItem[];
  categories: ServiceCategoryGroup[];
  careDurationPlans: CareDurationPlan[];
  providers: HealthcareProvider[];
  bookings: Booking[];
  patientUser: PatientUser;
  selectedServiceForBooking: ServiceItem | null;
  setSelectedServiceForBooking: (srv: ServiceItem | null) => void;
  selectedServicesForBooking: ServiceItem[];
  addServiceToBooking: (service: ServiceItem) => void;
  removeServiceFromBooking: (serviceId: string) => void;
  toggleServiceInBooking: (service: ServiceItem) => void;
  clearBookingServices: () => void;

  // Address selection & location context (Urban Company / Snabbit model)
  savedAddresses: SavedAddress[];
  selectedAddress: SavedAddress | null;
  setSelectedAddress: (addr: SavedAddress | null) => void;
  addSavedAddress: (addr: Omit<SavedAddress, 'id'>) => Promise<SavedAddress> | SavedAddress;
  setPrimaryAddress: (addressId: string) => Promise<void>;
  deleteSavedAddress: (addressId: string) => Promise<void>;
  isAddressModalOpen: boolean;
  addressModalStartInAddMode: boolean;
  openAddressModal: (startInAddMode?: boolean) => void;
  closeAddressModal: () => void;

  // Service Mode (Instant Paramedic vs. Schedule for Later)
  serviceMode: 'instant' | 'scheduled';
  setServiceMode: (mode: 'instant' | 'scheduled') => void;
  
  // Database status & live stats
  isLoadingDb: boolean;
  isDbAvailable: boolean;
  dbError: string | null;
  clearDbError: () => void;
  dbStats: DbStats | null;
  refreshData: (forceFull?: boolean) => Promise<void>;
  refreshSingleBooking: (bookingId: string) => Promise<Booking | null>;
  fetchProviderVisits: (
    providerId: string,
    statusFilter?: 'active' | 'completed' | 'cancelled' | 'all',
    search?: string
  ) => Promise<{
    visits: Booking[];
    counts: { active: number; completed: number; cancelled: number; all: number };
    totalEarningsMonth: number;
  }>;
  getCachedProviderVisits: (
    providerId: string,
    statusFilter?: 'active' | 'completed' | 'cancelled' | 'all',
    search?: string
  ) => {
    visits: Booking[];
    counts: { active: number; completed: number; cancelled: number; all: number };
    totalEarningsMonth: number;
  } | null;
  invalidateProviderVisitsCache: (providerId?: string) => void;
  fetchVisitDetail: (visitId: string, providerId?: string) => Promise<Booking | null>;
  submitProviderReview: (data: { bookingId?: string; providerId: string; rating: number; comment?: string }) => Promise<void>;
  submitVisitReview: (
    bookingId: string,
    data: { rating: number; tags: string[]; reviewText?: string }
  ) => Promise<{ success: boolean; review?: VisitReview; booking?: Booking; error?: string; status?: number }>;

  // Actions
  startBookingWithService: (service: ServiceItem) => void;
  updateBookingStatus: (bookingId: string, status: BookingStatus, vitals?: Booking['vitalsRecorded'], checklist?: any) => Promise<void>;
  cancelBooking: (bookingId: string, reason?: string) => Promise<void>;
  toggleProviderAvailability: (providerId: string) => Promise<void>;
  verifyProviderDocument: (providerId: string, docId: string, status: 'verified' | 'rejected', reason?: string) => Promise<void>;
  updateServicePricing: (serviceId: string, newPrice: number, baseLabel: string) => Promise<void>;
  addNewService: (service: Omit<ServiceItem, 'id'>) => Promise<void>;
  deleteService: (serviceId: string) => Promise<void>;
  
  // Profile Management (Patient & Provider) & Family Members
  patientVitals: PatientVitalRecord[];
  familyMembers: FamilyMemberProfile[];
  isLoadingMedicalRecords: boolean;
  refreshPatientMedicalRecords: (patientIdOverride?: string) => Promise<void>;
  fetchFamilyMembers: (uidOverride?: string) => Promise<FamilyMemberProfile[]>;
  addFamilyMember: (payload: {
    name: string;
    relationship: string;
    gender?: string;
    dateOfBirth?: string;
    age?: number;
    bloodGroup?: string;
    allergies?: string;
    medicalHistory?: string;
  }) => Promise<FamilyMemberProfile>;
  editFamilyMember: (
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
  ) => Promise<FamilyMemberProfile>;
  removeFamilyMember: (memberId: string) => Promise<void>;
  updatePatientProfile: (updatedData: Partial<PatientUser>) => Promise<void>;
  addPatientPrescription: (
    name: string,
    doctor: string,
    options?: { dosage?: string; frequency?: string; durationDays?: number; instructions?: string; familyMemberId?: string }
  ) => Promise<void>;
  deletePatientPrescription: (rxId: string) => Promise<void>;
  updateProviderProfile: (providerId: string, updatedData: Partial<HealthcareProvider>) => Promise<void>;
  requestProviderPayout: (providerId: string, amount: number) => Promise<void>;
  uploadProviderCredential: (providerId: string, docType: string, fileName: string) => Promise<void>;

  // Authentication & Multi-Channel Session Methods
  authCapabilities: AuthCapabilities | null;
  loginWithOtp: (
    identifier: string,
    role: UserRole,
    code?: string,
    channel?: 'email' | 'whatsapp' | 'sms'
  ) => Promise<boolean>;
  loginWithPassword: (
    identifier: string,
    password: string
  ) => Promise<{ success: boolean; role?: UserRole; error?: string }>;
  requestLoginOtp: (
    identifier: string,
    channel?: 'email' | 'whatsapp' | 'sms'
  ) => Promise<{
    success: boolean;
    channel?: 'email' | 'whatsapp' | 'sms';
    mode?: 'server_otp' | 'firebase_client';
    identifier?: string;
    message?: string;
    error?: string;
  }>;
  loginWithFirebaseIdToken: (
    idToken: string,
    role?: UserRole
  ) => Promise<{ success: boolean; role?: UserRole; error?: string }>;
  signupWithCredentials: (
    payload: Record<string, any>
  ) => Promise<{ success: boolean; role?: UserRole; user?: any; provider?: any; error?: string }>;
  forgotPasswordOtp: (
    identifier: string,
    channel?: 'email' | 'whatsapp' | 'sms'
  ) => Promise<{
    success: boolean;
    channel?: 'email' | 'whatsapp' | 'sms';
    mode?: 'server_otp' | 'firebase_client';
    identifier?: string;
    message?: string;
    error?: string;
  }>;
  resetPasswordWithOtp: (
    identifier: string,
    code: string,
    newPassword: string,
    channel?: 'email' | 'whatsapp' | 'sms'
  ) => Promise<{ success: boolean; message?: string; error?: string }>;

  // Auth Modal
  isAuthModalOpen: boolean;
  setIsAuthModalOpen: (open: boolean) => void;
  authModalRole: UserRole;
  authModalInitialMode: 'login' | 'signup';
  openAuthModal: (role?: UserRole, initialMode?: 'login' | 'signup') => void;
  
  // Toast notifications
  toasts: ToastMessage[];
  showToast: (title: string, message: string, type?: ToastMessage['type']) => void;
  dismissToast: (id: string) => void;

  // Logged in provider ID
  activeProviderId: string;
  setActiveProviderId: (id: string) => void;

  // Bell Icon Notifications & Dispatch Alerts
  notifications: AppNotification[];
  unreadNotifCount: number;
  fetchNotifications: (force?: boolean) => Promise<void>;
  markNotificationRead: (id: string) => Promise<void>;
  markAllNotificationsRead: () => Promise<void>;
  clearAllNotifications: () => Promise<void>;

  // Active Booking Enforcement
  activeBooking: Booking | null;
  hasActiveBooking: boolean;
  isActiveBookingGuardModalOpen: boolean;
  setIsActiveBookingGuardModalOpen: (open: boolean) => void;
  openActiveBookingGuardModal: () => void;

  // Session state
  isLoggedIn: boolean;
  isAuthResolved: boolean;
  authenticatedRole: UserRole | 'admin' | null;
  setIsLoggedIn: (loggedIn: boolean) => void;
  logout: () => Promise<void>;

  // 5-Screen Patient Root Flow state & operations
  patientFlowMode: 'simulator' | 'panoramic';
  setPatientFlowMode: (mode: 'simulator' | 'panoramic') => void;
  flowCurrentScreen: ScreenId;
  setFlowCurrentScreen: (s: ScreenId) => void;
  cartItems: FlowCartItem[];
  addToCart: (service: FlowServiceItem) => void;
  updateCartQuantity: (serviceId: string, delta: number) => void;
  removeFromCart: (serviceId: string) => void;
  clearCart: () => void;
  deliveryAddress: string;
  setDeliveryAddress: (addr: string) => void;
  submitOrderFromCart: (paymentMethodChoice?: PaymentMethod, paymentDetails?: any, customMeta?: any) => Promise<Booking | null>;
  assignSpecialistToActiveBooking: (specialist?: FlowSpecialist) => Promise<void>;
  completeAllActiveBookingServices: () => Promise<void>;
  resetBookingFlow: () => void;

  // Synchronized Patient-Provider State Machine
  acceptActiveBooking: (bookingId?: string, providerId?: string) => Promise<any>;
  startActiveBookingJourney: (bookingId?: string, etaMinutes?: number) => Promise<any>;
  markActiveBookingArrived: (bookingId?: string) => Promise<any>;
  verifyOtpAndStartService: (otp: string, bookingId?: string) => Promise<{ success: boolean; error?: string; booking?: Booking }>;
  verifyCheckoutOtpAndComplete: (otp: string, bookingId?: string) => Promise<{ success: boolean; error?: string; booking?: Booking }>;
  updateBookingItemStatus: (itemId: string, status: 'Pending' | 'In Progress' | 'Completed', bookingId?: string) => Promise<void>;
  completeBookingByProvider: (bookingId?: string) => Promise<any>;
  completeBookingByPatient: (bookingId?: string) => Promise<any>;
  providerCancelActiveBooking: (bookingId?: string, reason?: string) => Promise<any>;

  // Dual-Mode Provider Assignment & 20-Second Request Lifecycle API
  fetchEligibleProviders: (serviceIds?: string[], patientLat?: number, patientLng?: number, bookingId?: string, mode?: 'choose' | 'auto') => Promise<any[]>;
  sendBookingRequestToProvider: (bookingId: string, providerId: string) => Promise<any>;
  checkBookingRequestStatus: (bookingId: string) => Promise<any>;
  respondToBookingRequest: (requestId: string, action: 'ACCEPT' | 'DECLINE', providerId?: string) => Promise<any>;
  switchToAutoAssign: (bookingId: string) => Promise<any>;
  retryBookingDispatch: (bookingId: string) => Promise<any>;
  fetchIncomingRequestsForProvider: (providerId: string) => Promise<any[]>;
  availabilitySettings: ProviderAvailabilitySettings | null;
  refreshProviderAvailability: (providerId?: string) => Promise<ProviderAvailabilitySettings | null>;
  togglePauseNewRequests: (pauseNewRequests: boolean, providerId?: string) => Promise<void>;
  incomingDispatches: RedactedDispatchOffer[];
  refreshIncomingDispatches: (providerId?: string) => Promise<RedactedDispatchOffer[]>;
  acceptIncomingDispatch: (bookingId: string, requestId?: string | null) => Promise<any>;
  declineIncomingDispatch: (
    bookingId: string,
    payload: {
      requestId?: string | null;
      reasonCode?: DispatchDeclineReasonCode;
      reasonNotes?: string;
      isTimeout?: boolean;
    }
  ) => Promise<any>;
  isRealtimeConnected: boolean;
  subscribeRealtimeEvent: (listener: (event: RealtimeEvent) => void) => () => void;
}

const CareXContext = createContext<CareXContextType | undefined>(undefined);

export const CareXProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [activeRole, setActiveRoleState] = useState<UserRole>(() => {
    const saved = localStorage.getItem('carex_active_role');
    return saved === 'provider' ? 'provider' : 'patient';
  });

  // Default to role-appropriate home tab on initial load / browser reload
  const [activeTab, setActiveTabState] = useState<NavigationTab>(() => {
    const savedRole = localStorage.getItem('carex_active_role');
    if (typeof window !== 'undefined' && savedRole === 'provider') {
      const parsed = parseProviderRoute(window.location.pathname);
      if (parsed) return parsed.tab;
    }
    return savedRole === 'provider' ? 'provider-home' : 'home';
  });

  const [providerProfileSubView, setProviderProfileSubViewState] = useState<ProviderSubRoute | null>(() => {
    const savedRole = localStorage.getItem('carex_active_role');
    if (typeof window !== 'undefined' && savedRole === 'provider') {
      const parsed = parseProviderRoute(window.location.pathname);
      if (parsed) return parsed.subView;
    }
    return null;
  });

  useEffect(() => {
    const onPopState = () => {
      if (activeRoleRef.current !== 'provider') return;
      const parsed = parseProviderRoute(window.location.pathname);
      if (parsed) {
        setActiveTabState(parsed.tab);
        setProviderProfileSubViewState(parsed.subView);
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Replace legacy URLs after route hydration; back/forward always uses the same workspace.
  useEffect(()=>{
    if(activeRole!=='provider')return;
    const parsed=parseProviderRoute(window.location.pathname);
    if(parsed){const path=buildProviderPath(parsed.tab,parsed.subView);if(path&&path!==window.location.pathname)window.history.replaceState({},'',path+window.location.search);}
  },[activeRole,activeTab,providerProfileSubView]);

  // 5-Screen Patient Flow mode & screen index
  const [patientFlowMode, setPatientFlowMode] = useState<'simulator' | 'panoramic'>('simulator');
  const [flowCurrentScreen, setFlowCurrentScreenState] = useState<ScreenId>(() => {
    const saved = localStorage.getItem('carex_flow_screen');
    const parsed = Number(saved);
    return (parsed >= 1 && parsed <= 5 ? parsed : 1) as ScreenId;
  });
  const lastCancelTimestampRef = useRef<number>(0);
  const isCancellingRef = useRef<boolean>(false);
  const catalogLoadedRef = useRef<boolean>(false);
  const refreshInFlightRef = useRef<Promise<void> | null>(null);
  const lastNotifFetchRef = useRef<number>(0);
  const notifInFlightRef = useRef<Promise<void> | null>(null);
  const [isRealtimeConnected, setIsRealtimeConnected] = useState<boolean>(false);
  const realtimeClientRef = useRef<RealtimeEventClient | null>(null);
  const realtimeListenersRef = useRef<Set<(event: RealtimeEvent) => void>>(new Set());
  const subscribeRealtimeEvent = useCallback((listener: (event: RealtimeEvent) => void) => {
    realtimeListenersRef.current.add(listener);
    return () => {
      realtimeListenersRef.current.delete(listener);
    };
  }, []);
  const providerVisitsCacheRef = useRef<
    Record<
      string,
      {
        data: {
          visits: Booking[];
          counts: { active: number; completed: number; cancelled: number; all: number };
          totalEarningsMonth: number;
        };
        ts: number;
      }
    >
  >({});
  const providerVisitsInFlightRef = useRef<
    Record<
      string,
      | Promise<{
          visits: Booking[];
          counts: { active: number; completed: number; cancelled: number; all: number };
          totalEarningsMonth: number;
        }>
      | undefined
    >
  >({});

  const setFlowCurrentScreen = useCallback((s: ScreenId) => {
    setFlowCurrentScreenState(s);
    try {
      localStorage.setItem('carex_flow_screen', s.toString());
    } catch {}
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const [cartItems, setCartItems] = useState<FlowCartItem[]>([]);
  const cartItemsRef = useRef<FlowCartItem[]>([]);
  useEffect(() => {
    cartItemsRef.current = cartItems;
  }, [cartItems]);
  useEffect(() => {
    try {
      localStorage.removeItem('carex_flow_cart');
    } catch {}
  }, []);

  const [deliveryAddress, setDeliveryAddress] = useState('');
  const setDeliveryAddressState = setDeliveryAddress;
  useEffect(() => {
    // Remove data written by older builds. Profiles are restored from the authenticated API.
    for (const key of ['carex_flow_address','carex_patient_user','carex_saved_addresses','carex_selected_address']) {
      try { localStorage.removeItem(key); } catch { /* storage may be disabled */ }
    }
  }, []);

  // Loaded directly from Hostinger MySQL database
  const [services, setServices] = useState<ServiceItem[]>([]);
  const servicesRef = useRef<ServiceItem[]>([]);
  useEffect(() => {
    servicesRef.current = services;
  }, [services]);
  const [categories, setCategories] = useState<ServiceCategoryGroup[]>([]);
  const [careDurationPlans, setCareDurationPlans] = useState<CareDurationPlan[]>([]);
  const [providers, setProviders] = useState<HealthcareProvider[]>([]);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [dbStats, setDbStats] = useState<DbStats | null>(null);
  const [isLoadingDb, setIsLoadingDb] = useState<boolean>(true);
  const [isDbAvailable, setIsDbAvailable] = useState<boolean>(false);
  const [dbError, setDbError] = useState<string | null>(null);
  const [authCapabilities, setAuthCapabilities] = useState<AuthCapabilities | null>(null);
  const clearDbError = useCallback(() => setDbError(null), []);

  const [patientVitals, setPatientVitals] = useState<PatientVitalRecord[]>([]);
  const [familyMembers, setFamilyMembers] = useState<FamilyMemberProfile[]>([]);
  const [isLoadingMedicalRecords, setIsLoadingMedicalRecords] = useState<boolean>(false);
  const [isAddressModalOpen, setIsAddressModalOpen] = useState<boolean>(false);
  const [addressModalStartInAddMode, setAddressModalStartInAddMode] = useState<boolean>(false);

  const openAddressModal = useCallback((startInAddMode: boolean = false) => {
    setAddressModalStartInAddMode(Boolean(startInAddMode));
    setIsAddressModalOpen(true);
  }, []);

  const closeAddressModal = useCallback(() => {
    setIsAddressModalOpen(false);
    setAddressModalStartInAddMode(false);
  }, []);

  const [patientUser, setPatientUserState] = useState<PatientUser>(EMPTY_PATIENT);

  const [selectedServiceForBooking, setSelectedServiceForBooking] = useState<ServiceItem | null>(null);
  const [selectedServicesForBooking, setSelectedServicesForBooking] = useState<ServiceItem[]>([]);

  // Address selection & location context (Urban Company / Snabbit model)
  const [savedAddresses, setSavedAddresses] = useState<SavedAddress[]>([]);
  const [selectedAddress, setSelectedAddressState] = useState<SavedAddress | null>(null);

  // Session tracking
  const [isLoggedIn, setIsLoggedInState] = useState<boolean>(() => {
    const val = localStorage.getItem('carex_is_logged_in');
    return val === 'true';
  });
  const [isAuthResolved, setIsAuthResolvedState] = useState<boolean>(false);
  const [authenticatedRole, setAuthenticatedRoleState] = useState<UserRole | 'admin' | null>(null);

  const patientUserRef = useRef<PatientUser>(patientUser);
  const isLoggedInRef = useRef<boolean>(isLoggedIn);
  const isAuthResolvedRef = useRef<boolean>(false);
  const authenticatedRoleRef = useRef<UserRole | 'admin' | null>(null);
  const activeRoleRef = useRef<UserRole>(activeRole);
  const bookingsRef = useRef<Booking[]>(bookings);

  useEffect(() => {
    patientUserRef.current = patientUser;
  }, [patientUser]);

  useEffect(() => {
    isLoggedInRef.current = isLoggedIn;
  }, [isLoggedIn]);

  useEffect(() => {
    isAuthResolvedRef.current = isAuthResolved;
  }, [isAuthResolved]);

  useEffect(() => {
    authenticatedRoleRef.current = authenticatedRole;
  }, [authenticatedRole]);

  useEffect(() => {
    activeRoleRef.current = activeRole;
  }, [activeRole]);

  useEffect(() => {
    bookingsRef.current = bookings;
  }, [bookings]);

  const setIsLoggedIn = (loggedIn: boolean) => {
    isLoggedInRef.current = loggedIn;
    setIsLoggedInState(loggedIn);
    if (loggedIn) {
      localStorage.setItem('carex_is_logged_in', 'true');
    } else {
      localStorage.removeItem('carex_is_logged_in');
      localStorage.removeItem('carex_patient_user');
      patientUserRef.current = EMPTY_PATIENT;
      setPatientUserState(EMPTY_PATIENT);
    }
  };

  // Toasts
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const dismissToast = useCallback((id: string) => {
    setToasts(prev => prev.filter(t => t.id !== id));
  }, []);

  const showToast = useCallback((title: string, message: string, type: ToastMessage['type'] = 'info') => {
    const id = 'toast-' + Math.random().toString(36).substring(2, 9);
    setToasts(prev => [...prev, { id, title, message, type }]);
    setTimeout(() => {
      dismissToast(id);
    }, 4500);
  }, [dismissToast]);

  const fetchUserAddresses = useCallback(async (uid: string) => {
    if (!uid || !isLoggedInRef.current) return;
    try {
      const data = await api.getUserAddresses(uid);
      if (Array.isArray(data)) {
        const sorted = [...data].sort((a: SavedAddress, b: SavedAddress) => {
          const ap = a.isPrimary || a.isDefault ? 1 : 0;
          const bp = b.isPrimary || b.isDefault ? 1 : 0;
          return bp - ap;
        });
        setSavedAddresses(sorted);
        if (sorted.length > 0) {
          const def = sorted.find((a: SavedAddress) => a.isPrimary || a.isDefault) || sorted[0];
          setSelectedAddressState(def);
          setDeliveryAddressState(def.address);
          setPatientUserState(prev => ({
            ...prev,
            address: def.address || prev.address,
            landmark: def.landmark ?? prev.landmark,
            latitude: def.latitude ?? prev.latitude ?? null,
            longitude: def.longitude ?? prev.longitude ?? null,
          }));
        }
      }
    } catch (e) {
      if (e instanceof ApiError && (e.status === 401 || e.status === 403)) return;
      console.warn('Failed to fetch addresses:', e);
      if (isServiceUnavailableError(e)) {
        setIsDbAvailable(false);
        setDbError('Database Connection Error / Service Unavailable');
      }
    }
  }, []);

  const fetchFamilyMembers = useCallback(async (uidOverride?: string): Promise<FamilyMemberProfile[]> => {
    const uid = (uidOverride || patientUserRef.current?.id || '').trim();
    if (!uid || !isLoggedInRef.current || uid === 'usr-patient-default' || uid === 'usr-default') {
      return [];
    }
    try {
      const res = await api.getFamilyMembers(uid);
      const list = Array.isArray(res?.familyMembers) ? res.familyMembers : [];
      setFamilyMembers(list);
      return list;
    } catch (e) {
      if (e instanceof ApiError && (e.status === 401 || e.status === 403)) return [];
      console.warn('Failed to fetch family members:', e);
      return [];
    }
  }, []);

  const deriveFlowImageType = (serviceId: string, title: string, category: string): string => {
    const id = (serviceId || '').toLowerCase();
    const t = (title || '').toLowerCase();
    const c = (category || '').toLowerCase();
    if (c.includes('wound') || id.includes('wound') || t.includes('wound') || t.includes('dressing') || t.includes('suture')) return 'wound';
    if (c.includes('physio') || id.includes('physio') || t.includes('physio') || t.includes('rehab')) return 'physio';
    if (c.includes('lab') || c.includes('diagnostics') || id.includes('lab') || t.includes('blood')) return 'blood-test';
    if (c.includes('elder') || c.includes('attendant') || t.includes('elder') || t.includes('attendant')) return 'elder';
    if (c.includes('vitals') || id.includes('vital') || t.includes('vital') || t.includes('ecg')) return 'vitals';
    if (id.includes('iv') || t.includes('iv') || t.includes('drip')) return 'iv-drip';
    if (t.includes('vaccin')) return 'vaccine';
    if (id.includes('im') || t.includes('im ')) return 'im-injection';
    return 'injection';
  };

  const mapServerCartRowsToFlowItems = useCallback((rows: any[]): FlowCartItem[] => {
    if (!Array.isArray(rows)) return [];
    return rows.map((r: any) => {
      const sid = String(r.serviceId || r.service_id || '');
      const catalogMatch = servicesRef.current.find((s) => s.id === sid);
      const title = catalogMatch?.laymanTitle || catalogMatch?.title || r.laymanTitle || r.name || 'Healthcare Service';
      const subtitle = catalogMatch?.laymanSubtitle || catalogMatch?.subtitle || r.laymanSubtitle || r.subtitle || 'Home Visit';
      const category = catalogMatch?.categoryCode || catalogMatch?.category || r.category || 'injections';
      return {
        service: {
          id: sid,
          title,
          subtitle,
          laymanTitle: title,
          laymanSubtitle: subtitle,
          price: Number(catalogMatch?.price ?? r.price ?? 0),
          unit: catalogMatch?.baseAmountLabel || r.baseAmountLabel || 'per visit',
          category: category as any,
          imageType: deriveFlowImageType(sid, title, category),
          duration: catalogMatch?.duration || r.duration || '',
          description: catalogMatch?.description || '',
          includes: catalogMatch?.includes || [],
        },
        revision:Number(r.revision),
        quantity: Math.max(1, Number(r.quantity || 1)),
      };
    });
  }, []);

  const fetchUserCart = useCallback(async (uid: string) => {
    if (!uid || !isLoggedInRef.current || uid === 'usr-patient-default' || uid === 'usr-default') return;
    try {
      const rows = await api.getCart(uid);
      if (Array.isArray(rows) && patientUserRef.current?.id===uid) {
        setCartItems(mapServerCartRowsToFlowItems(rows));
      }
    } catch (e) {
      if (e instanceof ApiError && (e.status === 401 || e.status === 403)) return;
      console.warn('Failed to fetch MySQL cart:', e);
      if (isServiceUnavailableError(e)) {
        setIsDbAvailable(false);
        setDbError('Database Connection Error / Service Unavailable');
      }
    }
  }, [mapServerCartRowsToFlowItems]);

  useEffect(() => {
    if (!isAuthResolved) return;
    if (isLoggedIn && patientUser?.id) {
      fetchUserAddresses(patientUser.id);
      if (activeRoleRef.current === 'patient') {
        fetchUserCart(patientUser.id);
        fetchFamilyMembers(patientUser.id);
      }
    } else if (!isLoggedIn) {
      setCartItems([]);
      setFamilyMembers([]);
    }
  }, [isAuthResolved, isLoggedIn, patientUser?.id, fetchUserAddresses, fetchUserCart, fetchFamilyMembers]);

  const setSelectedAddress = useCallback((addr: SavedAddress | null) => {
    setSelectedAddressState(addr);
    if (addr) {
      setDeliveryAddressState(addr.address);
      if (addr.latitude != null || addr.longitude != null) {
        setPatientUserState(prev => ({
          ...prev,
          address: addr.address || prev.address,
          latitude: addr.latitude ?? prev.latitude ?? null,
          longitude: addr.longitude ?? prev.longitude ?? null,
        }));
      }
    } else {
      setDeliveryAddressState('');
      try {
        localStorage.removeItem('carex_selected_address');
        localStorage.removeItem('carex_flow_address');
      } catch {}
    }
  }, []);

  const addSavedAddress = useCallback(async (newAddr: Omit<SavedAddress, 'id'>) => {
    const saveLocally = (): SavedAddress => {
      const localAddr: SavedAddress = {
        ...newAddr,
        id: `addr-local-${Date.now().toString(36)}`,
      };
      setSavedAddresses(prev => {
        const next = [localAddr, ...prev.filter(a => a.address !== localAddr.address)];
        return next;
      });
      setSelectedAddress(localAddr);
      return localAddr;
    };

    const uid = (patientUser?.id || '').trim();
    const hasAuthenticatedUser =
      Boolean(isLoggedInRef.current) &&
      Boolean(uid) &&
      uid !== 'usr-default' &&
      uid !== 'usr-patient-default';

    if (!hasAuthenticatedUser) {
      const localAddr = saveLocally();
      showToast(
        'Location Set',
        `${localAddr.label || 'Location'} applied for this session. Sign in to save it to your account.`,
        'success'
      );
      return localAddr;
    }

    try {
      const created = await api.addUserAddress(uid, newAddr);
      await fetchUserAddresses(uid);
      if (created?.address) {
        setSelectedAddress(created);
      }
      showToast('Address Saved', `${created.label || 'Location'} saved to Hostinger MySQL.`, 'success');
      return created;
    } catch (err: any) {
      if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
        setAuthToken(null);
        isLoggedInRef.current = false;
        setIsLoggedInState(false);
        try {
          localStorage.removeItem('carex_is_logged_in');
        } catch {}
        const localAddr = saveLocally();
        showToast(
          'Session Expired',
          'Location applied locally. Please sign in again to save it to your account.',
          'warning'
        );
        setAuthModalRole(activeRoleRef.current === 'provider' ? 'provider' : 'patient');
        setAuthModalInitialMode('login');
        setIsAuthModalOpen(true);
        return localAddr;
      }

      const msg = err?.message || 'Database Connection Error / Service Unavailable';
      if (isServiceUnavailableError(err)) {
        setIsDbAvailable(false);
        setDbError(msg);
      }
      showToast('Save Address Failed', msg, 'error');
      throw new Error(msg);
    }
  }, [patientUser?.id, fetchUserAddresses, setSelectedAddress, showToast]);

  const setPrimaryAddress = useCallback(async (addressId: string) => {
    const uid = (patientUserRef.current?.id || '').trim();
    if (!uid || !isLoggedInRef.current) {
      setSavedAddresses(prev => {
        const next = prev.map(a => ({ ...a, isPrimary: a.id === addressId, isDefault: a.id === addressId }));
        const target = next.find(a => a.id === addressId) || null;
        if (target) setSelectedAddress(target);
        return next;
      });
      return;
    }
    try {
      await api.setPrimaryUserAddress(uid, addressId);
      await fetchUserAddresses(uid);
      showToast('Primary Address Updated', 'Your default delivery address has been saved.', 'success');
    } catch (err: any) {
      const msg = err?.message || 'Unable to set primary address.';
      showToast('Update Address Failed', msg, 'error');
      throw err;
    }
  }, [fetchUserAddresses, setSelectedAddress, showToast]);

  const deleteSavedAddress = useCallback(async (addressId: string) => {
    const uid = (patientUserRef.current?.id || '').trim();
    if (!uid || !isLoggedInRef.current) {
      setSavedAddresses(prev => prev.filter(a => a.id !== addressId));
      return;
    }
    try {
      await api.deleteUserAddress(uid, addressId);
      await fetchUserAddresses(uid);
      showToast('Address Removed', 'Saved address deleted.', 'info');
    } catch (err: any) {
      const msg = err?.message || 'Unable to delete address.';
      showToast('Delete Failed', msg, 'error');
      throw err;
    }
  }, [fetchUserAddresses, showToast]);

  const [serviceMode, setServiceModeState] = useState<'instant' | 'scheduled'>(() => {
    return (localStorage.getItem('carex_service_mode') as 'instant' | 'scheduled') || 'instant';
  });

  const setServiceMode = useCallback((mode: 'instant' | 'scheduled') => {
    setServiceModeState(mode);
    try {
      localStorage.setItem('carex_service_mode', mode);
    } catch {}
  }, []);

  const removeServiceFromBooking = useCallback((serviceId: string) => {
    setSelectedServicesForBooking(prev => prev.filter(s => s.id !== serviceId));
  }, []);

  const clearBookingServices = useCallback(() => {
    setSelectedServicesForBooking([]);
    setSelectedServiceForBooking(null);
  }, []);

  // Auth modal
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [authModalRole, setAuthModalRole] = useState<UserRole>('patient');
  const [authModalInitialMode, setAuthModalInitialMode] = useState<'login' | 'signup'>('login');
  const isAuthModalOpenRef = useRef<boolean>(false);

  useEffect(() => {
    isAuthModalOpenRef.current = isAuthModalOpen;
  }, [isAuthModalOpen]);

  const openAuthModal = useCallback((role: UserRole = 'patient', initialMode: 'login' | 'signup' = 'login') => {
    setAuthModalRole(role);
    setAuthModalInitialMode(initialMode);
    setIsAuthModalOpen(true);
  }, []);

  const isSessionAuthError = (err: unknown): boolean => {
    if (!(err instanceof ApiError)) return false;
    if (err.status === 401) return true;
    const msg = String(err.message || '').toLowerCase();
    return (
      err.status === 403 &&
      (msg.includes('session expired') || msg.includes('authentication required'))
    );
  };

  const handleSessionExpired = useCallback(
    (roleHint?: UserRole) => {
      const wasLoggedIn = isLoggedInRef.current;
      const alreadyPrompted = !wasLoggedIn && isAuthModalOpenRef.current;
      setAuthToken(null);
      isLoggedInRef.current = false;
      authenticatedRoleRef.current = null;
      isAuthResolvedRef.current = true;
      setIsLoggedInState(false);
      setAuthenticatedRoleState(null);
      setIsAuthResolvedState(true);
      setActiveProviderIdState('');
      setAvailabilitySettings(null);
      setIncomingDispatches([]);
      setDbError(null);
      try {
        localStorage.removeItem('carex_is_logged_in');
        localStorage.removeItem('carex_active_provider_id');
      } catch {}
      if (wasLoggedIn) {
        showToast('Session Expired', 'Your session expired. Please sign in again to continue.', 'warning');
      }
      if (!alreadyPrompted) {
        openAuthModal(roleHint || (activeRoleRef.current === 'provider' ? 'provider' : 'patient'), 'login');
      }
    },
    [openAuthModal, showToast]
  );

  // Logged in provider ID tracking
  const [activeProviderId, setActiveProviderIdState] = useState<string>(() => {
    return localStorage.getItem('carex_active_provider_id') || '';
  });
  const activeProviderIdRef = useRef<string>(activeProviderId);
  useEffect(() => {
    activeProviderIdRef.current = activeProviderId;
  }, [activeProviderId]);

  const [availabilitySettings, setAvailabilitySettings] = useState<ProviderAvailabilitySettings | null>(null);
  const [incomingDispatches, setIncomingDispatches] = useState<RedactedDispatchOffer[]>([]);

  const setActiveProviderId = (id: string) => {
    activeProviderIdRef.current = id;
    setActiveProviderIdState(id);
    localStorage.setItem('carex_active_provider_id', id);
  };

  const logout = useCallback(async () => {
    const currentUid = patientUser?.id || '';
    const currentProvId = activeProviderId || '';
    const currentRole = activeRole;

    try {
      await api.logout({
        userId: currentUid,
        providerId: currentProvId,
        role: currentRole,
      });
    } catch {
      // Proceed with local session teardown cleanly even if logout log call fails
    }

    setAuthToken(null);
    if (firebaseAuth) {
      firebaseAuth.signOut().catch(() => {});
    }

    try {
      sessionStorage.setItem('carex_skip_splash', '1');
    } catch {}

    isLoggedInRef.current = false;
    authenticatedRoleRef.current = null;
    isAuthResolvedRef.current = true;
    patientUserRef.current = EMPTY_PATIENT;
    setIsLoggedInState(false);
    setAuthenticatedRoleState(null);
    setIsAuthResolvedState(true);
    localStorage.removeItem('carex_is_logged_in');
    localStorage.removeItem('carex_active_role');
    localStorage.removeItem('carex_active_provider_id');
    localStorage.removeItem('carex_patient_user');
    localStorage.removeItem('carex_saved_addresses');
    localStorage.removeItem('carex_selected_address');
    localStorage.removeItem('carex_flow_address');
    localStorage.removeItem('carex_flow_cart');
    localStorage.removeItem('carex_notifications');
    setPatientUserState(EMPTY_PATIENT);
    setPatientVitals([]);
    setFamilyMembers([]);
    setSavedAddresses([]);
    setSelectedAddressState(null);
    setDeliveryAddressState('');
    setCartItems([]);
    setNotifications([]);
    setBookings([]);
    setActiveProviderIdState('');
    activeProviderIdRef.current = '';
    setAvailabilitySettings(null);
    setIncomingDispatches([]);
    setProviderProfileSubViewState(null);
    setActiveTabState('home');
    if (typeof window !== 'undefined' && window.location.pathname.startsWith('/provider')) {
      window.history.replaceState({}, '', '/');
    }
    providerVisitsCacheRef.current = {};
    providerVisitsInFlightRef.current = {};
    lastNotifFetchRef.current = 0;
  }, [patientUser?.id, activeProviderId, activeRole]);

  // Bell Icon Notifications & Dispatch Alerts State (strictly MySQL-backed, zero static fallback)
  const [notifications, setNotifications] = useState<AppNotification[]>([]);

  const resolveNotificationTargetId = useCallback(() => {
    if (!isLoggedInRef.current) return '';
    if (activeRole === 'provider') {
      if (authenticatedRoleRef.current !== 'provider' && authenticatedRoleRef.current !== 'admin') {
        return '';
      }
      return activeProviderId || '';
    }
    return patientUser.id || patientUser.phone || '';
  }, [activeRole, activeProviderId, patientUser.id, patientUser.phone]);

  const fetchNotifications = useCallback(async (force: boolean = false) => {
    if (!isAuthResolvedRef.current || !isLoggedInRef.current) return;
    const uid = resolveNotificationTargetId();
    if (!uid) return;
    if (!force && notifInFlightRef.current) {
      return notifInFlightRef.current;
    }
    if (!force && Date.now() - lastNotifFetchRef.current < 1500) {
      return;
    }

    const reqPromise = (async () => {
      try {
        lastNotifFetchRef.current = Date.now();
        const data = await api.getNotifications(uid);
        if (data && Array.isArray(data.notifications)) {
          setIsDbAvailable(true);
          setDbError(null);
          setNotifications(
            data.notifications.sort((a: AppNotification, b: AppNotification) =>
              new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
            )
          );
        }
      } catch (e) {
        if (e instanceof ApiError && (e.status === 401 || e.status === 403)) return;
        console.warn('Notifications fetch error:', e);
        if (isServiceUnavailableError(e)) {
          setIsDbAvailable(false);
          setDbError('Database Connection Error / Service Unavailable');
        }
      } finally {
        notifInFlightRef.current = null;
      }
    })();

    notifInFlightRef.current = reqPromise;
    return reqPromise;
  }, [resolveNotificationTargetId]);

  const markNotificationRead = useCallback(async (id: string) => {
    setNotifications(prev => prev.map(n => n.id === id ? { ...n, isRead: true } : n));
    try {
      await api.markNotificationRead(id);
    } catch (e) {
      console.warn('Mark read error:', e);
    }
  }, []);

  const markAllNotificationsRead = useCallback(async () => {
    setNotifications(prev => prev.map(n => ({ ...n, isRead: true })));
    const uid = resolveNotificationTargetId();
    if (!uid) return;
    try {
      await api.markAllNotificationsRead(uid);
    } catch (e) {
      console.warn('Mark all read error:', e);
    }
  }, [resolveNotificationTargetId]);

  const clearAllNotifications = useCallback(async () => {
    setNotifications([]);
    const uid = resolveNotificationTargetId();
    if (!uid) return;
    try {
      await api.clearUserNotifications(uid);
    } catch (e) {
      console.warn('Clear notifications error:', e);
    }
  }, [resolveNotificationTargetId]);

  const unreadNotifCount = notifications.filter(n => !n.isRead).length;

  useEffect(() => {
    if (isAuthResolved && isLoggedIn) {
      fetchNotifications();
    }
  }, [isAuthResolved, isLoggedIn, activeRole, authenticatedRole, activeProviderId, fetchNotifications]);

  // Function to re-fetch live data from Hostinger MySQL database (zero static/mock fallbacks)
  const refreshData = useCallback(async (forceFull: boolean = false) => {
    if (refreshInFlightRef.current && !forceFull) {
      return refreshInFlightRef.current;
    }

    const runRefresh = (async () => {
      try {
        const shouldFetchCatalog = forceFull || !catalogLoadedRef.current;
        const currentLoggedIn = isLoggedInRef.current;
        const currentRole = activeRoleRef.current;
        const currentPatient = patientUserRef.current;
        const profileUid = (currentPatient?.id || '').trim();
        const sanitizedUid =
          profileUid && profileUid !== 'usr-patient-default' && profileUid !== 'usr-default'
            ? profileUid
            : '';
        const profileEmail = (currentPatient?.email || '').trim();
        const profilePhone = (currentPatient?.phone || '').trim();
        const shouldFetchPatientProfile =
          currentLoggedIn &&
          currentRole === 'patient' &&
          Boolean(sanitizedUid || profileEmail || profilePhone);

        const [dbStatusRes, provRes, bookRes, profileRes, srvRes, statsRes, catRes, durRes] = await Promise.allSettled([
          api.getDbStatus(),
          api.getProviders(),
          currentLoggedIn ? api.getBookings() : Promise.resolve(null),
          shouldFetchPatientProfile
            ? api
                .getPatientProfile({
                  uid: sanitizedUid || undefined,
                  email: profileEmail || undefined,
                  phone: profilePhone || undefined,
                })
                .catch((err) => (err instanceof ApiError && err.status === 404 ? null : Promise.reject(err)))
            : Promise.resolve(null),
          shouldFetchCatalog ? api.getServices() : Promise.resolve(null),
          shouldFetchCatalog ? api.getStats() : Promise.resolve(null),
          shouldFetchCatalog ? api.getCategories() : Promise.resolve(null),
          shouldFetchCatalog ? api.getCareDurations() : Promise.resolve(null),
        ]);

        const isAuthRejection = (r: PromiseSettledResult<any>) =>
          r.status === 'rejected' && r.reason instanceof ApiError && (r.reason.status === 401 || r.reason.status === 403);

        const dbHealthOk =
          dbStatusRes.status === 'fulfilled' &&
          Boolean(dbStatusRes.value && dbStatusRes.value.isDbAvailable === true);
        const provFailed = provRes.status === 'rejected' && !isAuthRejection(provRes);
        const bookFailed = currentLoggedIn && bookRes.status === 'rejected' && !isAuthRejection(bookRes);
        const profileFailed = profileRes.status === 'rejected' && !isAuthRejection(profileRes);
        const srvFailed = shouldFetchCatalog && srvRes.status === 'rejected';
        const statsFailed = shouldFetchCatalog && statsRes.status === 'rejected';
        const catFailed = shouldFetchCatalog && catRes.status === 'rejected';
        const durFailed = shouldFetchCatalog && durRes.status === 'rejected';

        if (!dbHealthOk) {
          const extractReasonMsg = (r: PromiseSettledResult<any>, label: string): string | null => {
            if (r.status === 'rejected' && !isAuthRejection(r)) {
              const reason = r.reason;
              const msg = reason instanceof Error ? reason.message : String(reason || '');
              return msg ? `${label}: ${msg}` : `${label} failed`;
            }
            return null;
          };
          let detailedMsg: string | null = null;
          if (dbStatusRes.status === 'rejected') {
            detailedMsg = extractReasonMsg(dbStatusRes, 'DB status');
          } else if (dbStatusRes.status === 'fulfilled' && dbStatusRes.value?.isDbAvailable !== true) {
            const v: any = dbStatusRes.value;
            detailedMsg = v?.detail || v?.error || null;
          }
          if (!detailedMsg) {
            detailedMsg =
              (srvFailed ? extractReasonMsg(srvRes, 'Services') : null) ||
              (catFailed ? extractReasonMsg(catRes, 'Categories') : null) ||
              (durFailed ? extractReasonMsg(durRes, 'Durations') : null) ||
              (provFailed ? extractReasonMsg(provRes, 'Providers') : null) ||
              (statsFailed ? extractReasonMsg(statsRes, 'Stats') : null) ||
              (bookFailed ? extractReasonMsg(bookRes, 'Bookings') : null) ||
              (profileFailed ? extractReasonMsg(profileRes, 'Profile') : null);
          }
          setIsDbAvailable(false);
          setDbError(detailedMsg || 'Database Connection Error / Service Unavailable');
        } else {
          setIsDbAvailable(true);
          setDbError(null);
        }

        if (shouldFetchCatalog) {
          if (catRes.status === 'fulfilled' && Array.isArray(catRes.value)) {
            setCategories(catRes.value);
          } else if (catFailed || !dbHealthOk) {
            setCategories([]);
          }
          if (durRes.status === 'fulfilled' && Array.isArray(durRes.value)) {
            setCareDurationPlans(durRes.value);
          } else if (durFailed || !dbHealthOk) {
            setCareDurationPlans([]);
          }
          if (srvRes.status === 'fulfilled' && Array.isArray(srvRes.value)) {
            const mappedServices = srvRes.value.map((s: any) => ({
              ...s,
              title: s.laymanTitle || s.title || s.name || 'Healthcare Service',
              subtitle: s.laymanSubtitle || s.subtitle || s.subCategoryName || 'Home Visit',
              name: s.name || s.title || 'Healthcare Service',
              price: Number(s.price || 0)
            }));
            setServices(mappedServices);
            catalogLoadedRef.current = true;
          } else if (srvFailed || !dbHealthOk) {
            setServices([]);
            catalogLoadedRef.current = false;
          }
          if (statsRes.status === 'fulfilled' && statsRes.value) {
            setDbStats(statsRes.value);
          }
        }

        if (
          profileRes.status === 'fulfilled' &&
          profileRes.value &&
          typeof profileRes.value === 'object' &&
          profileRes.value.name &&
          isLoggedInRef.current &&
          activeRoleRef.current === 'patient'
        ) {
          const p = profileRes.value as Partial<PatientUser>;
          const activePat = patientUserRef.current;
          const returnedId = (p.id || '').trim();
          const activeId = (activePat?.id || '').trim();
          const returnedEmail = (p.email || '').trim().toLowerCase();
          const activeEmail = (activePat?.email || '').trim().toLowerCase();
          const returnedPhoneNorm = (p.phone || '').replace(/\D/g, '').slice(-10);
          const activePhoneNorm = (activePat?.phone || '').replace(/\D/g, '').slice(-10);

          const isMatchingUser =
            (activeId && returnedId && activeId === returnedId) ||
            (activeEmail && returnedEmail && activeEmail === returnedEmail) ||
            (activePhoneNorm && returnedPhoneNorm && activePhoneNorm === returnedPhoneNorm);

          if (isMatchingUser) {
            setPatientUserState(prev => {
              const nextDob = p.dateOfBirth !== undefined ? p.dateOfBirth || '' : prev.dateOfBirth;
              const nextAge = getDisplayAge(nextDob, p.age !== undefined ? p.age ?? 0 : prev.age, 0);
              const merged: PatientUser = {
                ...prev,
                id: p.id || prev.id,
                name: p.name || prev.name,
                email: p.email || prev.email,
                phone: p.phone || prev.phone,
                avatar: p.avatar !== undefined ? p.avatar : prev.avatar,
                address: p.address || prev.address,
                landmark: p.landmark || prev.landmark,
                latitude: p.latitude !== undefined ? p.latitude : prev.latitude,
                longitude: p.longitude !== undefined ? p.longitude : prev.longitude,
                age: nextAge,
                gender: p.gender !== undefined ? p.gender : prev.gender,
                dateOfBirth: nextDob,
                bloodGroup: p.bloodGroup !== undefined ? p.bloodGroup : prev.bloodGroup,
                allergies: p.allergies !== undefined ? p.allergies : prev.allergies,
                medicalHistory: p.medicalHistory !== undefined ? p.medicalHistory : prev.medicalHistory,
                visitMedicalHistory: Array.isArray(p.visitMedicalHistory) ? p.visitMedicalHistory : prev.visitMedicalHistory,
                insuranceProvider: p.insuranceProvider !== undefined ? p.insuranceProvider : prev.insuranceProvider,
                insurancePolicyNumber: p.insurancePolicyNumber !== undefined ? p.insurancePolicyNumber : prev.insurancePolicyNumber,
                emergencyContact: p.emergencyContact || prev.emergencyContact
              };
              patientUserRef.current = merged;
              return merged;
            });
          }
          const medicalId = (p.id || activePat?.id || '').trim();
          if (medicalId && medicalId !== 'usr-patient-default' && medicalId !== 'usr-default') {
            Promise.allSettled([
              api.getPatientPrescriptions(medicalId),
              api.getPatientVitals(medicalId),
              api.getFamilyMembers(medicalId),
            ]).then(([rxRes, vitRes, famRes]) => {
              if (rxRes.status === 'fulfilled' && Array.isArray(rxRes.value?.prescriptions)) {
                setPatientUserState((prev) => {
                  const next = { ...prev, prescriptions: rxRes.value.prescriptions };
                  patientUserRef.current = next;
                  return next;
                });
              }
              if (vitRes.status === 'fulfilled' && Array.isArray(vitRes.value?.vitals)) {
                setPatientVitals(vitRes.value.vitals);
              }
              if (famRes.status === 'fulfilled' && Array.isArray(famRes.value?.familyMembers)) {
                setFamilyMembers(famRes.value.familyMembers);
              }
            });
          }
        }

        if (provRes.status === 'fulfilled' && Array.isArray(provRes.value)) {
          setProviders(provRes.value);
        } else if (provFailed || !dbHealthOk) {
          setProviders([]);
        }

        if (
          currentLoggedIn &&
          ((bookRes.status === 'rejected' &&
            bookRes.reason instanceof ApiError &&
            bookRes.reason.status === 401) ||
            (profileRes.status === 'rejected' &&
              profileRes.reason instanceof ApiError &&
              profileRes.reason.status === 401))
        ) {
          if (isAuthResolvedRef.current) {
            handleSessionExpired(currentRole === 'provider' ? 'provider' : 'patient');
          } else {
            setAuthToken(null);
            isLoggedInRef.current = false;
            authenticatedRoleRef.current = null;
            setIsLoggedInState(false);
            setAuthenticatedRoleState(null);
            setActiveProviderIdState('');
            try {
              localStorage.removeItem('carex_is_logged_in');
              localStorage.removeItem('carex_active_provider_id');
            } catch {}
          }
        }

        if (currentLoggedIn && bookRes.status === 'fulfilled' && Array.isArray(bookRes.value)) {
          const validBookings = bookRes.value.filter((b: any) => Boolean(b && typeof b === 'object' && b.id && b.status));
          setBookings(validBookings);
        } else if (!currentLoggedIn || bookFailed || !dbHealthOk) {
          setBookings([]);
        }
      } catch (err) {
        console.warn('DB sync warning:', err);
        if (isServiceUnavailableError(err)) {
          setIsDbAvailable(false);
          setDbError('Database Connection Error / Service Unavailable');
          setProviders([]);
          setBookings([]);
        }
      } finally {
        refreshInFlightRef.current = null;
        setIsLoadingDb(false);
      }
    })();

    refreshInFlightRef.current = runRefresh;
    return runRefresh;
  }, []);

  const invalidateProviderVisitsCache = useCallback((providerId?: string) => {
    if (!providerId) {
      providerVisitsCacheRef.current = {};
      return;
    }
    const prefix = `${providerId}::`;
    Object.keys(providerVisitsCacheRef.current).forEach((k) => {
      if (k.startsWith(prefix)) {
        delete providerVisitsCacheRef.current[k];
      }
    });
  }, []);

  const getCachedProviderVisits = useCallback((
    providerId: string,
    statusFilter: 'active' | 'completed' | 'cancelled' | 'all' = 'all',
    search: string = ''
  ) => {
    if (!providerId) return null;
    const key = `${providerId}::${statusFilter}::${search.trim().toLowerCase()}`;
    return providerVisitsCacheRef.current[key]?.data || null;
  }, []);

  const fetchProviderVisits = useCallback(async (
    providerId: string,
    statusFilter: 'active' | 'completed' | 'cancelled' | 'all' = 'all',
    search: string = ''
  ) => {
    const key = `${providerId}::${statusFilter}::${search.trim().toLowerCase()}`;
    const existingRequest = providerVisitsInFlightRef.current[key];
    if (existingRequest) {
      return existingRequest;
    }

    const requestPromise = (async () => {
      try {
        const data = await api.getVisits({ providerId, status: statusFilter, search });
        if(!Array.isArray(data?.visits)||!data.counts)throw Error('The server did not return a valid visit list');
        setIsDbAvailable(true);
        setDbError(null);
        const parsed = {
          visits: Array.isArray(data.visits) ? data.visits : [],
          counts: data.counts || { active: 0, completed: 0, cancelled: 0, all: 0 },
          totalEarningsMonth: Number(data.totalEarningsMonth || 0),
        };
        if (providerId) {
          providerVisitsCacheRef.current[key] = { data: parsed, ts: Date.now() };
        }
        return parsed;
      } catch (err: any) {
        if (isSessionAuthError(err)) {
          handleSessionExpired('provider');
          throw err;
        }
        if (!isServiceUnavailableError(err)) {
          throw err;
        }
        const msg = err?.message || 'Database Connection Error / Service Unavailable';
        setIsDbAvailable(false);
        setDbError(msg);
        throw new Error(msg);
      }
    })();

    providerVisitsInFlightRef.current[key] = requestPromise;
    try {
      return await requestPromise;
    } finally {
      delete providerVisitsInFlightRef.current[key];
    }
  }, [handleSessionExpired]);

  const fetchVisitDetail = useCallback(async (visitId: string, providerId?: string): Promise<Booking | null> => {
    try {
      const data = await api.getVisitDetail(visitId, providerId);
      return data.visit || null;
    } catch (err) {
      if (isServiceUnavailableError(err)) {
        setIsDbAvailable(false);
        setDbError('Database Connection Error / Service Unavailable');
        throw new Error('Database Connection Error / Service Unavailable');
      }
      return null;
    }
  }, []);

  // Single active visit status refresh without full profile reload
  const refreshSingleBooking = async (bookingId: string): Promise<Booking | null> => {
    try {
      const updatedBooking: Booking = await api.getBooking(bookingId);
      setBookings(prev => prev.map(b => b.id === bookingId ? updatedBooking : b));
      showToast('Visit Synced', `Latest status for appointment #${bookingId} updated from Hostinger MySQL DB.`, 'success');
      return updatedBooking;
    } catch (err) {
      console.warn('Single booking refresh warning:', err);
    }
    return null;
  };

  // Submit Patient Rating & Review for Healthcare Provider
  const submitProviderReview = async (data: { bookingId?: string; providerId: string; rating: number; comment?: string }) => {
    try {
      await api.createReview({
        bookingId: data.bookingId,
        patientId: patientUser.id,
        providerId: data.providerId,
        rating: data.rating,
        comment: data.comment
      });
      invalidateProviderVisitsCache(data.providerId);
      showToast('Rating Submitted ⭐', 'Thank you! Your feedback has been saved to the provider profile.', 'success');
      await refreshData();
    } catch (err: any) {
      console.error('Submit review error:', err);
      const msg = err?.message || 'Database Connection Error / Service Unavailable';
      if (isServiceUnavailableError(err)) {
        setIsDbAvailable(false);
        setDbError(msg);
        showToast('Service Unavailable', 'Could not save your review to the database.', 'error');
      } else {
        showToast('Review Save Failed', msg, 'error');
      }
    }
  };

  const submitVisitReview = useCallback(
    async (
      bookingId: string,
      data: { rating: number; tags: string[]; reviewText?: string }
    ): Promise<{ success: boolean; review?: VisitReview; booking?: Booking; error?: string; status?: number }> => {
      try {
        const effectiveUserId = (patientUser?.id || '').trim() || undefined;
        const res = await api.submitVisitReview(
          bookingId,
          {
            rating: data.rating,
            tags: data.tags,
            reviewText: data.reviewText,
            patientId: effectiveUserId,
          },
          effectiveUserId
        );

        if (res?.booking) {
          setBookings((prev) => prev.map((b) => (b.id === bookingId ? res.booking! : b)));
        } else if (res?.review) {
          setBookings((prev) =>
            prev.map((b) =>
              b.id === bookingId
                ? { ...b, has_review: true, hasReview: true, review: res.review }
                : b
            )
          );
        }

        if (res?.providerStats?.providerId) {
          const stats = res.providerStats;
          setProviders((prev) =>
            prev.map((p) =>
              p.id === stats.providerId
                ? {
                    ...p,
                    rating: stats.averageRating,
                    reviewCount: stats.totalReviews,
                  }
                : p
            )
          );
          invalidateProviderVisitsCache(stats.providerId);
        } else {
          invalidateProviderVisitsCache();
        }

        showToast('Rating Submitted', 'Thank you! Your visit review has been saved.', 'success');
        return { success: true, review: res?.review, booking: res?.booking };
      } catch (err: any) {
        const msg = err?.message || 'Unable to save visit review right now.';
        const status = err instanceof ApiError ? err.status : undefined;
        if (isServiceUnavailableError(err)) {
          setIsDbAvailable(false);
          setDbError(msg);
        }
        if (status === 409) {
          await refreshSingleBooking(bookingId);
        }
        return { success: false, error: msg, status };
      }
    },
    [patientUser?.id, invalidateProviderVisitsCache, showToast, refreshSingleBooking]
  );

  const handleRealtimeEvent = useCallback((event: RealtimeEvent) => {
    if (!event || !event.type) return;

    const incomingBooking = event.booking && typeof event.booking === 'object' ? (event.booking as Booking) : null;
    const targetBookingId = event.bookingId || incomingBooking?.id;

    if (targetBookingId && !(isCancellingRef.current && event.type !== 'booking_cancelled')) {
      if (incomingBooking && incomingBooking.id) {
        setBookings((prev) => {
          const idx = prev.findIndex((b) => b && b.id === incomingBooking.id);
          if (idx === -1) {
            return [incomingBooking, ...prev];
          }
          const existing = prev[idx];
          const merged: Booking = { ...existing, ...incomingBooking };
          if (
            existing.status === merged.status &&
            existing.providerId === merged.providerId &&
            existing.providerName === merged.providerName &&
            existing.maskedCallEnabled === merged.maskedCallEnabled &&
            existing.statusMessage === merged.statusMessage &&
            existing.requestExpiresAt === merged.requestExpiresAt &&
            existing.isCompletedByPatient === merged.isCompletedByPatient &&
            existing.isCompletedByProvider === merged.isCompletedByProvider &&
            existing.startServiceOtp === merged.startServiceOtp &&
            existing.completeServiceOtp === merged.completeServiceOtp &&
            existing.serviceStartedAt === merged.serviceStartedAt &&
            existing.serviceEndedAt === merged.serviceEndedAt &&
            existing.totalAmount === merged.totalAmount &&
            existing.addonTotalAmount === merged.addonTotalAmount &&
            existing.finalTotalAmount === merged.finalTotalAmount &&
            existing.has_review === merged.has_review &&
            existing.hasReview === merged.hasReview &&
            JSON.stringify(existing.review || null) === JSON.stringify(merged.review || null) &&
            JSON.stringify(existing.vitalsRecorded || null) === JSON.stringify(merged.vitalsRecorded || null) &&
            JSON.stringify(existing.bookingItems || []) === JSON.stringify(merged.bookingItems || [])
          ) {
            return prev;
          }
          const next = [...prev];
          next[idx] = merged;
          return next;
        });
      } else {
        const mappedStatus = (event.bookingStatus ||
          (event.type === 'booking_cancelled'
            ? 'cancelled'
            : event.type === 'booking_completed'
            ? 'completed'
            : event.type === 'completion_confirmed'
            ? 'awaiting_completion_confirmation'
            : event.type === 'no_provider_available'
            ? 'no_provider_available'
            : undefined)) as BookingStatus | undefined;

        const evtAny = event as Record<string, any>;
        setBookings((prev) =>
          prev.map((b) => {
            if (!b || b.id !== targetBookingId) return b;
            return {
              ...b,
              ...(mappedStatus ? { status: mappedStatus } : {}),
              ...(event.vitalsRecorded ? { vitalsRecorded: { ...b.vitalsRecorded, ...event.vitalsRecorded } } : {}),
              ...(event.expiresAt !== undefined ? { requestExpiresAt: event.expiresAt } : {}),
              ...(typeof evtAny.baseTotalAmount === 'number' ? { baseTotalAmount: evtAny.baseTotalAmount } : {}),
              ...(typeof evtAny.addonTotalAmount === 'number' ? { addonTotalAmount: evtAny.addonTotalAmount } : {}),
              ...(typeof evtAny.finalTotalAmount === 'number'
                ? { finalTotalAmount: evtAny.finalTotalAmount, totalAmount: evtAny.finalTotalAmount }
                : {}),
            };
          })
        );
      }
    }

    if (event.type === 'booking_accepted' && event.providerId) {
      setProviders((prev) => prev.map((p) => (p.id === event.providerId ? { ...p, isAvailable: false } : p)));
    } else if (event.type === 'queued_visit_promoted' && event.providerId) {
      setProviders((prev) => prev.map((p) => (p.id === event.providerId ? { ...p, isAvailable: false } : p)));
      if (event.providerId === activeProviderIdRef.current && activeRoleRef.current === 'provider') {
        showToast('Next Visit Ready', 'Your queued follow-up visit is now active.', 'info');
      }
      refreshData();
    } else if ((event.type === 'booking_completed' || event.type === 'booking_cancelled') && event.providerId) {
      const hasOtherActive = bookingsRef.current.some(
        (b) =>
          b &&
          b.id !== targetBookingId &&
          b.providerId === event.providerId &&
          !TERMINAL_BOOKING_STATUSES.includes((b.status || '').toLowerCase())
      );
      setProviders((prev) => prev.map((p) => (p.id === event.providerId ? { ...p, isAvailable: !hasOtherActive } : p)));
    } else if (event.type === 'booking_reviewed' && event.providerId && (event as any).providerStats) {
      const stats = (event as any).providerStats;
      setProviders((prev) =>
        prev.map((p) =>
          p.id === event.providerId
            ? {
                ...p,
                rating: stats.averageRating ?? p.rating,
                reviewCount: stats.totalReviews ?? p.reviewCount,
              }
            : p
        )
      );
    }

    if (
      (event.type === 'dispatch_offer' || event.type === 'dispatch_rerouted') &&
      activeRoleRef.current === 'provider' &&
      event.providerId &&
      event.providerId === activeProviderIdRef.current &&
      event.requestId
    ) {
      const remaining = Number(event.remainingSeconds ?? event.expiresInSeconds ?? 20);
      if (remaining > 0) {
        const sanitizedOffer: RedactedDispatchOffer = {
          requestId: String(event.requestId),
          bookingId: String(event.bookingId || event.booking?.id || ''),
          providerId: String(event.providerId),
          attemptNumber: Number(event.attemptNumber || 1),
          passNumber: Number(event.passNumber || 1),
          dispatchMode: String(event.dispatchMode || 'PRIMARY'),
          precedingBookingId: event.precedingBookingId || null,
          remainingSeconds: remaining,
          expiresAt: event.expiresAt || null,
          assignmentMode: String(event.assignmentMode || 'AUTO'),
          category: String(event.category || 'Home Care'),
          serviceName: String(event.serviceName || 'Home Healthcare Visit'),
          subcategories: Array.isArray(event.subcategories) ? event.subcategories : [],
          servicesSummary: event.servicesSummary ?? event.serviceName ?? '',
          localityAreaName: String(event.localityAreaName || 'Local Service Area'),
          distanceKm: typeof event.distanceKm === 'number' ? event.distanceKm : null,
          etaMinutes: typeof event.etaMinutes === 'number' ? event.etaMinutes : null,
          estimatedNetPayout: Number(event.estimatedNetPayout ?? event.totalAmount ?? 0),
          totalAmount: Number(event.totalAmount ?? event.estimatedNetPayout ?? 0),
          timeSlot: String(event.timeSlot || 'Immediate'),
          careDuration: event.careDuration ? String(event.careDuration) : undefined,
        };
        if (sanitizedOffer.bookingId) {
          setIncomingDispatches((prev) => {
            const filtered = prev.filter(
              (r) => r.requestId !== sanitizedOffer.requestId && r.bookingId !== sanitizedOffer.bookingId
            );
            return [sanitizedOffer, ...filtered];
          });
        }
      }
      api
        .getRedactedIncomingDispatches(event.providerId)
        .then((res) => {
          if (Array.isArray(res?.requests)) {
            setIncomingDispatches(res.requests);
          }
        })
        .catch(() => {});
    } else if (
      [
        'dispatch_expired',
        'booking_declined',
        'booking_accepted',
        'booking_cancelled',
        'no_provider_available',
      ].includes(event.type)
    ) {
      const targetReqId = event.requestId;
      setIncomingDispatches((prev) =>
        prev.filter(
          (r) =>
            (!targetReqId || r.requestId !== targetReqId) &&
            (!targetBookingId || r.bookingId !== targetBookingId)
        )
      );
    }

    invalidateProviderVisitsCache(event.providerId);

    if (event.type === 'addon_requested' && activeRoleRef.current === 'patient') {
      const addon = (event as Record<string, any>).addon;
      showToast(
        'Add-On Service Recommended',
        addon?.serviceName
          ? `${addon.serviceName} (₹${addon.totalPrice}) needs your approval.`
          : 'Your clinician recommended an additional service for your approval.',
        'info'
      );
    } else if (event.type === 'addon_responded' && activeRoleRef.current === 'provider') {
      const evtAny = event as Record<string, any>;
      const approved = String(evtAny.decision || '').toUpperCase() === 'APPROVED';
      showToast(
        approved ? 'Add-On Approved' : 'Add-On Declined',
        evtAny.addon?.serviceName
          ? `${evtAny.addon.serviceName} was ${approved ? 'approved by the patient' : 'declined by the patient'}.`
          : `Patient ${approved ? 'approved' : 'declined'} your add-on request.`,
        approved ? 'success' : 'warning'
      );
    }

    if (
      [
        'dispatch_offer',
        'dispatch_rerouted',
        'queued_visit_promoted',
        'booking_accepted',
        'completion_confirmed',
        'booking_completed',
        'booking_cancelled',
        'vitals_updated',
        'addon_requested',
        'addon_responded',
        'visit_escalation_created',
        'lone_worker_sos',
      ].includes(event.type)
    ) {
      fetchNotifications(true);
    }

    if (
      (event.type === 'vitals_updated' || event.type === 'booking_completed') &&
      activeRoleRef.current === 'patient' &&
      isLoggedInRef.current
    ) {
      const pid = (patientUserRef.current?.id || '').trim();
      if (pid && pid !== 'usr-patient-default' && pid !== 'usr-default') {
        api.getPatientVitals(pid)
          .then((res) => {
            if (Array.isArray(res?.vitals)) {
              setPatientVitals(res.vitals);
            }
          })
          .catch(() => {});
      }
    }

    realtimeListenersRef.current.forEach((listener) => {
      try {
        listener(event);
      } catch (err) {
        console.warn('Realtime listener error:', err);
      }
    });
  }, [invalidateProviderVisitsCache, fetchNotifications, refreshData, showToast]);

  const wsProviderId =
    isAuthResolved && isLoggedIn && authenticatedRole === 'provider' && activeRole === 'provider'
      ? activeProviderId || ''
      : '';
  const wsUserId =
    isAuthResolved && isLoggedIn && activeRole === 'patient' ? patientUser.id || '' : '';

  // Real-time WebSocket subscription (replaces 2s HTTP polling & BroadcastChannel)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (!isAuthResolved || !isLoggedIn) {
      setIsRealtimeConnected(false);
      return;
    }
    if (activeRole === 'provider' && !wsProviderId) {
      setIsRealtimeConnected(false);
      return;
    }

    if (!realtimeClientRef.current) {
      realtimeClientRef.current = new RealtimeEventClient();
    }
    const client = realtimeClientRef.current;

    client.connect({
      role: activeRole,
      userId: wsUserId || undefined,
      providerId: wsProviderId || undefined,
      bookingIds: bookingsRef.current.map((b) => b.id).filter(Boolean),
      onEvent: handleRealtimeEvent,
      onStatusChange: (connected) => {
        setIsRealtimeConnected(connected);
        if (connected) {
          setIsDbAvailable(true);
          setDbError(null);
        }
      },
      onReconnect: () => {
        invalidateProviderVisitsCache();
        refreshData();
        if (isLoggedInRef.current) {
          fetchNotifications(true);
        }
      },
    });

    return () => {
      client.disconnect();
    };
  }, [
    isAuthResolved,
    isLoggedIn,
    activeRole,
    wsUserId,
    wsProviderId,
    handleRealtimeEvent,
    invalidateProviderVisitsCache,
    refreshData,
    fetchNotifications,
  ]);

  const bookingIdsSignature = bookings.map((b) => b.id).filter(Boolean).join(',');
  useEffect(() => {
    if (!bookingIdsSignature) return;
    realtimeClientRef.current?.updateBookingsSubscription(bookingIdsSignature.split(','));
  }, [bookingIdsSignature]);

  const applyAuthenticatedSession = useCallback(
    async (data: Record<string, any>, fallbackRole?: UserRole, navigateAfterLogin: boolean = true) => {
      if (data?.token) {
        setAuthToken(String(data.token));
      }

      const rawRole = String(data?.role || data?.user?.role || fallbackRole || 'patient').toLowerCase();
      const verifiedAccountRole: UserRole | 'admin' =
        rawRole === 'admin'
          ? 'admin'
          : rawRole === 'provider' || rawRole === 'service_provider'
          ? 'provider'
          : 'patient';
      const resolvedRole: UserRole = verifiedAccountRole === 'provider' ? 'provider' : 'patient';

      const u = data?.user;
      let resolvedProviderId = '';

      if (u) {
        if (resolvedRole === 'patient') {
          setActiveProviderIdState('');
          try {
            localStorage.removeItem('carex_active_provider_id');
            localStorage.removeItem('carex_saved_addresses');
            localStorage.removeItem('carex_selected_address');
            localStorage.removeItem('carex_flow_address');
          } catch {}
          const pat = u.patient;
          let mergedPatient: PatientUser = {
            ...EMPTY_PATIENT,
            id: u.uid || u.id || (pat ? pat.userId : ''),
            name: u.name || u.fullName || pat?.name || '',
            email: u.email || '',
            phone: u.phone || pat?.phone || '',
            address: u.address || pat?.address || '',
            avatar: pat?.avatar || u.avatar || '',
            dateOfBirth: pat?.dateOfBirth || '',
            age: pat?.dateOfBirth ? calculateAgeFromDob(pat.dateOfBirth) : (pat?.age ?? 0),
            gender: pat?.gender || '',
            bloodGroup: pat?.bloodGroup || '',
            allergies: pat?.allergies || '',
            medicalHistory: pat?.medicalHistory || '',
            visitMedicalHistory: [],
            emergencyContact: {
              name: pat?.emergencyContactName || '',
              relationship: pat?.emergencyContactRelationship || '',
              phone: pat?.emergencyContactPhone || '',
            },
            prescriptions: [],
          };
          if (mergedPatient.id) {
            try {
              const fullProfile = await api.getPatientProfile({
                uid: mergedPatient.id || undefined,
                email: mergedPatient.email || undefined,
                phone: mergedPatient.phone || undefined,
              });
              if (fullProfile && typeof fullProfile === 'object') {
                const nextDob = fullProfile.dateOfBirth !== undefined ? fullProfile.dateOfBirth || '' : mergedPatient.dateOfBirth;
                mergedPatient = {
                  ...mergedPatient,
                  ...fullProfile,
                  id: fullProfile.id || mergedPatient.id,
                  name: fullProfile.name || mergedPatient.name,
                  email: fullProfile.email || mergedPatient.email,
                  phone: fullProfile.phone || mergedPatient.phone,
                  dateOfBirth: nextDob,
                  age: getDisplayAge(nextDob, fullProfile.age !== undefined ? fullProfile.age ?? 0 : mergedPatient.age, 0),
                  emergencyContact: fullProfile.emergencyContact || mergedPatient.emergencyContact,
                };
              }
            } catch (profileErr) {
              if (!(profileErr instanceof ApiError && profileErr.status === 404)) {
                console.warn('Patient profile hydration notice:', profileErr);
              }
            }
          }
          patientUserRef.current = mergedPatient;
          setPatientUserState(mergedPatient);
          if (mergedPatient.id && mergedPatient.id !== 'usr-patient-default' && mergedPatient.id !== 'usr-default') {
            Promise.allSettled([
              api.getPatientPrescriptions(mergedPatient.id),
              api.getPatientVitals(mergedPatient.id),
            ]).then(([rxRes, vitRes]) => {
              if (rxRes.status === 'fulfilled' && Array.isArray(rxRes.value?.prescriptions)) {
                setPatientUserState((prev) => {
                  const next = { ...prev, prescriptions: rxRes.value.prescriptions };
                  patientUserRef.current = next;
                  return next;
                });
              }
              if (vitRes.status === 'fulfilled' && Array.isArray(vitRes.value?.vitals)) {
                setPatientVitals(vitRes.value.vitals);
              }
            });
          }
        } else if (resolvedRole === 'provider') {
          const profileId = u.providerId || data.providerId;
          const provMeta = u.provider || data.provider || providers.find(p => p.id === profileId);
          resolvedProviderId = String(provMeta?.id || profileId || '');
          if (resolvedProviderId) {
            setActiveProviderId(resolvedProviderId);
            setProviders((prev) => {
              if (prev.some((p) => p.id === resolvedProviderId)) return prev;
              const seededProvider: HealthcareProvider = {
                id: resolvedProviderId,
                name: provMeta?.name || u.name || u.fullName || 'Care Specialist',
                title: provMeta?.title || 'Registered Nurse (RN)',
                avatar: provMeta?.avatar || u.avatar || '/assets/ui/hero_doctor.png',
                rating: Number(provMeta?.rating || 0),
                reviewCount: Number(provMeta?.reviewCount || 0),
                experienceYears: Number(provMeta?.experienceYears || 1),
                distanceKm: 0,
                etaMinutes: 0,
                isAvailable: Boolean(provMeta?.isAvailable ?? true),
                currentLocationName: provMeta?.currentLocationName || 'Delhi NCR',
                badges: Array.isArray(provMeta?.badges) ? provMeta.badges : [],
                hourlyRate: Number(provMeta?.hourlyRate || 55),
                completedVisits: 0,
                phone: provMeta?.phone || u.phone || '',
                email: provMeta?.email || u.email || '',
                bio: provMeta?.bio || '',
                documents: [],
                pendingPayout: 0,
                totalEarningsMonth: 0,
                verificationStatus: provMeta?.verificationStatus || 'pending_review',
              };
              return [seededProvider, ...prev];
            });
          }
        }
      }

      isLoggedInRef.current = true;
      isAuthResolvedRef.current = true;
      authenticatedRoleRef.current = verifiedAccountRole;
      activeRoleRef.current = resolvedRole;
      setIsLoggedInState(true);
      setIsAuthResolvedState(true);
      setAuthenticatedRoleState(verifiedAccountRole);
      setActiveRoleState(resolvedRole);
      setIsDbAvailable(true);
      setDbError(null);
      try {
        localStorage.setItem('carex_is_logged_in', 'true');
        localStorage.setItem('carex_active_role', resolvedRole);
      } catch {}

      if (navigateAfterLogin) {
        if (resolvedRole === 'provider') {
          const intended=parseProviderRoute(window.location.pathname);
          const target=intended?.tab||'provider-home';
          setActiveTabState(target);
          setProviderProfileSubViewState(intended?.subView||null);
          syncProviderBrowserUrl(target,intended?.subView||null);
        } else {
          setActiveTabState('home');
          setProviderProfileSubViewState(null);
          setFlowCurrentScreen(1);
          syncProviderBrowserUrl('home', null);
        }
      }
      setIsAuthModalOpen(false);
      await refreshData(true);
      return resolvedRole;
    },
    [providers, refreshData, setFlowCurrentScreen]
  );

  // Initial auth capabilities & HttpOnly cookie/JWT session hydration on mount
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const capRes = await api.getAuthCapabilities().catch(() => null);
        if (active && capRes?.capabilities) {
          setAuthCapabilities(capRes.capabilities);
        }
        const meRes = await api.getMe().catch((err) => {
          if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
            return { unauthorized: true };
          }
          return null;
        });
        if (!active) return;
        if (meRes && 'user' in meRes && meRes.user) {
          await applyAuthenticatedSession(
            { user: meRes.user, role: meRes.user.role, token: (meRes as any).token },
            meRes.user.role,
            false
          );
        } else {
          if (meRes && 'unauthorized' in meRes) {
            setAuthToken(null);
            isLoggedInRef.current = false;
            authenticatedRoleRef.current = null;
            setIsLoggedInState(false);
            setAuthenticatedRoleState(null);
            setActiveProviderIdState('');
            try {
              localStorage.removeItem('carex_is_logged_in');
              localStorage.removeItem('carex_active_provider_id');
            } catch {}
          }
          await refreshData();
        }
      } catch {
        if (active) {
          await refreshData();
        }
      } finally {
        if (active) {
          isAuthResolvedRef.current = true;
          setIsAuthResolvedState(true);
        }
      }
    })();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sync active role to localStorage
  useEffect(() => {
    localStorage.setItem('carex_active_role', activeRole);
  }, [activeRole]);

  const setActiveRole = (role: UserRole, navigateToPortal: boolean = false) => {
    const safeRole: UserRole = role === 'provider' ? 'provider' : 'patient';
    activeRoleRef.current = safeRole;
    setActiveRoleState(safeRole);
    localStorage.setItem('carex_active_role', safeRole);
    if (navigateToPortal) {
      if (safeRole === 'provider') {
        setActiveTabState('provider-portal');
        setProviderProfileSubViewState(null);
        syncProviderBrowserUrl('provider-portal', null);
      } else {
        setActiveTabState('patient-portal');
        setProviderProfileSubViewState(null);
        syncProviderBrowserUrl('patient-portal', null);
      }
    }
  };

  const setActiveTab = (tab: NavigationTab) => {
    setActiveTabState(tab);
    if (tab !== 'provider-portal') {
      setProviderProfileSubViewState(null);
      syncProviderBrowserUrl(tab, null);
    } else {
      syncProviderBrowserUrl(tab, providerProfileSubView);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const setProviderProfileSubView = useCallback((sub: ProviderSubRoute | null) => {
    setProviderProfileSubViewState(sub);
    if (activeRoleRef.current === 'provider') {
      syncProviderBrowserUrl('provider-portal', sub);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const openProviderSubRoute = useCallback((sub: ProviderSubRoute | null) => {
    setActiveTabState('provider-portal');
    setProviderProfileSubViewState(sub);
    syncProviderBrowserUrl('provider-portal', sub);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const loginWithPassword = async (
    identifier: string,
    password: string
  ): Promise<{ success: boolean; role?: UserRole; error?: string }> => {
    try {
      const data = await api.loginWithPassword(identifier, password);
      if (data?.success && data?.user) {
        const resolvedRole = await applyAuthenticatedSession(data, data.role);
        showToast('Welcome Back', `Signed in as ${data.user.name || data.user.email || 'Member'}.`, 'success');
        return { success: true, role: resolvedRole };
      }
      const errMsg = data?.error || 'Invalid credentials.';
      return { success: false, error: errMsg };
    } catch (error: any) {
      if (!isServiceUnavailableError(error)) {
        return { success: false, error: error instanceof ApiError ? error.message : 'Unable to reach sign-in. Check your connection.' };
      }
      setIsDbAvailable(false);
      setDbError('Database Connection Error / Service Unavailable');
      return { success: false, error: 'Database Connection Error / Service Unavailable' };
    }
  };

  const requestLoginOtp = async (
    identifier: string,
    channel?: 'email' | 'whatsapp' | 'sms'
  ) => {
    try {
      const res = await api.requestOtp(identifier, channel);
      return {
        success: Boolean(res?.success !== false),
        channel: res?.channel,
        mode: res?.mode,
        identifier: res?.identifier,
        message: res?.message,
      };
    } catch (error: any) {
      if (error instanceof ApiError && error.status === 503 && !error.message?.toLowerCase().includes('smtp') && !error.message?.toLowerCase().includes('whatsapp')) {
        setIsDbAvailable(false);
        setDbError('Database Connection Error / Service Unavailable');
      }
      return {
        success: false,
        error: error?.message || 'Unable to send verification code.',
      };
    }
  };

  // Strict 6-digit OTP Login (Zero Demo Backdoors)
  const loginWithOtp = async (
    identifier: string,
    role: UserRole,
    code?: string,
    channel?: 'email' | 'whatsapp' | 'sms'
  ): Promise<boolean> => {
    if (!code || !code.trim()) {
      showToast('Code Required', 'Please enter the 6-digit verification code sent to you.', 'error');
      return false;
    }
    try {
      const data = await api.verifyOtp(identifier, code.trim(), role, channel);
      if (data?.success && data?.user) {
        await applyAuthenticatedSession(data, role);
        showToast('Verified & Signed In', `Welcome to Map2Medic, ${data.user.name || 'User'}.`, 'success');
        return true;
      }
      showToast('Verification Failed', data?.error || 'Invalid verification code.', 'error');
      return false;
    } catch (error: any) {
      console.error('OTP login error:', error);
      if (error instanceof ApiError && error.status !== 503) {
        showToast('Invalid Code', error.message || 'Please enter the correct 6-digit verification code.', 'error');
        return false;
      }
      setIsDbAvailable(false);
      setDbError('Database Connection Error / Service Unavailable');
      showToast('Service Unavailable', 'Database Connection Error / Service Unavailable', 'error');
      return false;
    }
  };

  const loginWithFirebaseIdToken = async (
    idToken: string,
    role?: UserRole
  ): Promise<{ success: boolean; role?: UserRole; error?: string }> => {
    try {
      const data = await api.exchangeFirebaseToken(idToken, role);
      if (data?.success && data?.user) {
        const resolvedRole = await applyAuthenticatedSession(data, role);
        showToast('Signed In', `Welcome, ${data.user.name || data.user.email || 'Member'}!`, 'success');
        return { success: true, role: resolvedRole };
      }
      return { success: false, error: data?.error || 'Unable to verify social login token.' };
    } catch (error: any) {
      if (error instanceof ApiError && error.status !== 503) {
        return { success: false, error: error.message || 'Unable to verify federated identity.' };
      }
      setIsDbAvailable(false);
      setDbError('Database Connection Error / Service Unavailable');
      return { success: false, error: 'Database Connection Error / Service Unavailable' };
    }
  };

  const signupWithCredentials = async (
    payload: Record<string, any>
  ): Promise<{ success: boolean; role?: UserRole; user?: any; provider?: any; error?: string }> => {
    try {
      const data = await api.signupUser(payload);
      if (data?.success && data?.user) {
        const requestedRole: UserRole = payload?.role === 'provider' ? 'provider' : 'patient';
        const resolvedRole = await applyAuthenticatedSession(data, requestedRole, false);
        showToast(
          'Account Registered!',
          data.message || `Welcome to Map2Medic!`,
          'success'
        );
        return { success: true, role: resolvedRole, user: data.user, provider: data.provider || data.user?.provider };
      }
      return { success: false, error: data?.error || 'Could not register account.' };
    } catch (error: any) {
      if (error instanceof ApiError && error.status !== 503) {
        return { success: false, error: error.message || 'Registration failed.' };
      }
      setIsDbAvailable(false);
      setDbError('Database Connection Error / Service Unavailable');
      return { success: false, error: 'Database Connection Error / Service Unavailable' };
    }
  };

  const forgotPasswordOtp = async (
    identifier: string,
    channel?: 'email' | 'whatsapp' | 'sms'
  ) => {
    try {
      const res = await api.forgotPassword(identifier, channel);
      return {
        success: Boolean(res?.success !== false),
        channel: res?.channel,
        mode: res?.mode,
        identifier: res?.identifier,
        message: res?.message,
      };
    } catch (error: any) {
      return {
        success: false,
        error: error?.message || 'Unable to initiate password reset.',
      };
    }
  };

  const resetPasswordWithOtp = async (
    identifier: string,
    code: string,
    newPassword: string,
    channel?: 'email' | 'whatsapp' | 'sms'
  ) => {
    try {
      const res = await api.resetPassword(identifier, code, newPassword, channel);
      return { success: Boolean(res?.success !== false), message: res?.message };
    } catch (error: any) {
      return {
        success: false,
        error: error?.message || 'Unable to reset password.',
      };
    }
  };

  // Update Patient Profile (supports partial updates cleanly without blanking sibling sections)
  const updatePatientProfile = async (updatedData: Partial<PatientUser>) => {
    const current = patientUserRef.current;
    const effectiveDob = updatedData.dateOfBirth !== undefined ? updatedData.dateOfBirth : current.dateOfBirth;
    const effectiveAgeFallback = updatedData.age !== undefined ? updatedData.age : current.age;
    const calculatedAge = effectiveDob
      ? getDisplayAge(effectiveDob, effectiveAgeFallback, 0)
      : (updatedData.dateOfBirth === '' ? updatedData.age ?? 0 : effectiveAgeFallback || 0);

    const updated: PatientUser = {
      ...current,
      ...updatedData,
      age: calculatedAge,
      emergencyContact: {
        ...current.emergencyContact,
        ...(updatedData.emergencyContact || {}),
      },
    };

    patientUserRef.current = updated;
    setPatientUserState(updated);

    const payload: Record<string, any> = {
      uid: updated.id,
      email: updated.email,
    };
    if (updatedData.name !== undefined) payload.name = updatedData.name;
    if (updatedData.phone !== undefined) payload.phone = updatedData.phone;
    if (updatedData.avatar !== undefined) payload.avatar = updatedData.avatar;
    if (updatedData.address !== undefined) {
      payload.address = updatedData.address;
      payload.latitude = updated.latitude;
      payload.longitude = updated.longitude;
    }
    if (updatedData.age !== undefined) payload.age = calculatedAge;
    if (updatedData.gender !== undefined) payload.gender = updatedData.gender;
    if (updatedData.dateOfBirth !== undefined) payload.dateOfBirth = updatedData.dateOfBirth;
    if (updatedData.bloodGroup !== undefined) payload.bloodGroup = updatedData.bloodGroup;
    if (updatedData.allergies !== undefined) payload.allergies = updatedData.allergies;
    if (updatedData.medicalHistory !== undefined) payload.medicalHistory = updatedData.medicalHistory;
    if (updatedData.emergencyContact !== undefined) {
      payload.emergencyContactName = updated.emergencyContact?.name ?? '';
      payload.emergencyContactRelationship = updated.emergencyContact?.relationship ?? '';
      payload.emergencyContactPhone = updated.emergencyContact?.phone ?? '';
    }
    if (updatedData.insuranceProvider !== undefined) payload.insuranceProvider = updatedData.insuranceProvider;
    if (updatedData.insurancePolicyNumber !== undefined) payload.insurancePolicyNumber = updatedData.insurancePolicyNumber;

    try {
      const res = await api.updatePatientProfile(payload);
      const resolvedUid = res?.uid || res?.id;
      if (resolvedUid && resolvedUid !== updated.id) {
        const synced = { ...updated, id: resolvedUid };
        patientUserRef.current = synced;
        setPatientUserState(synced);
      }
    } catch (err: any) {
      console.warn('MySQL user sync notice:', err);
      const msg = err?.message || 'Database Connection Error / Service Unavailable';
      if (isServiceUnavailableError(err)) {
        setIsDbAvailable(false);
        setDbError(msg);
        showToast('Service Unavailable', 'Could not persist profile update to MySQL.', 'error');
      } else {
        showToast('Profile Update Failed', msg, 'error');
      }
      throw err;
    }
  };

  const refreshPatientMedicalRecords = useCallback(async (patientIdOverride?: string) => {
    const pid = (patientIdOverride || patientUserRef.current?.id || '').trim();
    if (!pid || pid === 'usr-patient-default' || pid === 'usr-default') {
      return;
    }
    setIsLoadingMedicalRecords(true);
    try {
      const [rxRes, vitRes, famRes, profRes] = await Promise.allSettled([
        api.getPatientPrescriptions(pid),
        api.getPatientVitals(pid),
        api.getFamilyMembers(pid),
        api.getPatientProfile({ uid: pid }),
      ]);
      if (rxRes.status === 'fulfilled' && Array.isArray(rxRes.value?.prescriptions)) {
        setPatientUserState((prev) => {
          const next = { ...prev, prescriptions: rxRes.value.prescriptions };
          patientUserRef.current = next;
          return next;
        });
      }
      if (vitRes.status === 'fulfilled' && Array.isArray(vitRes.value?.vitals)) {
        setPatientVitals(vitRes.value.vitals);
      }
      if (famRes.status === 'fulfilled' && Array.isArray(famRes.value?.familyMembers)) {
        setFamilyMembers(famRes.value.familyMembers);
      }
      if (profRes.status === 'fulfilled' && Array.isArray(profRes.value?.visitMedicalHistory)) {
        setPatientUserState((prev) => {
          const next = { ...prev, visitMedicalHistory: profRes.value.visitMedicalHistory };
          patientUserRef.current = next;
          return next;
        });
      }
    } catch (err: any) {
      const msg = err?.message || 'Database Connection Error / Service Unavailable';
      if (isServiceUnavailableError(err)) {
        setIsDbAvailable(false);
        setDbError(msg);
      }
    } finally {
      setIsLoadingMedicalRecords(false);
    }
  }, []);

  const addFamilyMember = useCallback(async (payload: {
    name: string;
    relationship: string;
    gender?: string;
    dateOfBirth?: string;
    age?: number;
    bloodGroup?: string;
    allergies?: string;
    medicalHistory?: string;
  }): Promise<FamilyMemberProfile> => {
    const uid = (patientUserRef.current?.id || '').trim();
    if (!uid || uid === 'usr-patient-default' || uid === 'usr-default') {
      throw new Error('Please sign in to manage family member profiles.');
    }
    const res = await api.createFamilyMember(uid, payload);
    const created = res.familyMember;
    setFamilyMembers(prev => [...prev, created]);
    return created;
  }, []);

  const editFamilyMember = useCallback(async (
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
  ): Promise<FamilyMemberProfile> => {
    const uid = (patientUserRef.current?.id || '').trim();
    if (!uid || uid === 'usr-patient-default' || uid === 'usr-default') {
      throw new Error('Please sign in to update family member profiles.');
    }
    const res = await api.updateFamilyMember(uid, memberId, payload);
    const updated = res.familyMember;
    setFamilyMembers(prev => prev.map(m => (m.id === memberId ? updated : m)));
    return updated;
  }, []);

  const removeFamilyMember = useCallback(async (memberId: string): Promise<void> => {
    const uid = (patientUserRef.current?.id || '').trim();
    if (!uid || uid === 'usr-patient-default' || uid === 'usr-default') {
      throw new Error('Please sign in to remove family member profiles.');
    }
    await api.deleteFamilyMember(uid, memberId);
    setFamilyMembers(prev => prev.filter(m => m.id !== memberId));
  }, []);

  // Add prescription/lab slip to patient profile (persisted directly to Hostinger MySQL)
  const addPatientPrescription = async (
    name: string,
    doctor: string,
    options?: { dosage?: string; frequency?: string; durationDays?: number; instructions?: string; familyMemberId?: string }
  ) => {
    const pid = (patientUserRef.current?.id || '').trim();
    if (!pid || pid === 'usr-patient-default' || pid === 'usr-default') {
      const errMsg = 'Please sign in to save prescriptions to your medical record.';
      showToast('Sign In Required', errMsg, 'warning');
      throw new Error(errMsg);
    }
    try {
      const res = await api.createPatientPrescription(pid, {
        medicationName: name.trim(),
        doctor: (doctor || 'Attending Physician').trim(),
        dosage: options?.dosage?.trim() || 'As directed',
        frequency: options?.frequency?.trim() || 'Once daily',
        durationDays: options?.durationDays || 7,
        instructions: options?.instructions?.trim() || '',
        familyMemberId: options?.familyMemberId || undefined,
      });
      const savedRx = res?.prescription;
      if (savedRx) {
        setPatientUserState((prev) => {
          const next = {
            ...prev,
            prescriptions: [savedRx, ...(prev.prescriptions || []).filter((r) => r.id !== savedRx.id)],
          };
          patientUserRef.current = next;
          return next;
        });
      } else {
        await refreshPatientMedicalRecords(pid);
      }
    } catch (err: any) {
      const msg = err?.message || 'Database Connection Error / Service Unavailable';
      if (isServiceUnavailableError(err)) {
        setIsDbAvailable(false);
        setDbError(msg);
        showToast('Service Unavailable', 'Could not save prescription to MySQL.', 'error');
      } else {
        showToast('Save Prescription Failed', msg, 'error');
      }
      throw err;
    }
  };

  const deletePatientPrescription = useCallback(async (rxId: string): Promise<void> => {
    const pid = (patientUserRef.current?.id || '').trim();
    if (!pid) return;
    await api.deletePatientPrescription(pid, rxId);
    setPatientUserState((prev) => {
      const next = {
        ...prev,
        prescriptions: (prev.prescriptions || []).filter((r) => r.id !== rxId),
      };
      patientUserRef.current = next;
      return next;
    });
  }, []);

  // Update Provider Profile (Title, Bio, Phone, Email, Rate, City, Badges, DOB, Age)
  const updateProviderProfile = async (providerId: string, updatedData: Partial<HealthcareProvider>) => {
    const existingProv = providers.find(p => p.id === providerId);
    const effectiveDob = updatedData.dateOfBirth !== undefined ? updatedData.dateOfBirth : existingProv?.dateOfBirth;
    const computedAge = getDisplayAge(effectiveDob, updatedData.age || existingProv?.age, 32);

    const finalData = {
      ...updatedData,
      age: computedAge
    };

    const prevProvidersSnapshot = providers;
    setProviders(prev => {
      const exists = prev.some(p => p.id === providerId);
      if (exists) {
        return prev.map(p => (p.id === providerId ? { ...p, ...finalData } : p));
      }
      const newProv: HealthcareProvider = {
        id: providerId,
        name: finalData.name || 'Care Specialist',
        title: finalData.title || 'Registered Nurse (RN)',
        avatar: finalData.avatar || '/assets/ui/hero_doctor.png',
        rating: 0,
        reviewCount: 0,
        experienceYears: finalData.experienceYears || 0,
        distanceKm: 0,
        etaMinutes: 0,
        isAvailable: false,
        currentLocationName: finalData.currentLocationName || '',
        badges: [],
        hourlyRate: finalData.hourlyRate || 0,
        completedVisits: 0,
        phone: finalData.phone || '',
        email: finalData.email || '',
        bio: finalData.bio || '',
        documents: [],
        pendingPayout: 0,
        totalEarningsMonth: 0,
        ...finalData
      };
      return [newProv, ...prev];
    });

    setActiveProviderIdState(providerId);
    localStorage.setItem('carex_active_provider_id', providerId);

    try {
      await api.updateProviderProfile(providerId, finalData);
    } catch (err: any) {
      setProviders(prevProvidersSnapshot);
      if (isSessionAuthError(err)) {
        handleSessionExpired('provider');
        throw err;
      }
      console.warn('MySQL provider sync notice:', err);
      const msg = err?.message || 'Database Connection Error / Service Unavailable';
      if (isServiceUnavailableError(err)) {
        setIsDbAvailable(false);
        setDbError(msg);
        showToast('Service Unavailable', 'Could not update provider profile in MySQL.', 'error');
      } else {
        showToast('Profile Sync Failed', msg, 'error');
      }
      throw err;
    }
  };

  // Request Provider Payout Cashout
  const requestProviderPayout = async (providerId: string, amount: number) => {
    try {
      const res = await api.requestProviderPayout({ amount }, providerId);
      setProviders(prev =>
        prev.map(p =>
          p.id === providerId
            ? { ...p, pendingPayout: Number(res.summary?.availableBalance ?? 0) }
            : p
        )
      );
      showToast('Payout Requested', `₹${amount.toFixed(2)} payout logged to MySQL ledger.`, 'success');
    } catch (err: any) {
      if (isSessionAuthError(err)) {
        handleSessionExpired('provider');
        return;
      }
      const msg = err?.message || 'Database Connection Error / Service Unavailable';
      if (isServiceUnavailableError(err)) {
        setIsDbAvailable(false);
        setDbError(msg);
        showToast('Service Unavailable', 'Could not submit payout request.', 'error');
      } else {
        showToast('Payout Failed', msg, 'error');
      }
    }
  };

  // Upload Provider Credential Document
  const uploadProviderCredential = async (providerId: string, docType: string, fileName: string) => {
    try {
      await api.uploadProviderDocument(providerId, docType, fileName);
      await refreshData();
      showToast('Document Uploaded', `"${fileName}" submitted for Medical Board audit and approval.`, 'info');
    } catch (err: any) {
      if (isSessionAuthError(err)) {
        handleSessionExpired('provider');
        return;
      }
      console.warn('Hostinger MySQL doc sync warning:', err);
      const msg = err?.message || 'Database Connection Error / Service Unavailable';
      if (isServiceUnavailableError(err)) {
        setIsDbAvailable(false);
        setDbError(msg);
        showToast('Service Unavailable', 'Could not upload credential document.', 'error');
      } else {
        showToast('Upload Failed', msg, 'error');
      }
    }
  };

  // Active Booking Enforcement Calculation
  const activeBooking = React.useMemo(() => {
    if (!isLoggedIn) return null;
    if (!bookings || bookings.length === 0) return null;

    const userPhoneNorm = (patientUser?.phone || '').replace(/\D/g, '').slice(-10);

    return bookings.find(b => {
      if (!b || !b.status) return false;
      const statusLower = (b.status || '').toLowerCase();
      const isNotTerminal = !TERMINAL_BOOKING_STATUSES.includes(statusLower);
      if (!isNotTerminal) return false;

      if (patientUser?.id && (b.patientId === patientUser.id || b.patientUserId === patientUser.id)) return true;

      const bookingPhoneNorm = (b.patientPhone || '').replace(/\D/g, '').slice(-10);
      if (userPhoneNorm && bookingPhoneNorm && userPhoneNorm === bookingPhoneNorm) return true;
      if (userPhoneNorm && b.patientId === `usr-${userPhoneNorm}`) return true;

      return false;
    }) || null;
  }, [bookings, patientUser, isLoggedIn]);

  const hasActiveBooking = !!activeBooking;
  const [isActiveBookingGuardModalOpen, setIsActiveBookingGuardModalOpen] = useState(false);

  // Ensure cancelled/completed visits never trap the Home tab on stale Screen 3/4/5 after reload
  useEffect(() => {
    if (!isLoadingDb && !hasActiveBooking && activeTab === 'home' && flowCurrentScreen >= 3) {
      setFlowCurrentScreen(1);
    }
  }, [isLoadingDb, hasActiveBooking, activeTab, flowCurrentScreen, setFlowCurrentScreen]);

  const openActiveBookingGuardModal = useCallback(() => {
    setIsActiveBookingGuardModalOpen(true);
  }, []);

  // Add service with graceful active booking interception
  const addServiceToBooking = useCallback((service: ServiceItem) => {
    if (hasActiveBooking) {
      showToast(
        'Active Booking Conflict',
        'You have an ongoing appointment. To book a new service, please complete or cancel your ongoing appointment.',
        'warning'
      );
      setIsActiveBookingGuardModalOpen(true);
      return;
    }
    setSelectedServicesForBooking(prev => {
      if (prev.some(s => s.id === service.id)) return prev;
      return [...prev, service];
    });
    setSelectedServiceForBooking(service);
  }, [hasActiveBooking]);

  // Toggle service with graceful active booking interception
  const toggleServiceInBooking = useCallback((service: ServiceItem) => {
    if (hasActiveBooking) {
      showToast(
        'Active Booking Conflict',
        'You have an ongoing appointment. To book a new service, please complete or cancel your ongoing appointment.',
        'warning'
      );
      setIsActiveBookingGuardModalOpen(true);
      return;
    }
    setSelectedServicesForBooking(prev => {
      if (prev.some(s => s.id === service.id)) {
        return prev.filter(s => s.id !== service.id);
      }
      return [...prev, service];
    });
    setSelectedServiceForBooking(service);
  }, [hasActiveBooking]);

  // Start booking with preselected service
  const startBookingWithService = (service: ServiceItem) => {
    if (hasActiveBooking) {
      showToast(
        'Active Booking Conflict',
        'You have an ongoing appointment. To book a new service, please complete or cancel your ongoing appointment.',
        'warning'
      );
      setIsActiveBookingGuardModalOpen(true);
      return;
    }
    setSelectedServicesForBooking([service]);
    setSelectedServiceForBooking(service);
    setActiveTab('booking');
  };

  // 2. Update Booking Status
  const updateBookingStatus = async (bookingId: string, status: BookingStatus, vitals?: Booking['vitalsRecorded'], checklist?: any) => {
    const statusLabels: Record<BookingStatus, string> = {
      requested: 'Finding & Confirming Care Provider ⏳',
      accepted: 'Care Specialist Confirmed ✓',
      enroute: 'Care Specialist En Route 🚗',
      no_provider_available: 'No Providers Currently Available',
      searching: 'Searching for Specialist',
      reassigning: 'Re-assigning Specialist',
      provider_cancelled: 'Specialist Reassignment Pending',
      confirmed: 'Confirmed',
      assigning: 'Assigning Care Specialist',
      awaiting_provider_approval: 'Awaiting Paramedic Approval ⏳',
      assigned: 'Provider Assigned',
      en_route: 'Provider En Route 🚗',
      on_the_way: 'Care Specialist On The Way 🚗',
      arrived: 'Provider Arrived at Door 🏠',
      arriving: 'Care Specialist Arrived 🏠',
      in_progress: 'Care In Progress 🩺',
      service_started: 'Service Underway 🩺',
      awaiting_completion_confirmation: 'Awaiting Dual Confirmation ⏳',
      completed: 'Visit Completed ✅',
      cancelled: 'Booking Cancelled'
    };

    // Auto-create bell notification for status updates
    let notifTitle = `Dispatch Update: Visit #${bookingId}`;
    let notifBody = `Status updated: ${statusLabels[status]}.`;
    let notifType = 'dispatch';

    if (vitals && (vitals.bloodPressure || vitals.pulseRate || vitals.temperature)) {
      notifTitle = `Clinical Vitals Logged: Visit #${bookingId}`;
      notifBody = `Vitals recorded: BP ${vitals.bloodPressure || 'N/A'}, Pulse ${vitals.pulseRate || 'N/A'} bpm.`;
      notifType = 'vitals';
    } else if (status === 'completed') {
      notifTitle = `Visit #${bookingId} Completed`;
      notifBody = `Care visit successfully completed. Clinical record archived.`;
      notifType = 'booking';
    }

    const statusNotif: AppNotification = {
      id: `notif-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      title: notifTitle,
      body: notifBody,
      type: notifType,
      isRead: false,
      createdAt: new Date().toISOString(),
      bookingId
    };
    try {
      const updated=await api.updateBookingStatus(bookingId, {
        status,
        vitalsRecorded: vitals,
        progressChecklist: checklist,
      });
      if(!updated?.id)throw Error('The server did not return the saved visit record');
      setBookings(prev=>prev.map(b=>b.id===bookingId?updated:b));
      setNotifications(prev=>[statusNotif,...prev]);
      invalidateProviderVisitsCache();
      showToast('Booking Updated', `Booking #${bookingId} is now ${statusLabels[status]}`, 'info');
    } catch (err: any) {
      console.error('Hostinger MySQL status update error:', err);
      const msg = err?.message || 'Database Connection Error / Service Unavailable';
      if (isServiceUnavailableError(err)) {
        setIsDbAvailable(false);
        setDbError(msg);
        showToast('Service Unavailable', 'Could not update booking status in MySQL.', 'error');
      } else {
        showToast('Status Update Failed', msg, 'error');
      }
      throw err;
    }
  };

  // 3. Cancel Booking inside MySQL transaction with UI reset & conflict handling
  const cancelBooking = async (bookingId: string, reason?: string) => {
    if (!bookingId) throw new Error('Missing booking ID');
    if (isCancellingRef.current) return;
    isCancellingRef.current = true;
    lastCancelTimestampRef.current = Date.now();

    try {
      const trimmedReason = reason?.trim() || 'Cancelled by patient';
      let data: any = {};
      try {
        data = await api.cancelVisit(bookingId, {
          visit_id: bookingId,
          bookingId,
          patient_id: patientUser?.id,
          patientId: patientUser?.id,
          patient_phone: patientUser?.phone,
          patientPhone: patientUser?.phone,
          reason: trimmedReason
        });
      } catch (err: any) {
        if (err instanceof ApiError) {
          const errData = err.data || {};
          if (err.status === 503) {
            const msg = errData.error || 'Database Connection Error / Service Unavailable';
            setIsDbAvailable(false);
            setDbError(msg);
            throw new Error(msg);
          }
          if (errData.booking) {
            setBookings(prev => prev.map(b => b.id === bookingId ? { ...b, ...errData.booking } : b));
          }
          await refreshData();
          const actualStatus = (errData.currentStatus || errData.status || errData.booking?.status || '').toLowerCase();
          if (actualStatus === 'in_progress' || actualStatus === 'service_started') {
            setFlowCurrentScreen(5);
            setActiveTabState('orders');
          }
          throw new Error(errData.error || err.message || 'Unable to cancel this visit.');
        }
        setIsDbAvailable(false);
        setDbError('Database Connection Error / Service Unavailable');
        throw new Error('Database Connection Error / Service Unavailable');
      }

      if (data.success === false) {
        if (data.booking) {
          setBookings(prev => prev.map(b => b.id === bookingId ? { ...b, ...data.booking } : b));
        }
        await refreshData();
        const actualStatus = (data.currentStatus || data.status || data.booking?.status || '').toLowerCase();
        if (actualStatus === 'in_progress' || actualStatus === 'service_started') {
          setFlowCurrentScreen(5);
          setActiveTabState('orders');
        }
        throw new Error(data.error || 'Unable to cancel this visit.');
      }

      const updatedBooking = data.booking || { id: bookingId, status: 'cancelled' as BookingStatus };

      // Clear/invalidate active visit in state immediately
      setBookings(prev =>
        prev.map(b => {
          if (b.id === bookingId) {
            return {
              ...b,
              ...updatedBooking,
              status: 'cancelled' as BookingStatus,
              cancelReason: updatedBooking.cancelReason || trimmedReason,
              paymentStatus: (updatedBooking.paymentStatus || b.paymentStatus) as Booking['paymentStatus'],
              cancelledBy: 'patient',
              cancelledAt: updatedBooking.cancelledAt || new Date().toISOString()
            };
          }
          return b;
        })
      );

      if (updatedBooking.providerId) {
        setProviders(prev => prev.map(p => p.id === updatedBooking.providerId ? { ...p, isAvailable: true } : p));
      }

      setSelectedServiceForBooking(null);
      setSelectedServicesForBooking([]);
      setIsActiveBookingGuardModalOpen(false);

      if (activeTab === 'orders') {
        try { localStorage.setItem('carex_flow_screen', '4'); } catch {}
        setFlowCurrentScreen(4);
        setActiveTabState('orders');
      } else {
        try { localStorage.setItem('carex_flow_screen', '1'); } catch {}
        setFlowCurrentScreen(1);
        setActiveTabState('home');
      }

      invalidateProviderVisitsCache();
      await refreshData();

      showToast(
        'Visit Cancelled',
        `Appointment #${bookingId} has been cancelled. You can book a new visit anytime.`,
        'info'
      );
    } finally {
      lastCancelTimestampRef.current = Date.now();
      isCancellingRef.current = false;
    }
  };

  // 4. Reschedule Booking
  // 5. Toggle Provider Availability (Guarded by credential compliance on /api/provider/status)
  const toggleProviderAvailability = async (providerId: string) => {
    const prov = providers.find(p => p.id === providerId);
    const prevState = Boolean(prov?.isAvailable);
    const nextState = !prevState;

    setProviders(prev => prev.map(p => (p.id === providerId ? { ...p, isAvailable: nextState } : p)));

    try {
      const res = await api.toggleProviderStatus(nextState, providerId);
      const confirmedState = typeof res?.isAvailable === 'boolean' ? res.isAvailable : nextState;
      const confirmedEligible =
        typeof res?.isDispatchEligible === 'boolean' ? res.isDispatchEligible : prov?.isDispatchEligible;
      setProviders(prev =>
        prev.map(p =>
          p.id === providerId
            ? {
                ...p,
                isAvailable: confirmedState,
                isDispatchEligible: confirmedEligible,
                verificationStatus: res?.compliance?.verificationStatus || p.verificationStatus,
                credentialVerificationStatus: res?.compliance?.verificationStatus || p.credentialVerificationStatus,
              }
            : p
        )
      );
      showToast(
        confirmedState ? 'You are On-Duty' : 'You are Off-Duty',
        confirmedState ? 'Ready to accept incoming home visits' : 'Dispatches paused',
        confirmedState ? 'success' : 'warning'
      );
      await refreshData();
    } catch (err: any) {
      setProviders(prev => prev.map(p => (p.id === providerId ? { ...p, isAvailable: prevState } : p)));
      if (isSessionAuthError(err)) {
        handleSessionExpired('provider');
        return;
      }
      console.warn('Hostinger MySQL provider update warning:', err);
      const msg = err?.message || 'Database Connection Error / Service Unavailable';
      if (isServiceUnavailableError(err)) {
        setIsDbAvailable(false);
        setDbError(msg);
        showToast('Service Unavailable', 'Database Connection Error / Service Unavailable', 'error');
      } else if (err instanceof ApiError && err.status === 403) {
        showToast('Verification Required to Go Online', msg, 'warning');
      } else {
        showToast('Availability Update Failed', msg, 'error');
      }
    }
  };

  // 6. Verify Provider Document
  const verifyProviderDocument = async (providerId: string, docId: string, status: 'verified' | 'rejected', reason?: string) => {
    try {
      await api.verifyProviderDocument(docId, status, reason);
      await refreshData();
      showToast(
        status === 'verified' ? 'Document Approved' : 'Document Rejected',
        `Credential marked as ${status.toUpperCase()} in Hostinger MySQL audit ledger.`,
        status === 'verified' ? 'success' : 'error'
      );
    } catch (err: any) {
      console.error('MySQL doc verify error:', err);
      const msg = err?.message || 'Database Connection Error / Service Unavailable';
      if (isServiceUnavailableError(err)) {
        setIsDbAvailable(false);
        setDbError(msg);
        showToast('Service Unavailable', 'Could not verify credential in MySQL.', 'error');
      } else {
        showToast('Verification Failed', msg, 'error');
      }
    }
  };

  // 7. Update Service Pricing
  const updateServicePricing = async (serviceId: string, newPrice: number, baseLabel: string) => {
    try {
      await api.updateServicePricing(serviceId, newPrice, baseLabel);
      await refreshData(true);
      showToast('Pricing Updated', `Service price updated to ₹${newPrice} in Hostinger MySQL database.`, 'success');
    } catch (err: any) {
      console.error('MySQL pricing update error:', err);
      const msg = err?.message || 'Database Connection Error / Service Unavailable';
      if (isServiceUnavailableError(err)) {
        setIsDbAvailable(false);
        setDbError(msg);
        showToast('Service Unavailable', 'Could not update pricing in MySQL.', 'error');
      } else {
        showToast('Pricing Update Failed', msg, 'error');
      }
    }
  };

  // 8. Add New Service
  const addNewService = async (service: Omit<ServiceItem, 'id'>) => {
    const newId = `srv-${Date.now().toString(36)}`;
    const fullService: ServiceItem = { ...service, id: newId };

    try {
      await api.createService(fullService);
      await refreshData(true);
      showToast('New Service Created', `"${service.name}" added to Hostinger MySQL catalog.`, 'success');
    } catch (err: any) {
      console.error('MySQL insert service error:', err);
      const msg = err?.message || 'Database Connection Error / Service Unavailable';
      if (isServiceUnavailableError(err)) {
        setIsDbAvailable(false);
        setDbError(msg);
        showToast('Service Unavailable', 'Could not save new service to MySQL.', 'error');
      } else {
        showToast('Create Service Failed', msg, 'error');
      }
    }
  };

  // 9. Delete Service
  const deleteService = async (serviceId: string) => {
    try {
      await api.deleteService(serviceId);
      await refreshData(true);
      showToast('Service Removed', 'Service deleted from Hostinger MySQL catalog.', 'info');
    } catch (err: any) {
      console.error('MySQL delete service error:', err);
      const msg = err?.message || 'Database Connection Error / Service Unavailable';
      if (isServiceUnavailableError(err)) {
        setIsDbAvailable(false);
        setDbError(msg);
        showToast('Service Unavailable', 'Could not delete service from MySQL.', 'error');
      } else {
        showToast('Delete Failed', msg, 'error');
      }
    }
  };

  // Flow methods (MySQL /api/cart synchronized)
  const resolveActiveCartUserId = useCallback((): string | null => {
    const uid = (patientUserRef.current?.id || '').trim();
    if (!uid || uid === 'usr-patient-default' || uid === 'usr-default') {
      return null;
    }
    return uid;
  }, []);

  const addToCart = useCallback((service: FlowServiceItem) => {
    const existed = cartItemsRef.current.some(item => item.service.id === service.id);
    setCartItems(prev => {
      const existing = prev.find(item => item.service.id === service.id);
      if (existing) {
        return prev.map(item => item.service.id === service.id ? { ...item, quantity: item.quantity + 1 } : item);
      }
      return [...prev, { service, quantity: 1 }];
    });
    if (existed) {
      showToast('Cart Updated', `${service.title} quantity increased.`, 'info');
    } else {
      showToast('Added to Cart', `${service.title} added to your visit.`, 'success');
    }

    const uid = resolveActiveCartUserId();
    if (uid) {
      api.addCartItem({ userId: uid, serviceId: service.id, quantity: 1 }).catch((err) => {
        console.warn('MySQL addCartItem sync error:', err);
        fetchUserCart(uid);
        if (isServiceUnavailableError(err)) {
          setIsDbAvailable(false);
          setDbError('Database Connection Error / Service Unavailable');
          showToast('Cart Sync Failed', 'Could not save cart item to Hostinger MySQL.', 'error');
        }
      });
    }
  }, [resolveActiveCartUserId, fetchUserCart, showToast]);

  const updateCartQuantity = useCallback((serviceId: string, delta: number) => {
    const currentItem = cartItemsRef.current.find(i => i.service.id === serviceId);
    const nextQty = (currentItem?.quantity ?? 1) + delta;

    setCartItems(prev => prev.map(item => {
      if (item.service.id === serviceId) {
        const q = item.quantity + delta;
        return q > 0 ? { ...item, quantity: q } : null;
      }
      return item;
    }).filter((i): i is FlowCartItem => i !== null));

    const uid = resolveActiveCartUserId();
    if (uid) {
      const req = nextQty <= 0
        ? api.removeCartItem(serviceId, uid)
        : api.updateCartItem(serviceId, { delta, userId: uid });
      req.catch((err) => {
        console.warn('MySQL updateCartQuantity sync error:', err);
        fetchUserCart(uid);
        if (isServiceUnavailableError(err)) {
          setIsDbAvailable(false);
          setDbError('Database Connection Error / Service Unavailable');
          showToast('Cart Sync Failed', 'Could not update cart quantity in MySQL.', 'error');
        }
      });
    }
  }, [resolveActiveCartUserId, fetchUserCart, showToast]);

  const removeFromCart = useCallback((serviceId: string) => {
    setCartItems(prev => prev.filter(item => item.service.id !== serviceId));
    showToast('Removed', 'Service removed from cart.', 'info');

    const uid = resolveActiveCartUserId();
    if (uid) {
      api.removeCartItem(serviceId, uid).catch((err) => {
        console.warn('MySQL removeCartItem sync error:', err);
        fetchUserCart(uid);
        if (isServiceUnavailableError(err)) {
          setIsDbAvailable(false);
          setDbError('Database Connection Error / Service Unavailable');
        }
      });
    }
  }, [resolveActiveCartUserId, fetchUserCart, showToast]);

  const clearCart = useCallback((silent?: boolean | unknown) => {
    const isSilent = silent === true;
    setCartItems([]);
    if (!isSilent) {
      showToast('Cart Cleared', 'All services removed from cart.', 'info');
    }

    const uid = resolveActiveCartUserId();
    if (uid) {
      api.clearCart(uid).catch((err) => {
        console.warn('MySQL clearCart sync error:', err);
        if (isServiceUnavailableError(err)) {
          setIsDbAvailable(false);
          setDbError('Database Connection Error / Service Unavailable');
        }
      });
    }
  }, [resolveActiveCartUserId, showToast]);

  const submitOrderFromCart = useCallback(async (paymentMethodChoice?: PaymentMethod, paymentDetails?: any, customMeta?: any): Promise<Booking | null> => {
    if (!isLoggedInRef.current || !patientUserRef.current?.id) {
      showToast('Sign In Required', 'Please sign in or create an account to confirm your visit.', 'info');
      openAuthModal('patient', 'login');
      return null;
    }
    if (hasActiveBooking && !paymentDetails?.resumeSaved) {
      showToast(
        'Ongoing Visit Active',
        'You have an active booking in progress. Please complete your current visit before creating a new booking.',
        'warning'
      );
      if (activeBooking) {
        if (activeBooking.status === 'service_started' || activeBooking.status === 'in_progress') {
          setFlowCurrentScreen(5);
        } else if (activeBooking.status === 'on_the_way' || activeBooking.status === 'assigned' || activeBooking.status === 'arriving') {
          setFlowCurrentScreen(4);
        } else {
          setFlowCurrentScreen(3);
        }
      }
      return null;
    }

    const subTotal = customMeta?.basePrice ?? customMeta?.customBasePrice ?? cartItems.reduce((acc, item) => acc + item.service.price * item.quantity, 0);
    const convenienceFee = cartItems.length > 0 ? 30 : 0;
    const totalAmount = customMeta?.totalAmount ?? customMeta?.customTotalAmount ?? (subTotal + convenienceFee);

    const resolvedMethod = (paymentMethodChoice || 'upi') as PaymentMethod;
    const requestPayload=buildBookingDraft({patientUser,selectedAddress,deliveryAddress,cartItems,
      customMeta,method:resolvedMethod,receipt:paymentDetails?.receipt||crypto.randomUUID(),orderId:paymentDetails?.orderId});
    const assignmentMode=requestPayload.assignmentMode;

    let createdBooking: Booking;
    try {
      const serverBooking = paymentDetails?.resumeSaved
        ? await api.resumeCheckout(paymentDetails.receipt)
        : await api.createBooking(requestPayload);
      setIsDbAvailable(true);
      setDbError(null);
      if (!serverBooking?.id) throw new Error('Booking confirmation missing');
      createdBooking = serverBooking;
    } catch (err: any) {
      console.warn('Booking API dispatch notice:', err);
      if (err instanceof ApiError) {
        if (isServiceUnavailableError(err)) {
          const msg = err.message || 'Database Connection Error / Service Unavailable';
          setIsDbAvailable(false);
          setDbError(msg);
          showToast('Service Unavailable', msg, 'error');
          return null;
        }
        if (err.status === 409 && err.data?.activeBookingId) {
          await refreshData();
          showToast('Ongoing Visit Active', err.message || 'Please complete or cancel your active booking first.', 'warning');
          return null;
        }
        showToast('Dispatch Notice', err.message || 'Failed to create booking.', 'error');
        return null;
      }
      showToast('Connection problem', 'Could not confirm the booking. Check your orders before retrying.', 'error');
      return null;
    }

    setBookings(prev => [createdBooking, ...prev.filter(b => b.id !== createdBooking.id)]);

    setFlowCurrentScreen(3);
    setCartItems([]);
    void fetchUserCart(patientUser.id);
    if (customMeta?.rxPrescriptionId) {
      refreshPatientMedicalRecords().catch(() => {});
    }
    if (createdBooking.status === 'no_provider_available') {
      showToast('No Providers Available', 'All nearby specialists are currently busy. You can retry dispatch or cancel.', 'warning');
    } else if (assignmentMode === 'MANUAL') {
      showToast('Request Sent to Specialist', `Visit #${createdBooking.id} dispatched exclusively to your selected specialist.`, 'info');
    } else {
      showToast('Finding Care Provider', `Visit #${createdBooking.id} submitted. Confirming a verified specialist...`, 'info');
    }
    return createdBooking;
  }, [hasActiveBooking, activeBooking, cartItems, deliveryAddress, selectedAddress, patientUser, fetchUserCart, refreshData, refreshPatientMedicalRecords, setFlowCurrentScreen, showToast]);

  const acceptActiveBooking = useCallback(async (bookingId?: string, providerId?: string) => {
    const targetId = bookingId || activeBooking?.id;
    if (!targetId) return null;

    // Strict guard: if the booking is already accepted/assigned/enroute/in_progress, do NOT re-assign
    const current = bookings.find(b => b.id === targetId) || (activeBooking?.id === targetId ? activeBooking : null);
    if (current && current.providerId && 
        current.status !== 'requested' &&
        current.status !== 'no_provider_available' &&
        current.status !== 'provider_cancelled' && 
        current.status !== 'reassigning' && 
        current.status !== 'assigning' && 
        current.status !== 'searching' &&
        current.status !== 'awaiting_provider_approval') {
      console.log('Provider already assigned and locked for visit:', targetId, current.providerId);
      return current;
    }

    const availableList = providers.filter(p => p.isAvailable !== false && p.isDispatchEligible !== false);
    const resolvedProv = (providerId ? providers.find(p => p.id === providerId) : undefined) ||
      (current?.providerId ? providers.find(p => p.id === current.providerId) : undefined) ||
      availableList[0];

    if (!resolvedProv?.id) {
      return null;
    }

    try {
      const updated = await api.acceptBooking(targetId, resolvedProv.id);
      setBookings(prev => prev.map(b => b.id === targetId ? updated : b));
      invalidateProviderVisitsCache();
      setFlowCurrentScreen(4);
      showToast('Specialist Confirmed!', `${updated.providerName || 'Care Specialist'} accepted your visit.`, 'success');
      return updated;
    } catch (e) {
      console.warn('Accept booking error:', e);
      if (isServiceUnavailableError(e)) {
        setIsDbAvailable(false);
        setDbError('Database Connection Error / Service Unavailable');
        showToast('Service Unavailable', 'Database Connection Error / Service Unavailable', 'error');
      }
    }
    return null;
  }, [activeBooking, bookings, providers, setFlowCurrentScreen, showToast, invalidateProviderVisitsCache]);

  const startActiveBookingJourney = useCallback(async (bookingId?: string, etaMinutes: number = 18) => {
    const targetId = bookingId || activeBooking?.id;
    if (!targetId) return null;
    try {
      const updated = await api.markBookingEnroute(targetId, etaMinutes);
      setBookings(prev => prev.map(b => b.id === targetId ? updated : b));
      invalidateProviderVisitsCache();
      showToast('Specialist En Route', 'Care Specialist is traveling to patient doorstep.', 'info');
      return updated;
    } catch (e) {
      console.warn('En route error:', e);
      if (isServiceUnavailableError(e)) {
        setIsDbAvailable(false);
        setDbError('Database Connection Error / Service Unavailable');
        showToast('Service Unavailable', 'Database Connection Error / Service Unavailable', 'error');
      }
    }
    return null;
  }, [activeBooking, showToast, invalidateProviderVisitsCache]);

  const markActiveBookingArrived = useCallback(async (bookingId?: string) => {
    const targetId = bookingId || activeBooking?.id;
    if (!targetId) return null;
    try {
      const updated = await api.markBookingArrived(targetId);
      setBookings(prev => prev.map(b => b.id === targetId ? updated : b));
      invalidateProviderVisitsCache();
      showToast('Specialist Arrived', 'Practitioner has arrived at doorstep. Ready for OTP.', 'info');
      return updated;
    } catch (e) {
      console.warn('Arrived error:', e);
      if (isServiceUnavailableError(e)) {
        setIsDbAvailable(false);
        setDbError('Database Connection Error / Service Unavailable');
        showToast('Service Unavailable', 'Database Connection Error / Service Unavailable', 'error');
      }
    }
    return null;
  }, [activeBooking, showToast, invalidateProviderVisitsCache]);

  const verifyOtpAndStartService = useCallback(async (otp: string, bookingId?: string) => {
    const targetId = bookingId || activeBooking?.id;
    if (!targetId) return { success: false, error: 'No active booking found' };
    try {
      const data = await api.startBookingService(targetId, otp);
      if (!data.success) {
        showToast('Invalid OTP', data.error || 'Please enter the 4-digit OTP shown on patient app.', 'error');
        return { success: false, error: data.error };
      }
      setBookings(prev => prev.map(b => b.id === targetId ? data.booking : b));
      invalidateProviderVisitsCache();
      setFlowCurrentScreen(5);
      showToast('OTP Verified ✓', 'Bedside treatment unlocked and underway.', 'success');
      return { success: true, booking: data.booking };
    } catch (err: any) {
      if (err instanceof ApiError && err.status !== 503) {
        showToast('Invalid OTP', err.message || 'Please enter the 4-digit OTP shown on patient app.', 'error');
        return { success: false, error: err.message };
      }
      const msg = err?.message || 'Database Connection Error / Service Unavailable';
      setIsDbAvailable(false);
      setDbError('Database Connection Error / Service Unavailable');
      showToast('Service Unavailable', msg, 'error');
      return { success: false, error: msg };
    }
  }, [activeBooking, setFlowCurrentScreen, showToast, invalidateProviderVisitsCache]);

  const updateBookingItemStatus = useCallback(async (itemId: string, status: 'Pending' | 'In Progress' | 'Completed', bookingId?: string) => {
    const targetId = bookingId || activeBooking?.id;
    if (!targetId) return;
    try {
      const updated = await api.updateBookingItemStatus(targetId, itemId, status);
      setBookings(prev => prev.map(b => b.id === targetId ? updated : b));
      invalidateProviderVisitsCache();
    } catch (e) {
      console.warn('Update item error:', e);
      if (isServiceUnavailableError(e)) {
        setIsDbAvailable(false);
        setDbError('Database Connection Error / Service Unavailable');
      }
    }
  }, [activeBooking, invalidateProviderVisitsCache]);

  const verifyCheckoutOtpAndComplete = useCallback(async (otp: string, bookingId?: string) => {
    const targetId = bookingId || activeBooking?.id;
    if (!targetId) return { success: false, error: 'No active booking found' };
    try {
      const res = await api.verifyCheckoutOtpAndComplete(targetId, otp);
      if (res?.success && res?.booking) {
        setBookings(prev => prev.map(b => b.id === targetId ? res.booking : b));
        invalidateProviderVisitsCache();
        showToast(res.booking.status==='completed'?'Visit Completed':'Your completion confirmed',res.booking.status==='completed'?'Both patient and provider confirmed.':'Awaiting the patient. You may continue updating vitals until they confirm.','success');
      } else {
        showToast('Invalid Check-Out OTP', res?.error || 'Could not verify Check-Out OTP.', 'error');
      }
      return res;
    } catch (e: any) {
      const msg = e?.message || 'Invalid Check-Out OTP';
      showToast('Check-Out OTP Error', msg, 'error');
      return { success: false, error: msg };
    }
  }, [activeBooking, showToast, invalidateProviderVisitsCache]);

  const completeBookingByProvider = useCallback(async (bookingId?: string) => {
    const targetId = bookingId || activeBooking?.id;
    if (!targetId) return null;
    try {
      const updated = await api.completeBookingByProvider(targetId);
      setBookings(prev => prev.map(b => b.id === targetId ? updated : b));
      invalidateProviderVisitsCache();
      if (updated.status === 'completed') {
        showToast('Visit Fully Completed! 🎉', 'Both practitioner and patient confirmed.', 'success');
      } else {
        showToast('Completed by Provider', 'Awaiting patient confirmation to finalize visit.', 'info');
      }
      return updated;
    } catch (e) {
      console.warn('Provider complete error:', e);
      if (isServiceUnavailableError(e)) {
        setIsDbAvailable(false);
        setDbError('Database Connection Error / Service Unavailable');
        showToast('Service Unavailable', 'Database Connection Error / Service Unavailable', 'error');
      }
    }
    return null;
  }, [activeBooking, showToast, invalidateProviderVisitsCache]);

  const completeBookingByPatient = useCallback(async (bookingId?: string) => {
    const targetId = bookingId || activeBooking?.id;
    if (!targetId) return null;
    try {
      const updated = await api.completeBookingByPatient(targetId);
      if(!updated?.id)throw Error('The server did not confirm patient completion');
      setBookings(prev => prev.map(b => b.id === targetId ? updated : b));
      invalidateProviderVisitsCache();
      if (updated.status === 'completed') {
        showToast('Visit Completed! 🎉', 'Both patient and care specialist have confirmed.', 'success');
        setFlowCurrentScreen(4);setActiveTab('orders');
      } else {
        showToast('Confirmed by Patient', 'Awaiting Care Specialist confirmation to finalize visit.', 'info');
      }
      return updated;
    } catch (e) {
      console.warn('Patient complete error:', e);
      if (isServiceUnavailableError(e)) {
        setIsDbAvailable(false);
        setDbError('Database Connection Error / Service Unavailable');
        showToast('Service Unavailable', 'Database Connection Error / Service Unavailable', 'error');
      }
      throw e;
    }
  }, [activeBooking, showToast, invalidateProviderVisitsCache, setActiveTab, setFlowCurrentScreen]);

  const assignSpecialistToActiveBooking = useCallback(async (forcedProviderId?: any) => {
    if (!activeBooking?.id) return;

    // Strict guard: Do NOT run provider matching/assignment if the booking already has an assigned provider
    // and is not in searching or provider_cancelled state
    const needsAssignment = 
      !activeBooking.providerId || 
      activeBooking.status === 'searching' || 
      activeBooking.status === 'assigning' || 
      activeBooking.status === 'reassigning' || 
      activeBooking.status === 'provider_cancelled';

    if (!needsAssignment && activeBooking.providerId) {
      console.log('Visit already confirmed with specialist. Re-assignment blocked:', activeBooking.id, activeBooking.providerId);
      return;
    }

    // Determine provider ID: strictly query available providers from DB
    let nextProvId = typeof forcedProviderId === 'string' ? forcedProviderId : forcedProviderId?.id;
    if (!nextProvId) {
      const availableList = providers.filter(p => p.isAvailable !== false && p.isDispatchEligible !== false);
      if (activeBooking.status === 'provider_cancelled') {
        const alt = availableList.find(p => p.id !== activeBooking.providerId) || availableList[0];
        nextProvId = alt?.id;
      } else {
        const preferred = activeBooking.providerId ? providers.find(p => p.id === activeBooking.providerId) : undefined;
        nextProvId = preferred?.id || availableList[0]?.id;
      }
    }

    if (nextProvId) {
      await acceptActiveBooking(activeBooking.id, nextProvId);
    }
  }, [acceptActiveBooking, activeBooking, providers]);

  const providerCancelActiveBooking = useCallback(async (bookingId?: string, reason?: string) => {
    const targetId = bookingId || activeBooking?.id;
    if (!targetId) return null;
    try {
      const data = await api.providerCancelBooking(targetId, reason || 'Specialist emergency / unavailable');
      setBookings(prev => prev.map(b => b.id === targetId ? data.booking : b));
      invalidateProviderVisitsCache();
      showToast('Specialist Unavailable', 'Care specialist cancelled. Re-assigning nearest practitioner...', 'warning');
      return data.booking;
    } catch (e) {
      console.warn('Provider cancel error:', e);
    }
    return null;
  }, [activeBooking, showToast, invalidateProviderVisitsCache]);

  const completeAllActiveBookingServices = useCallback(async () => {
    if (!activeBooking?.id) return;
    await completeBookingByPatient(activeBooking.id);
  }, [activeBooking, completeBookingByPatient]);

  const resetBookingFlow = useCallback(() => {
    clearCart(true);
    setFlowCurrentScreen(1);
    setActiveTabState('home');
    showToast('Flow Ready', 'Ready for new visit.', 'info');
  }, [clearCart, setFlowCurrentScreen, showToast]);

  // Dual-Mode Provider Assignment & 20-Second Request Lifecycle Functions
  const fetchEligibleProviders = useCallback(async (
    serviceIds?: string[],
    patientLat?: number,
    patientLng?: number,
    bookingId?: string,
    mode: 'choose' | 'auto' = 'choose'
  ) => {
    const sIds = serviceIds && serviceIds.length > 0
      ? serviceIds
      : cartItems.map(c => c.service.id).filter(Boolean);
    const resolvedLat = typeof patientLat === 'number'
      ? patientLat
      : (selectedAddress?.latitude ?? patientUser.latitude ?? undefined);
    const resolvedLng = typeof patientLng === 'number'
      ? patientLng
      : (selectedAddress?.longitude ?? patientUser.longitude ?? undefined);
    try {
      const data = await api.getEligibleProviders({
        serviceIds: sIds,
        patientLat: resolvedLat,
        patientLng: resolvedLng,
        bookingId,
        patientId: patientUser?.id || undefined,
        mode,
      });
      const list = Array.isArray(data)
        ? data
        : (Array.isArray((data as any)?.providers) ? (data as any).providers : []);
      if (import.meta.env.DEV) {
        console.debug('[Map2Medic] fetchEligibleProviders', {
          serviceIds: sIds,
          patientLat: resolvedLat,
          patientLng: resolvedLng,
          bookingId,
          mode,
          count: list.length,
        });
      }
      setIsDbAvailable(true);
      setDbError(null);
      return list;
    } catch (err: any) {
      const msg = err?.message || 'Database Connection Error / Service Unavailable';
      if (isServiceUnavailableError(err)) {
        setIsDbAvailable(false);
        setDbError(msg);
      }
      throw new Error(msg);
    }
  }, [cartItems, selectedAddress?.latitude, selectedAddress?.longitude, patientUser?.id, patientUser?.latitude, patientUser?.longitude]);

  const sendBookingRequestToProvider = useCallback(async (bookingId: string, providerId: string) => {
    try {
      const data = await api.requestProviderForBooking(bookingId, providerId);
      if (data?.success) {
        // Keep provider redacted on the patient's activeBooking record until acceptance!
        setBookings(prev => prev.map(b => b.id === bookingId ? { 
          ...b, 
          status: 'requested',
          providerId: null,
          providerName: null,
          maskedCallEnabled: false,
          statusMessage: data.message || 'Finding and confirming your care provider...'
        } : b));
        invalidateProviderVisitsCache();
        showToast('Request Sent (20s Timer)', 'Request dispatched to provider. Waiting for confirmation...', 'info');
        return data;
      }
      showToast('Provider Unavailable', data?.error || 'Selected provider is no longer available.', 'warning');
      return data;
    } catch (err: any) {
      console.warn('Failed to send booking request:', err);
      if (err instanceof ApiError && err.status !== 503) {
        showToast('Provider Unavailable', err.message || 'Selected provider is no longer available.', 'warning');
        return err.data || null;
      }
      const msg = err?.message || 'Database Connection Error / Service Unavailable';
      setIsDbAvailable(false);
      setDbError(msg);
      showToast('Service Unavailable', msg, 'error');
    }
    return null;
  }, [showToast, invalidateProviderVisitsCache]);

  const checkBookingRequestStatus = useCallback(async (bookingId: string) => {
    try {
      return await api.getBookingRequestStatus(bookingId);
    } catch (err) {
      console.warn('Failed to check request status:', err);
      if (isServiceUnavailableError(err)) {
        setIsDbAvailable(false);
        setDbError('Database Connection Error / Service Unavailable');
      }
    }
    return { status: 'NONE', remainingSeconds: 0 };
  }, []);

  const respondToBookingRequest = useCallback(async (requestId: string, action: 'ACCEPT' | 'DECLINE', providerId?: string) => {
    try {
      const data = await api.respondToBookingRequest(requestId, action, providerId);
      invalidateProviderVisitsCache(providerId);
      if (action === 'ACCEPT') {
        showToast('Visit Request Accepted', 'Care Specialist confirmed and ready for dispatch.', 'success');
      } else {
        showToast('Visit Request Declined', 'Request automatically rerouted to next eligible specialist.', 'info');
      }
      refreshData();
      return data;
    } catch (err: any) {
      console.warn('Failed to respond to request:', err);
      if (err instanceof ApiError && err.status !== 503) {
        showToast('Response Error', err.message || 'Failed to respond to request.', 'error');
        return err.data || { error: err.message };
      }
      const msg = err?.message || 'Database Connection Error / Service Unavailable';
      setIsDbAvailable(false);
      setDbError('Database Connection Error / Service Unavailable');
      showToast('Service Unavailable', msg, 'error');
      return { error: msg };
    }
  }, [showToast, refreshData, invalidateProviderVisitsCache]);

  const switchToAutoAssign = useCallback(async (bookingId: string) => {
    try {
      const data = await api.switchBookingToAuto(bookingId);
      setBookings(prev => prev.map(b => b.id === bookingId ? (
        data.booking ? data.booking : {
          ...b,
          assignmentMode: 'AUTO',
          status: (data.status || 'requested') as BookingStatus,
          providerId: null,
          providerName: null,
          maskedCallEnabled: false,
          statusMessage: data.message || 'Finding and confirming your care provider...'
        }
      ) : b));
      invalidateProviderVisitsCache();
      showToast('Auto-Dispatch Started', data.message || 'Finding and confirming your care provider...', 'info');
      return data;
    } catch (err) {
      console.warn('Failed to switch to auto-assign:', err);
      if (isServiceUnavailableError(err)) {
        setIsDbAvailable(false);
        setDbError('Database Connection Error / Service Unavailable');
        showToast('Service Unavailable', 'Database Connection Error / Service Unavailable', 'error');
      }
    }
    return null;
  }, [showToast, invalidateProviderVisitsCache]);

  const retryBookingDispatch = useCallback(async (bookingId: string) => {
    try {
      const data = await api.retryBookingDispatch(bookingId);
      if (data?.success) {
        if (data.booking) {
          setBookings(prev => prev.map(b => b.id === bookingId ? data.booking : b));
        }
        invalidateProviderVisitsCache();
        showToast(
          data.status === 'no_provider_available' ? 'No Providers Available' : 'Retrying Dispatch',
          data.message || 'Searching for available verified specialists...',
          data.status === 'no_provider_available' ? 'warning' : 'info'
        );
        return data;
      }
    } catch (err: any) {
      console.warn('Failed to retry dispatch:', err);
      if (isServiceUnavailableError(err)) {
        const msg = err?.message || 'Database Connection Error / Service Unavailable';
        setIsDbAvailable(false);
        setDbError(msg);
        showToast('Service Unavailable', msg, 'error');
      }
    }
    return null;
  }, [showToast, invalidateProviderVisitsCache]);

  const fetchIncomingRequestsForProvider = useCallback(async (providerId: string) => {
    try {
      return await api.getProviderIncomingRequests(providerId);
    } catch (err) {
      console.warn('Failed to fetch incoming requests:', err);
      if (isSessionAuthError(err)) {
        handleSessionExpired('provider');
        return [];
      }
      if (isServiceUnavailableError(err)) {
        setIsDbAvailable(false);
        setDbError('Database Connection Error / Service Unavailable');
      }
    }
    return [];
  }, [handleSessionExpired]);

  const refreshProviderAvailability = useCallback(
    async (providerId?: string): Promise<ProviderAvailabilitySettings | null> => {
      const pid = (providerId || activeProviderIdRef.current || '').trim();
      if (
        !pid ||
        !isLoggedInRef.current ||
        activeRoleRef.current !== 'provider' ||
        (authenticatedRoleRef.current !== 'provider' && authenticatedRoleRef.current !== 'admin')
      ) {
        return null;
      }
      try {
        const res = await api.getProviderAvailabilitySettings(pid);
        if (res?.settings) {
          setAvailabilitySettings(res.settings);
          setProviders((prev) =>
            prev.map((p) =>
              p.id === pid
                ? {
                    ...p,
                    serviceRadiusKm: res.settings.serviceRadiusKm,
                    pauseNewRequests: res.settings.pauseNewRequests,
                    acceptQueuedVisits: res.settings.acceptQueuedVisits,
                    baseLatitude: res.settings.baseLatitude,
                    baseLongitude: res.settings.baseLongitude,
                    baseLocalityLabel: res.settings.baseLocalityLabel,
                    hourlyRate: res.settings.hourlyRate,
                    activeShiftDaysCount: Array.isArray(res.settings.shifts)
                      ? res.settings.shifts.filter((s) => s.isActive).length
                      : p.activeShiftDaysCount,
                  }
                : p
            )
          );
          return res.settings;
        }
      } catch (err) {
        if (isSessionAuthError(err)) {
          handleSessionExpired('provider');
          return null;
        }
        console.warn('Failed to fetch provider availability settings:', err);
      }
      return null;
    },
    [handleSessionExpired]
  );

  const togglePauseNewRequests = useCallback(
    async (pauseNewRequests: boolean, providerId?: string) => {
      const pid = (providerId || activeProviderIdRef.current || '').trim();
      if (!pid) return;
      const prevPause = availabilitySettings?.pauseNewRequests ?? false;
      setAvailabilitySettings((prev) => (prev ? { ...prev, pauseNewRequests } : prev));
      setProviders((prev) =>
        prev.map((p) => (p.id === pid ? { ...p, pauseNewRequests } : p))
      );
      try {
        const res = await api.toggleProviderPauseRequests(pauseNewRequests, pid);
        const confirmed = typeof res?.pauseNewRequests === 'boolean' ? res.pauseNewRequests : pauseNewRequests;
        setAvailabilitySettings((prev) => (prev ? { ...prev, pauseNewRequests: confirmed } : prev));
        setProviders((prev) =>
          prev.map((p) => (p.id === pid ? { ...p, pauseNewRequests: confirmed } : p))
        );
        showToast(
          confirmed ? 'New Requests Paused' : 'Dispatch Requests Resumed',
          confirmed
            ? 'You will not receive new dispatch offers while finishing your active care.'
            : 'You are eligible for incoming and queued requests again.',
          confirmed ? 'info' : 'success'
        );
      } catch (err: any) {
        setAvailabilitySettings((prev) => (prev ? { ...prev, pauseNewRequests: prevPause } : prev));
        setProviders((prev) =>
          prev.map((p) => (p.id === pid ? { ...p, pauseNewRequests: prevPause } : p))
        );
        if (isSessionAuthError(err)) {
          handleSessionExpired('provider');
          return;
        }
        showToast('Pause Update Failed', err?.message || 'Could not update dispatch pause state.', 'error');
      }
    },
    [availabilitySettings?.pauseNewRequests, handleSessionExpired, showToast]
  );

  const refreshIncomingDispatches = useCallback(
    async (providerId?: string): Promise<RedactedDispatchOffer[]> => {
      const pid = (providerId || activeProviderIdRef.current || '').trim();
      if (
        !pid ||
        !isLoggedInRef.current ||
        activeRoleRef.current !== 'provider' ||
        (authenticatedRoleRef.current !== 'provider' && authenticatedRoleRef.current !== 'admin')
      ) {
        setIncomingDispatches([]);
        return [];
      }
      try {
        const res = await api.getRedactedIncomingDispatches(pid);
        const list = Array.isArray(res?.requests) ? res.requests : [];
        setIncomingDispatches(list);
        return list;
      } catch (err) {
        if (isSessionAuthError(err)) {
          handleSessionExpired('provider');
          return [];
        }
        if (isServiceUnavailableError(err)) {
          setIsDbAvailable(false);
          setDbError('Database Connection Error / Service Unavailable');
        }
      }
      return [];
    },
    [handleSessionExpired]
  );

  const acceptIncomingDispatch = useCallback(
    async (bookingId: string, requestId?: string | null) => {
      const pid = (activeProviderIdRef.current || '').trim() || undefined;
      try {
        const res = await api.acceptRedactedDispatch(bookingId, requestId, pid);
        setIncomingDispatches((prev) =>
          prev.filter((r) => r.bookingId !== bookingId && (!requestId || r.requestId !== requestId))
        );
        invalidateProviderVisitsCache(pid);
        await Promise.all([refreshData(), fetchNotifications(true)]);
        const isQueued = Boolean(res?.booking?.isQueuedFollowup || res?.isQueuedFollowup);
        showToast(
          isQueued ? 'Next-in-Queue Accepted' : 'Visit Accepted — Details Unlocked',
          isQueued
            ? 'Queued follow-up added. Patient details unlock and it activates automatically after your current visit.'
            : 'Patient name, phone & doorstep address are now unlocked in Visits.',
          'success'
        );
        if (!isQueued) {
          setActiveTabState('provider-visits');
          syncProviderBrowserUrl('provider-visits', null);
        }
        return res;
      } catch (err: any) {
        if (isSessionAuthError(err)) {
          handleSessionExpired('provider');
          return { error: err?.message || 'Session expired' };
        }
        const msg = err?.message || 'Unable to accept dispatch offer.';
        showToast('Accept Failed', msg, 'error');
        await refreshIncomingDispatches(pid);
        return { error: msg };
      }
    },
    [invalidateProviderVisitsCache, refreshData, fetchNotifications, showToast, handleSessionExpired, refreshIncomingDispatches]
  );

  const declineIncomingDispatch = useCallback(
    async (
      bookingId: string,
      payload: {
        requestId?: string | null;
        reasonCode?: DispatchDeclineReasonCode;
        reasonNotes?: string;
        isTimeout?: boolean;
      }
    ) => {
      const pid = (activeProviderIdRef.current || '').trim() || undefined;
      try {
        const res = await api.declineRedactedDispatch(
          bookingId,
          { ...payload, providerId: pid },
          pid
        );
        setIncomingDispatches((prev) =>
          prev.filter((r) => r.bookingId !== bookingId && (!payload.requestId || r.requestId !== payload.requestId))
        );
        invalidateProviderVisitsCache(pid);
        refreshData();
        if (!payload.isTimeout) {
          showToast('Dispatch Declined', 'Reason logged and request rerouted to the next clinician.', 'info');
        }
        return res;
      } catch (err: any) {
        setIncomingDispatches((prev) =>
          prev.filter((r) => r.bookingId !== bookingId && (!payload.requestId || r.requestId !== payload.requestId))
        );
        if (isSessionAuthError(err)) {
          handleSessionExpired('provider');
          return { error: err?.message || 'Session expired' };
        }
        if (!payload.isTimeout) {
          showToast('Decline Notice', err?.message || 'Dispatch offer closed.', 'warning');
        }
        return { error: err?.message || 'Failed to decline' };
      }
    },
    [invalidateProviderVisitsCache, refreshData, showToast, handleSessionExpired]
  );

  useEffect(() => {
    const isProviderActive =
      isAuthResolved &&
      isLoggedIn &&
      activeRole === 'provider' &&
      (authenticatedRole === 'provider' || authenticatedRole === 'admin') &&
      Boolean(activeProviderId);

    if (!isProviderActive) {
      setAvailabilitySettings(null);
      setIncomingDispatches([]);
      return;
    }

    refreshProviderAvailability(activeProviderId);
    refreshIncomingDispatches(activeProviderId);

    const pollTimer = window.setInterval(() => {
      refreshIncomingDispatches(activeProviderId);
    }, 6000);

    return () => {
      window.clearInterval(pollTimer);
    };
  }, [
    isAuthResolved,
    isLoggedIn,
    activeRole,
    authenticatedRole,
    activeProviderId,
    refreshProviderAvailability,
    refreshIncomingDispatches,
  ]);

  const contextValue: CareXContextType = {
        activeRole,
        setActiveRole,
        activeTab,
        setActiveTab,
        providerProfileSubView,
        setProviderProfileSubView,
        openProviderSubRoute,
        services,
        categories,
        careDurationPlans,
        providers,
        bookings,
        patientUser,
        selectedServiceForBooking,
        setSelectedServiceForBooking,
        selectedServicesForBooking,
        addServiceToBooking,
        removeServiceFromBooking,
        toggleServiceInBooking,
        clearBookingServices,
        isLoadingDb,
        isDbAvailable,
        dbError,
        clearDbError,
        dbStats,
        refreshData,
        refreshSingleBooking,
        fetchProviderVisits,
        getCachedProviderVisits,
        invalidateProviderVisitsCache,
        fetchVisitDetail,
        submitProviderReview,
        submitVisitReview,
        startBookingWithService,
        updateBookingStatus,
        cancelBooking,
        toggleProviderAvailability,
        verifyProviderDocument,
        updateServicePricing,
        addNewService,
        deleteService,
        patientVitals,
        familyMembers,
        isLoadingMedicalRecords,
        refreshPatientMedicalRecords,
        fetchFamilyMembers,
        addFamilyMember,
        editFamilyMember,
        removeFamilyMember,
        updatePatientProfile,
        addPatientPrescription,
        deletePatientPrescription,
        updateProviderProfile,
        requestProviderPayout,
        uploadProviderCredential,
        authCapabilities,
        loginWithOtp,
        loginWithPassword,
        requestLoginOtp,
        loginWithFirebaseIdToken,
        signupWithCredentials,
        forgotPasswordOtp,
        resetPasswordWithOtp,
        isAuthModalOpen,
        setIsAuthModalOpen,
        authModalRole,
        authModalInitialMode,
        openAuthModal,
        toasts,
        showToast,
        dismissToast,
        activeProviderId,
        setActiveProviderId,
        notifications,
        unreadNotifCount,
        fetchNotifications,
        markNotificationRead,
        markAllNotificationsRead,
        clearAllNotifications,
        isLoggedIn,
        isAuthResolved,
        authenticatedRole,
        setIsLoggedIn,
        logout,
        activeBooking,
        hasActiveBooking,
        isActiveBookingGuardModalOpen,
        setIsActiveBookingGuardModalOpen,
        openActiveBookingGuardModal,
        savedAddresses,
        selectedAddress,
        setSelectedAddress,
        addSavedAddress,
        setPrimaryAddress,
        deleteSavedAddress,
        isAddressModalOpen,
        addressModalStartInAddMode,
        openAddressModal,
        closeAddressModal,
        serviceMode,
        setServiceMode,
        patientFlowMode,
        setPatientFlowMode,
        flowCurrentScreen,
        setFlowCurrentScreen,
        cartItems,
        addToCart,
        updateCartQuantity,
        removeFromCart,
        clearCart,
        deliveryAddress,
        setDeliveryAddress,
        submitOrderFromCart,
        assignSpecialistToActiveBooking,
        completeAllActiveBookingServices,
        resetBookingFlow,
        acceptActiveBooking,
        startActiveBookingJourney,
        markActiveBookingArrived,
        verifyOtpAndStartService,
        verifyCheckoutOtpAndComplete,
        updateBookingItemStatus,
        completeBookingByProvider,
        completeBookingByPatient,
        providerCancelActiveBooking,
        fetchEligibleProviders,
        sendBookingRequestToProvider,
        checkBookingRequestStatus,
        respondToBookingRequest,
        switchToAutoAssign,
        retryBookingDispatch,
        fetchIncomingRequestsForProvider,
        availabilitySettings,
        refreshProviderAvailability,
        togglePauseNewRequests,
        incomingDispatches,
        refreshIncomingDispatches,
        acceptIncomingDispatch,
        declineIncomingDispatch,
        isRealtimeConnected,
        subscribeRealtimeEvent
  };
  return (
    <CareXContext.Provider value={contextValue}>
      <DomainProviders value={contextValue}>
      {children}
      <ActiveBookingGuardModal
        isOpen={isActiveBookingGuardModalOpen}
        onClose={() => setIsActiveBookingGuardModalOpen(false)}
        activeBooking={activeBooking}
      />
      </DomainProviders>
    </CareXContext.Provider>
  );
};

export const useCareX = (): CareXContextType => {
  const context = useContext(CareXContext);
  if (!context) {
    throw new Error('useCareX must be used within a CareXProvider');
  }
  return context;
};

// Map2Medic Aliases for consistency
export const Map2MedicProvider = CareXProvider;
export const useMap2Medic = useCareX;
export type Map2MedicContextType = CareXContextType;

