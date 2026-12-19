import { useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import { Menu, ShieldCheck, X } from 'lucide-react';
import { BrandLogo } from '@/components/common/BrandLogo';
import { Button } from '@/components/ui/button';
import { getDashboardPathForRole, useAuth } from '@/contexts/AuthContext';
import { cn } from '@/lib/utils';

const PUBLIC_NAV_LINKS = [
  { label: 'How It Works', to: '/how-it-works' },
  { label: 'AI Features', to: '/ai-features' },
  { label: 'Find Hospitals', to: '/hospitals' },
  { label: 'Find Doctors', to: '/doctors' },
  { label: 'About', to: '/about' },
  { label: 'Contact', to: '/contact' },
];

export function PublicLayout() {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const { isAuthenticated, user, logout } = useAuth();
  const navigate = useNavigate();

  const handleLogout = async () => {
    await logout();
    setMobileMenuOpen(false);
    navigate('/');
  };

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <header className="sticky top-0 z-40 border-b border-border/80 bg-white/95 backdrop-blur-md">
        <div className="container flex h-16 items-center justify-between gap-4">
          <BrandLogo to="/" />

          <nav aria-label="Primary navigation" className="hidden items-center gap-1 lg:flex">
            {PUBLIC_NAV_LINKS.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  cn(
                    'rounded-lg px-3 py-2 text-sm font-medium transition-colors',
                    isActive
                      ? 'bg-teal-50 text-teal-800'
                      : 'text-navy-700 hover:bg-muted hover:text-navy-900',
                  )
                }
              >
                {item.label}
              </NavLink>
            ))}
          </nav>

          <div className="hidden items-center gap-2.5 lg:flex">
            {isAuthenticated && user ? (
              <>
                <Button variant="outline" size="sm" asChild>
                  <Link to={getDashboardPathForRole(user.role)}>Go to Portal</Link>
                </Button>
                <Button variant="ghost" size="sm" onClick={() => void handleLogout()}>
                  Sign Out
                </Button>
              </>
            ) : (
              <>
                <Button variant="ghost" size="sm" asChild>
                  <Link to="/login">Sign In</Link>
                </Button>
                <Button variant="secondary" size="sm" asChild>
                  <Link to="/register/patient">Get Started</Link>
                </Button>
              </>
            )}
          </div>

          <button
            type="button"
            className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-border text-navy-900 lg:hidden"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={mobileMenuOpen}
          >
            {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>

        {mobileMenuOpen && (
          <div className="border-t border-border bg-white px-4 py-4 lg:hidden">
            <nav aria-label="Mobile navigation" className="flex flex-col gap-1">
              {PUBLIC_NAV_LINKS.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  onClick={() => setMobileMenuOpen(false)}
                  className={({ isActive }) =>
                    cn(
                      'rounded-lg px-3 py-2.5 text-sm font-medium',
                      isActive ? 'bg-teal-50 text-teal-800' : 'text-navy-700 hover:bg-muted',
                    )
                  }
                >
                  {item.label}
                </NavLink>
              ))}
            </nav>
            <div className="mt-4 flex flex-col gap-2 border-t border-border pt-4">
              {isAuthenticated && user ? (
                <>
                  <Button asChild onClick={() => setMobileMenuOpen(false)}>
                    <Link to={getDashboardPathForRole(user.role)}>Go to Portal</Link>
                  </Button>
                  <Button variant="outline" onClick={() => void handleLogout()}>
                    Sign Out
                  </Button>
                </>
              ) : (
                <>
                  <Button variant="outline" asChild onClick={() => setMobileMenuOpen(false)}>
                    <Link to="/login">Sign In</Link>
                  </Button>
                  <Button variant="secondary" asChild onClick={() => setMobileMenuOpen(false)}>
                    <Link to="/register/patient">Get Started as Patient</Link>
                  </Button>
                  <Button variant="ghost" asChild onClick={() => setMobileMenuOpen(false)}>
                    <Link to="/register/doctor">Register as Doctor</Link>
                  </Button>
                </>
              )}
            </div>
          </div>
        )}
      </header>

      <main className="flex-1">
        <Outlet />
      </main>

      <footer className="border-t border-navy-800 bg-navy-950 text-navy-100">
        <div className="container py-14">
          <div className="grid gap-10 md:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-4">
              <BrandLogo to="/" theme="dark" showTagline />
              <p className="text-sm leading-relaxed text-navy-300">
                Explainable, privacy-first AI-assisted healthcare navigation connecting patients,
                verified clinicians, and accredited hospitals.
              </p>
              <div className="inline-flex items-center gap-2 rounded-lg border border-navy-800 bg-navy-900/70 px-3 py-1.5 text-xs text-teal-300">
                <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Role-based access &amp; encrypted health workflows</span>
              </div>
            </div>

            <div>
              <h3 className="mb-3 text-sm font-semibold text-white">Platform</h3>
              <ul className="space-y-2.5 text-sm text-navy-300">
                <li>
                  <Link to="/how-it-works" className="hover:text-white">
                    How It Works
                  </Link>
                </li>
                <li>
                  <Link to="/ai-features" className="hover:text-white">
                    Explainable AI Features
                  </Link>
                </li>
                <li>
                  <Link to="/hospitals" className="hover:text-white">
                    Find Hospitals
                  </Link>
                </li>
                <li>
                  <Link to="/doctors" className="hover:text-white">
                    Find Doctors
                  </Link>
                </li>
              </ul>
            </div>

            <div>
              <h3 className="mb-3 text-sm font-semibold text-white">Portals &amp; Onboarding</h3>
              <ul className="space-y-2.5 text-sm text-navy-300">
                <li>
                  <Link to="/login" className="hover:text-white">
                    Sign In to Portal
                  </Link>
                </li>
                <li>
                  <Link to="/register/patient" className="hover:text-white">
                    Patient Registration
                  </Link>
                </li>
                <li>
                  <Link to="/register/doctor" className="hover:text-white">
                    Doctor Registration
                  </Link>
                </li>
                <li>
                  <Link to="/forgot-password" className="hover:text-white">
                    Reset Password
                  </Link>
                </li>
              </ul>
            </div>

            <div>
              <h3 className="mb-3 text-sm font-semibold text-white">Governance &amp; Support</h3>
              <ul className="space-y-2.5 text-sm text-navy-300">
                <li>
                  <Link to="/about" className="hover:text-white">
                    About MediBridge AI
                  </Link>
                </li>
                <li>
                  <Link to="/contact" className="hover:text-white">
                    Contact Support
                  </Link>
                </li>
                <li>
                  <Link to="/privacy-policy" className="hover:text-white">
                    Privacy Policy
                  </Link>
                </li>
                <li>
                  <Link to="/terms" className="hover:text-white">
                    Terms of Service
                  </Link>
                </li>
              </ul>
            </div>
          </div>

          <div className="mt-12 flex flex-col gap-3 border-t border-navy-800/80 pt-6 text-xs text-navy-400 sm:flex-row sm:items-center sm:justify-between">
            <p>&copy; {new Date().getFullYear()} MediBridge AI. All rights reserved.</p>
            <p>
              Clinical Notice: MediBridge AI assists with care navigation and does not provide
              confirmed medical diagnoses.
            </p>
          </div>
        </div>
      </footer>
    </div>
  );
}
