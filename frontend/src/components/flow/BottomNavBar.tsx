import React from 'react';
import { Home, Calendar, ClipboardList, User } from 'lucide-react';

interface BottomNavBarProps {
  activeTab?: 'home' | 'book' | 'orders' | 'profile';
  onTabChange?: (tab: 'home' | 'book' | 'orders' | 'profile') => void;
  badgeCount?: number;
}

export const BottomNavBar: React.FC<BottomNavBarProps> = ({
  activeTab = 'home',
  onTabChange,
  badgeCount = 0
}) => {
  interface TabItem {
    id: 'home' | 'book' | 'orders' | 'profile';
    label: string;
    icon: React.ElementType;
    badge?: number;
  }

  const tabs: TabItem[] = [
    { id: 'home', label: 'Home', icon: Home },
    { id: 'book', label: 'Book Visit', icon: Calendar, badge: badgeCount },
    { id: 'orders', label: 'My Bookings', icon: ClipboardList },
    { id: 'profile', label: 'My Profile', icon: User },
  ];

  return (
    <nav className="fixed bottom-0 inset-x-0 max-w-5xl mx-auto z-40 bg-white/95 backdrop-blur-md border-t border-slate-200/80 px-2 py-1 pb-safe flex items-center justify-around select-none shrink-0 shadow-[0_-4px_20px_-6px_rgba(15,23,42,0.08)]">
      {tabs.map((tab) => {
        const Icon = tab.icon;
        const isActive = activeTab === tab.id;
        return (
          <button
            key={tab.id}
            type="button"
            onClick={() => onTabChange?.(tab.id)}
            className={`flex-1 max-w-[120px] flex flex-col items-center justify-center min-h-[44px] py-1 px-2 rounded-xl relative transition-all duration-200 ease-out active:scale-[0.97] cursor-pointer ${
              isActive ? 'text-teal-800 bg-teal-50/70' : 'text-slate-500 hover:text-slate-700'
            }`}
          >
            <div className="relative">
              <Icon className={`w-5 h-5 ${isActive ? 'stroke-[2.4px] text-teal-800' : 'stroke-[1.75px]'}`} />
              {Boolean(tab.badge && tab.badge > 0) && (
                <span className="font-mono-num absolute -top-1.5 -right-2.5 bg-teal-700 text-white text-[9px] font-bold rounded-full min-w-[16px] h-4 px-1 flex items-center justify-center shadow-2xs">
                  {tab.badge}
                </span>
              )}
            </div>
            <span
              className={`text-[10px] mt-0.5 leading-tight text-center ${
                isActive ? 'font-bold text-teal-800' : 'font-medium text-slate-500'
              }`}
            >
              {tab.label}
            </span>
          </button>
        );
      })}
    </nav>
  );
};
