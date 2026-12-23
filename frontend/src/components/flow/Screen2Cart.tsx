import {ageFromDob, familyRelationship, relationshipGender, type FamilyRelationship, FAMILY_RELATIONSHIPS} from '../../../../shared/demographics';
import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  ChevronLeft,
  Trash2,
  Plus,
  Minus,
  Info,
  Users,
  Sparkles,
  ArrowRight,
  MapPin,
  FileCheck,
  Upload,
  Camera,
  Check,
  AlertCircle,
  Tag,
  User,
  Star,
  Stethoscope,
  Zap,
  Loader2,
  CreditCard,
  Smartphone,
  Banknote,
  Wallet
} from 'lucide-react';
import { HeaderBar } from './HeaderBar';
import { useCareX } from '../../context/CareXContext';
import { CartItem } from '../../types/flowTypes';
import { HealthcareProvider, PaymentMethod, FamilyMemberProfile, PatientPrescriptionRecord } from '../../types/carex';
import { api } from '../../api/client';
import { getDisplayAge } from '../../lib/dateUtils';
import {
  MediaThumb,
  CARE_IMAGE_ASSETS,
  InjectionProcedureIllustration,
  IVDripProcedureIllustration,
  VaccineProcedureIllustration,
  IMIProcedureIllustration,
  BloodSampleIllustration,
  PhysioIllustration,
  WoundCareProcedureIllustration,
  ElderCareProcedureIllustration
} from './MedicalIllustrations';

export interface CartBookingMeta {
  patientName: string;
  patientAge: number;
  patientGender?: string;
  isForFamily: boolean;
  familyMemberId?: string;
  familyRelation?: string;
  rxUploaded: boolean;
  rxFileName?: string;
  rxFileUrl?: string;
  rxPrescriptionId?: string;
  prescriptionIds?: string[];
  rxConfirmed: boolean;
  customBasePrice: number;
  customTotalAmount: number;
  customBookingItems: any[];
  itemPackages: Record<string, 'single' | 'pack3'>;
  careAssignmentMode?: 'auto' | 'manual';
  selectedNurseId?: string;
  selectedProvider?: HealthcareProvider;
  preferredPaymentMethod?: PaymentMethod;
  preferredGateway?: 'razorpay' | null;
}

interface Screen2CartProps {
  cartItems: CartItem[];
  onUpdateQuantity: (id: string, delta: number) => void;
  onRemoveItem: (id: string) => void;
  onClearCart: () => void;
  onAddMore: () => void;
  onProceedToBooking: (meta?: CartBookingMeta) => void;
  onBackToHome: () => void;
  onAddressClick?: () => void;
  onCallSupportClick?: () => void;
  onTabChange?: (tab: 'home' | 'book' | 'orders' | 'profile') => void;
  deliveryAddress?: string;
}

