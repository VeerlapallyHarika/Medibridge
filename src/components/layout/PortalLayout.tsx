import { useCallback, useEffect, useMemo, useState } from 'react';
import { matchPath, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import type { LucideIcon } from 'lucide-react';
import { LogOut, Menu, PanelLeftClose } from 'lucide-react';
import { BrandLogo } from '@/components/common/BrandLogo';
import { Badge } from '@/components/ui/badge';
import { PortalNavigationContext } from '@/components/layout/PortalNavContext';
import { PortalUserMenu } from '@/components/layout/PortalUserMenu';
import { useAuth } from '@/contexts/AuthContext';
import { cn, getInitials } from '@/lib/utils';

export interface PortalNavItem {
  label: string;
  to: string;
  icon: LucideIcon;
  end?: boolean;
}

interface PortalLayoutProps {
  portalTitle: string;
  roleLabel: string;
  navItems: PortalNavItem[];
  settingsPath: string;
}

function RailTooltip({ label }: { label: string }) {
  return (
    <span
      role="tooltip"
      className="pointer-events-none invisible absolute left-full top-1/2 z-40 ml-3 -translate-y-1/2 whitespace-nowrap rounded-lg bg-navy-900 px-2.5 py-1.5 text-xs font-medium text-white opacity-0 shadow-elevated transition-all duration-150 group-hover:visible group-hover:opacity-100 group-focus-visible:visible group-focus-visible:opacity-100"
    >
      {label}
    </span>
  );
}

export function PortalLayout({
  portalTitle,
  roleLabel,
  navItems,
  settingsPath,
}: PortalLayoutProps) {
  const [expanded, setExpanded] = useState(false);
  const [focusedItemTo, setFocusedItemTo] = useState<string | null>(null);
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const fullScreenOutlet = location.pathname.startsWith('/patient/assistant');

  const closeNavigation = useCallback(() => {
    setExpanded(false);
    setFocusedItemTo(null);
  }, []);

  const openNavigation = useCallback(() => {
    setFocusedItemTo(null);
    setExpanded(true);
  }, []);

  const handleRailIconClick = useCallback((to: string) => {
    setFocusedItemTo(to);
    setExpanded(true);
  }, []);

  const homePath = navItems[0]?.to ?? '/';

  const activePageLabel = useMemo(() => {
    const matched = navItems.find((item) =>
      Boolean(matchPath({ path: item.to, end: item.end ?? false }, location.pathname)),
    );
    return matched?.label ?? portalTitle;
  }, [navItems, location.pathname, portalTitle]);

  useEffect(() => {
    setExpanded(false);
    setFocusedItemTo(null);
  }, [location.pathname]);

  useEffect(() => {
    if (!expanded) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        closeNavigation();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [expanded, closeNavigation]);

  const handleLogout = async () => {
    closeNavigation();
    await logout();
    navigate('/login');
  };

  return (
    <PortalNavigationContext.Provider value={{ openNavigation }}>
      <div className="flex h-dvh w-full max-w-full overflow-hidden bg-background">
        {/* Default collapsed icon-only navigation rail (tablet & desktop) */}
        <aside
          aria-label={`${portalTitle} navigation rail`}
          className="relative z-30 hidden h-full w-[68px] shrink-0 flex-col items-center border-r border-border/80 bg-white py-3 md:flex"
        >
          {/* Compact logo mark */}
          <button
            type="button"
            onClick={openNavigation}
            aria-label="Expand navigation sidebar"
            className="group relative mb-4 flex h-10 w-10 items-center justify-center rounded-xl bg-clinical-gradient text-white shadow-soft transition-transform hover:scale-[1.03] focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-500"
          >
            <svg
              viewBox="0 0 24 24"
              className="h-5 w-5"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M12 5v14" />
              <path d="M5 12h14" />
              <circle cx="12" cy="12" r="9" opacity="0.35" />
            </svg>
            <RailTooltip label="Expand menu" />
          </button>

          {/* Icon-only nav items */}
          <nav aria-label={`${portalTitle} quick icons`} className="flex w-full flex-1 flex-col items-center gap-1.5 overflow-y-visible px-2">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = Boolean(
                matchPath({ path: item.to, end: item.end ?? false }, location.pathname),
              );
              return (
                <button
                  key={item.to}
                  type="button"
                  onClick={() => handleRailIconClick(item.to)}
                  aria-label={item.label}
                  aria-current={isActive ? 'page' : undefined}
                  className={cn(
                    'group relative flex h-10 w-10 items-center justify-center rounded-xl transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-500',
                    isActive
                      ? 'bg-teal-50 text-teal-700 ring-1 ring-teal-200/80'
                      : 'text-navy-600 hover:bg-slate-100 hover:text-navy-900',
                  )}
                >
                  {isActive && (
                    <span
                      className="absolute -left-2 bottom-2 top-2 w-[3px] rounded-r-full bg-teal-600"
                      aria-hidden="true"
                    />
                  )}
                  <Icon className="h-[19px] w-[19px]" aria-hidden="true" />
                  <RailTooltip label={item.label} />
                </button>
              );
            })}
          </nav>

          {/* Bottom profile & sign-out icon controls */}
          <div className="mt-2 flex w-full flex-col items-center gap-2 border-t border-border/70 px-2 pt-3">
            <button
              type="button"
              onClick={openNavigation}
              aria-label={user?.fullName ? `Account: ${user.fullName}` : 'Account menu'}
              className="group relative flex h-9 w-9 items-center justify-center rounded-full bg-navy-900 text-xs font-semibold text-white transition-colors hover:bg-navy-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-500"
            >
              {getInitials(user?.fullName)}
              <RailTooltip label={user?.fullName || 'Account'} />
            </button>

            <button
              type="button"
              onClick={() => void handleLogout()}
              aria-label="Sign Out"
              className="group relative flex h-9 w-9 items-center justify-center rounded-xl text-navy-600 transition-colors hover:bg-red-50 hover:text-red-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-400"
            >
              <LogOut className="h-[18px] w-[18px]" aria-hidden="true" />
              <RailTooltip label="Sign Out" />
            </button>
          </div>
        </aside>

        {/* Expanded overlay sidebar (slides out over page, never shifts content) */}
        <div
          className={cn(
            'fixed inset-0 z-50 flex transition-opacity duration-200',
            expanded ? 'pointer-events-auto opacity-100' : 'pointer-events-none opacity-0',
          )}
          role="dialog"
          aria-modal={expanded}
          aria-hidden={!expanded}
          aria-label={`${portalTitle} expanded navigation`}
        >
          {/* Subtle backdrop */}
          <button
            type="button"
            tabIndex={expanded ? 0 : -1}
            className="fixed inset-0 bg-navy-950/30 backdrop-blur-[1px]"
            aria-label="Collapse navigation sidebar"
            onClick={closeNavigation}
          />

          {/* Expanded sidebar panel */}
          <aside
            className={cn(
              'relative z-10 flex h-full min-h-0 w-[272px] max-w-[85vw] flex-col overflow-hidden border-r border-border bg-white shadow-elevated transition-transform duration-200 ease-out',
              expanded ? 'translate-x-0' : '-translate-x-full',
            )}
          >
            <div className="flex h-16 shrink-0 items-center justify-between border-b border-border/80 px-4">
              <div onClick={closeNavigation}>
                <BrandLogo to={homePath} />
              </div>
              <button
                type="button"
                tabIndex={expanded ? 0 : -1}
                onClick={closeNavigation}
                className="rounded-lg p-1.5 text-muted-foreground transition-colors hover:bg-slate-100 hover:text-navy-900"
                aria-label="Collapse navigation sidebar"
                title="Collapse sidebar"
              >
                <PanelLeftClose className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <div className="flex shrink-0 items-center justify-between border-b border-border/60 px-4 py-2.5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                {portalTitle}
              </p>
              <Badge
                variant="secondary"
                className="border-teal-200/80 bg-teal-50 text-[10px] text-teal-800"
              >
                {roleLabel}
              </Badge>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto">
              <nav aria-label={`${portalTitle} navigation`} className="space-y-1 px-3 py-3">
                {navItems.map((item) => {
                  const Icon = item.icon;
                  const isFocused = focusedItemTo === item.to;
                  return (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      end={item.end}
                      tabIndex={expanded ? 0 : -1}
                      onClick={closeNavigation}
                      className={({ isActive }) =>
                        cn(
                          'relative flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-colors',
                          isActive
                            ? 'bg-teal-50 text-teal-800 ring-1 ring-teal-200/70'
                            : isFocused
                              ? 'bg-teal-50/50 text-teal-900 ring-1 ring-teal-200/50'
                              : 'text-navy-700 hover:bg-slate-100 hover:text-navy-900',
                        )
                      }
                    >
                      {({ isActive }) => (
                        <>
                          {isActive && (
                            <span
                              className="absolute bottom-2 left-0 top-2 w-1 rounded-r-full bg-teal-600"
                              aria-hidden="true"
                            />
                          )}
                          <Icon
                            className={cn(
                              'h-[18px] w-[18px] shrink-0',
                              isActive || isFocused ? 'text-teal-700' : 'text-navy-500',
                            )}
                            aria-hidden="true"
                          />
                          <span className="truncate">{item.label}</span>
                        </>
                      )}
                    </NavLink>
                  );
                })}
              </nav>
            </div>

            {/* Bottom user info & Sign Out */}
            <div className="shrink-0 space-y-2 border-t border-border/80 bg-slate-50/50 p-3">
              <div className="flex items-center gap-2.5 rounded-xl px-2 py-1.5">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-navy-900 text-xs font-semibold text-white">
                  {getInitials(user?.fullName)}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-semibold text-navy-900">
                    {user?.fullName || 'Authenticated User'}
                  </p>
                  <p className="truncate text-[11px] text-muted-foreground">{user?.email}</p>
                </div>
              </div>
              <button
                type="button"
                tabIndex={expanded ? 0 : -1}
                onClick={() => void handleLogout()}
                className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium text-navy-700 transition-colors hover:bg-red-50 hover:text-red-700"
              >
                <LogOut className="h-4 w-4" aria-hidden="true" />
                <span>Sign Out</span>
              </button>
            </div>
          </aside>
        </div>

        {/* Main workspace */}
        <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          {!fullScreenOutlet && (
            <header className="sticky top-0 z-20 flex h-16 shrink-0 items-center justify-between gap-3 border-b border-border/80 bg-white/95 px-4 backdrop-blur-md sm:px-6">
              <div className="flex min-w-0 items-center gap-3">
                <button
                  type="button"
                  onClick={openNavigation}
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border bg-white text-navy-900 transition-colors hover:border-teal-300 hover:bg-teal-50/60 md:hidden"
                  aria-label="Open navigation menu"
                  aria-expanded={expanded}
                >
                  <Menu className="h-5 w-5" aria-hidden="true" />
                </button>
                <span className="truncate text-sm font-semibold text-navy-900 sm:text-base">
                  {activePageLabel}
                </span>
                <Badge
                  variant="secondary"
                  className="hidden border-teal-200/80 bg-teal-50 text-teal-800 sm:inline-flex"
                >
                  {roleLabel}
                </Badge>
              </div>
              <PortalUserMenu settingsPath={settingsPath} onLogout={handleLogout} />
            </header>
          )}

          <main
            className={cn(
              'min-h-0 min-w-0 flex-1 overflow-x-hidden',
              fullScreenOutlet ? 'overflow-hidden' : 'overflow-y-auto p-4 sm:p-6 lg:p-8',
            )}
          >
            {fullScreenOutlet ? (
              <Outlet />
            ) : (
              <div className="mx-auto w-full min-w-0 max-w-7xl">
                <Outlet />
              </div>
            )}
          </main>
        </div>
      </div>
    </PortalNavigationContext.Provider>
  );
}
