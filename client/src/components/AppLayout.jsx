import { BookOpen, Home, Map, MapPin, Store, UserCog } from 'lucide-react';
import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import krishiAiPhoto from '../assets/krishi-ai-avatar.jpg';
import { useApp } from '../context/AppContext.jsx';
import KrishiAIModal from './KrishiAIModal.jsx';
import LanguageSwitcherPill from './LanguageSwitcherPill.jsx';
import LeafPulseLogo from './LeafPulseLogo.jsx';
import ProfileSettingsModal from './ProfileSettingsModal.jsx';

export default function AppLayout() {
  const { farmer, t } = useApp();
  const location = useLocation();
  const [krishiAiOpen, setKrishiAiOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const NAV_ITEMS = [
    { to: '/app/home', label: t('nav.home'), icon: Home },
    { to: '/app/market', label: t('nav.market'), icon: Store },
    { to: '/app/plot', label: t('nav.plot'), icon: Map },
    { to: '/app/guide', label: t('nav.guide'), icon: BookOpen },
  ];

  const activeNav = NAV_ITEMS.find((item) => location.pathname.startsWith(item.to)) || NAV_ITEMS[0];
  const locationLabel = [farmer?.village, farmer?.district, farmer?.state].filter(Boolean).join(', ');

  return (
    <div className="min-h-screen w-full bg-[#F7F8F4] text-[#111827] flex">
      {/* Desktop Left Navigation Sidebar (Web App) */}
      <aside
        aria-label="Desktop navigation"
        className="hidden md:flex md:w-64 lg:w-72 shrink-0 flex-col justify-between bg-[#FFFFFF] border-r border-[#E3E6DE] sticky top-0 h-screen p-4"
      >
        <div className="flex flex-col gap-5">
          <div className="flex items-center gap-2.5 px-2 pb-4 border-b border-[#EEF0EA]">
            <LeafPulseLogo size={36} />
            <div className="min-w-0">
              <p className="text-base font-bold tracking-tight text-[#1B5E20] leading-tight">
                KrishiPulse
              </p>
              <p className="text-[11px] text-[#4B5563] truncate">{t('splash.tagline')}</p>
            </div>
          </div>

          <nav className="flex flex-col gap-1">
            {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
              <NavLink
                key={to}
                to={to}
                className={({ isActive }) =>
                  `flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm transition-colors ${
                    isActive
                      ? 'bg-[#E8F5E9] text-[#1B5E20] font-semibold'
                      : 'text-[#4B5563] hover:bg-[#F7F8F4] hover:text-[#111827] font-medium'
                  }`
                }
              >
                {({ isActive }) => (
                  <>
                    <Icon className="w-[18px] h-[18px] shrink-0" strokeWidth={isActive ? 2.3 : 1.8} />
                    <span className="truncate">{label}</span>
                  </>
                )}
              </NavLink>
            ))}
          </nav>
        </div>

        <div className="flex flex-col gap-3">
          {(locationLabel || farmer?.name || farmer?.phone) && (
            <button
              type="button"
              onClick={() => setProfileOpen(true)}
              aria-label={t('profile.modalTitle')}
              className="w-full text-left rounded-xl bg-[#F7F8F4] border border-[#E3E6DE] hover:border-[#1B5E20] hover:bg-[#F1F6F1] p-3 text-xs transition-colors cursor-pointer"
            >
              <div className="flex items-center justify-between gap-2">
                <p className="font-bold text-[#111827] truncate">
                  {farmer?.name || farmer?.phone || 'Farmer'}
                </p>
                <div className="flex items-center gap-1.5 shrink-0">
                  {farmer?.acres != null && (
                    <span className="px-2 py-0.5 rounded-full bg-[#FFFFFF] border border-[#E3E6DE] text-[10px] font-bold text-[#1B5E20] kp-tabular">
                      {farmer.acres} {t('common.acresShort')}
                    </span>
                  )}
                  <UserCog className="w-3.5 h-3.5 text-[#1B5E20]" />
                </div>
              </div>
              {locationLabel && (
                <p className="text-[#4B5563] mt-1 flex items-center gap-1 truncate">
                  <MapPin className="w-3.5 h-3.5 text-[#1B5E20] shrink-0" />
                  <span className="truncate">{locationLabel}</span>
                </p>
              )}
              {(farmer?.soilType || farmer?.irrigationType) && (
                <p className="text-[10px] font-medium text-[#1B5E20] mt-1 truncate">
                  {[farmer.soilType, farmer.irrigationType].filter(Boolean).join(' • ')}
                </p>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={() => setKrishiAiOpen(true)}
            className="w-full p-3 rounded-xl bg-[#FFFFFF] border border-[#C8E6C9] hover:border-[#1B5E20] hover:bg-[#F7FBF8] flex flex-col items-start gap-1.5 transition-colors cursor-pointer"
          >
            <img
              src={krishiAiPhoto}
              alt={t('krishiAi.title')}
              className="h-8 w-auto object-contain"
            />
            <p className="text-[11px] font-medium text-[#4B5563] leading-snug text-left">
              {t('krishiAi.subtitle')}
            </p>
          </button>
        </div>
      </aside>

      {/* Main Responsive Workspace */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Persistent Top Header Bar */}
        <header className="sticky top-0 z-30 bg-[#FFFFFF] border-b border-[#E3E6DE] px-3.5 md:px-6 py-2.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0 md:hidden">
            <LeafPulseLogo size={30} />
            <span className="text-sm font-bold tracking-tight text-[#1B5E20] truncate">
              KrishiPulse
            </span>
          </div>

          <div className="hidden md:flex items-center gap-3 min-w-0">
            <h1 className="text-base font-bold tracking-tight text-[#111827] truncate">
              {activeNav.label}
            </h1>
            {locationLabel && (
              <span className="px-2.5 py-0.5 rounded-full bg-[#F7F8F4] border border-[#E3E6DE] text-xs font-medium text-[#4B5563] inline-flex items-center gap-1 truncate">
                <MapPin className="w-3 h-3 text-[#1B5E20] shrink-0" />
                <span className="truncate">{locationLabel}</span>
              </span>
            )}
            <span
              className={`inline-flex items-center gap-1.5 text-[11px] font-semibold ${
                isOnline ? 'text-[#1B5E20]' : 'text-[#D84315]'
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  isOnline ? 'bg-[#1B5E20]' : 'bg-[#D84315]'
                }`}
              />
              {isOnline ? 'Live' : 'Offline'}
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <LanguageSwitcherPill compact />

            <button
              type="button"
              onClick={() => setKrishiAiOpen(true)}
              aria-label={t('krishiAi.title')}
              className="px-2.5 py-1 rounded-full bg-[#FFFFFF] border border-[#1B5E20] hover:bg-[#E8F5E9] flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <img
                src={krishiAiPhoto}
                alt={t('krishiAi.title')}
                className="h-5 md:h-6 w-auto object-contain"
              />
            </button>

            <button
              type="button"
              onClick={() => setProfileOpen(true)}
              aria-label={t('profile.modalTitle')}
              className="h-8 md:h-9 px-2.5 rounded-full bg-[#F7F8F4] border border-[#E3E6DE] hover:border-[#1B5E20] hover:bg-[#E8F5E9] text-[#1B5E20] flex items-center gap-1.5 text-xs font-semibold transition-colors cursor-pointer"
            >
              <UserCog className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline max-w-[100px] truncate">
                {farmer?.name ? farmer.name.split(/\s+/)[0] : t('profile.buttonLabel')}
              </span>
            </button>
          </div>
        </header>

        <main className="flex-1 w-full max-w-[1200px] mx-auto pb-24 md:pb-8 overflow-x-hidden">
          <Outlet />
        </main>
      </div>

      {/* 4-Tab Bottom Navigation (Mobile only) */}
      <nav
        aria-label="Primary navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 bg-[#FFFFFF] border-t border-[#E5E7EB] z-30"
      >
        <div className="grid grid-cols-4 max-w-[480px] mx-auto px-2 py-2">
          {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              className={({ isActive }) =>
                `flex flex-col items-center justify-center gap-1 py-1 rounded-xl transition-colors ${
                  isActive ? 'text-[#1B5E20]' : 'text-[#4B5563] hover:text-[#111827]'
                }`
              }
            >
              {({ isActive }) => (
                <>
                  <span
                    className={`flex items-center justify-center w-14 h-8 rounded-full transition-colors ${
                      isActive ? 'bg-[#E8F5E9]' : 'bg-transparent'
                    }`}
                  >
                    <Icon className="w-5 h-5" strokeWidth={isActive ? 2.3 : 1.8} />
                  </span>
                  <span
                    className={`text-[11px] leading-none ${
                      isActive ? 'font-semibold text-[#1B5E20]' : 'font-medium'
                    }`}
                  >
                    {label}
                  </span>
                </>
              )}
            </NavLink>
          ))}
        </div>
      </nav>

      <KrishiAIModal open={krishiAiOpen} onClose={() => setKrishiAiOpen(false)} />
      <ProfileSettingsModal open={profileOpen} onClose={() => setProfileOpen(false)} />
    </div>
  );
}
