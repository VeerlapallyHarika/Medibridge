import { Link } from 'react-router-dom';
import { cn } from '@/lib/utils';

interface BrandLogoProps {
  to?: string;
  showTagline?: boolean;
  theme?: 'light' | 'dark';
  className?: string;
}

export function BrandLogo({
  to = '/',
  showTagline = false,
  theme = 'light',
  className,
}: BrandLogoProps) {
  const content = (
    <div className={cn('inline-flex items-center gap-2.5', className)}>
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-clinical-gradient text-white shadow-soft">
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
      </div>
      <div className="flex flex-col leading-none">
        <span
          className={cn(
            'text-base font-bold tracking-tight',
            theme === 'dark' ? 'text-white' : 'text-navy-900',
          )}
        >
          MediBridge <span className="text-teal-500">AI</span>
        </span>
        {showTagline && (
          <span
            className={cn(
              'mt-0.5 text-[11px] font-medium',
              theme === 'dark' ? 'text-navy-200' : 'text-muted-foreground',
            )}
          >
            Your Health Journey, Connected.
          </span>
        )}
      </div>
    </div>
  );

  if (!to) return content;
  return (
    <Link to={to} className="inline-flex items-center focus:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-lg">
      {content}
    </Link>
  );
}
