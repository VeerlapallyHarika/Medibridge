import { ShieldAlert } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';

interface MedicalDisclaimerBannerProps {
  compact?: boolean;
  customText?: string;
}

export function MedicalDisclaimerBanner({ compact = false, customText }: MedicalDisclaimerBannerProps) {
  return (
    <Alert variant="info" className="border-navy-200 bg-navy-50/70 text-navy-900">
      <ShieldAlert className="h-4 w-4 text-navy-700" aria-hidden="true" />
      <AlertTitle className="text-navy-900">Important Clinical Disclaimer</AlertTitle>
      <AlertDescription className="text-navy-700">
        {customText ||
          (compact
            ? 'MediBridge AI provides informational guidance and navigation support only. It does not provide a medical diagnosis or replace a licensed clinician.'
            : 'MediBridge AI is an explainable healthcare navigation and informational support tool. Outputs are not a confirmed medical diagnosis, prescription, or substitute for professional clinical judgment. If you experience chest pain, severe shortness of breath, sudden neurological symptoms, or a life-threatening emergency, call local emergency services immediately.')}
      </AlertDescription>
    </Alert>
  );
}
