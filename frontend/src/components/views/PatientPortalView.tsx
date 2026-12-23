import {DobAgeFields} from '../DobAgeFields';
import {ageFromDob, FAMILY_RELATIONSHIPS, familyRelationship, relationshipGender} from '../../../../shared/demographics';
import {SupportCasesPanel} from '../SupportCasesPanel';
import React, { useState, useEffect, useRef } from 'react';
import { useCareX } from '../../context/CareXContext';
import { api } from '../../api/client';
import { getDisplayAge } from '../../lib/dateUtils';
import { FamilyMemberProfile } from '../../types/carex';
import { HeaderBar } from '../flow/HeaderBar';
import { MediaThumb } from '../flow/MedicalIllustrations';
import {
  HeartPulse,
  MapPin,
  User,
  Users,
  FileText,
  ChevronDown,
  ChevronUp,
  ShieldCheck,
  Download,
  Eye,
  Plus,
  Edit3,
  X,
  AlertTriangle,
  FileCheck,
  LogOut,
  Camera,
  Check,
  Trash2,
  Loader2,
  Activity,
  RefreshCw,
  MessageSquarePlus,
  ChevronRight,
  ChevronLeft,
  Lock,
  Upload,
  Stethoscope,
} from 'lucide-react';
import { AppFeedbackModal } from '../modals/AppFeedbackModal';
import { PatientProfileFullscreenView, ActiveProfileSection } from './PatientProfileFullscreenView';


