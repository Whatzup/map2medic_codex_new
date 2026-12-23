import React, { useState } from 'react';
import {
  LayoutDashboard,
  ShieldCheck,
  CalendarClock,
  Users,
  Stethoscope,
  MessageSquare,
  ScrollText,
  RefreshCw,
  LogOut,
  Lock,
  Menu,
  X,
  Download,
} from 'lucide-react';
import type { AdminPrincipal, AdminTabKey } from '../../types/admin';

interface AdminLayoutProps {
  admin: AdminPrincipal;
  activeTab: AdminTabKey;
  onSelectTab: (tab: AdminTabKey) => void;
  pendingKycCount?: number;
  needsAttentionCount?: number;
  isDbAvailable: boolean;
  isLoadingDb: boolean;
  dbError?: string | null;
  onRefresh: () => void;
  onOpenSecurity: () => void;
  onSignOut: () => void;
  children: React.ReactNode;
}

interface NavDef {
  key: AdminTabKey;
  label: string;
  permission: string;
  icon: React.ComponentType<{ className?: string }>;
  count?: number;
}

export const AdminLayout: React.FC<AdminLayoutProps> = ({
  admin,
  activeTab,
  onSelectTab,
  pendingKycCount,
  needsAttentionCount,
  isDbAvailable,
  isLoadingDb,
  dbError,
  onRefresh,
  onOpenSecurity,
  onSignOut,
  children,
}) => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const hasPerm = (perm: string) =>
    admin.adminRole === 'super_admin' || admin.permissions.includes(perm);

  const allNavItems: NavDef[] = [
    { key: 'overview', label: 'Overview', permission: 'overview:read', icon: LayoutDashboard },
    {
      key: 'verification',
      label: 'Provider KYC',
      permission: 'providers:read',
      icon: ShieldCheck,
      count: pendingKycCount,
    },
    {
      key: 'bookings',
      label: 'Live Bookings',
      permission: 'bookings:read',
      icon: CalendarClock,
      count: needsAttentionCount,
    },
    { key: 'users', label: 'Users & Staff', permission: 'users:read', icon: Users },
    { key: 'catalog', label: 'Service Catalog', permission: 'catalog:read', icon: Stethoscope },
    { key: 'feedback', label: 'Feedback & QA', permission: 'feedback:read', icon: MessageSquare },
    {key:'operations',label:'Operations',permission:'bookings:write',icon:LayoutDashboard},
    { key: 'finance', label:'Finance',permission:'payouts:approve',icon:ScrollText },
    { key: 'audit', label: 'Audit Logs', permission: 'audit_logs:read', icon: ScrollText },
  ];
  const navItems = allNavItems.filter((item) => hasPerm(item.permission));

  const currentNav = navItems.find((n) => n.key === activeTab) || navItems[0];
  const dbHealthy = !dbError && (isDbAvailable || isLoadingDb);

  const renderSidebarBody = (onItemChosen?: () => void) => (
    <div className="flex flex-col h-full bg-white">
      <div className="h-14 px-5 border-b border-slate-200 flex items-center gap-3 shrink-0">
        <div className="w-8 h-8 rounded-lg bg-[#084d3e] text-white flex items-center justify-center font-extrabold text-xs shrink-0">
          M2
        </div>
        <div className="min-w-0">
          <p className="text-sm font-extrabold font-heading text-slate-900 truncate">Map2Medic</p>
          <p className="text-[11px] font-semibold text-slate-500 truncate">Governance Console</p>
        </div>
      </div>

      <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto" aria-label="Admin Navigation">
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => {
                onSelectTab(item.key);
                onItemChosen?.();
              }}
              className={`w-full min-h-[42px] px-3 py-2 rounded-lg text-sm font-semibold flex items-center justify-between gap-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                isActive
                  ? 'bg-[#084d3e] text-white'
                  : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-white' : 'text-slate-500'}`} />
                <span className="truncate">{item.label}</span>
              </span>
              {typeof item.count === 'number' && item.count > 0 && (
                <span
                  className={`font-mono-num text-xs font-bold shrink-0 ${
                    isActive ? 'text-emerald-200' : 'text-amber-700'
                  }`}
                >
                  {item.count}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="p-4 border-t border-slate-200 space-y-3 shrink-0">
        <div className="space-y-0.5 min-w-0">
          <p className="text-xs font-bold text-slate-900 truncate">{admin.name}</p>
          <p className="text-[11px] text-slate-500 truncate">
            {admin.adminRole.replace(/_/g, ' ')}
            {admin.is2faEnabled && (
              <>
                {' · '}
                <span className="text-emerald-700 font-semibold">2FA On</span>
              </>
            )}
          </p>
        </div>

        <button
          type="button"
          onClick={onSignOut}
          className="w-full min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-rose-50 hover:border-rose-200 hover:text-rose-700 text-xs font-semibold text-slate-700 flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
        >
          <LogOut className="w-3.5 h-3.5 shrink-0" />
          <span>Sign Out</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen w-full bg-[#f8fafc] text-slate-900 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex w-64 shrink-0 border-r border-slate-200 flex-col sticky top-0 h-screen">
        {renderSidebarBody()}
      </aside>

      {/* Mobile / Tablet Drawer Sidebar */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-64 max-w-[85vw] h-full border-r border-slate-200 shadow-xl z-10 flex flex-col">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              className="absolute right-3 top-3 min-w-[34px] min-h-[34px] rounded-lg border border-slate-200 flex items-center justify-center text-slate-500 hover:text-slate-900 bg-white cursor-pointer"
              aria-label="Close navigation"
            >
              <X className="w-4 h-4" />
            </button>
            {renderSidebarBody(() => setMobileMenuOpen(false))}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-14 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden min-w-[40px] min-h-[40px] rounded-lg border border-slate-200 flex items-center justify-center text-slate-700 hover:bg-slate-50 cursor-pointer shrink-0"
              aria-label="Open navigation"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0 truncate">
              <span className="text-slate-400 font-medium hidden sm:inline">Map2Medic Governance</span>
              <span className="text-slate-300 hidden sm:inline">/</span>
              <span className="font-extrabold font-heading text-slate-900 truncate">
                {currentNav?.label || 'Console'}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span
              className={`hidden md:inline text-xs font-semibold whitespace-nowrap ${
                dbHealthy ? 'text-emerald-700' : 'text-rose-700'
              }`}
            >
              {dbError || (!isLoadingDb && !isDbAvailable)
                ? 'MySQL Unavailable'
                : isLoadingDb && !isDbAvailable
                ? 'Connecting MySQL…'
                : 'MySQL Live'}
            </span>

            <button
              type="button"
              onClick={onOpenSecurity}
              className="min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Lock className="w-3.5 h-3.5 text-slate-500" />
              <span>Access &amp; Role</span>
            </button>

            <button
              type="button"
              onClick={onRefresh}
              disabled={isLoadingDb}
              className="min-h-[38px] px-3 py-1.5 rounded-lg bg-[#084d3e] hover:bg-[#063f33] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoadingDb ? 'animate-spin' : ''}`} />
              <span>Sync</span>
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
};
