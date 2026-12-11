import React from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Activity,
  Compass,
  Home,
  Library,
  Moon,
  ShieldCheck,
  Sliders,
  Sparkles,
  Sun,
  User,
  Wand2,
} from 'lucide-react';
import CadenceLogoBadge from './CadenceLogoBadge';
import UserAvatar from './UserAvatar';

const DESKTOP_LINKS = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'create', label: 'Create', icon: Sparkles },
  { id: 'explore', label: 'Explore', icon: Compass },
  { id: 'library', label: 'Library', icon: Library },
  { id: 'dna', label: 'Music DNA', icon: Activity },
  { id: 'studio', label: 'Studio', icon: Sliders },
];

const MOBILE_LINKS = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'create', label: 'Create', icon: Sparkles },
  { id: 'studio', label: 'Studio', icon: Sliders },
  { id: 'library', label: 'Library', icon: Library },
  { id: 'profile', label: 'Profile', icon: User },
];

export default function Navbar({
  user,
  activeTab,
  onSelectTab,
  onSurpriseMe,
  hasTrackInPlayer,
  theme = 'dark',
  onToggleTheme,
}) {
  const isLight = theme === 'light';
  const isAdmin = Boolean(user?.is_admin || user?.role === 'admin');
  const visibleDesktopLinks = isAdmin
    ? [...DESKTOP_LINKS, { id: 'monitor', label: 'Monitor', icon: ShieldCheck }]
    : DESKTOP_LINKS;

  return (
    <>
      {/* Desktop Top Navigation */}
      <header
        className={`sticky top-0 z-40 border-b backdrop-blur-md transition-colors duration-200 ${
          isLight
            ? 'border-[#DCE3ED] bg-[#F5F7FB]/95'
            : 'border-[#1E293B] bg-[#050914]/92'
        }`}
      >
        <div className="mx-auto flex w-full max-w-[1400px] items-center justify-between gap-4 px-4 py-3.5 sm:px-6 lg:px-8">
          {/* Brand */}
          <button
            type="button"
            onClick={() => onSelectTab('home')}
            className="flex shrink-0 items-center gap-3 text-left group"
          >
            <CadenceLogoBadge theme={theme} size="md" shape="rounded" />
            <div>
              <span className="c-text block font-display text-sm font-bold tracking-wider xl:text-base whitespace-nowrap">
                Cadence
              </span>
              <span className="c-text-muted hidden 2xl:block text-[10px] tracking-widest uppercase whitespace-nowrap">
                Feel the Music. Create Your Universe.
              </span>
            </div>
          </button>

          {/* Centered Glass Navigation Pills */}
          <nav
            className={`hidden lg:flex shrink-0 items-center gap-1 xl:gap-1.5 rounded-full border p-1.5 backdrop-blur-md transition-colors ${
              isLight
                ? 'border-[#DCE3ED] bg-[#FFFFFF]/95 shadow-[0_6px_24px_rgba(15,23,42,0.06)]'
                : 'border-[#1E293B] bg-[#0B1220]/90 shadow-[0_4px_24px_rgba(2,6,18,0.55)]'
            }`}
          >
            {visibleDesktopLinks.map(({ id, label, icon: Icon }) => {
              const active = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => onSelectTab(id)}
                  className={`relative flex items-center gap-1.5 rounded-full px-2.5 xl:px-3.5 2xl:px-4 py-2 text-[11px] xl:text-xs font-semibold whitespace-nowrap transition-colors ${
                    active
                      ? isLight
                        ? 'text-white'
                        : 'text-[#050914]'
                      : isLight
                      ? 'text-[#374151] hover:text-[#111827]'
                      : 'text-[#CBD5E1] hover:text-[#F8FAFC]'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="desktop-nav-pill"
                      transition={{ type: 'spring', stiffness: 380, damping: 30 }}
                      className={`absolute inset-0 rounded-full ${
                        isLight
                          ? 'bg-[#2B4C38] shadow-[0_4px_14px_rgba(43,76,56,0.28)]'
                          : 'bg-[#9CC98E] shadow-[0_4px_18px_rgba(156,201,142,0.35)]'
                      }`}
                    />
                  )}
                  <Icon className="relative z-10 h-3.5 w-3.5 shrink-0" />
                  <span className="relative z-10">{label}</span>
                </button>
              );
            })}
          </nav>

          {/* Right Quick Actions: Theme Toggle Icon (Left of Surprise Me) -> Surprise Me -> Avatar */}
          <div className="flex shrink-0 items-center gap-2.5 xl:gap-3">
            {onToggleTheme && (
              <button
                type="button"
                onClick={(e) => onToggleTheme(e)}
                aria-label={isLight ? 'Switch to dark mode' : 'Switch to light mode'}
                title={isLight ? 'Light mode active — switch to dark mode' : 'Dark mode active — switch to light mode'}
                className={`relative flex h-9 w-9 items-center justify-center overflow-hidden rounded-full border transition-all duration-300 hover:scale-105 active:scale-95 ${
                  isLight
                    ? 'border-[#2B4C38]/20 bg-[#FAF8F2] text-[#D97706] shadow-[0_4px_14px_rgba(32,52,38,0.08)] hover:bg-[#EFECE2]'
                    : 'border-[#9CC98E]/25 bg-[#122419] text-[#A8D59C] shadow-[0_4px_14px_rgba(3,10,6,0.45)] hover:border-[#9CC98E]/55 hover:bg-[#193323]'
                }`}
              >
                <AnimatePresence mode="wait" initial={false}>
                  <motion.span
                    key={isLight ? 'sun' : 'moon'}
                    initial={{ rotate: -65, scale: 0.6, opacity: 0 }}
                    animate={{ rotate: 0, scale: 1, opacity: 1 }}
                    exit={{ rotate: 65, scale: 0.6, opacity: 0 }}
                    transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
                    className="flex items-center justify-center"
                  >
                    {isLight ? (
                      <Sun className="h-4 w-4" />
                    ) : (
                      <Moon className="h-4 w-4" />
                    )}
                  </motion.span>
                </AnimatePresence>
              </button>
            )}

            <button
              type="button"
              onClick={onSurpriseMe}
              className={`inline-flex items-center justify-center gap-2 rounded-full px-3 xl:px-4 py-2 text-xs font-semibold active:scale-[0.98] transition-all duration-200 whitespace-nowrap ${
                isLight
                  ? 'bg-[#BED7B0] text-[#1A2D21] border border-[#2B4C38]/15 hover:bg-[#B0CE9F] shadow-[0_4px_16px_rgba(43,76,56,0.14)]'
                  : 'bg-[#9CC98E] text-[#0B160F] hover:brightness-105 shadow-[0_6px_20px_rgba(156,201,142,0.25)]'
              }`}
              title="Generate an unexpected AI track combination"
            >
              <Wand2 className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden xl:inline">Surprise Me</span>
            </button>

            <button
              type="button"
              onClick={() => onSelectTab('profile')}
              className={`flex items-center justify-center rounded-full p-0.5 border-2 transition ${
                activeTab === 'profile'
                  ? isLight
                    ? 'border-[#2B4C38] shadow-[0_0_12px_rgba(43,76,56,0.3)]'
                    : 'border-[#9CC98E] shadow-[0_0_16px_rgba(156,201,142,0.4)]'
                  : isLight
                  ? 'border-[#2B4C38]/25 hover:border-[#2B4C38]/60'
                  : 'border-[#9CC98E]/25 hover:border-[#9CC98E]/70'
              }`}
              aria-label="Open Profile"
              title="Profile & Settings"
            >
              <UserAvatar user={user} size="sm" />
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Floating Bottom Navigation */}
      <nav
        className={`fixed left-3 right-3 z-40 lg:hidden transition-all ${
          hasTrackInPlayer ? 'bottom-2' : 'bottom-4'
        }`}
      >
        <div
          className={`mx-auto flex max-w-lg items-center justify-around rounded-full border px-3 py-2 backdrop-blur-md ${
            isLight
              ? 'border-[#2B4C38]/18 bg-[#FAF8F2]/95 shadow-[0_12px_32px_rgba(32,52,38,0.16)]'
              : 'border-[#9CC98E]/25 bg-[#102117]/95 shadow-[0_12px_36px_rgba(0,0,0,0.85)]'
          }`}
        >
          {MOBILE_LINKS.map(({ id, label, icon: Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => onSelectTab(id)}
                className={`relative flex flex-col items-center gap-1 rounded-full px-3 py-1.5 text-[11px] font-medium transition ${
                  active
                    ? isLight
                      ? 'text-white keep-light-text'
                      : 'text-[#0B160F]'
                    : isLight
                    ? 'text-[#5A6B5E]'
                    : 'text-[#9EB3A3]'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="mobile-nav-pill"
                    className={`absolute inset-0 rounded-full ${
                      isLight ? 'bg-[#2B4C38]' : 'bg-[#9CC98E]'
                    }`}
                  />
                )}
                <Icon className="relative z-10 h-4 w-4" />
                <span className="relative z-10">{label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </>
  );
}