export const PatientPortalView: React.FC = () => {
  const {
    patientUser,
    patientVitals,
    familyMembers,
    isLoadingMedicalRecords,
    refreshPatientMedicalRecords,
    updatePatientProfile,
    addPatientPrescription,
    deletePatientPrescription,
    addFamilyMember,
    editFamilyMember,
    removeFamilyMember,
    showToast,
    logout,
    savedAddresses,
    selectedAddress,
    setSelectedAddress,
    setPrimaryAddress,
    deleteSavedAddress,
    openAddressModal,
  } = useCareX();

  // Dedicated Full-Screen Section State (replaces collapsible accordion)
  const [activeFullscreenSection, setActiveFullscreenSection] = useState<ActiveProfileSection | null>(null);

  // Modals state
  const [isLogoutConfirmOpen, setIsLogoutConfirmOpen] = useState(false);
  const [isAppFeedbackOpen, setIsAppFeedbackOpen] = useState(false);
  const [isEditProfileOpen, setIsEditProfileOpen] = useState(false);
  const [isSupportOpen, setIsSupportOpen] = useState(false);

  // Edit Profile Form State (zero hardcoded defaults)
  const [editName, setEditName] = useState(patientUser.name || '');
  const [editEmail, setEditEmail] = useState(patientUser.email || '');
  const [editPhone, setEditPhone] = useState(patientUser.phone || '');
  const [editAddress, setEditAddress] = useState(patientUser.address || '');
  const [editAvatar, setEditAvatar] = useState(patientUser.avatar || '');
  const [editGender, setEditGender] = useState<string>(patientUser.gender || '');
  const [editDob, setEditDob] = useState(patientUser.dateOfBirth || '');
  const [editAge, setEditAge] = useState((patientUser.age ?? 0) > 0 ? String(patientUser.age) : '');
  const [editBloodGroup, setEditBloodGroup] = useState(patientUser.bloodGroup || '');
  const [editAllergies, setEditAllergies] = useState(patientUser.allergies || '');
  const [editMedicalHistory, setEditMedicalHistory] = useState(patientUser.medicalHistory || '');
  const [editEmergencyName, setEditEmergencyName] = useState(patientUser.emergencyContact?.name || '');
  const [editEmergencyRel, setEditEmergencyRel] = useState(patientUser.emergencyContact?.relationship || '');
  const [editEmergencyPhone, setEditEmergencyPhone] = useState(patientUser.emergencyContact?.phone || '');
  const [editInsuranceProvider, setEditInsuranceProvider] = useState(patientUser.insuranceProvider || '');
  const [editInsurancePolicy, setEditInsurancePolicy] = useState(patientUser.insurancePolicyNumber || '');
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [profileError, setProfileError] = useState('');

  // Inline Allergies Editor State
  const [isEditingAllergies, setIsEditingAllergies] = useState(false);
  const [inlineAllergies, setInlineAllergies] = useState(patientUser.allergies || '');
  const [isSavingAllergies, setIsSavingAllergies] = useState(false);

  // Family Member Form Modal State
  const [isFamilyModalOpen, setIsFamilyModalOpen] = useState(false);
  const [editingMember, setEditingMember] = useState<FamilyMemberProfile | null>(null);
  const [famName, setFamName] = useState('');
  const [famRelation, setFamRelation] = useState<string>('Mother');
  const [famDob, setFamDob] = useState('');
  const [famAge, setFamAge] = useState('');
  const [famGender, setFamGender] = useState('');
  const [famBloodGroup, setFamBloodGroup] = useState('');
  const [famAllergies, setFamAllergies] = useState('');
  const [famMedicalHistory, setFamMedicalHistory] = useState('');
  const [isSavingFamilyMember, setIsSavingFamilyMember] = useState(false);
  const [deletingMemberId, setDeletingMemberId] = useState<string | null>(null);

  useEffect(() => {
    if (!isSupportOpen) return;
    const previous = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;document.body.style.overflow = 'hidden';
    const close = (event: KeyboardEvent) => {if (event.key === 'Escape') setIsSupportOpen(false);};
    window.addEventListener('keydown', close);
    return () => {document.body.style.overflow = overflow;window.removeEventListener('keydown', close);previous?.focus();};
  }, [isSupportOpen]);

  // Prescription Upload Modal State
  const [isUploadDocOpen, setIsUploadDocOpen] = useState(false);
  const [uploadTargetMemberId, setUploadTargetMemberId] = useState<string>('');
  const [selectedRxFile, setSelectedRxFile] = useState<File | null>(null);
  const rxFileInputRef = useRef<HTMLInputElement>(null);
  const [newDocName, setNewDocName] = useState('');
  const [newDocDoctor, setNewDocDoctor] = useState('');
  const [newDocDosage, setNewDocDosage] = useState('');
  const [newDocFrequency, setNewDocFrequency] = useState('');
  const [newDocNotes, setNewDocNotes] = useState('');
  const [isUploadingDoc, setIsUploadingDoc] = useState(false);
  const [deletingRxId, setDeletingRxId] = useState<string | null>(null);

  // Address actions loading state
  const [updatingPrimaryAddrId, setUpdatingPrimaryAddrId] = useState<string | null>(null);
  const [deletingAddrId, setDeletingAddrId] = useState<string | null>(null);

  const syncEditFieldsFromUser = () => {
    setEditName(patientUser.name || '');
    setEditEmail(patientUser.email || '');
    setEditPhone(patientUser.phone || '');
    setEditAddress(patientUser.address || '');
    setEditAvatar(patientUser.avatar || '');
    setEditDob(patientUser.dateOfBirth || '');
    setEditAge((patientUser.age ?? 0) > 0 ? String(patientUser.age) : '');
    setEditGender(patientUser.gender || '');
    setEditBloodGroup(patientUser.bloodGroup || '');
    setEditAllergies(patientUser.allergies || '');
    setEditMedicalHistory(patientUser.medicalHistory || '');
    setEditEmergencyName(patientUser.emergencyContact?.name || '');
    setEditEmergencyRel(patientUser.emergencyContact?.relationship || '');
    setEditEmergencyPhone(patientUser.emergencyContact?.phone || '');
    setEditInsuranceProvider(patientUser.insuranceProvider || '');
    setEditInsurancePolicy(patientUser.insurancePolicyNumber || '');
  };

  useEffect(() => {
    if (!isEditProfileOpen) {
      syncEditFieldsFromUser();
    }
    if (!isEditingAllergies) {
      setInlineAllergies(patientUser.allergies || '');
    }
  }, [patientUser, isEditProfileOpen, isEditingAllergies]);

  useEffect(() => {
    if (patientUser.id) {
      refreshPatientMedicalRecords();
    }
  }, [
    patientUser.id,
    activeFullscreenSection,
    refreshPatientMedicalRecords,
  ]);

  const openEditProfileModal = () => {
    syncEditFieldsFromUser();
    setIsEditProfileOpen(true);
  };

  const handlePatientAvatarChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      showToast('File Too Large', 'Please select an image smaller than 10MB.', 'warning');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') return;
      const rawDataUrl = reader.result;
      const img = new Image();
      img.onload = () => {
        try {
          const maxDim = 360;
          const scale = Math.min(1, maxDim / Math.max(img.width || maxDim, img.height || maxDim));
          const w = Math.max(1, Math.round((img.width || maxDim) * scale));
          const h = Math.max(1, Math.round((img.height || maxDim) * scale));
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.drawImage(img, 0, 0, w, h);
            setEditAvatar(canvas.toDataURL('image/jpeg', 0.82));
          } else {
            setEditAvatar(rawDataUrl);
          }
        } catch {
          setEditAvatar(rawDataUrl);
        }
        showToast('Photo Ready', 'Click Save to update your profile photo.', 'info');
      };
      img.onerror = () => {
        setEditAvatar(rawDataUrl);
        showToast('Photo Ready', 'Click Save to update your profile photo.', 'info');
      };
      img.src = rawDataUrl;
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSavingProfile) return;
    setIsSavingProfile(true);setProfileError('');
    try {
      const calculatedAge = editDob ? ageFromDob(editDob) : editAge === '' ? undefined : Number(editAge);
      if (editDob && calculatedAge === null) throw Error('Choose a valid date of birth that is not in the future.');
      await updatePatientProfile({
        name: editName.trim(),
        email: editEmail.trim(),
        phone: editPhone.trim(),
        address: editAddress.trim(),
        avatar: editAvatar,
        age: calculatedAge ?? undefined,
        gender: editGender,
        dateOfBirth: editDob,
        bloodGroup: editBloodGroup,
        allergies: editAllergies.trim(),
        medicalHistory: editMedicalHistory.trim(),
        emergencyContact: {
          name: editEmergencyName.trim(),
          relationship: editEmergencyRel.trim(),
          phone: editEmergencyPhone.trim(),
        },
        insuranceProvider: editInsuranceProvider.trim(),
        insurancePolicyNumber: editInsurancePolicy.trim(),
      });
      setIsEditProfileOpen(false);
      showToast('Profile Updated', 'Your profile details have been saved.', 'success');
    } catch (error) {
      setProfileError(error instanceof Error ? error.message : 'Unable to save your profile. Please retry.');
    } finally {
      setIsSavingProfile(false);
    }
  };

  const handleSaveInlineAllergies = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSavingAllergies) return;
    setIsSavingAllergies(true);
    try {
      await updatePatientProfile({ allergies: inlineAllergies.trim() });
      setIsEditingAllergies(false);
      showToast('Allergies Updated', 'Drug allergies saved to your medical chart.', 'success');
    } finally {
      setIsSavingAllergies(false);
    }
  };

  const openFamilyMemberModal = (member?: FamilyMemberProfile) => {
    if (member) {
      setEditingMember(member);
      setFamName(member.name || '');
      setFamRelation(familyRelationship(member.relationship));
      setFamDob(member.dateOfBirth || '');
      setFamAge(member.age == null ? '' : String(member.age));
      setFamGender(relationshipGender(member.relationship) || member.gender || '');
      setFamBloodGroup(member.bloodGroup || '');
      setFamAllergies(member.allergies || '');
      setFamMedicalHistory(member.medicalHistory || '');
    } else {
      setEditingMember(null);
      setFamName('');
      const relationship = FAMILY_RELATIONSHIPS.find(rel => !['Father', 'Mother'].includes(rel) || !familyMembers.some(member => familyRelationship(member.relationship) === rel)) || 'Other';
      setFamRelation(relationship);
      setFamDob('');
      setFamAge('');
      setFamGender(relationshipGender(relationship) || '');
      setFamBloodGroup('');
      setFamAllergies('');
      setFamMedicalHistory('');
    }
    setIsFamilyModalOpen(true);
  };

  const handleSaveFamilyMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!famName.trim() || isSavingFamilyMember) return;
    setIsSavingFamilyMember(true);
    try {
      const parsedAge = famDob ? ageFromDob(famDob) : famAge === '' ? undefined : Number(famAge);
      if (famDob && parsedAge === null) throw Error('Choose a valid date of birth that is not in the future.');
      if (['Father', 'Mother'].includes(famRelation) && familyMembers.some(member => member.id !== editingMember?.id && familyRelationship(member.relationship) === famRelation)) throw Error(`A ${famRelation} profile already exists. Edit it instead.`);
      const payload = {
        name: famName.trim(),
        relationship: famRelation,
        dateOfBirth: famDob,
        age: parsedAge ?? undefined,
        gender: relationshipGender(famRelation) || famGender || undefined,
        bloodGroup: famBloodGroup || undefined,
        allergies: famAllergies.trim() || undefined,
        medicalHistory: famMedicalHistory.trim() || undefined,
      };
      if (editingMember) {
        await editFamilyMember(editingMember.id, payload);
        showToast('Family Member Updated', `${famName.trim()} (${famRelation}) saved.`, 'success');
      } else {
        await addFamilyMember(payload);
        showToast('Family Member Added', `${famName.trim()} (${famRelation}) added to your profile.`, 'success');
      }
      setIsFamilyModalOpen(false);
    } catch (err: any) {
      showToast('Save Failed', err?.message || 'Unable to save family member profile.', 'error');
    } finally {
      setIsSavingFamilyMember(false);
    }
  };

  const handleDeleteFamilyMember = async (member: FamilyMemberProfile) => {
    if (deletingMemberId) return;
    setDeletingMemberId(member.id);
    try {
      await removeFamilyMember(member.id);
      showToast('Member Removed', `${member.name} has been removed from your family profiles.`, 'info');
    } catch (err: any) {
      showToast('Delete Failed', err?.message || 'Unable to remove family member profile.', 'error');
    } finally {
      setDeletingMemberId(null);
    }
  };

  const resetUploadModal = () => {
    setUploadTargetMemberId('');
    setSelectedRxFile(null);
    setNewDocName('');
    setNewDocDoctor('');
    setNewDocDosage('');
    setNewDocFrequency('');
    setNewDocNotes('');
  };

  const handleUploadDocumentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const resolvedTitle =
      newDocName.trim() ||
      (selectedRxFile ? selectedRxFile.name.replace(/\.[^/.]+$/, '') : '');
    if (!resolvedTitle || isUploadingDoc) {
      showToast('Document Required', 'Please select a prescription file or enter a document title.', 'warning');
      return;
    }

    setIsUploadingDoc(true);
    try {
      if (selectedRxFile) {
        if (selectedRxFile.size > 10 * 1024 * 1024) {
          showToast('File Too Large', 'Prescription file must be under 10 MB.', 'warning');
          setIsUploadingDoc(false);
          return;
        }
        const formData = new FormData();
        formData.append('file', selectedRxFile);
        if (patientUser.id) formData.append('patientId', patientUser.id);
        if (uploadTargetMemberId) formData.append('familyMemberId', uploadTargetMemberId);
        formData.append('medicationName', resolvedTitle);
        if (newDocDoctor.trim()) formData.append('doctor', newDocDoctor.trim());
        if (newDocDosage.trim()) formData.append('dosage', newDocDosage.trim());
        if (newDocFrequency.trim()) formData.append('frequency', newDocFrequency.trim());
        if (newDocNotes.trim()) formData.append('instructions', newDocNotes.trim());

        await api.uploadPrescriptionFile(formData);
        await refreshPatientMedicalRecords();
      } else {
        await addPatientPrescription(
          resolvedTitle,
          newDocDoctor.trim() || 'Attending Physician',
          {
            dosage: newDocDosage.trim() || undefined,
            frequency: newDocFrequency.trim() || undefined,
            instructions: newDocNotes.trim() || undefined,
            familyMemberId: uploadTargetMemberId || undefined,
          }
        );
      }

      setIsUploadDocOpen(false);
      resetUploadModal();
      showToast('Prescription Saved', 'Prescription record saved to your MySQL chart.', 'success');
    } catch (err: any) {
      showToast('Upload Failed', err?.message || 'Could not upload prescription.', 'error');
    } finally {
      setIsUploadingDoc(false);
    }
  };

  const handleDeletePrescription = async (rxId: string) => {
    if (deletingRxId) return;
    setDeletingRxId(rxId);
    try {
      await deletePatientPrescription(rxId);
      showToast('Prescription Deleted', 'Prescription removed from your records.', 'info');
    } catch (err: any) {
      showToast('Delete Failed', err?.message || 'Unable to delete prescription.', 'error');
    } finally {
      setDeletingRxId(null);
    }
  };

  const handleMakePrimaryAddress = async (e: React.MouseEvent, addressId: string) => {
    e.stopPropagation();
    if (updatingPrimaryAddrId) return;
    setUpdatingPrimaryAddrId(addressId);
    try {
      await setPrimaryAddress(addressId);
    } catch {
      // toast already handled in context
    } finally {
      setUpdatingPrimaryAddrId(null);
    }
  };

  const handleDeleteAddress = async (e: React.MouseEvent, addressId: string) => {
    e.stopPropagation();
    if (deletingAddrId) return;
    setDeletingAddrId(addressId);
    try {
      await deleteSavedAddress(addressId);
    } catch {
      // toast already handled in context
    } finally {
      setDeletingAddrId(null);
    }
  };

  const addressList =
    savedAddresses && savedAddresses.length > 0
      ? savedAddresses
      : patientUser.address
      ? [
          {
            id: 'addr-profile',
            label: 'HOME',
            address: patientUser.address,
            landmark: patientUser.landmark,
            latitude: patientUser.latitude,
            longitude: patientUser.longitude,
            isDefault: true,
            isPrimary: true,
          },
        ]
      : [];

  const computedDisplayAge = getDisplayAge(patientUser.dateOfBirth, patientUser.age, 0);
  const emergencyName = (patientUser.emergencyContact?.name || '').trim();
  const emergencyRel = (patientUser.emergencyContact?.relationship || '').trim();
  const emergencyPhone = (patientUser.emergencyContact?.phone || '').trim();
  const hasEmergencyInfo = Boolean(emergencyName || emergencyPhone || emergencyRel);
  const prescriptions = patientUser.prescriptions || [];

  return (
    <div className="flex-1 flex flex-col bg-[#f6f8f7] text-slate-800 text-left min-h-screen pb-32">
      {/* Top Header — unified address modal entry point */}
      <HeaderBar
        currentAddress={patientUser.address}
        onAddressClick={() => openAddressModal(false)}
        onCallSupportClick={() => {
          showToast('24/7 Helpline', 'Connecting you to 1-800-MAP2MEDIC support triage...', 'info');
        }}
      />

      <div className="flex-1 px-3.5 sm:px-6 py-5 space-y-3.5 max-w-5xl mx-auto w-full">
        {/* TOP PATIENT PROFILE HEADER CARD (SINGLE EDIT ACTION) */}
        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-2xs space-y-4">
          <div className="flex items-start gap-3.5 min-w-0">
            <div className="relative shrink-0">
              {patientUser.avatar ? (
                <MediaThumb
                  src={patientUser.avatar}
                  alt={patientUser.name || 'Patient'}
                  className="w-16 h-16 sm:w-18 sm:h-18 rounded-2xl border-2 border-emerald-600 shadow-xs"
                />
              ) : (
                <div className="w-16 h-16 sm:w-18 sm:h-18 rounded-2xl bg-gradient-to-br from-[#084d3e] to-[#047857] text-white font-extrabold text-xl flex items-center justify-center border-2 border-emerald-500 shadow-xs">
                  {patientUser.name ? (
                    patientUser.name
                      .split(' ')
                      .map((n) => n[0])
                      .join('')
                      .substring(0, 2)
                      .toUpperCase()
                  ) : (
                    <User className="w-7 h-7" />
                  )}
                </div>
              )}
              <span
                className="absolute -bottom-0.5 -right-0.5 w-4 h-4 bg-emerald-500 border-2 border-white rounded-full"
                title="Active Patient"
              />
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-base sm:text-lg font-extrabold text-slate-900 font-heading truncate">
                  {patientUser.name || 'My Profile'}
                </h1>
                <span className="px-2 py-0.5 rounded-lg text-[10px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200 whitespace-nowrap shrink-0">
                  Verified Patient
                </span>
              </div>

              <p className="text-xs text-slate-500 mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 min-w-0">
                <span className="font-mono-num shrink-0">{patientUser.phone || 'Phone not set'}</span>
                {patientUser.email && (
                  <>
                    <span aria-hidden="true">•</span>
                    <span className="whitespace-normal [overflow-wrap:anywhere] max-w-full">{patientUser.email}</span>
                  </>
                )}
              </p>

              <p className="text-xs text-slate-600 mt-1 flex items-start gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-emerald-700 shrink-0 mt-0.5" />
                <span className="whitespace-normal break-words leading-snug">{patientUser.address || 'Address not set'}</span>
              </p>
            </div>
          </div>
        </div>

        {/* TWO-TILE GRID ACROSS ALL 6 SECTIONS (2 EQUAL-WIDTH TILES PER ROW) */}
        <div className="grid grid-cols-2 gap-3 sm:gap-4 pt-1">
          {/* TILE 1: PERSONAL INFORMATION */}
          <div
            role="button"
            tabIndex={0}
            onClick={() => setActiveFullscreenSection('personal')}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                setActiveFullscreenSection('personal');
              }
            }}
            className="group bg-white rounded-2xl border border-slate-200/90 hover:border-emerald-500/70 p-3.5 sm:p-4.5 flex flex-col justify-between text-left transition-all duration-200 shadow-2xs hover:shadow-md cursor-pointer active:scale-[0.98] min-h-[125px] focus:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-600"
          >
            <div className="flex items-center justify-between gap-1.5 w-full">
              <div className="w-10 h-10 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center shrink-0">
                <User className="w-5 h-5" />
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    openEditProfileModal();
                  }}
                  className="min-h-[30px] px-2.5 py-1 rounded-lg border border-emerald-200 bg-emerald-50/80 hover:bg-emerald-100 text-emerald-800 text-[11px] font-bold inline-flex items-center gap-1 transition-colors cursor-pointer active:scale-[0.97]"
                  title="Edit Personal Information"
                  aria-label="Edit Personal Information"
                >
                  <Edit3 className="w-3 h-3 text-emerald-700" />
                  <span>Edit</span>
                </button>
                <div className="w-7 h-7 rounded-lg bg-slate-50 group-hover:bg-emerald-50 text-slate-400 group-hover:text-emerald-700 flex items-center justify-center transition-colors">
                  <ChevronRight className="w-4 h-4" />
                </div>
              </div>
            </div>
            <div className="mt-2.5">
              <h3 className="text-xs sm:text-sm font-extrabold text-slate-900 group-hover:text-emerald-900 transition-colors leading-tight">
                Personal Information
              </h3>
              <p className="text-[11px] text-slate-500 font-medium leading-tight mt-1 line-clamp-2">
                Identity, age &amp; emergency reach
              </p>
            </div>
          </div>

          {/* TILE 2: ADDRESSES */}
          <button
            type="button"
            onClick={() => setActiveFullscreenSection('addresses')}
            className="group bg-white rounded-2xl border border-slate-200/90 hover:border-teal-500/70 p-3.5 sm:p-4.5 flex flex-col justify-between text-left transition-all duration-200 shadow-2xs hover:shadow-md cursor-pointer active:scale-[0.98] min-h-[125px]"
          >
            <div className="flex items-center justify-between w-full">
              <div className="w-10 h-10 rounded-xl bg-teal-50 border border-teal-200 text-teal-700 flex items-center justify-center shrink-0">
                <MapPin className="w-5 h-5" />
              </div>
              <div className="w-7 h-7 rounded-lg bg-slate-50 group-hover:bg-teal-50 text-slate-400 group-hover:text-teal-700 flex items-center justify-center transition-colors">
                <ChevronRight className="w-4 h-4" />
              </div>
            </div>
            <div className="mt-2.5">
              <div className="flex items-center gap-1.5 flex-wrap">
                <h3 className="text-xs sm:text-sm font-extrabold text-slate-900 group-hover:text-teal-900 transition-colors leading-tight">
                  Addresses
                </h3>
                <span className="text-[10px] font-bold font-mono-num text-teal-800 bg-teal-50 border border-teal-200 px-1.5 py-0.2 rounded">
                  {addressList.length}
                </span>
              </div>
              <p className="text-[11px] text-slate-500 font-medium leading-tight mt-1 line-clamp-2">
                {addressList.length} Saved • Doorstep delivery
              </p>
            </div>
          </button>

          {/* TILE 3: FAMILY MEMBERS */}
          <button
            type="button"
            onClick={() => setActiveFullscreenSection('family')}
            className="group bg-white rounded-2xl border border-slate-200/90 hover:border-teal-500/70 p-3.5 sm:p-4.5 flex flex-col justify-between text-left transition-all duration-200 shadow-2xs hover:shadow-md cursor-pointer active:scale-[0.98] min-h-[125px]"
          >
            <div className="flex items-center justify-between w-full">
              <div className="w-10 h-10 rounded-xl bg-teal-50 border border-teal-200 text-teal-800 flex items-center justify-center shrink-0">
                <Users className="w-5 h-5" />
              </div>
              <div className="w-7 h-7 rounded-lg bg-slate-50 group-hover:bg-teal-50 text-slate-400 group-hover:text-teal-700 flex items-center justify-center transition-colors">
                <ChevronRight className="w-4 h-4" />
              </div>
            </div>
            <div className="mt-2.5">
              <div className="flex items-center gap-1.5 flex-wrap">
                <h3 className="text-xs sm:text-sm font-extrabold text-slate-900 group-hover:text-teal-900 transition-colors leading-tight">
                  Family Members
                </h3>
                <span className="text-[10px] font-bold font-mono-num text-teal-800 bg-teal-50 border border-teal-200 px-1.5 py-0.2 rounded">
                  {familyMembers.length}
                </span>
              </div>
              <p className="text-[11px] text-slate-500 font-medium leading-tight mt-1 line-clamp-2">
                {familyMembers.length} Profiles • Parents, spouse &amp; kids
              </p>
            </div>
          </button>

          {/* TILE 4: ALLERGIES */}
          <button
            type="button"
            onClick={() => setActiveFullscreenSection('allergies')}
            className="group bg-white rounded-2xl border border-slate-200/90 hover:border-rose-500/70 p-3.5 sm:p-4.5 flex flex-col justify-between text-left transition-all duration-200 shadow-2xs hover:shadow-md cursor-pointer active:scale-[0.98] min-h-[125px]"
          >
            <div className="flex items-center justify-between w-full">
              <div className="w-10 h-10 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="w-7 h-7 rounded-lg bg-slate-50 group-hover:bg-rose-50 text-slate-400 group-hover:text-rose-700 flex items-center justify-center transition-colors">
                <ChevronRight className="w-4 h-4" />
              </div>
            </div>
            <div className="mt-2.5">
              <div className="flex items-center gap-1.5 flex-wrap">
                <h3 className="text-xs sm:text-sm font-extrabold text-slate-900 group-hover:text-rose-900 transition-colors leading-tight">
                  Allergies
                </h3>
                {patientUser.allergies && (
                  <span className="text-[10px] font-bold text-rose-800 bg-rose-50 border border-rose-200 px-1.5 py-0.2 rounded">
                    Recorded
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-500 font-medium leading-tight mt-1 line-clamp-2">
                {patientUser.allergies ? patientUser.allergies : 'No known sensitivities'}
              </p>
            </div>
          </button>

          {/* TILE 5: PRESCRIPTIONS */}
          <button
            type="button"
            onClick={() => setActiveFullscreenSection('prescriptions')}
            className="group bg-white rounded-2xl border border-slate-200/90 hover:border-emerald-500/70 p-3.5 sm:p-4.5 flex flex-col justify-between text-left transition-all duration-200 shadow-2xs hover:shadow-md cursor-pointer active:scale-[0.98] min-h-[125px]"
          >
            <div className="flex items-center justify-between w-full">
              <div className="w-10 h-10 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center shrink-0">
                <FileText className="w-5 h-5" />
              </div>
              <div className="w-7 h-7 rounded-lg bg-slate-50 group-hover:bg-emerald-50 text-slate-400 group-hover:text-emerald-700 flex items-center justify-center transition-colors">
                <ChevronRight className="w-4 h-4" />
              </div>
            </div>
            <div className="mt-2.5">
              <div className="flex items-center gap-1.5 flex-wrap">
                <h3 className="text-xs sm:text-sm font-extrabold text-slate-900 group-hover:text-emerald-900 transition-colors leading-tight">
                  Prescriptions
                </h3>
                <span className="text-[10px] font-bold font-mono-num text-emerald-800 bg-emerald-50 border border-emerald-200 px-1.5 py-0.2 rounded">
                  {prescriptions.length}
                </span>
              </div>
              <p className="text-[11px] text-slate-500 font-medium leading-tight mt-1 line-clamp-2">
                {prescriptions.length} Uploaded • Self &amp; family Rx
              </p>
            </div>
          </button>

          {/* TILE 6: VITALS HISTORY */}
          <button
            type="button"
            onClick={() => setActiveFullscreenSection('vitals')}
            className="group bg-white rounded-2xl border border-slate-200/90 hover:border-emerald-500/70 p-3.5 sm:p-4.5 flex flex-col justify-between text-left transition-all duration-200 shadow-2xs hover:shadow-md cursor-pointer active:scale-[0.98] min-h-[125px]"
          >
            <div className="flex items-center justify-between w-full">
              <div className="w-10 h-10 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center shrink-0">
                <Activity className="w-5 h-5" />
              </div>
              <div className="w-7 h-7 rounded-lg bg-slate-50 group-hover:bg-emerald-50 text-slate-400 group-hover:text-emerald-700 flex items-center justify-center transition-colors">
                <ChevronRight className="w-4 h-4" />
              </div>
            </div>
            <div className="mt-2.5">
              <div className="flex items-center gap-1.5 flex-wrap">
                <h3 className="text-xs sm:text-sm font-extrabold text-slate-900 group-hover:text-emerald-900 transition-colors leading-tight">
                  Vitals History
                </h3>
                {patientVitals.length > 0 && (
                  <span className="text-[10px] font-bold font-mono-num text-emerald-800 bg-emerald-50 border border-emerald-200 px-1.5 py-0.2 rounded">
                    {patientVitals.length}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-500 font-medium leading-tight mt-1 line-clamp-2">
                {patientVitals.length > 0 ? `${patientVitals.length} Readings • Bedside trends` : 'Bedside BP, Pulse & SpO₂'}
              </p>
            </div>
          </button>
        </div>

        {/* DEDICATED FULL-SCREEN SECTION VIEW */}
        {activeFullscreenSection && (
          <PatientProfileFullscreenView
            activeSection={activeFullscreenSection}
            onClose={() => setActiveFullscreenSection(null)}
            patientUser={patientUser}
            computedDisplayAge={computedDisplayAge}
            emergencyName={emergencyName}
            emergencyRel={emergencyRel}
            emergencyPhone={emergencyPhone}
            hasEmergencyInfo={hasEmergencyInfo}
            openEditProfileModal={openEditProfileModal}
            addressList={addressList}
            selectedAddress={selectedAddress}
            setSelectedAddress={setSelectedAddress}
            showToast={showToast}
            openAddressModal={openAddressModal}
            updatingPrimaryAddrId={updatingPrimaryAddrId}
            handleMakePrimaryAddress={handleMakePrimaryAddress}
            deletingAddrId={deletingAddrId}
            handleDeleteAddress={handleDeleteAddress}
            familyMembers={familyMembers}
            openFamilyMemberModal={openFamilyMemberModal}
            deletingMemberId={deletingMemberId}
            handleDeleteFamilyMember={handleDeleteFamilyMember}
            isEditingAllergies={isEditingAllergies}
            setIsEditingAllergies={setIsEditingAllergies}
            inlineAllergies={inlineAllergies}
            setInlineAllergies={setInlineAllergies}
            isSavingAllergies={isSavingAllergies}
            handleSaveInlineAllergies={handleSaveInlineAllergies}
            prescriptions={prescriptions}
            isLoadingMedicalRecords={isLoadingMedicalRecords}
            resetUploadModal={resetUploadModal}
            setIsUploadDocOpen={setIsUploadDocOpen}
            deletingRxId={deletingRxId}
            handleDeletePrescription={handleDeletePrescription}
            patientVitals={patientVitals}
            refreshPatientMedicalRecords={refreshPatientMedicalRecords}
            onSwitchSection={(sec) => setActiveFullscreenSection(sec)}
          />
        )}



        {/* SEND APP FEEDBACK SECTION */}
        <div className="mt-6 bg-white rounded-2xl border border-slate-200/80 p-4 shadow-2xs flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-teal-50 border border-teal-200 text-teal-800 flex items-center justify-center shrink-0">
              <MessageSquarePlus className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-xs sm:text-sm font-extrabold text-slate-900 truncate">Send App Feedback</h3>
              <p className="text-[11px] text-slate-500 truncate">
                Help us improve booking, navigation &amp; speed
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setIsAppFeedbackOpen(true)}
            className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[#084d3e] hover:bg-[#063f33] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0 active:scale-[0.98]"
          >
            <span>Feedback</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <button type="button" onClick={() => setIsSupportOpen(true)} className="w-full min-h-12 rounded-xl border border-teal-300 bg-white text-teal-900 font-bold">Support</button>

        {/* SAFE LOG OUT BUTTON SECTION */}
        <div className="pt-6 pb-4 flex flex-col items-center border-t border-slate-200/80 mt-6">
          <button
            type="button"
            onClick={() => setIsLogoutConfirmOpen(true)}
            className="w-full max-w-sm min-h-[46px] py-2.5 px-4 rounded-xl border border-rose-300 hover:border-rose-400 bg-rose-50/80 hover:bg-rose-100 text-rose-700 font-bold text-xs transition-all flex items-center justify-center gap-2 cursor-pointer shadow-2xs active:scale-[0.98]"
          >
            <LogOut className="w-4 h-4 text-rose-600" />
            <span>Log Out of Map2Medic</span>
          </button>
          <p className="text-[11px] text-slate-400 mt-2 text-center">
            Signed in as <span className="font-medium text-slate-600">{patientUser.email || patientUser.phone}</span>
          </p>
        </div>
      </div>

      {isSupportOpen && <div role="dialog" aria-modal="true" aria-label="Support" className="fixed inset-0 z-[100] bg-slate-100 flex flex-col">
        <header className="bg-white border-b p-4 flex justify-between items-center"><h2 className="font-bold">Support</h2><button type="button" autoFocus onClick={() => setIsSupportOpen(false)} className="min-h-11 px-4 border rounded-xl">Close support</button></header>
        <div className="flex-1 overflow-auto p-4 pb-24"><SupportCasesPanel key={patientUser.id}/></div>
      </div>}

      <AppFeedbackModal
        isOpen={isAppFeedbackOpen}
        onClose={() => setIsAppFeedbackOpen(false)}
        userId={patientUser.id || 'usr-patient-default'}
        userRole="patient"
      />

      {/* MODAL 1: EDIT PROFILE */}
      {isEditProfileOpen && (
        <div className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center sm:p-4 bg-slate-900/65 backdrop-blur-xs animate-in fade-in duration-200">
          <div className="bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl max-w-2xl w-full h-[94dvh] sm:h-auto sm:max-h-[90dvh] border border-slate-200 overflow-hidden flex flex-col">
            <form onSubmit={handleSaveProfile} className="flex-1 flex flex-col min-h-0">
              <div className="p-4 sm:px-6 bg-[#084d3e] text-white shrink-0 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="text-xl sm:text-2xl font-extrabold font-heading truncate">Edit Patient Profile</h3>
                  <p className="text-xs sm:text-sm text-emerald-100 mt-0.5 truncate">
                    Update photo, personal details, address &amp; medical notes.
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="submit"
                    disabled={isSavingProfile}
                    className="min-h-[42px] px-4 py-2 rounded-xl bg-white hover:bg-emerald-50 text-[#084d3e] text-sm font-extrabold flex items-center gap-1.5 shadow-sm cursor-pointer disabled:opacity-60 active:scale-[0.97]"
                  >
                    {isSavingProfile ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Check className="w-4 h-4 stroke-[2.75]" />
                    )}
                    <span>{isSavingProfile ? 'Saving...' : 'Save'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsEditProfileOpen(false)}
                    aria-label="Close edit profile"
                    className="min-w-[42px] min-h-[42px] flex items-center justify-center text-emerald-100 hover:text-white rounded-xl bg-white/10 hover:bg-white/20 cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-6">
                {/* Photo Section */}
                <div className="flex flex-wrap items-center justify-between gap-4 p-4 rounded-2xl bg-slate-50 border border-slate-200/80">
                  <div className="flex items-center gap-4 min-w-0">
                    <div className="w-18 h-18 rounded-2xl overflow-hidden bg-white border-2 border-emerald-500/40 shrink-0 flex items-center justify-center shadow-2xs">
                      {editAvatar ? (
                        <img src={editAvatar} alt="Preview" className="w-full h-full object-cover" />
                      ) : (
                        <User className="w-8 h-8 text-slate-400" />
                      )}
                    </div>
                    <div className="space-y-1.5 min-w-0">
                      <p className="text-sm font-bold text-slate-900">Profile Photo</p>
                      <div className="flex flex-wrap items-center gap-2">
                        <label className="min-h-[44px] px-4 py-2 rounded-xl bg-white hover:bg-emerald-50 border border-slate-300 hover:border-emerald-400 text-sm font-bold text-slate-800 inline-flex items-center gap-2 cursor-pointer transition-colors">
                          <Camera className="w-4 h-4 text-emerald-700" />
                          <span>Change Photo</span>
                          <input type="file" accept="image/*" onChange={handlePatientAvatarChange} className="hidden" />
                        </label>
                        {editAvatar && (
                          <button
                            type="button"
                            onClick={() => setEditAvatar('')}
                            className="min-h-[44px] px-3 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-sm font-bold text-rose-700 inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                            <span>Remove</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                {profileError && <p role="alert" className="text-sm text-red-800">{profileError}</p>}
                {/* Section 1: Personal Details */}
                <div className="space-y-4">
                  <h4 className="text-xs font-extrabold text-teal-900 uppercase tracking-wider border-b border-slate-200 pb-2">
                    1. Personal Details
                  </h4>

                  <div>
                    <label className="block text-sm font-bold text-slate-800 mb-1.5">Full Name</label>
                    <input
                      type="text"
                      required
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      placeholder="Enter your full name"
                      className="w-full min-h-[52px] bg-slate-50 border border-slate-300 rounded-2xl py-3 px-4 text-base text-slate-900 font-semibold focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-emerald-600/25 focus:border-emerald-600"
                    />
                  </div>

                  <DobAgeFields dob={editDob} onDobChange={setEditDob} age={editAge} onAgeChange={setEditAge}/>

                  <div className="grid grid-cols-2 gap-3.5">
                    <div>
                      <label className="block text-sm font-bold text-slate-800 mb-1.5">Gender</label>
                      <select
                        value={editGender}
                        onChange={(e) => setEditGender(e.target.value)}
                        className="w-full min-h-[52px] bg-slate-50 border border-slate-300 rounded-2xl py-3 px-4 text-base text-slate-900 font-semibold focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-emerald-600/25 focus:border-emerald-600"
                      >
                        <option value="">Select gender</option>
                        <option value="Male">Male</option>
                        <option value="Female">Female</option>
                        <option value="Other">Other</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-sm font-bold text-slate-800 mb-1.5">Blood Group</label>
                      <select
                        value={editBloodGroup}
                        onChange={(e) => setEditBloodGroup(e.target.value)}
                        className="w-full min-h-[52px] bg-slate-50 border border-slate-300 rounded-2xl py-3 px-4 text-base text-slate-900 font-semibold focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-emerald-600/25 focus:border-emerald-600"
                      >
                        <option value="">Select blood group</option>
                        <option value="A+">A+</option>
                        <option value="A-">A-</option>
                        <option value="B+">B+</option>
                        <option value="B-">B-</option>
                        <option value="O+">O+</option>
                        <option value="O-">O-</option>
                        <option value="AB+">AB+</option>
                        <option value="AB-">AB-</option>
                      </select>
                    </div>
                  </div>
                </div>

                {/* Section 2: Contact & Home Address */}
                <div className="space-y-4">
                  <h4 className="text-xs font-extrabold text-teal-900 uppercase tracking-wider border-b border-slate-200 pb-2">
                    2. Contact &amp; Home Address
                  </h4>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-sm font-bold text-slate-800 mb-1.5">Phone Number</label>
                      <input
                        type="tel"
                        required
                        value={editPhone}
                        onChange={(e) => setEditPhone(e.target.value)}
                        placeholder="Enter phone number"
                        className="w-full min-h-[52px] bg-slate-50 border border-slate-300 rounded-2xl py-3 px-4 text-base text-slate-900 font-semibold font-mono-num focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-emerald-600/25 focus:border-emerald-600"
                      />
                    </div>

                    <div>
                      <label className="block text-sm font-bold text-slate-800 mb-1.5">Email Address</label>
                      <input
                        type="email"
                        value={editEmail}
                        onChange={(e) => setEditEmail(e.target.value)}
                        placeholder="you@example.com"
                        className="w-full min-h-[52px] bg-slate-50 border border-slate-300 rounded-2xl py-3 px-4 text-base text-slate-900 font-semibold focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-emerald-600/25 focus:border-emerald-600"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-sm font-bold text-slate-800 mb-1.5">Primary Delivery Address</label>
                    <textarea
                      rows={2}
                      value={editAddress}
                      onChange={(e) => setEditAddress(e.target.value)}
                      placeholder="Flat / House No., Building, Sector, City"
                      className="w-full min-h-[78px] bg-slate-50 border border-slate-300 rounded-2xl py-3 px-4 text-base text-slate-900 font-semibold leading-snug focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-emerald-600/25 focus:border-emerald-600"
                    />
                  </div>
                </div>

                {/* Section 3: Emergency Contact */}
                <div className="space-y-4">
                  <h4 className="text-xs font-extrabold text-teal-900 uppercase tracking-wider border-b border-slate-200 pb-2">
                    3. Emergency Contact (Optional)
                  </h4>

                  <div>
                    <label className="block text-sm font-bold text-slate-800 mb-1.5">Emergency Contact Name</label>
                    <input
                      type="text"
                      value={editEmergencyName}
                      onChange={(e) => setEditEmergencyName(e.target.value)}
                      placeholder="Full name of emergency contact"
                      className="w-full min-h-[52px] bg-slate-50 border border-slate-300 rounded-2xl py-3 px-4 text-base text-slate-900 font-semibold focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-emerald-600/25 focus:border-emerald-600"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-sm font-bold text-slate-800 mb-1.5">Relationship</label>
                      <input
                        type="text"
                        value={editEmergencyRel}
                        onChange={(e) => setEditEmergencyRel(e.target.value)}
                        placeholder="e.g. Spouse, Parent, Sibling"
                        className="w-full min-h-[52px] bg-slate-50 border border-slate-300 rounded-2xl py-3 px-4 text-base text-slate-900 font-semibold focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-emerald-600/25 focus:border-emerald-600"
                      />
                    </div>

                    <div>
                      <label className="block text-sm font-bold text-slate-800 mb-1.5">Emergency Phone</label>
                      <input
                        type="tel"
                        value={editEmergencyPhone}
                        onChange={(e) => setEditEmergencyPhone(e.target.value)}
                        placeholder="Enter emergency phone"
                        className="w-full min-h-[52px] bg-slate-50 border border-slate-300 rounded-2xl py-3 px-4 text-base text-slate-900 font-semibold font-mono-num focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-emerald-600/25 focus:border-emerald-600"
                      />
                    </div>
                  </div>
                </div>

                {/* Section 4: Medical Notes & Insurance */}
                <div className="space-y-4">
                  <h4 className="text-xs font-extrabold text-teal-900 uppercase tracking-wider border-b border-slate-200 pb-2">
                    4. Medical History, Allergies &amp; Insurance
                  </h4>

                  <div>
                    <label className="block text-sm font-bold text-slate-800 mb-1.5">Known Drug Allergies</label>
                    <textarea
                      rows={2}
                      value={editAllergies}
                      onChange={(e) => setEditAllergies(e.target.value)}
                      placeholder="e.g. Penicillin, Sulfa drugs, Latex"
                      className="w-full min-h-[76px] bg-slate-50 border border-slate-300 rounded-2xl py-3 px-4 text-base text-slate-900 font-semibold leading-snug focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-emerald-600/25 focus:border-emerald-600"
                    />
                  </div>

                  <div>
                    <label className="block text-sm font-bold text-slate-800 mb-1.5">
                      Medical History &amp; Chronic Conditions
                    </label>
                    <textarea
                      rows={3}
                      value={editMedicalHistory}
                      onChange={(e) => setEditMedicalHistory(e.target.value)}
                      placeholder="e.g. Hypertension, Diabetes Type II, Past surgeries"
                      className="w-full min-h-[96px] bg-slate-50 border border-slate-300 rounded-2xl py-3 px-4 text-base text-slate-900 font-semibold leading-snug focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-emerald-600/25 focus:border-emerald-600"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-sm font-bold text-slate-800 mb-1.5">Insurance Provider</label>
                      <input
                        type="text"
                        value={editInsuranceProvider}
                        onChange={(e) => setEditInsuranceProvider(e.target.value)}
                        placeholder="Optional insurer name"
                        className="w-full min-h-[52px] bg-slate-50 border border-slate-300 rounded-2xl py-3 px-4 text-base text-slate-900 font-semibold focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-emerald-600/25 focus:border-emerald-600"
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-bold text-slate-800 mb-1.5">Policy Number</label>
                      <input
                        type="text"
                        value={editInsurancePolicy}
                        onChange={(e) => setEditInsurancePolicy(e.target.value)}
                        placeholder="Optional policy number"
                        className="w-full min-h-[52px] bg-slate-50 border border-slate-300 rounded-2xl py-3 px-4 text-base text-slate-900 font-semibold font-mono-num focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-emerald-600/25 focus:border-emerald-600"
                      />
                    </div>
                  </div>
                </div>
              </div>

              <div className="p-4 sm:px-6 bg-white border-t border-slate-200 grid grid-cols-2 gap-3 shrink-0 pb-safe shadow-[0_-4px_16px_rgba(15,23,42,0.06)]">
                <button
                  type="button"
                  disabled={isSavingProfile}
                  onClick={() => setIsEditProfileOpen(false)}
                  className="min-h-[50px] px-4 py-2.5 rounded-2xl border border-slate-300 text-base font-bold text-slate-700 hover:bg-slate-100 cursor-pointer disabled:opacity-60"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingProfile}
                  className="min-h-[50px] px-5 py-2.5 rounded-2xl bg-[#084d3e] hover:bg-[#063f33] text-white text-base font-bold shadow-sm cursor-pointer active:scale-[0.98] inline-flex items-center justify-center gap-2 disabled:opacity-60"
                >
                  {isSavingProfile ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Saving...</span>
                    </>
                  ) : (
                    <>
                      <Check className="w-4 h-4 stroke-[2.75]" />
                      <span>Save Changes</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 2: ADD / EDIT FAMILY MEMBER */}
      {isFamilyModalOpen && (
        <div role="dialog" aria-modal="true" aria-label="Family member profile" className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white rounded-3xl shadow-2xl max-w-md w-full border border-slate-200 overflow-hidden max-h-[90dvh] flex flex-col">
            <div className="p-4 px-5 bg-[#084d3e] text-white relative shrink-0">
              <button
                type="button"
                disabled={isSavingFamilyMember}
                onClick={() => setIsFamilyModalOpen(false)}
                aria-label="Close family member form"
                className="absolute top-3.5 right-3.5 min-w-[36px] min-h-[36px] flex items-center justify-center text-emerald-200 hover:text-white rounded-xl hover:bg-white/10 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
              <h3 className="text-sm font-bold font-heading">
                {editingMember ? 'Edit Family Member Profile' : 'Add Family Member Profile'}
              </h3>
              <p className="text-[11px] text-emerald-100 mt-0.5">
                Auto-fill booking forms &amp; organize prescriptions by family member.
              </p>
            </div>

            <form onSubmit={handleSaveFamilyMember} className="p-4 sm:p-5 space-y-3 overflow-y-auto">
              <div>
                <label className="block text-[10px] font-bold text-slate-500 mb-1 uppercase tracking-wider">
                  Relationship *
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {FAMILY_RELATIONSHIPS.map((rel) => (
                    <button
                      key={rel}
                      type="button"
                      onClick={() => {setFamRelation(rel); setFamGender(relationshipGender(rel) || '');}}
                      aria-pressed={famRelation === rel}
                      disabled={['Father', 'Mother'].includes(rel) && familyMembers.some(member => member.id !== editingMember?.id && familyRelationship(member.relationship) === rel)}
                      title={['Father', 'Mother'].includes(rel) && familyMembers.some(member => member.id !== editingMember?.id && familyRelationship(member.relationship) === rel) ? `A ${rel} profile already exists` : undefined}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                        famRelation === rel
                          ? 'bg-[#084d3e] text-white border-[#084d3e]'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {rel}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-500 mb-1 uppercase tracking-wider">
                  Full Name *
                </label>
                <input
                  type="text"
                  required
                  value={famName}
                  onChange={(e) => setFamName(e.target.value)}
                  placeholder="Enter family member's full name"
                  className="w-full min-h-[44px] bg-slate-50 border border-slate-200 rounded-xl py-2 px-3 text-xs text-slate-900 font-medium focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                />
              </div>

              <DobAgeFields dob={famDob} onDobChange={setFamDob} age={famAge} onAgeChange={setFamAge}/>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 mb-1 uppercase tracking-wider">
                    Gender
                  </label>
                  <select
                    aria-label="Family member gender"
                    disabled={Boolean(relationshipGender(famRelation))}
                    value={relationshipGender(famRelation) || famGender}
                    onChange={(e) => setFamGender(e.target.value)}
                    className="w-full min-h-[44px] bg-slate-50 border border-slate-200 rounded-xl py-2 px-3 text-xs text-slate-900 font-medium focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                  >
                    <option value="">Select</option>
                    <option value="Female">Female</option>
                    <option value="Male">Male</option>
                    <option value="Other">Other</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 mb-1 uppercase tracking-wider">
                    Blood Group
                  </label>
                  <select
                    value={famBloodGroup}
                    onChange={(e) => setFamBloodGroup(e.target.value)}
                    className="w-full min-h-[44px] bg-slate-50 border border-slate-200 rounded-xl py-2 px-3 text-xs text-slate-900 font-medium focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                  >
                    <option value="">Select</option>
                    <option value="A+">A+</option>
                    <option value="A-">A-</option>
                    <option value="B+">B+</option>
                    <option value="B-">B-</option>
                    <option value="O+">O+</option>
                    <option value="O-">O-</option>
                    <option value="AB+">AB+</option>
                    <option value="AB-">AB-</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-500 mb-1 uppercase tracking-wider">
                  Allergies (Optional)
                </label>
                <input
                  type="text"
                  value={famAllergies}
                  onChange={(e) => setFamAllergies(e.target.value)}
                  placeholder="e.g. Penicillin, Aspirin"
                  className="w-full min-h-[44px] bg-slate-50 border border-slate-200 rounded-xl py-2 px-3 text-xs text-slate-900 font-medium focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-500 mb-1 uppercase tracking-wider">
                  Medical Notes (Optional)
                </label>
                <textarea
                  rows={2}
                  value={famMedicalHistory}
                  onChange={(e) => setFamMedicalHistory(e.target.value)}
                  placeholder="e.g. Cardiac pacemaker, Post-knee surgery"
                  className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 font-medium focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600 resize-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  disabled={isSavingFamilyMember}
                  onClick={() => setIsFamilyModalOpen(false)}
                  className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer disabled:opacity-60"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingFamilyMember}
                  className="min-h-[44px] px-5 py-2 rounded-xl bg-[#084d3e] hover:bg-[#063f33] text-white text-xs font-bold shadow-sm cursor-pointer active:scale-[0.98] inline-flex items-center gap-1.5 disabled:opacity-60"
                >
                  {isSavingFamilyMember && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{editingMember ? 'Save Changes' : 'Add Member'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 3: UPLOAD PRESCRIPTION (SUPPORTS IMAGE/PDF + SELF OR FAMILY MEMBER) */}
      {isUploadDocOpen && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-200">
          <div className="bg-white rounded-3xl shadow-2xl max-w-md w-full border border-slate-200 overflow-hidden max-h-[92dvh] flex flex-col">
            <div className="p-4 px-5 bg-[#084d3e] text-white relative shrink-0">
              <button
                type="button"
                disabled={isUploadingDoc}
                onClick={() => setIsUploadDocOpen(false)}
                className="absolute top-3.5 right-3.5 min-w-[36px] min-h-[36px] flex items-center justify-center text-emerald-200 hover:text-white rounded-xl hover:bg-white/10 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
              <h3 className="text-sm font-bold font-heading">Upload Prescription</h3>
              <p className="text-[11px] text-emerald-100 mt-0.5">
                Attach prescription images or PDFs for yourself or a family member.
              </p>
            </div>

            <form onSubmit={handleUploadDocumentSubmit} className="p-4 sm:p-5 space-y-3 overflow-y-auto">
              <div>
                <label className="block text-[10px] font-bold text-slate-500 mb-1 uppercase tracking-wider">
                  Prescription For *
                </label>
                <select
                  value={uploadTargetMemberId}
                  onChange={(e) => setUploadTargetMemberId(e.target.value)}
                  className="w-full min-h-[44px] bg-slate-50 border border-slate-200 rounded-xl py-2 px-3 text-xs text-slate-900 font-semibold focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600 cursor-pointer"
                >
                  <option value="">Myself ({patientUser.name || 'Account Holder'})</option>
                  {familyMembers.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} ({m.relationship})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-500 mb-1 uppercase tracking-wider">
                  Prescription File (JPG, PNG, WEBP, PDF)
                </label>
                <input
                  ref={rxFileInputRef}
                  type="file"
                  accept=".jpg,.jpeg,.png,.webp,.pdf,image/jpeg,image/png,image/webp,application/pdf"
                  onChange={(e) => {
                    const f = e.target.files?.[0] || null;
                    setSelectedRxFile(f);
                    if (f && !newDocName.trim()) {
                      setNewDocName(f.name.replace(/\.[^/.]+$/, ''));
                    }
                  }}
                  className="hidden"
                />
                <div
                  onClick={() => rxFileInputRef.current?.click()}
                  className="border-2 border-dashed border-emerald-300 rounded-2xl p-3.5 text-center bg-emerald-50/50 hover:bg-emerald-50 transition-colors cursor-pointer"
                >
                  <Upload className="w-5 h-5 text-emerald-700 mx-auto mb-1" />
                  {selectedRxFile ? (
                    <div className="space-y-0.5">
                      <p className="text-xs font-bold text-emerald-950 truncate px-2">{selectedRxFile.name}</p>
                      <p className="text-[10px] text-emerald-700">
                        {(selectedRxFile.size / 1024).toFixed(0)} KB • Tap to replace file
                      </p>
                    </div>
                  ) : (
                    <div>
                      <p className="text-xs font-bold text-slate-800">Tap to choose prescription file</p>
                      <p className="text-[10px] text-slate-500 mt-0.5">JPG, PNG, WEBP or PDF • Max 10 MB</p>
                    </div>
                  )}
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-500 mb-1 uppercase tracking-wider">
                  Document / Medication Title *
                </label>
                <input
                  type="text"
                  required
                  value={newDocName}
                  onChange={(e) => setNewDocName(e.target.value)}
                  placeholder="e.g. Cardiologist Prescription"
                  className="w-full min-h-[44px] bg-slate-50 border border-slate-200 rounded-xl py-2 px-3 text-xs text-slate-900 font-medium focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-500 mb-1 uppercase tracking-wider">
                  Ordering Physician / Hospital
                </label>
                <input
                  type="text"
                  value={newDocDoctor}
                  onChange={(e) => setNewDocDoctor(e.target.value)}
                  placeholder="Doctor or hospital name"
                  className="w-full min-h-[44px] bg-slate-50 border border-slate-200 rounded-xl py-2 px-3 text-xs text-slate-900 font-medium focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 mb-1 uppercase tracking-wider">
                    Dosage (Optional)
                  </label>
                  <input
                    type="text"
                    value={newDocDosage}
                    onChange={(e) => setNewDocDosage(e.target.value)}
                    placeholder="e.g. 500mg"
                    className="w-full min-h-[44px] bg-slate-50 border border-slate-200 rounded-xl py-2 px-3 text-xs text-slate-900 font-medium focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 mb-1 uppercase tracking-wider">
                    Frequency (Optional)
                  </label>
                  <input
                    type="text"
                    value={newDocFrequency}
                    onChange={(e) => setNewDocFrequency(e.target.value)}
                    placeholder="e.g. Twice daily"
                    className="w-full min-h-[44px] bg-slate-50 border border-slate-200 rounded-xl py-2 px-3 text-xs text-slate-900 font-medium focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-500 mb-1 uppercase tracking-wider">
                  Clinical Notes (Optional)
                </label>
                <input
                  type="text"
                  value={newDocNotes}
                  onChange={(e) => setNewDocNotes(e.target.value)}
                  placeholder="e.g. Take after meals for 7 days"
                  className="w-full min-h-[44px] bg-slate-50 border border-slate-200 rounded-xl py-2 px-3 text-xs text-slate-900 font-medium focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  disabled={isUploadingDoc}
                  onClick={() => setIsUploadDocOpen(false)}
                  className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer disabled:opacity-60"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isUploadingDoc}
                  className="min-h-[44px] px-5 py-2 rounded-xl bg-[#084d3e] hover:bg-[#063f33] text-white text-xs font-bold shadow-sm cursor-pointer active:scale-[0.98] inline-flex items-center gap-1.5 disabled:opacity-60"
                >
                  {isUploadingDoc && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{isUploadingDoc ? 'Uploading...' : 'Upload & Save'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 4: LOG OUT CONFIRMATION */}
      {isLogoutConfirmOpen && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white rounded-3xl shadow-2xl max-w-sm w-full border border-slate-200 p-6 text-center space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-rose-100 text-rose-600 flex items-center justify-center mx-auto">
              <LogOut className="w-6 h-6 text-rose-600" />
            </div>

            <div>
              <h3 className="text-base font-extrabold text-slate-900">Log Out Confirmation</h3>
              <p className="text-xs text-slate-500 mt-1">
                Are you sure you want to log out of your Map2Medic account? You will need to sign in again to book visits.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setIsLogoutConfirmOpen(false)}
                className="min-h-[44px] py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsLogoutConfirmOpen(false);
                  logout();
                  showToast('Logged Out', 'You have been safely signed out.', 'info');
                }}
                className="min-h-[44px] py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold shadow-md cursor-pointer"
              >
                Log Out
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
