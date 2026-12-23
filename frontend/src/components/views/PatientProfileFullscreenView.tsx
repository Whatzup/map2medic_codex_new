import {vitalsHistory} from '../../utils/vitalsHistory';
import React from 'react';
import {
  ChevronLeft,
  User,
  MapPin,
  Users,
  AlertTriangle,
  FileText,
  Activity,
  Edit3,
  Plus,
  Upload,
  RefreshCw,
  Loader2,
  Trash2,
  Eye,
  Download,
  FileCheck,
} from 'lucide-react';
import { PatientUser, SavedAddress, FamilyMemberProfile, PatientPrescriptionRecord, PatientVitalRecord } from '../../types/carex';

export type ActiveProfileSection = 'personal' | 'addresses' | 'family' | 'allergies' | 'prescriptions' | 'vitals';

interface PatientProfileFullscreenViewProps {
  activeSection: ActiveProfileSection;
  onClose: () => void;
  patientUser: PatientUser;
  computedDisplayAge: number;
  emergencyName: string;
  emergencyRel: string;
  emergencyPhone: string;
  hasEmergencyInfo: boolean;
  openEditProfileModal: () => void;
  addressList: SavedAddress[];
  selectedAddress: SavedAddress | null;
  setSelectedAddress?: (addr: SavedAddress) => void;
  showToast: (title: string, message: string, type?: 'success' | 'error' | 'info' | 'warning') => void;
  openAddressModal: (isNew?: boolean) => void;
  updatingPrimaryAddrId: string | null;
  handleMakePrimaryAddress: (e: React.MouseEvent, addrId: string) => void;
  deletingAddrId: string | null;
  handleDeleteAddress: (e: React.MouseEvent, addrId: string) => void;
  familyMembers: FamilyMemberProfile[];
  openFamilyMemberModal: (member?: FamilyMemberProfile) => void;
  deletingMemberId: string | null;
  handleDeleteFamilyMember: (member: FamilyMemberProfile) => void;
  isEditingAllergies: boolean;
  setIsEditingAllergies: (val: boolean) => void;
  inlineAllergies: string;
  setInlineAllergies: (val: string) => void;
  isSavingAllergies: boolean;
  handleSaveInlineAllergies: (e: React.FormEvent) => void;
  prescriptions: PatientPrescriptionRecord[];
  isLoadingMedicalRecords: boolean;
  resetUploadModal: () => void;
  setIsUploadDocOpen: (val: boolean) => void;
  deletingRxId: string | null;
  handleDeletePrescription: (rxId: string) => void;
  patientVitals: PatientVitalRecord[];
  refreshPatientMedicalRecords: () => Promise<void>;
  onSwitchSection: (section: ActiveProfileSection) => void;
}

