import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';

export function NotFoundPage() {
  return (
    <div className="container flex min-h-[60vh] flex-col items-center justify-center py-16 text-center">
      <p className="text-xs font-semibold uppercase tracking-wider text-teal-700">404</p>
      <h1 className="mt-2 text-3xl font-bold text-navy-900">Page not found</h1>
      <p className="mt-2 max-w-md text-sm text-muted-foreground">
        The MediBridge AI page you requested does not exist or may have moved.
      </p>
      <Button variant="secondary" className="mt-6" asChild>
        <Link to="/">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Return to Home
        </Link>
      </Button>
    </div>
  );
}
