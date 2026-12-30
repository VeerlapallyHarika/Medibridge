import { Link } from 'react-router-dom';
import { ChevronDown, LogOut, Settings } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useAuth } from '@/contexts/AuthContext';
import { getInitials } from '@/lib/utils';

interface PortalUserMenuProps {
  settingsPath: string;
  onLogout: () => void | Promise<void>;
}

export function PortalUserMenu({ settingsPath, onLogout }: PortalUserMenuProps) {
  const { user } = useAuth();

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="flex items-center gap-2.5 rounded-lg border border-border bg-white px-2.5 py-1.5 text-left text-sm transition-colors hover:bg-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-label="Account menu"
        >
          <div className="flex h-7 w-7 items-center justify-center rounded-full bg-navy-900 text-xs font-semibold text-white">
            {getInitials(user?.fullName)}
          </div>
          <div className="hidden sm:block">
            <p className="max-w-[160px] truncate text-xs font-semibold text-navy-900">
              {user?.fullName || 'Authenticated User'}
            </p>
            <p className="max-w-[160px] truncate text-[11px] text-muted-foreground">
              {user?.email}
            </p>
          </div>
          <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel>
          <p className="text-xs font-semibold text-navy-900">{user?.fullName}</p>
          <p className="text-[11px] font-normal text-muted-foreground">{user?.email}</p>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link to={settingsPath}>
            <Settings className="h-4 w-4 text-muted-foreground" />
            <span>Account Settings</span>
          </Link>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onClick={() => void onLogout()}
          className="text-red-700 focus:bg-red-50 focus:text-red-800"
        >
          <LogOut className="h-4 w-4" />
          <span>Sign Out</span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