export const Screen2Cart: React.FC<Screen2CartProps> = ({
  cartItems,
  onUpdateQuantity,
  onRemoveItem,
  onClearCart,
  onAddMore,
  onProceedToBooking,
  onBackToHome,
  onAddressClick,
  onCallSupportClick,
  onTabChange,
  deliveryAddress
}) => {
  const {
    selectedAddress,
    patientUser,
    familyMembers,
    refreshPatientMedicalRecords,
    fetchEligibleProviders,
    showToast,
    activeBooking,
    hasActiveBooking,
  } = useCareX();

  const isVisitActive = Boolean(
    hasActiveBooking &&
    activeBooking &&
    !['completed', 'cancelled'].includes((activeBooking.status || '').toLowerCase())
  );

  const [isClearConfirmOpen, setIsClearConfirmOpen] = useState(false);

  // 1. Multi-Visit Course Package State per service item
  const [itemPackages, setItemPackages] = useState<Record<string, 'single' | 'pack3'>>({});

  // 2. Beneficiary / "Who is this visit for?" State
  const [beneficiary, setBeneficiary] = useState<'myself' | 'family'>('myself');
  const [selectedFamilyMemberId, setSelectedFamilyMemberId] = useState<string | null>(null);
  const [familyRelation, setFamilyRelation] = useState<FamilyRelationship>('Mother');
  const [familyPatientName, setFamilyPatientName] = useState('');
  const [familyPatientAge, setFamilyPatientAge] = useState('');
  const [familyPatientGender, setFamilyPatientGender] = useState<string>('Female');
  const [familyDob, setFamilyDob] = useState('');

  const applyFamilyMemberProfile = useCallback((member: FamilyMemberProfile) => {
    setSelectedFamilyMemberId(member.id);
    setFamilyRelation(familyRelationship(member.relationship));
    setFamilyDob(member.dateOfBirth || '');
    setFamilyPatientName(member.name || '');
    const computedAge = getDisplayAge(member.dateOfBirth, member.age, 0);
    setFamilyPatientAge(member.dateOfBirth || member.age != null ? String(computedAge) : '');
    const genNorm = (member.gender || '').trim().toLowerCase();
    setFamilyPatientGender(
      relationshipGender(member.relationship) || (genNorm === 'male' ? 'Male' : genNorm === 'female' ? 'Female' : genNorm === 'other' ? 'Other' : '')
    );
  }, []);

  const handleSelectFamilyRelation = (rel: FamilyRelationship) => {
    setFamilyRelation(rel);
    const matchingMember = familyMembers.find(
      (m) => familyRelationship(m.relationship) === rel
    );
    if (matchingMember) {
      applyFamilyMemberProfile(matchingMember);
    } else {
      setSelectedFamilyMemberId(null);setFamilyDob('');setFamilyPatientName('');setFamilyPatientAge('');setFamilyPatientGender(relationshipGender(rel) || '');
    }
  };

  // 3. Care Specialist Assignment (Auto-assign vs Manual Nurse Selection)
  const [careAssignmentMode, setCareAssignmentMode] = useState<'auto' | 'manual'>('auto');
  const [eligibleManualProviders, setEligibleManualProviders] = useState<any[]>([]);
  const [isLoadingManualProviders, setIsLoadingManualProviders] = useState(false);
  const [manualProvidersError, setManualProvidersError] = useState<string | null>(null);
  const [selectedNurseId, setSelectedNurseId] = useState<string>('');
  const [preferredPaymentOption, setPreferredPaymentOption] = useState<'razorpay' | 'upi' | 'card' | 'cash'>('razorpay');

  const loadEligibleManualProviders = useCallback(async () => {
    const sIds = cartItems.map(c => c.service.id).filter(Boolean);
    if (sIds.length === 0) {
      setEligibleManualProviders([]);
      setSelectedNurseId('');
      return;
    }
    setIsLoadingManualProviders(true);
    setManualProvidersError(null);
    try {
      const rawLat = selectedAddress?.latitude ?? patientUser?.latitude;
      const rawLng = selectedAddress?.longitude ?? patientUser?.longitude;
      const lat = typeof rawLat === 'number' ? rawLat : undefined;
      const lng = typeof rawLng === 'number' ? rawLng : undefined;
      const list = await fetchEligibleProviders(sIds, lat, lng, undefined, 'choose');
      const safeList = Array.isArray(list) ? list : [];
      setEligibleManualProviders(safeList);
      setSelectedNurseId(prev => (prev && safeList.some(p => p.id === prev) ? prev : (safeList[0]?.id || '')));
    } catch (err: any) {
      setEligibleManualProviders([]);
      setManualProvidersError(err?.message || 'Database Connection Error / Service Unavailable');
    } finally {
      setIsLoadingManualProviders(false);
    }
  }, [cartItems, fetchEligibleProviders, selectedAddress?.latitude, selectedAddress?.longitude, patientUser?.latitude, patientUser?.longitude]);

  useEffect(() => {
    if (careAssignmentMode !== 'manual') return;
    loadEligibleManualProviders();
  }, [careAssignmentMode, loadEligibleManualProviders]);

  // 4. Clinical Compliance & Rx Readiness State
  const [isRxConfirmed, setIsRxConfirmed] = useState(true);
  const [selectedRxIds, setSelectedRxIds] = useState<string[]>([]);
  const [currentUploads,setCurrentUploads] = useState<PatientPrescriptionRecord[]>([]);
  const uploadScope=useRef('');uploadScope.current=beneficiary+':'+(selectedFamilyMemberId||'');
  const [isUploadingRx, setIsUploadingRx] = useState(false);
  const [uploadRxError, setUploadRxError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (patientUser?.id) {
      refreshPatientMedicalRecords().catch(() => {});
    }
  }, [patientUser?.id, refreshPatientMedicalRecords]);

  useEffect(() => {
    setSelectedRxIds([]);setCurrentUploads([]);setUploadRxError(null);
  }, [beneficiary, selectedFamilyMemberId]);

  const savedPrescriptionsForBeneficiary = currentUploads;

  const toggleSavedRx = (rxId: string) => {
    setSelectedRxIds((prev) =>
      prev.includes(rxId) ? prev.filter((id) => id !== rxId) : [...prev, rxId]
    );
  };

  const isEligibleForMultiVisit = (item: CartItem) => {
    const cat = (item.service.category || '').toLowerCase();
    const id = (item.service.id || '').toLowerCase();
    const title = (item.service.title || '').toLowerCase();
    return cat.includes('injection') || cat.includes('wound') ||
           id.includes('inj') || id.includes('wound') || id.includes('im') ||
           title.includes('injection') || title.includes('wound') || title.includes('dressing');
  };

  const getItemPrice = (item: CartItem) => {
    const isPack = itemPackages[item.service.id] === 'pack3';
    if (isPack) {
      return Math.round(item.service.price * 3 * 0.85);
    }
    return item.service.price * item.quantity;
  };

  const getPackSavings = (item: CartItem) => {
    const normal3Price = item.service.price * 3;
    const discounted3Price = Math.round(item.service.price * 3 * 0.85);
    return normal3Price - discounted3Price;
  };

  const subTotal = cartItems.reduce((acc, item) => acc + getItemPrice(item), 0);
  const convenienceFee = cartItems.length > 0 ? 30 : 0;
  const totalAmount = subTotal + convenienceFee;

  const totalPackSavings = cartItems.reduce((acc, item) => {
    if (itemPackages[item.service.id] === 'pack3') {
      return acc + getPackSavings(item);
    }
    return acc;
  }, 0);

  const activeAddressText = selectedAddress?.address || deliveryAddress || patientUser.address || 'Select delivery address';
  const activeAddressLabel = selectedAddress?.label || 'HOME';

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;
    const scope=uploadScope.current;

    if (files.some(file=>file.size > 10 * 1024 * 1024)) {
      setUploadRxError('File size exceeds 10 MB limit.');
      showToast('File Too Large', 'Prescription file must be under 10 MB.', 'error');
      return;
    }

    setIsUploadingRx(true);
    setUploadRxError(null);
    try {
      for(const file of files){
      const formData = new FormData();
      formData.append('file', file);
      if (patientUser?.id) {
        formData.append('patientId', patientUser.id);
      }
      if (beneficiary === 'family' && selectedFamilyMemberId) {
        formData.append('familyMemberId', selectedFamilyMemberId);
      }
      formData.append('medicationName', cartItems[0]?.service.title || 'Verified Prescription');

      const res = await api.uploadPrescriptionFile(formData);
      if (res && res.success && res.prescription?.id) {
        if(scope!==uploadScope.current)throw Error('Recipient changed. Reopen the upload area for the selected patient.');
        setCurrentUploads(prev=>[...prev,res.prescription]);
        const newRxId = res.prescription?.id || null;
        if (newRxId) {
          setSelectedRxIds((prev) => (prev.includes(newRxId) ? prev : [newRxId, ...prev]));
        }
        setIsRxConfirmed(true);
        await refreshPatientMedicalRecords().catch(() => {});
        showToast('Prescription Attached', `${file.name} uploaded and saved to medical record.`, 'success');
      } else {
        throw new Error('The server did not confirm the prescription upload. Please retry.');
      }
      }
    } catch (err: any) {
      console.error('Prescription upload error:', err);
      const msg = err?.message || 'Failed to upload prescription. Please try again.';
      setUploadRxError(msg);
      showToast('Upload Failed', msg, 'error');
    } finally {
      setIsUploadingRx(false);
      if (e.target) e.target.value = '';
    }
  };

  const handleProceed = () => {
    if (isUploadingRx) {
      showToast('Upload in Progress', 'Wait for your prescriptions to finish uploading.', 'info');
      return;
    }
    if (beneficiary === 'family' && !familyPatientName.trim()) {
      showToast('Family Patient Name Required', 'Please enter or select a family member profile for this visit.', 'warning');
      return;
    }

    if (careAssignmentMode === 'manual') {
      if (isLoadingManualProviders) {
        showToast('Checking Availability', 'Please wait while we verify eligible specialists.', 'info');
        return;
      }
      if (manualProvidersError) {
        showToast('Database Connection Error', 'Unable to verify specialist availability. Retry or switch to Auto-Assign.', 'error');
        return;
      }
      if (!selectedNurseId || eligibleManualProviders.length === 0) {
        showToast('Select a Specialist', 'Please select an eligible specialist or switch to Auto-Assign.', 'warning');
        return;
      }
    }

    const finalPatientName = beneficiary === 'family'
      ? familyPatientName.trim()
      : (patientUser.name || 'Patient');

    const selfAge = getDisplayAge(patientUser.dateOfBirth, patientUser.age, 0);
    const finalPatientAge = beneficiary === 'family'
      ? (parseInt(familyPatientAge, 10) || 0)
      : selfAge;

    const finalPatientGender = beneficiary === 'family' ? relationshipGender(familyRelation) || familyPatientGender : (patientUser.gender || '');

    const customBookingItems = cartItems.map((c, idx) => {
      const isPack = itemPackages[c.service.id] === 'pack3';
      const itemPrice = isPack ? Math.round(c.service.price * 3 * 0.85) : c.service.price * c.quantity;
      return {
        id: `item-${idx + 1}`,
        serviceId: c.service.id,
        title: isPack ? `${c.service.title} (3-Visit Course Pack)` : c.service.title,
        subtitle: isPack ? '3-Visit Care Course (15% Saved)' : c.service.subtitle,
        pack: isPack ? 'pack3' : 'single',
        price: itemPrice,
        unit: isPack ? '3 visits' : c.service.unit,
        category: c.service.category,
        quantity: isPack ? 3 : c.quantity,
        status: 'pending' as const,
      };
    });

    const selectedNurse = careAssignmentMode === 'manual' && selectedNurseId
      ? eligibleManualProviders.find(p => p.id === selectedNurseId)
      : undefined;

    const resolvedPaymentMethod: PaymentMethod =
      preferredPaymentOption === 'razorpay' ? 'upi' : preferredPaymentOption;

    const mergedRxIds = Array.from(new Set(selectedRxIds));

    const primarySelectedRx = mergedRxIds.length > 0
      ? currentUploads.find((rx) => rx.id === mergedRxIds[0])
      : undefined;

    const meta: CartBookingMeta = {
      patientName: finalPatientName,
      patientAge: finalPatientAge,
      patientGender: finalPatientGender,
      isForFamily: beneficiary === 'family',
      familyMemberId: beneficiary === 'family' ? (selectedFamilyMemberId || undefined) : undefined,
      familyRelation: beneficiary === 'family' ? familyRelation : undefined,
      rxUploaded: mergedRxIds.length > 0,
      rxFileName: primarySelectedRx?.fileName || undefined,
      rxFileUrl: primarySelectedRx?.fileUrl || undefined,
      rxPrescriptionId: mergedRxIds[0],
      prescriptionIds: mergedRxIds.length > 0 ? mergedRxIds : undefined,
      rxConfirmed: isRxConfirmed,
      customBasePrice: subTotal,
      customTotalAmount: totalAmount,
      customBookingItems,
      itemPackages,
      careAssignmentMode,
      selectedNurseId: careAssignmentMode === 'manual' ? selectedNurseId : undefined,
      selectedProvider: selectedNurse,
      preferredPaymentMethod: resolvedPaymentMethod,
      preferredGateway: preferredPaymentOption === 'razorpay' ? 'razorpay' : null,
    };

    onProceedToBooking(meta);
  };

  const renderCartThumbnail = (serv: any) => {
    const cat = (serv.category || '').toLowerCase();
    const id = (serv.id || '').toLowerCase();
    const title = (serv.title || '').toLowerCase();

    if (cat === 'wound' || title.includes('wound') || title.includes('dressing') || title.includes('stitches') || title.includes('suture') || title.includes('bedsore')) {
      return <WoundCareProcedureIllustration fullBleed />;
    }
    if (cat === 'recovery_physio' || cat === 'physio' || title.includes('physio') || title.includes('rehab') || title.includes('after-surgery') || title.includes('pain relief')) {
      return <PhysioIllustration fullBleed />;
    }
    if (cat === 'diagnostics_pharmacy' || cat === 'lab' || title.includes('lab') || title.includes('blood') || title.includes('medicine') || title.includes('hospital') || title.includes('scan')) {
      return <BloodSampleIllustration fullBleed />;
    }
    if (cat === 'daily_attendant' || cat === 'elder' || title.includes('elder') || title.includes('senior') || title.includes('attendant') || title.includes('hygiene') || title.includes('feeding') || title.includes('mobility') || title.includes('bedside') || title.includes('newborn')) {
      return <ElderCareProcedureIllustration fullBleed />;
    }
    if (id.includes('iv') || title.includes('iv') || title.includes('drip')) {
      return <IVDripProcedureIllustration fullBleed />;
    }
    if (title.includes('vaccin')) {
      return <VaccineProcedureIllustration fullBleed />;
    }
    if (id.includes('im') || title.includes('im ')) {
      return <IMIProcedureIllustration fullBleed />;
    }
    return <InjectionProcedureIllustration fullBleed />;
  };

  return (
    <div className="flex-1 flex flex-col bg-[#f6f8f7] text-slate-900 text-left relative min-h-screen">
      <HeaderBar
        currentAddress={deliveryAddress}
        onAddressClick={onAddressClick}
        onCallSupportClick={onCallSupportClick}
      />

      {/* Cart Title Bar */}
      <div className="px-3 sm:px-5 py-2.5 bg-white border-b border-slate-200/80 flex items-center justify-between">
        <button
          type="button"
          onClick={onBackToHome}
          className="flex items-center gap-1.5 text-slate-900 font-bold text-xs min-h-[40px] hover:text-teal-800 transition-colors cursor-pointer"
        >
          <ChevronLeft className="w-4 h-4 stroke-[2.5]" />
          <span>My Cart ({cartItems.length})</span>
        </button>

        {cartItems.length > 0 && (
          <button
            type="button"
            onClick={() => setIsClearConfirmOpen(true)}
            className="text-xs font-semibold text-slate-500 hover:text-rose-600 min-h-[36px] px-2 transition-colors cursor-pointer"
          >
            Clear All
          </button>
        )}
      </div>

      {/* Scrollable Content */}
      <div className="flex-1 overflow-y-auto px-3 sm:px-5 py-4 space-y-4 pb-56 max-w-4xl mx-auto w-full">
        {cartItems.length === 0 ? (
          <div className="bg-white rounded-3xl p-8 text-center border border-slate-200/80 shadow-2xs my-6 flex flex-col items-center">
            <div className="w-16 h-16 rounded-2xl bg-teal-50 text-teal-700 flex items-center justify-center mb-3">
              <Sparkles className="w-7 h-7" />
            </div>
            <h3 className="text-base font-bold text-slate-900 mb-1">Your Cart is Empty</h3>
            <p className="text-xs text-slate-500 max-w-xs mb-5">
              Select verified clinical services for certified doorstep care.
            </p>
            <button
              type="button"
              onClick={onAddMore}
              className="bg-teal-800 hover:bg-teal-900 text-white text-xs font-bold px-5 min-h-[44px] rounded-xl shadow-sm transition-all duration-200 ease-out active:scale-[0.97] cursor-pointer flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4 stroke-[2.5]" />
              <span>Browse Services</span>
            </button>
          </div>
        ) : (
          <>
            {/* Cart Items */}
            <div className="space-y-3">
              {cartItems.map((item) => {
                const isPack = itemPackages[item.service.id] === 'pack3';
                const eligibleMulti = false; // No package sales before per-visit redemption is supported.

                return (
                  <div
                    key={item.service.id}
                    className="bg-white rounded-2xl p-3 border border-slate-200/80 shadow-2xs space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="w-20 aspect-[4/3] rounded-xl overflow-hidden bg-slate-100 shrink-0">
                        {renderCartThumbnail(item.service)}
                      </div>

                      <div className="flex-1 min-w-0">
                        <h4 className="text-xs sm:text-sm font-bold text-slate-900 leading-tight line-clamp-1">
                          {item.service.title}
                        </h4>
                        <p className="text-[11px] text-slate-500 mt-0.5 truncate">
                          {isPack ? '3-Visit Pack' : (item.service.subtitle || 'Home Visit Care')}
                        </p>
                        <div className="mt-1.5">
                          <span className="font-mono-num text-sm font-bold text-slate-900">
                            ₹{getItemPrice(item)}
                          </span>
                        </div>
                      </div>

                      <div className="flex flex-col items-end justify-between gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => onRemoveItem(item.service.id)}
                          className="text-slate-400 hover:text-rose-600 transition-colors p-1.5 cursor-pointer"
                          title="Remove item"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>

                        {!isPack ? (
                          <div className="flex items-center border border-slate-200 rounded-xl overflow-hidden bg-slate-50">
                            <button
                              type="button"
                              onClick={() => onUpdateQuantity(item.service.id, -1)}
                              className="w-8 h-8 flex items-center justify-center text-slate-600 hover:bg-slate-200 hover:text-slate-900 transition-colors cursor-pointer"
                            >
                              <Minus className="w-3 h-3" />
                            </button>
                            <span className="font-mono-num px-2 text-xs font-bold text-slate-900">
                              {item.quantity}
                            </span>
                            <button
                              type="button"
                              onClick={() => onUpdateQuantity(item.service.id, 1)}
                              className="w-8 h-8 flex items-center justify-center text-slate-600 hover:bg-slate-200 hover:text-slate-900 transition-colors cursor-pointer"
                            >
                              <Plus className="w-3 h-3" />
                            </button>
                          </div>
                        ) : (
                          <span className="text-[11px] font-bold text-teal-800 bg-teal-50 px-2.5 py-1 rounded-lg">
                            3 Visits
                          </span>
                        )}
                      </div>
                    </div>

                    {eligibleMulti && (
                      <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2 flex-wrap">
                        <span className="text-[11px] font-semibold text-slate-500 flex items-center gap-1">
                          <Tag className="w-3 h-3 text-teal-700" />
                          <span>Course:</span>
                        </span>

                        <div className="inline-flex rounded-xl p-0.5 bg-slate-100 border border-slate-200 text-[11px]">
                          <button
                            type="button"
                            onClick={() => setItemPackages(prev => ({ ...prev, [item.service.id]: 'single' }))}
                            className={`px-2.5 py-1 rounded-lg font-bold transition-all cursor-pointer ${
                              !isPack
                                ? 'bg-white text-slate-900 shadow-2xs'
                                : 'text-slate-500 hover:text-slate-800'
                            }`}
                          >
                            Single Visit
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setItemPackages(prev => ({ ...prev, [item.service.id]: 'pack3' }));
                              showToast('3-Visit Pack Applied', '15% package savings applied to your course.', 'success');
                            }}
                            className={`px-2.5 py-1 rounded-lg font-bold transition-all cursor-pointer ${
                              isPack
                                ? 'bg-teal-700 text-white shadow-2xs'
                                : 'text-teal-800 hover:text-teal-950'
                            }`}
                          >
                            3-Visit (Save 15%)
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <button
              type="button"
              onClick={onAddMore}
              className="w-full min-h-[44px] bg-white hover:bg-teal-50/40 border border-dashed border-teal-600/40 text-teal-800 text-xs font-bold rounded-2xl flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4 stroke-[2.5]" />
              <span>Add More Services</span>
            </button>

            {/* Beneficiary: Strict 2-Column Mobile Grid */}
            <div className="bg-white rounded-2xl p-3.5 border border-slate-200/80 shadow-2xs space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                  <User className="w-4 h-4 text-teal-700" />
                  <span>Patient Details</span>
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setBeneficiary('myself');
                    setSelectedFamilyMemberId(null);
                  }}
                  className={`p-3 rounded-xl border text-left min-h-[56px] transition-all duration-200 ease-out active:scale-[0.98] cursor-pointer ${
                    beneficiary === 'myself'
                      ? 'border-teal-600 bg-teal-50/70 ring-1 ring-teal-600/40'
                      : 'border-slate-200 bg-slate-50/60 hover:bg-slate-100 text-slate-600'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-900">Myself</span>
                    {beneficiary === 'myself' && <Check className="w-3.5 h-3.5 text-teal-700 stroke-[2.5]" />}
                  </div>
                  <p className="text-[11px] text-slate-500 mt-0.5 truncate">
                    {patientUser.name || 'Account Holder'}
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setBeneficiary('family');
                    if (familyMembers.length > 0 && !selectedFamilyMemberId) {
                      applyFamilyMemberProfile(familyMembers[0]);
                    }
                  }}
                  className={`p-3 rounded-xl border text-left min-h-[56px] transition-all duration-200 ease-out active:scale-[0.98] cursor-pointer ${
                    beneficiary === 'family'
                      ? 'border-teal-600 bg-teal-50/70 ring-1 ring-teal-600/40'
                      : 'border-slate-200 bg-slate-50/60 hover:bg-slate-100 text-slate-600'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-900">Family Member</span>
                    {beneficiary === 'family' && <Check className="w-3.5 h-3.5 text-teal-700 stroke-[2.5]" />}
                  </div>
                  <p className="text-[11px] text-slate-500 mt-0.5 truncate">
                    {familyMembers.length > 0 ? `${familyMembers.length} Saved Profiles` : 'Parent, Spouse, Child'}
                  </p>
                </button>
              </div>

              {beneficiary === 'family' && (
                <div className="pt-2.5 border-t border-slate-100 space-y-2.5">
                  {familyMembers.length > 0 && (
                    <div className="space-y-1.5">
                      <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">
                        Saved Family Profiles (Tap to Auto-Fill)
                      </span>
                      <div className="flex flex-wrap gap-2">
                        {familyMembers.map((member) => {
                          const isChosen = selectedFamilyMemberId === member.id;
                          const mAge = getDisplayAge(member.dateOfBirth, member.age, 0);
                          return (
                            <button
                              key={member.id}
                              type="button"
                              onClick={() => applyFamilyMemberProfile(member)}
                              className={`px-3 py-1.5 rounded-xl border text-left transition-all cursor-pointer ${
                                isChosen
                                  ? 'bg-[#084d3e] text-white border-[#084d3e] shadow-2xs'
                                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                              }`}
                            >
                              <div className="text-[11px] font-bold flex items-center gap-1.5">
                                <span>{member.name}</span>
                                <span className={`text-[9.5px] px-1.5 py-0.2 rounded ${isChosen ? 'bg-white/20 text-white' : 'bg-teal-100 text-teal-800'}`}>
                                  {member.relationship}
                                </span>
                              </div>
                              {(mAge > 0 || member.gender) && (
                                <p className={`text-[10px] ${isChosen ? 'text-emerald-100' : 'text-slate-500'}`}>
                                  {[mAge > 0 ? `${mAge} Yrs` : '', member.gender].filter(Boolean).join(' • ')}
                                </p>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <div className="flex items-center gap-1.5 flex-wrap">
                    {FAMILY_RELATIONSHIPS.map((rel) => (
                      <button
                        key={rel}
                        type="button"
                        onClick={() => handleSelectFamilyRelation(rel)}
                        className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                          familyRelation === rel
                            ? 'bg-teal-700 text-white'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                      >
                        {rel}
                      </button>
                    ))}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                        Patient Full Name *
                      </label>
                      <input
                        type="text"
                        value={familyPatientName}
                        onChange={(e) => setFamilyPatientName(e.target.value)}
                        placeholder="Enter patient full name"
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 min-h-[42px] text-xs text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-hidden focus:ring-1 focus:ring-teal-600"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700 mb-1">Age</label>
                        <input
                          type="number"
                          min={0}
                          max={120}
                          readOnly={Boolean(familyDob)}
                          value={familyDob ? ageFromDob(familyDob) ?? '' : familyPatientAge}
                          onChange={(e) => setFamilyPatientAge(e.target.value)}
                          placeholder="Age"
                          className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 min-h-[42px] text-xs text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-hidden focus:ring-1 focus:ring-teal-600"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700 mb-1">Gender</label>
                        <select
                          aria-label="Booking family member gender"
                          disabled={Boolean(relationshipGender(familyRelation))}
                          value={relationshipGender(familyRelation) || familyPatientGender}
                          onChange={(e) => setFamilyPatientGender(e.target.value as any)}
                          className="w-full bg-slate-50 border border-slate-200 rounded-xl px-2.5 min-h-[42px] text-xs text-slate-900 focus:bg-white focus:outline-hidden focus:ring-1 focus:ring-teal-600 cursor-pointer"
                        >
                          <option value="">Select gender</option>
                          <option value="Female">Female</option>
                          <option value="Male">Male</option>
                          <option value="Other">Other</option>
                        </select>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Prescription (Rx) Readiness */}
            {(
              <div className="bg-white rounded-2xl p-3.5 border border-slate-200/80 shadow-2xs space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <FileCheck className="w-4 h-4 text-teal-700 shrink-0" />
                    <h4 className="text-xs font-bold text-slate-900">Prescription (Rx) Check</h4>
                  </div>
                  <span className="text-[10px] font-bold text-teal-800 bg-teal-50 px-2 py-0.5 rounded-md">
                    {selectedRxIds.length > 0 ? `${selectedRxIds.length} Attached` : 'Optional Upload'}
                  </span>
                </div>

                {savedPrescriptionsForBeneficiary.length > 0 && (
                  <div className="space-y-1.5">
                    <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">
                      Uploaded for this booking ·{' '}
                      {beneficiary === 'myself'
                        ? (patientUser.name || 'Myself')
                        : (familyPatientName.trim() || familyRelation)}
                    </span>
                    <div className="space-y-1.5 max-h-36 overflow-y-auto pr-0.5">
                      {savedPrescriptionsForBeneficiary.map((rx) => {
                        const isChecked = selectedRxIds.includes(rx.id);
                        const rxTitle = rx.fileName || rx.name || rx.medicationName || 'Prescription';
                        return (
                          <button
                            key={rx.id}
                            type="button"
                            aria-pressed={isChecked}
                            onClick={() => toggleSavedRx(rx.id)}
                            className={`w-full p-2.5 rounded-xl border text-left flex items-center justify-between gap-2 transition-all cursor-pointer ${
                              isChecked
                                ? 'border-teal-600 bg-teal-50/70'
                                : 'border-slate-200 bg-slate-50/70 hover:bg-slate-100'
                            }`}
                          >
                            <div className="min-w-0 flex-1">
                              <p className="text-xs font-bold text-slate-900 truncate">{rxTitle}</p>
                              <p className="text-[10px] text-slate-500 truncate">
                                {[rx.doctor, rx.date].filter(Boolean).join(' • ') || 'Uploaded for this booking'}
                              </p>
                            </div>
                            <div
                              className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 ${
                                isChecked
                                  ? 'bg-teal-700 border-teal-700 text-white'
                                  : 'bg-white border-slate-300'
                              }`}
                            >
                              {isChecked && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                <input
                  type="file"
                  multiple
                  ref={fileInputRef}
                  className="hidden"
                  accept="image/jpeg,image/png,image/webp,application/pdf"
                  onChange={handleFileUpload}
                  disabled={isUploadingRx}
                />

                {uploadRxError && (
                  <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
                    <span className="flex-1">{uploadRxError}</span>
                  </div>
                )}

                  <div>
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={isUploadingRx}
                      className="w-full min-h-[44px] px-3 rounded-xl border border-teal-300 bg-teal-50/70 hover:bg-teal-100 text-teal-900 text-xs font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50"
                    >
                      {isUploadingRx ? (
                        <>
                          <Loader2 className="w-4 h-4 text-teal-700 animate-spin" />
                          <span>Uploading &amp; Verifying Prescription...</span>
                        </>
                      ) : (
                        <>
                          <Upload className="w-4 h-4 text-teal-700" />
                          <span>Upload Prescriptions (JPG, PNG, WebP, PDF)</span>
                        </>
                      )}
                    </button>
                    <p className="text-[10px] text-slate-500 mt-1.5 text-center">
                      Select one or more files. Max 10 MB per file.
                    </p>
                  </div>

                <label className="flex items-center gap-2.5 pt-1 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isRxConfirmed}
                    onChange={(e) => setIsRxConfirmed(e.target.checked)}
                    className="w-4 h-4 rounded accent-teal-700 cursor-pointer shrink-0"
                  />
                  <span className="font-medium text-slate-800">
                    I have a valid prescription &amp; medicine ready at home.
                  </span>
                </label>
              </div>
            )}

            {/* Care Specialist Selection: Strict 2-Column Mobile Grid */}
            <div className="bg-white rounded-2xl p-3.5 border border-slate-200/80 shadow-2xs space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                  <Stethoscope className="w-4 h-4 text-teal-700" />
                  <span>Specialist Assignment</span>
                </h4>
              </div>

              {/* Strict 2-column mode selector */}
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setCareAssignmentMode('auto')}
                  className={`p-3 rounded-xl border text-left transition-all duration-200 ease-out active:scale-[0.98] cursor-pointer ${
                    careAssignmentMode === 'auto'
                      ? 'border-teal-600 bg-teal-50/80 ring-1 ring-teal-600/40'
                      : 'border-slate-200 bg-slate-50/60 hover:bg-slate-100 text-slate-600'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-xs font-bold text-slate-900 flex items-center gap-1 truncate">
                      <Zap className="w-3.5 h-3.5 text-amber-500 fill-amber-500 shrink-0" />
                      <span className="truncate">Auto-Assign</span>
                    </span>
                    {careAssignmentMode === 'auto' && <Check className="w-3.5 h-3.5 text-teal-700 stroke-[2.5] shrink-0" />}
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1 line-clamp-1">
                    Fastest nearest match
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setCareAssignmentMode('manual')}
                  className={`p-3 rounded-xl border text-left transition-all duration-200 ease-out active:scale-[0.98] cursor-pointer ${
                    careAssignmentMode === 'manual'
                      ? 'border-teal-600 bg-teal-50/80 ring-1 ring-teal-600/40'
                      : 'border-slate-200 bg-slate-50/60 hover:bg-slate-100 text-slate-600'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-xs font-bold text-slate-900 flex items-center gap-1 truncate">
                      <Users className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                      <span className="truncate">Choose My Own</span>
                    </span>
                    {careAssignmentMode === 'manual' && <Check className="w-3.5 h-3.5 text-teal-700 stroke-[2.5] shrink-0" />}
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1 line-clamp-1">
                    Pick your specialist
                  </p>
                </button>
              </div>

              {/* Eligible Specialists 2-Column Image Grid */}
              {careAssignmentMode === 'manual' && (
                <div className="space-y-2.5 pt-2 border-t border-slate-100">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                      Available Specialists ({eligibleManualProviders.length})
                    </span>
                  </div>

                  {isLoadingManualProviders ? (
                    <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 flex items-center justify-center gap-2 text-xs font-semibold text-slate-600">
                      <Loader2 className="w-4 h-4 animate-spin text-teal-700" />
                      <span>Checking live availability...</span>
                    </div>
                  ) : manualProvidersError ? (
                    <div className="p-4 rounded-xl border border-rose-200 bg-rose-50 text-center space-y-2">
                      <div className="flex items-center justify-center gap-1.5 text-rose-800">
                        <AlertCircle className="w-4 h-4 shrink-0" />
                        <p className="text-xs font-bold">Database Connection Error / Service Unavailable</p>
                      </div>
                      <button
                        type="button"
                        onClick={loadEligibleManualProviders}
                        className="px-4 min-h-[38px] bg-rose-700 hover:bg-rose-800 text-white rounded-xl text-xs font-bold cursor-pointer"
                      >
                        Retry Lookup
                      </button>
                    </div>
                  ) : eligibleManualProviders.length === 0 ? (
                    <div className="p-4 rounded-xl border border-amber-200 bg-amber-50/80 text-center space-y-2">
                      <p className="text-xs font-bold text-amber-950">
                        {cartItems.length > 0
                          ? `No providers currently online for ${cartItems.map(c => c.service.title).filter(Boolean).join(', ')} in your area`
                          : 'No specialists currently available nearby'}
                      </p>
                      <button
                        type="button"
                        onClick={() => setCareAssignmentMode('auto')}
                        className="px-4 min-h-[40px] bg-teal-800 hover:bg-teal-900 text-white rounded-xl text-xs font-bold cursor-pointer inline-flex items-center gap-1.5"
                      >
                        <Zap className="w-3.5 h-3.5 text-amber-300 fill-amber-300" />
                        <span>Switch to Auto-Assign</span>
                      </button>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                      {eligibleManualProviders.map((nurse) => {
                        const isSelected = selectedNurseId === nurse.id;
                        const hasRating = typeof nurse.rating === 'number' && nurse.rating > 0 && (nurse.reviewCount || 0) > 0;
                        return (
                          <div
                            key={nurse.id}
                            onClick={() => setSelectedNurseId(nurse.id)}
                            className={`rounded-2xl border overflow-hidden text-left transition-all duration-200 ease-out active:scale-[0.98] cursor-pointer flex flex-col ${
                              isSelected
                                ? 'border-teal-600 bg-teal-50/60 ring-2 ring-teal-600/40 shadow-xs'
                                : 'border-slate-200 bg-white hover:border-slate-300'
                            }`}
                          >
                            <div className="relative aspect-[4/3] w-full overflow-hidden bg-slate-100">
                              <MediaThumb
                                src={nurse.avatar || CARE_IMAGE_ASSETS.vitalsCheckup}
                                alt={nurse.name}
                                aspectClass="aspect-[4/3]"
                                imgClassName="object-top"
                                className="w-full h-full"
                              />
                              <div className={`absolute top-2 right-2 w-6 h-6 rounded-full flex items-center justify-center border shadow-xs ${
                                isSelected ? 'bg-teal-700 border-teal-700 text-white' : 'bg-white/90 border-slate-300'
                              }`}>
                                {isSelected && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                              </div>
                            </div>

                            <div className="p-2.5 space-y-1 flex-1 flex flex-col justify-between">
                              <div>
                                <h5 className="text-xs font-bold text-slate-900 truncate">{nurse.name}</h5>
                                <p className="text-[10px] text-slate-500 truncate">{nurse.title || 'Care Specialist'}</p>
                              </div>

                              <div className="flex items-center justify-between gap-1 text-[10px] pt-1 border-t border-slate-100">
                                {hasRating ? (
                                  <span className="font-mono-num flex items-center gap-0.5 font-bold text-amber-600">
                                    <Star className="w-2.5 h-2.5 fill-amber-400 text-amber-400" />
                                    <span>{nurse.rating}</span>
                                  </span>
                                ) : (
                                  <span className="text-slate-500 font-semibold">Verified</span>
                                )}
                                <span className="font-mono-num text-teal-800 font-bold truncate">
                                  {nurse.distanceKm != null && nurse.etaMinutes != null
                                    ? `${nurse.distanceKm} km · ${nurse.etaMinutes}m`
                                    : nurse.distanceKm != null
                                    ? `${nurse.distanceKm} km`
                                    : nurse.etaMinutes != null
                                    ? `${nurse.etaMinutes}m`
                                    : ''}
                                </span>
                              </div>
                              {typeof nurse.hourlyRate === 'number' && nurse.hourlyRate > 0 && (
                                <div className="text-[10px] font-mono-num font-bold text-slate-700">
                                  ₹{nurse.hourlyRate}/hr
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Bill Summary */}
            <div className="bg-white rounded-2xl p-3.5 border border-slate-200/80 shadow-2xs space-y-2 text-xs">
              <div className="flex items-center justify-between text-slate-600">
                <span>Sub Total</span>
                <span className="font-mono-num font-bold text-slate-900">₹{subTotal}</span>
              </div>

              {totalPackSavings > 0 && (
                <div className="flex items-center justify-between text-emerald-700 font-bold">
                  <span>Course Savings</span>
                  <span className="font-mono-num">-₹{totalPackSavings}</span>
                </div>
              )}

              <div className="flex items-center justify-between text-slate-600">
                <span className="flex items-center gap-1">
                  <span>Convenience Fee</span>
                  <Info className="w-3 h-3 text-slate-400" />
                </span>
                <span className="font-mono-num font-bold text-slate-900">₹{convenienceFee}</span>
              </div>

              <div className="pt-2.5 border-t border-slate-100 flex items-center justify-between font-bold text-slate-900">
                <span>Total Amount</span>
                <span className="font-mono-num text-base font-bold text-teal-900">₹{totalAmount}</span>
              </div>
            </div>

            {/* Payment Option Selection & Inline Checkout CTA */}
            <div className="bg-white rounded-2xl p-3.5 border border-slate-200/80 shadow-2xs space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                  <Wallet className="w-4 h-4 text-teal-700" />
                  <span>Payment Option</span>
                </h4>
                <span className="text-[10px] font-bold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200">
                  Online test &amp; UPI Ready
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setPreferredPaymentOption('razorpay')}
                  className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                    preferredPaymentOption === 'razorpay'
                      ? 'border-teal-600 bg-teal-50/80 ring-1 ring-teal-600/40'
                      : 'border-slate-200 bg-slate-50/60 hover:bg-slate-100'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                      <Wallet className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                      <span>Online test Checkout</span>
                    </span>
                    {preferredPaymentOption === 'razorpay' && <Check className="w-3.5 h-3.5 text-teal-700 stroke-[2.5]" />}
                  </div>
                  <p className="text-[10px] text-slate-500 mt-0.5 truncate">UPI, Cards, Wallets</p>
                </button>

                <button
                  type="button"
                  onClick={() => setPreferredPaymentOption('upi')}
                  className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                    preferredPaymentOption === 'upi'
                      ? 'border-teal-600 bg-teal-50/80 ring-1 ring-teal-600/40'
                      : 'border-slate-200 bg-slate-50/60 hover:bg-slate-100'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                      <Smartphone className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                      <span>UPI Instant</span>
                    </span>
                    {preferredPaymentOption === 'upi' && <Check className="w-3.5 h-3.5 text-teal-700 stroke-[2.5]" />}
                  </div>
                  <p className="text-[10px] text-slate-500 mt-0.5 truncate">GPay, PhonePe, Paytm</p>
                </button>

                <button
                  type="button"
                  onClick={() => setPreferredPaymentOption('card')}
                  className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                    preferredPaymentOption === 'card'
                      ? 'border-teal-600 bg-teal-50/80 ring-1 ring-teal-600/40'
                      : 'border-slate-200 bg-slate-50/60 hover:bg-slate-100'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                      <CreditCard className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                      <span>Card</span>
                    </span>
                    {preferredPaymentOption === 'card' && <Check className="w-3.5 h-3.5 text-teal-700 stroke-[2.5]" />}
                  </div>
                  <p className="text-[10px] text-slate-500 mt-0.5 truncate">Visa, Mastercard, RuPay</p>
                </button>

                <button
                  type="button"
                  onClick={() => setPreferredPaymentOption('cash')}
                  className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                    preferredPaymentOption === 'cash'
                      ? 'border-teal-600 bg-teal-50/80 ring-1 ring-teal-600/40'
                      : 'border-slate-200 bg-slate-50/60 hover:bg-slate-100'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                      <Banknote className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                      <span>Pay on Visit</span>
                    </span>
                    {preferredPaymentOption === 'cash' && <Check className="w-3.5 h-3.5 text-teal-700 stroke-[2.5]" />}
                  </div>
                  <p className="text-[10px] text-slate-500 mt-0.5 truncate">Cash or UPI at doorstep</p>
                </button>
              </div>
            </div>
          </>
        )}
      </div>

      {/* Sticky Bottom Bar Positioned Cleanly Above BottomNavBar */}
      {cartItems.length > 0 && (
        <div className="fixed bottom-[62px] inset-x-0 max-w-5xl mx-auto w-full bg-white/95 backdrop-blur-md border-t border-slate-200/80 z-40 px-3 sm:px-5 py-2.5 shadow-xl">
          <div className="max-w-4xl mx-auto space-y-2">
            <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-slate-100">
              <div className="flex items-center gap-2 min-w-0">
                <MapPin className="w-4 h-4 text-teal-700 shrink-0" />
                <p className="text-[11px] text-slate-600 whitespace-normal break-words leading-snug">
                  <strong className="text-slate-900 uppercase">{activeAddressLabel}:</strong> {activeAddressText}
                </p>
              </div>
              <button
                type="button"
                onClick={onAddressClick}
                className="text-xs font-bold text-teal-800 hover:underline shrink-0 cursor-pointer"
              >
                Change
              </button>
            </div>

            {isVisitActive ? (
              <button
                type="button"
                onClick={() => {
                  showToast('Active Visit In Progress', 'You cannot book a new visit until your current visit is completed or cancelled.', 'warning');
                  onTabChange?.('orders');
                }}
                className="w-full bg-amber-800 hover:bg-amber-900 active:scale-[0.98] text-white font-bold min-h-[46px] px-4 rounded-xl shadow-sm flex items-center justify-between transition-all cursor-pointer"
              >
                <div className="flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-amber-200 shrink-0" />
                  <span className="text-xs font-bold">Active Visit In Progress</span>
                </div>
                <ArrowRight className="w-4 h-4 text-amber-200 stroke-[2.5] shrink-0" />
              </button>
            ) : (
              <button
                type="button"
                onClick={handleProceed}
                className="w-full bg-teal-800 hover:bg-teal-900 active:scale-[0.98] text-white font-bold min-h-[46px] px-4 rounded-xl shadow-sm flex items-center justify-between transition-all duration-200 ease-out cursor-pointer"
              >
                <div className="flex items-center gap-2">
                  <span className="text-xs uppercase tracking-wider font-bold">Book Visit &amp; Pay</span>
                  <span className="text-teal-300/60">|</span>
                  <span className="font-mono-num text-sm font-bold text-white">₹{totalAmount.toLocaleString('en-IN')}</span>
                </div>
                <ArrowRight className="w-4 h-4 stroke-[2.5]" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* CLEAR ALL CART SAFEGUARD DIALOG */}
      {isClearConfirmOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="clear-cart-confirm-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setIsClearConfirmOpen(false);
          }}
          className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-150"
        >
          <div className="bg-white rounded-3xl shadow-2xl max-w-sm w-full border border-slate-200 p-6 text-center space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-rose-100 text-rose-600 flex items-center justify-center mx-auto">
              <Trash2 className="w-6 h-6 text-rose-600" />
            </div>

            <div>
              <h3 id="clear-cart-confirm-title" className="text-base font-extrabold text-slate-900">
                Clear all items from your cart?
              </h3>
              <p className="text-xs text-slate-500 mt-1.5">
                This will remove all {cartItems.length} selected {cartItems.length === 1 ? 'service' : 'services'} from your cart.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setIsClearConfirmOpen(false)}
                className="min-h-[44px] py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsClearConfirmOpen(false);
                  onClearCart();
                }}
                className="min-h-[44px] py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold shadow-md cursor-pointer"
              >
                Clear All
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