export const PatientProfileFullscreenView: React.FC<PatientProfileFullscreenViewProps> = ({
  activeSection,
  onClose,
  patientUser,
  computedDisplayAge,
  emergencyName,
  emergencyRel,
  emergencyPhone,
  hasEmergencyInfo,
  openEditProfileModal,
  addressList,
  selectedAddress,
  setSelectedAddress,
  showToast,
  openAddressModal,
  updatingPrimaryAddrId,
  handleMakePrimaryAddress,
  deletingAddrId,
  handleDeleteAddress,
  familyMembers,
  openFamilyMemberModal,
  deletingMemberId,
  handleDeleteFamilyMember,
  isEditingAllergies,
  setIsEditingAllergies,
  inlineAllergies,
  setInlineAllergies,
  isSavingAllergies,
  handleSaveInlineAllergies,
  prescriptions,
  isLoadingMedicalRecords,
  resetUploadModal,
  setIsUploadDocOpen,
  deletingRxId,
  handleDeletePrescription,
  patientVitals,
  refreshPatientMedicalRecords,
  onSwitchSection,
}) => {
  return (
    <div className="fixed inset-0 z-50 bg-[#f6f8f7] flex flex-col overflow-hidden animate-in fade-in duration-150 text-slate-800 text-left">
      {/* Sticky Full-Screen Top Header Bar */}
      <header className="sticky top-0 z-30 px-3 sm:px-6 py-2.5 bg-white border-b border-slate-200/80 shadow-2xs flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] px-2.5 py-1.5 -ml-1 rounded-xl text-slate-700 hover:text-emerald-800 hover:bg-slate-100 flex items-center gap-1 text-xs font-bold transition-colors cursor-pointer"
            aria-label="Back to profile overview"
          >
            <ChevronLeft className="w-5 h-5 text-emerald-700" />
            <span>Back</span>
          </button>
          <span className="text-slate-300">|</span>
          <h2 className="text-xs sm:text-sm font-extrabold text-slate-900 truncate">
            {activeSection === 'personal' && 'Personal Information'}
            {activeSection === 'addresses' && 'Saved Delivery Addresses'}
            {activeSection === 'family' && 'Family Member Profiles'}
            {activeSection === 'allergies' && 'Known Allergies'}
            {activeSection === 'prescriptions' && 'Prescriptions & Medical Orders'}
            {activeSection === 'vitals' && 'Vitals History & Trends'}
          </h2>
        </div>

        <div className="shrink-0">
          {activeSection === 'personal' && (
            <button
              type="button"
              onClick={openEditProfileModal}
              className="min-h-[38px] px-3.5 py-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-emerald-50 text-slate-700 hover:text-emerald-800 text-xs font-bold flex items-center gap-1.5 transition-all shadow-2xs cursor-pointer active:scale-[0.98]"
            >
              <Edit3 className="w-3.5 h-3.5 text-emerald-700" />
              <span>Edit Profile</span>
            </button>
          )}
          {activeSection === 'addresses' && (
            <button
              type="button"
              onClick={() => openAddressModal(true)}
              className="min-h-[38px] px-3.5 py-1.5 bg-[#084d3e] hover:bg-[#063f33] text-white text-xs font-bold rounded-xl flex items-center gap-1.5 transition-all shadow-2xs cursor-pointer active:scale-[0.98]"
            >
              <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
              <span>Add Address</span>
            </button>
          )}
          {activeSection === 'family' && (
            <button
              type="button"
              onClick={() => openFamilyMemberModal()}
              className="min-h-[38px] px-3.5 py-1.5 bg-[#084d3e] hover:bg-[#063f33] text-white text-xs font-bold rounded-xl flex items-center gap-1.5 transition-all shadow-2xs cursor-pointer active:scale-[0.98]"
            >
              <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
              <span>Add Member</span>
            </button>
          )}
          {activeSection === 'allergies' && !isEditingAllergies && (
            <button
              type="button"
              onClick={() => {
                setInlineAllergies(patientUser.allergies || '');
                setIsEditingAllergies(true);
              }}
              className="min-h-[38px] px-3.5 py-1.5 rounded-xl border border-rose-200 bg-white hover:bg-rose-50 text-rose-800 text-xs font-bold flex items-center gap-1.5 transition-all shadow-2xs cursor-pointer"
            >
              <Edit3 className="w-3.5 h-3.5 text-rose-700" />
              <span>{patientUser.allergies ? 'Edit' : 'Add'}</span>
            </button>
          )}
          {activeSection === 'prescriptions' && (
            <button
              type="button"
              onClick={() => {
                resetUploadModal();
                setIsUploadDocOpen(true);
              }}
              className="min-h-[38px] px-3.5 py-1.5 bg-[#084d3e] hover:bg-[#063b30] text-white font-bold rounded-xl text-xs flex items-center gap-1.5 shadow-2xs cursor-pointer active:scale-[0.98]"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Upload Rx</span>
            </button>
          )}
          {activeSection === 'vitals' && (
            <button
              type="button"
              onClick={() => refreshPatientMedicalRecords()}
              disabled={isLoadingMedicalRecords}
              className="min-h-[36px] px-3 py-1.5 bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-700 font-semibold rounded-xl text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-60 shadow-2xs"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-emerald-700 ${isLoadingMedicalRecords ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          )}
        </div>
      </header>

      {/* Full-Screen Scrollable Content Area */}
      <div className="flex-1 overflow-y-auto px-3.5 sm:px-6 py-5 pb-32 max-w-4xl mx-auto w-full space-y-4">
        {/* 1. PERSONAL INFORMATION FULL VIEW */}
        {activeSection === 'personal' && (
          <div className="bg-white rounded-2xl border border-slate-200/90 p-4 sm:p-5 shadow-2xs space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div>
                <h3 className="text-sm font-extrabold text-slate-900">Patient Personal Details</h3>
                <p className="text-xs text-slate-500">Identity, contact details &amp; designated emergency reach</p>
              </div>
              <span className="px-2 py-0.5 rounded-lg text-[10px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">
                Verified Record
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 sm:gap-3 text-xs">
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-100 space-y-1">
                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Full Name</span>
                <p className="font-bold text-slate-900 break-words">{patientUser.name || 'Not provided'}</p>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 border border-slate-100 space-y-1">
                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Primary Phone</span>
                <p className="font-bold text-slate-900 font-mono-num">{patientUser.phone || 'Not provided'}</p>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 border border-slate-100 space-y-1 min-w-0 col-span-2 sm:col-span-1">
                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Email Address</span>
                <p className="font-bold text-slate-900 whitespace-normal [overflow-wrap:anywhere]">{patientUser.email || 'Not provided'}</p>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 border border-slate-100 space-y-1">
                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Age &amp; Gender</span>
                <p className="font-bold text-slate-900 font-mono-num">
                  {computedDisplayAge > 0 ? `${computedDisplayAge} Yrs` : 'Not set'} • {patientUser.gender || 'Not set'}
                </p>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 border border-slate-100 space-y-1">
                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Date of Birth</span>
                <p className="font-bold text-slate-900 font-mono-num">{patientUser.dateOfBirth || 'Not provided'}</p>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 border border-slate-100 space-y-1">
                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Blood Group</span>
                <p className="font-bold text-emerald-800 font-mono-num">{patientUser.bloodGroup || 'Not set'}</p>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 border border-slate-100 col-span-2 sm:col-span-3 space-y-1">
                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                  Designated Emergency Contact
                </span>
                {hasEmergencyInfo ? (
                  <p className="font-bold text-slate-900 flex flex-wrap items-center gap-x-2">
                    <span>{emergencyName || 'Emergency Contact'}</span>
                    {emergencyRel && (
                      <span className="text-slate-500 font-semibold">({emergencyRel})</span>
                    )}
                    {emergencyPhone && (
                      <span className="font-mono-num text-emerald-800 font-bold">{emergencyPhone}</span>
                    )}
                  </p>
                ) : (
                  <p className="font-medium text-slate-400">Not provided</p>
                )}
              </div>

              <div className="p-3 rounded-xl bg-slate-50 border border-slate-100 col-span-2 sm:col-span-3 space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                    Registered Delivery Address
                  </span>
                  <button
                    type="button"
                    onClick={() => onSwitchSection('addresses')}
                    className="text-[11px] font-bold text-teal-700 hover:underline cursor-pointer"
                  >
                    Manage Addresses →
                  </button>
                </div>
                <p className="font-medium text-slate-800 whitespace-normal break-words leading-relaxed">
                  {patientUser.address || 'Address not set'}
                </p>
              </div>
            </div>
          </div>
        )}

        {/* 2. SAVED ADDRESSES FULL VIEW */}
        {activeSection === 'addresses' && (
          <div className="space-y-3.5">
            <div className="p-3.5 bg-white rounded-2xl border border-slate-200/80 shadow-2xs flex items-center justify-between gap-3">
              <div>
                <h3 className="text-xs sm:text-sm font-bold text-slate-900">Doorstep Delivery Locations</h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Mark your primary address or switch location for upcoming home care visits:
                </p>
              </div>
              <button
                type="button"
                onClick={() => openAddressModal(true)}
                className="min-h-[38px] px-3.5 py-1.5 bg-[#084d3e] hover:bg-[#063f33] text-white text-xs font-bold rounded-xl flex items-center gap-1.5 transition-all cursor-pointer shadow-2xs active:scale-[0.98] shrink-0"
              >
                <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                <span>Add Address</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {addressList.length === 0 ? (
                <div className="sm:col-span-2 p-6 rounded-2xl border border-dashed border-slate-200 bg-white text-center text-xs text-slate-500 space-y-2">
                  <MapPin className="w-8 h-8 text-slate-400 mx-auto" />
                  <p className="font-bold text-slate-800">No saved delivery addresses yet</p>
                  <p className="text-[11px] text-slate-400">Add your address for prompt doorstep clinician dispatch.</p>
                  <button
                    type="button"
                    onClick={() => openAddressModal(true)}
                    className="mt-2 min-h-[38px] px-4 py-2 bg-[#084d3e] text-white text-xs font-bold rounded-xl inline-flex items-center gap-1.5"
                  >
                    <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                    <span>Add First Address</span>
                  </button>
                </div>
              ) : (
                addressList.map((addr) => {
                  const isPrimary = Boolean(addr.isPrimary ?? addr.isDefault);
                  const isSelected = selectedAddress?.id === addr.id || (!selectedAddress && isPrimary);
                  const canModify = addr.id !== 'addr-profile';

                  return (
                    <div
                      key={addr.id}
                      onClick={() => {
                        setSelectedAddress?.(addr);
                        showToast('Active Address Selected', `Delivering visits to ${addr.label}.`, 'success');
                      }}
                      className={`p-4 rounded-2xl border transition-all flex flex-col justify-between gap-3 cursor-pointer ${
                        isSelected
                          ? 'border-emerald-500 bg-emerald-50/60 shadow-xs ring-1 ring-emerald-500/30'
                          : 'border-slate-200 bg-white hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-start gap-2.5 min-w-0 flex-1">
                          <div
                            className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${
                              isSelected ? 'bg-emerald-600 text-white' : 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            <MapPin className="w-4 h-4" />
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-[10px] font-black tracking-wider uppercase text-emerald-950 bg-emerald-100 px-2 py-0.5 rounded border border-emerald-200 whitespace-nowrap shrink-0">
                                {addr.label}
                              </span>
                              {isPrimary && (
                                <span className="text-[10px] font-extrabold text-emerald-900 bg-emerald-100/90 border border-emerald-300 px-2 py-0.5 rounded whitespace-nowrap shrink-0">
                                  Primary
                                </span>
                              )}
                            </div>
                            <p className="text-xs font-medium text-slate-800 mt-2 leading-relaxed whitespace-normal break-words">
                              {addr.address}
                            </p>
                            {addr.landmark && (
                              <p className="text-[11px] text-slate-500 mt-1 whitespace-normal break-words">
                                Landmark: {addr.landmark}
                              </p>
                            )}
                          </div>
                        </div>

                        <span
                          className={`px-2.5 py-1 rounded-lg text-[10.5px] font-bold transition-all whitespace-nowrap shrink-0 ${
                            isSelected
                              ? 'bg-emerald-600 text-white shadow-2xs'
                              : 'border border-slate-200 text-slate-600 bg-slate-50'
                          }`}
                        >
                          {isSelected ? 'Selected ✓' : 'Use'}
                        </span>
                      </div>

                      {canModify && (
                        <div className="flex items-center justify-end gap-2 pt-2.5 border-t border-slate-200/70">
                          {!isPrimary && (
                            <button
                              type="button"
                              disabled={updatingPrimaryAddrId === addr.id}
                              onClick={(e) => handleMakePrimaryAddress(e, addr.id)}
                              className="min-h-[32px] px-2.5 py-1 rounded-lg border border-emerald-300 bg-white hover:bg-emerald-50 text-emerald-800 text-[11px] font-bold cursor-pointer inline-flex items-center gap-1 disabled:opacity-60"
                            >
                              {updatingPrimaryAddrId === addr.id && (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              )}
                              <span>Make Primary</span>
                            </button>
                          )}
                          {addressList.length > 1 && (
                            <button
                              type="button"
                              disabled={deletingAddrId === addr.id}
                              onClick={(e) => handleDeleteAddress(e, addr.id)}
                              title="Delete address"
                              className="min-h-[32px] px-2.5 py-1 rounded-lg border border-rose-200 bg-white hover:bg-rose-50 text-rose-700 text-[11px] font-bold cursor-pointer inline-flex items-center gap-1 disabled:opacity-60"
                            >
                              {deletingAddrId === addr.id ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <Trash2 className="w-3.5 h-3.5" />
                              )}
                              <span>Remove</span>
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}

        {/* 3. FAMILY MEMBERS FULL VIEW */}
        {activeSection === 'family' && (
          <div className="space-y-3.5">
            <div className="p-3.5 bg-white rounded-2xl border border-slate-200/80 shadow-2xs flex items-center justify-between gap-3">
              <div>
                <h3 className="text-xs sm:text-sm font-bold text-slate-900">Family Member Profiles</h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Saved profiles for 1-tap booking and linking prescriptions:
                </p>
              </div>
              <button
                type="button"
                onClick={() => openFamilyMemberModal()}
                className="min-h-[38px] px-3.5 py-1.5 bg-[#084d3e] hover:bg-[#063f33] text-white text-xs font-bold rounded-xl flex items-center gap-1.5 transition-all cursor-pointer shadow-2xs active:scale-[0.98] shrink-0"
              >
                <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                <span>Add Member</span>
              </button>
            </div>

            {familyMembers.length === 0 ? (
              <div className="p-6 rounded-2xl border border-dashed border-slate-200 bg-white text-center text-xs text-slate-500 space-y-2">
                <Users className="w-8 h-8 text-slate-400 mx-auto" />
                <p className="font-bold text-slate-800">No family member profiles saved yet</p>
                <p className="text-[11px] text-slate-400">Save Father, Mother, Spouse, or Child details to auto-fill bookings.</p>
                <button
                  type="button"
                  onClick={() => openFamilyMemberModal()}
                  className="mt-2 min-h-[38px] px-4 py-2 bg-[#084d3e] text-white text-xs font-bold rounded-xl inline-flex items-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                  <span>Add Family Member</span>
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {familyMembers.map((member) => {
                  const memberAge = member.dateOfBirth ? computedDisplayAge : (member.age || 0);
                  return (
                    <div
                      key={member.id}
                      className="p-4 rounded-2xl border border-slate-200 bg-white shadow-2xs space-y-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <h4 className="text-xs font-extrabold text-slate-900 break-words">{member.name}</h4>
                            <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-teal-100 text-teal-900 border border-teal-200">
                              {member.relationship}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-600 mt-1 font-mono-num">
                            {memberAge > 0 ? `${memberAge} Yrs` : 'Age not set'}
                            {member.gender ? ` • ${member.gender}` : ''}
                            {member.bloodGroup ? ` • ${member.bloodGroup}` : ''}
                          </p>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => openFamilyMemberModal(member)}
                            aria-label={`Edit ${member.name}`}
                            className="w-8 h-8 rounded-lg border border-slate-200 bg-white hover:bg-emerald-50 text-slate-600 hover:text-emerald-800 flex items-center justify-center cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={deletingMemberId === member.id}
                            onClick={() => handleDeleteFamilyMember(member)}
                            aria-label={`Remove ${member.name}`}
                            className="w-8 h-8 rounded-lg border border-rose-200 bg-white hover:bg-rose-50 text-rose-600 flex items-center justify-center cursor-pointer disabled:opacity-60"
                          >
                            {deletingMemberId === member.id ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Trash2 className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                      </div>

                      {(member.allergies || member.medicalHistory) && (
                        <div className="pt-2 border-t border-slate-100 space-y-1 text-[11px]">
                          {member.allergies && (
                            <p className="text-rose-800 break-words">
                              <span className="font-bold">Allergies:</span> {member.allergies}
                            </p>
                          )}
                          {member.medicalHistory && (
                            <p className="text-slate-600 break-words">
                              <span className="font-bold text-slate-700">Notes:</span> {member.medicalHistory}
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* 4. ALLERGIES FULL VIEW */}
        {activeSection === 'allergies' && (
          <div className="bg-white rounded-2xl border border-slate-200/90 p-4 sm:p-5 shadow-2xs space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div>
                <h3 className="text-sm font-extrabold text-slate-900">Drug, Material &amp; Food Allergies</h3>
                <p className="text-xs text-slate-500">Prevent adverse reactions during bedside injections &amp; procedures</p>
              </div>
              {patientUser.allergies && (
                <span className="px-2 py-0.5 rounded-lg text-[10px] font-bold bg-rose-50 text-rose-800 border border-rose-200">
                  Recorded
                </span>
              )}
            </div>

            {isEditingAllergies ? (
              <form onSubmit={handleSaveInlineAllergies} className="space-y-3 pt-1">
                <label className="block text-[11px] font-bold text-slate-600 uppercase tracking-wider">
                  Known Drug &amp; Material Allergies (comma separated)
                </label>
                <textarea
                  rows={3}
                  value={inlineAllergies}
                  onChange={(e) => setInlineAllergies(e.target.value)}
                  placeholder="e.g. Penicillin, Sulfa drugs, Latex, Aspirin"
                  className="w-full p-3.5 bg-slate-50 border border-slate-300 rounded-xl text-xs text-slate-900 font-medium focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                />
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    disabled={isSavingAllergies}
                    onClick={() => {
                      setInlineAllergies(patientUser.allergies || '');
                      setIsEditingAllergies(false);
                    }}
                    className="min-h-[38px] px-3.5 py-1.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSavingAllergies}
                    className="min-h-[38px] px-4 py-1.5 rounded-xl bg-[#084d3e] hover:bg-[#063f33] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                  >
                    {isSavingAllergies && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>Save Allergies</span>
                  </button>
                </div>
              </form>
            ) : (
              <div className="space-y-3">
                <div className="p-4 rounded-xl bg-rose-50/50 border border-rose-200/80 flex items-start justify-between gap-3">
                  <div>
                    <span className="text-[10px] font-bold text-rose-800 uppercase tracking-wider block mb-1">
                      Current Allergy Chart
                    </span>
                    <p className="text-xs font-semibold text-rose-950 leading-relaxed whitespace-normal break-words">
                      {patientUser.allergies ? patientUser.allergies : 'No known drug allergies recorded.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setInlineAllergies(patientUser.allergies || '');
                      setIsEditingAllergies(true);
                    }}
                    className="min-h-[34px] px-3 py-1 rounded-lg border border-rose-200 bg-white hover:bg-rose-50 text-rose-800 text-[11px] font-bold shrink-0 cursor-pointer"
                  >
                    {patientUser.allergies ? 'Edit' : 'Add'}
                  </button>
                </div>

                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-100 text-[11px] text-slate-600 space-y-1">
                  <p className="font-bold text-slate-800">Clinical Safety Advisory</p>
                  <p className="leading-relaxed">
                    Allergies saved here are securely verified by your visiting nurse prior to opening single-use sterile kits or administering injections.
                  </p>
                </div>
              </div>
            )}
          </div>
        )}

        {/* 5. PRESCRIPTIONS FULL VIEW */}
        {activeSection === 'prescriptions' && (
          <div className="space-y-3.5">
            <div className="p-3.5 bg-white rounded-2xl border border-slate-200/80 shadow-2xs flex items-center justify-between gap-3">
              <div>
                <h3 className="text-xs sm:text-sm font-bold text-slate-900">Uploaded Prescriptions</h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Medical orders, doctor slips and dosage instructions:
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  resetUploadModal();
                  setIsUploadDocOpen(true);
                }}
                className="min-h-[38px] px-3.5 py-1.5 bg-[#084d3e] hover:bg-[#063b30] text-white font-bold rounded-xl text-xs flex items-center gap-1.5 shadow-2xs shrink-0 cursor-pointer active:scale-[0.98]"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Upload Prescription</span>
              </button>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs divide-y divide-slate-100 px-4">
              {isLoadingMedicalRecords && prescriptions.length === 0 ? (
                <div className="py-6 flex items-center justify-center gap-2 text-xs text-slate-500">
                  <Loader2 className="w-4 h-4 animate-spin text-emerald-700" />
                  <span>Loading prescriptions from medical chart...</span>
                </div>
              ) : prescriptions.length > 0 ? (
                prescriptions.map((rx) => {
                  const rxTitle = rx.name || rx.medicationName || 'Medical Prescription';
                  const rxMeta = [rx.dosage, rx.frequency].filter(Boolean).join(' • ');
                  const memberBadge =
                    rx.isSelf === false && rx.patientName
                      ? `${rx.patientName}${rx.relationship ? ` (${rx.relationship})` : ''}`
                      : 'Self';

                  return (
                    <div key={rx.id} className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                      <div className="flex items-start gap-3 min-w-0">
                        <div className="w-9 h-9 rounded-xl bg-teal-50 border border-teal-200 flex items-center justify-center text-teal-700 shrink-0 mt-0.5">
                          <FileCheck className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <h5 className="text-xs font-bold text-slate-900 break-words">{rxTitle}</h5>
                            <span
                              className={`px-1.5 py-0.5 rounded text-[10px] font-bold border ${
                                rx.isSelf === false
                                  ? 'bg-sky-50 text-sky-800 border-sky-200'
                                  : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                              }`}
                            >
                              {memberBadge}
                            </span>
                          </div>
                          <p className="text-[10.5px] text-slate-500 mt-0.5 break-words">
                            {rx.doctor || 'Attending Physician'} • {rx.date || 'Uploaded'}
                            {rx.fileName ? ` • ${rx.fileName}` : ''}
                          </p>
                          {(rxMeta || rx.instructions) && (
                            <p className="text-[10.5px] text-slate-600 mt-0.5 break-words">
                              {rxMeta}
                              {rxMeta && rx.instructions ? ' — ' : ''}
                              {rx.instructions || ''}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-center">
                        {rx.fileUrl && (
                          <>
                            <a
                              href={rx.fileUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="min-h-[34px] px-2.5 py-1 border border-teal-200 bg-teal-50/70 hover:bg-teal-100 rounded-lg text-[11px] font-semibold text-teal-800 inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5 text-teal-700" />
                              <span>View</span>
                            </a>
                            <a
                              href={rx.fileUrl}
                              download={rx.fileName || `${rxTitle}.pdf`}
                              className="min-h-[34px] px-2.5 py-1 border border-slate-200 bg-white hover:bg-slate-50 rounded-lg text-[11px] font-semibold text-slate-700 inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Download className="w-3.5 h-3.5 text-teal-600" />
                              <span>Download</span>
                            </a>
                          </>
                        )}
                        <button
                          type="button"
                          disabled={deletingRxId === rx.id}
                          onClick={() => handleDeletePrescription(rx.id)}
                          aria-label={`Delete ${rxTitle}`}
                          className="min-h-[34px] px-2.5 py-1 border border-rose-200 bg-white hover:bg-rose-50 rounded-lg text-[11px] font-semibold text-rose-700 inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
                        >
                          {deletingRxId === rx.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Trash2 className="w-3.5 h-3.5" />
                          )}
                          <span>Delete</span>
                        </button>
                      </div>
                    </div>
                  );
                })
              ) : (
                <div className="py-8 text-center space-y-2">
                  <FileText className="w-8 h-8 text-slate-400 mx-auto" />
                  <p className="text-xs font-semibold text-slate-600">No prescriptions uploaded yet</p>
                  <p className="text-[11px] text-slate-400">
                    Upload prescriptions to store doctor instructions for easy rebooking.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      resetUploadModal();
                      setIsUploadDocOpen(true);
                    }}
                    className="mt-2 min-h-[38px] px-4 py-2 bg-[#084d3e] text-white text-xs font-bold rounded-xl inline-flex items-center gap-1.5"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>Upload First Prescription</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {/* 6. VITALS HISTORY FULL VIEW */}
        {activeSection === 'vitals' && (
          <div className="space-y-4">
            <div className="p-3.5 bg-white rounded-2xl border border-slate-200/80 shadow-2xs flex items-center justify-between gap-3">
              <div>
                <h3 className="text-xs sm:text-sm font-bold text-slate-900">Bedside Vitals History &amp; Trends</h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Clinical blood pressure, heart rate, SpO₂ &amp; temperature readings:
                </p>
              </div>
              <button
                type="button"
                onClick={() => refreshPatientMedicalRecords()}
                disabled={isLoadingMedicalRecords}
                className="min-h-[36px] px-3 py-1.5 bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-700 font-semibold rounded-xl text-xs flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-60 shadow-2xs"
                title="Refresh Vitals"
              >
                <RefreshCw className={`w-3.5 h-3.5 text-emerald-700 ${isLoadingMedicalRecords ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>
            </div>

            {isLoadingMedicalRecords && patientVitals.length === 0 ? (
              <div className="bg-white rounded-2xl border border-slate-200/80 p-8 flex items-center justify-center gap-2 text-xs text-slate-500 shadow-2xs">
                <Loader2 className="w-4 h-4 animate-spin text-emerald-700" />
                <span>Loading vitals history...</span>
              </div>
            ) : patientVitals.length === 0 ? (
              <div className="bg-white rounded-2xl border border-slate-200/80 p-8 text-center space-y-2 shadow-2xs">
                <Activity className="w-8 h-8 text-slate-400 mx-auto" />
                <p className="text-xs font-bold text-slate-800">No visit vitals recorded yet</p>
                <p className="text-[11px] text-slate-500 max-w-sm mx-auto">
                  Bedside vitals logged by your visiting clinician or nurse during active home visits will appear here automatically.
                </p>
              </div>
            ) : (
              (() => {
                const {history,latest}=vitalsHistory(patientVitals);
                const chronological = [...history].reverse();
                const chartW = 360;
                const chartH = 128;
                const padX = 16;
                const padY = 14;
                const usableW = chartW - padX * 2;
                const usableH = chartH - padY * 2;
                const minVal = 40;
                const maxVal = 190;

                const getPt = (val: number | null | undefined, idx: number, total: number) => {
                  if (val == null || isNaN(val)) return null;
                  const clamped = Math.max(minVal, Math.min(maxVal, val));
                  const x = total <= 1 ? chartW / 2 : padX + (idx / (total - 1)) * usableW;
                  const y = padY + (1 - (clamped - minVal) / (maxVal - minVal)) * usableH;
                  return { x, y, val, idx };
                };

                const sysPts = chronological
                  .map((v, i) => getPt(v.bloodPressureSys, i, chronological.length))
                  .filter(Boolean) as { x: number; y: number; val: number; idx: number }[];
                const diaPts = chronological
                  .map((v, i) => getPt(v.bloodPressureDia, i, chronological.length))
                  .filter(Boolean) as { x: number; y: number; val: number; idx: number }[];
                const hrPts = chronological
                  .map((v, i) => getPt(v.heartRate, i, chronological.length))
                  .filter(Boolean) as { x: number; y: number; val: number; idx: number }[];
                const spo2Pts = chronological
                  .map((v, i) => getPt(v.spO2, i, chronological.length))
                  .filter(Boolean) as { x: number; y: number; val: number; idx: number }[];

                const hasChartPoints = sysPts.length > 0 || diaPts.length > 0 || hrPts.length > 0 || spo2Pts.length > 0;

                const formatRecorded = (iso?: string | null) => {
                  if (!iso) return '';
                  try {
                    const d = new Date(iso);
                    return d.toLocaleDateString('en-IN', {
                      day: '2-digit',
                      month: 'short',
                      hour: '2-digit',
                      minute: '2-digit',
                    });
                  } catch {
                    return iso;
                  }
                };

                return (
                  <div className="space-y-4">
                    <section className="rounded-2xl bg-emerald-50 p-3 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-1">
                        <h3 className="text-sm font-bold text-emerald-950">Latest Visit Vitals</h3>
                        {latest && <time className="text-xs text-emerald-900">{formatRecorded(latest.updatedAt || latest.recordedAt)}</time>}
                      </div>
                      {latest ? (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                      <div className="bg-white rounded-2xl border border-slate-200/80 p-3 shadow-2xs">
                        <span className="text-[10px] font-bold text-slate-400 uppercase block">Blood Pressure</span>
                        <span className="text-sm sm:text-base font-extrabold text-emerald-900 font-mono-num">
                          {latest.bloodPressure || (latest.bloodPressureSys ? `${latest.bloodPressureSys}` : '—')}
                        </span>
                        <span className="text-[10px] text-slate-400 ml-1">mmHg</span>
                      </div>
                      <div className="bg-white rounded-2xl border border-slate-200/80 p-3 shadow-2xs">
                        <span className="text-[10px] font-bold text-slate-400 uppercase block">Pulse Rate</span>
                        <span className="text-sm sm:text-base font-extrabold text-rose-700 font-mono-num">
                          {latest.heartRate ?? '—'}
                        </span>
                        <span className="text-[10px] text-slate-400 ml-1">bpm</span>
                      </div>
                      <div className="bg-white rounded-2xl border border-slate-200/80 p-3 shadow-2xs">
                        <span className="text-[10px] font-bold text-slate-400 uppercase block">SpO₂</span>
                        <span className="text-sm sm:text-base font-extrabold text-sky-700 font-mono-num">
                          {latest.spO2 != null ? `${latest.spO2}%` : '—'}
                        </span>
                      </div>
                      <div className="bg-white rounded-2xl border border-slate-200/80 p-3 shadow-2xs">
                        <span className="text-[10px] font-bold text-slate-400 uppercase block">Temperature</span>
                        <span className="text-sm sm:text-base font-extrabold text-amber-700 font-mono-num">
                          {latest.temperatureF != null
                            ? `${latest.temperatureF}°F`
                            : latest.temperatureC != null
                            ? `${latest.temperatureC}°C`
                            : '—'}
                        </span>
                      </div>
                      {latest.glucoseMgDl!=null && <div className="text-xs font-bold">Glucose {latest.glucoseMgDl} mg/dL</div>}
                    </div>
                      ) : <p className="text-xs">No visit vitals recorded yet</p>}
                    </section>

                    {/* Trend SVG Chart */}
                    {hasChartPoints && (
                      <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-2xs space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-semibold text-slate-600">
                          <span className="text-slate-800 font-bold uppercase tracking-wider">
                            Vitals Trend ({chronological.length} {chronological.length === 1 ? 'Reading' : 'Readings'})
                          </span>
                          <div className="flex flex-wrap items-center gap-3">
                            {sysPts.length > 0 && (
                              <span className="inline-flex items-center gap-1">
                                <span className="w-2 h-2 rounded-full bg-emerald-600" />
                                Sys BP
                              </span>
                            )}
                            {diaPts.length > 0 && (
                              <span className="inline-flex items-center gap-1">
                                <span className="w-2 h-2 rounded-full bg-teal-500" />
                                Dia BP
                              </span>
                            )}
                            {hrPts.length > 0 && (
                              <span className="inline-flex items-center gap-1">
                                <span className="w-2 h-2 rounded-full bg-rose-600" />
                                Pulse
                              </span>
                            )}
                            {spo2Pts.length > 0 && (
                              <span className="inline-flex items-center gap-1">
                                <span className="w-2 h-2 rounded-full bg-sky-600" />
                                SpO₂
                              </span>
                            )}
                          </div>
                        </div>

                        <svg
                          viewBox={`0 0 ${chartW} ${chartH}`}
                          className="w-full h-32 overflow-visible"
                          role="img"
                          aria-label="Patient vitals trend chart"
                        >
                          {[60, 90, 120, 150].map((refVal) => {
                            const y = padY + (1 - (refVal - minVal) / (maxVal - minVal)) * usableH;
                            return (
                              <g key={refVal}>
                                <line
                                  x1={padX}
                                  x2={chartW - padX}
                                  y1={y}
                                  y2={y}
                                  stroke="#e2e8f0"
                                  strokeDasharray="3 3"
                                  strokeWidth="1"
                                />
                                <text x={2} y={y + 3} fontSize="8" fill="#94a3b8">
                                  {refVal}
                                </text>
                              </g>
                            );
                          })}

                          {[
                            { pts: sysPts, color: '#059669' },
                            { pts: diaPts, color: '#14b8a6' },
                            { pts: hrPts, color: '#e11d48' },
                            { pts: spo2Pts, color: '#0284c7' },
                          ].map((series, sIdx) => (
                            <g key={sIdx}>
                              {series.pts.length > 1 && (
                                <polyline
                                  fill="none"
                                  stroke={series.color}
                                  strokeWidth="2"
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                  points={series.pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')}
                                />
                              )}
                              {series.pts.map((p) => (
                                <circle
                                  key={p.idx}
                                  cx={p.x}
                                  cy={p.y}
                                  r="3.2"
                                  fill={series.color}
                                  stroke="#ffffff"
                                  strokeWidth="1.2"
                                />
                              ))}
                            </g>
                          ))}
                        </svg>

                        <div className="flex items-center justify-between text-[10px] text-slate-400 font-mono-num">
                          <span>{formatRecorded(chronological[0]?.recordedAt)}</span>
                          {chronological.length > 1 && (
                            <span>{formatRecorded(chronological[chronological.length - 1]?.recordedAt)}</span>
                          )}
                        </div>
                      </div>
                    )}

                    {/* Chronological List */}
                    <div className="divide-y divide-slate-100 bg-white rounded-2xl border border-slate-200/80 px-4 shadow-2xs">
                      {history.map((v) => {
                        const metrics = [
                          v.bloodPressure ? `BP ${v.bloodPressure}` : v.bloodPressureSys ? `BP ${v.bloodPressureSys}` : null,
                          v.heartRate != null ? `HR ${v.heartRate} bpm` : null,
                          v.spO2 != null ? `SpO₂ ${v.spO2}%` : null,
                          v.temperatureF != null
                            ? `Temp ${v.temperatureF}°F`
                            : v.temperatureC != null
                            ? `Temp ${v.temperatureC}°C`
                            : null,
                          v.glucoseMgDl != null ? `Glucose ${v.glucoseMgDl} mg/dL` : null,
                        ].filter(Boolean);

                        return (
                          <div key={v.id} className="py-3 space-y-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[11px] font-bold text-slate-800 font-mono-num">
                                {formatRecorded(v.recordedAt)}
                              </span>
                              {v.bookingId && (
                                <span className="text-[10px] font-mono-num text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded">
                                  Visit #{v.bookingId}
                                </span>
                              )}
                            </div>
                            <p className="text-xs font-semibold text-slate-700 font-mono-num">
                              {metrics.length > 0 ? metrics.join(' • ') : 'Vitals recorded'}
                            </p>
                            {v.notes && (
                              <p className="text-[11px] text-slate-500 leading-snug whitespace-normal break-words">{v.notes}</p>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })()
            )}
          </div>
        )}
      </div>
    </div>
  );
};
