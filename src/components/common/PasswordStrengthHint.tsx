import { CheckCircle2, Circle } from 'lucide-react';
import { cn } from '@/lib/utils';

export function PasswordStrengthHint({ password }: { password: string }) {
  const checks = [
    { label: 'At least 10 characters', met: password.length >= 10 },
    { label: 'Uppercase & lowercase letters', met: /[A-Z]/.test(password) && /[a-z]/.test(password) },
    { label: 'At least one number', met: /[0-9]/.test(password) },
    { label: 'At least one special character', met: /[^A-Za-z0-9]/.test(password) },
  ];

  return (
    <ul className="mt-2 grid grid-cols-1 gap-1.5 rounded-lg border border-border bg-muted/40 p-3 text-xs sm:grid-cols-2">
      {checks.map((check) => (
        <li
          key={check.label}
          className={cn(
            'flex items-center gap-1.5',
            check.met ? 'text-emerald-700 font-medium' : 'text-muted-foreground',
          )}
        >
          {check.met ? (
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" aria-hidden="true" />
          ) : (
            <Circle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          )}
          <span>{check.label}</span>
        </li>
      ))}
    </ul>
  );
}
