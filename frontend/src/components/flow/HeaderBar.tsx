import React from 'react';
import { MapPin, Phone, ChevronDown } from 'lucide-react';
import { useAuth,useAddresses } from '../../context/DomainContexts';

interface HeaderBarProps {
  currentAddress?: string;
  onAddressClick?: () => void;
  onCallSupportClick?: () => void;
  compact?: boolean;
}

export const HeaderBar: React.FC<HeaderBarProps> = ({
  currentAddress,
  onAddressClick,
  onCallSupportClick,
}) => {
  const {isLoggedIn,openAuthModal}=useAuth();
  const {selectedAddress,deliveryAddress}=useAddresses();

  const activeAddressText = currentAddress || selectedAddress?.address || deliveryAddress;
  const activeLabel = selectedAddress?.label || 'HOME';

  const handleHeaderLocationClick = () => {
    if (!isLoggedIn) {
      openAuthModal('patient', 'login');
      return;
    }
    if (onAddressClick) {
      onAddressClick();
    }
  };

  return (
    <header className="sticky top-0 z-30 px-3 sm:px-5 py-2 bg-white/90 backdrop-blur-md border-b border-slate-200/70 flex items-center justify-between gap-2 select-none">
      {/* Left: Delivery Location */}
      <button
        type="button"
        onClick={handleHeaderLocationClick}
        className="flex items-center gap-2.5 cursor-pointer hover:opacity-85 active:scale-[0.98] transition-all duration-200 ease-out min-h-[44px] max-w-[66%] text-left"
      >
        <div className="w-9 h-9 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center shrink-0 border border-teal-200/60">
          <MapPin className="w-4 h-4 text-teal-700" />
        </div>
        <div className="flex flex-col min-w-0">
          <div className="flex items-center gap-1 font-bold text-slate-900 text-xs tracking-tight">
            <span className="uppercase">{activeLabel}</span>
            <ChevronDown className="w-3.5 h-3.5 text-slate-500 shrink-0" />
          </div>
          <span className="text-[11px] text-slate-500 truncate">
            {activeAddressText || 'Select delivery address'}
          </span>
        </div>
      </button>

      {/* Right: 1-800-MAP2MEDIC Hotline */}
      <button
        type="button"
        onClick={onCallSupportClick}
        className="flex items-center gap-2 px-3 min-h-[40px] rounded-xl bg-teal-50 hover:bg-teal-100 text-teal-900 border border-teal-200/70 text-[11px] font-bold transition-all duration-200 ease-out active:scale-[0.97] shrink-0 cursor-pointer"
        title="Call 1-800-MAP2MEDIC"
      >
        <div className="w-6 h-6 rounded-lg bg-teal-700 text-white flex items-center justify-center shrink-0">
          <Phone className="w-3 h-3" />
        </div>
        <div className="flex flex-col text-left leading-none">
          <span className="text-[9px] font-medium text-teal-700">24/7 Care</span>
          <span className="text-[10px] font-bold tracking-tight mt-0.5">MAP2MEDIC</span>
        </div>
      </button>
    </header>
  );
};
