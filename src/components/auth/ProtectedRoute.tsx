import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { getDashboardPathForRole, useAuth } from '@/contexts/AuthContext';
import type { UserRole } from '@/types/auth';
import { Skeleton } from '@/components/ui/skeleton';
import { BrandLogo } from '@/components/common/BrandLogo';

interface ProtectedRouteProps {
  allowedRoles: UserRole[];
}

export function ProtectedRoute({ allowedRoles }: ProtectedRouteProps) {
  const { user, isAuthenticated, isInitializing } = useAuth();
  const location = useLocation();

  if (isInitializing) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-background p-6">
        <BrandLogo to="" className="mb-6" />
        <div className="w-full max-w-sm space-y-3">
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-3/4 mx-auto" />
        </div>
        <p className="mt-4 text-xs text-muted-foreground">Verifying authenticated session...</p>
      </div>
    );
  }

  if (!isAuthenticated || !user) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  if (!allowedRoles.includes(user.role)) {
    return <Navigate to={getDashboardPathForRole(user.role)} replace />;
  }

  return <Outlet />;
}
