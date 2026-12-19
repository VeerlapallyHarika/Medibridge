import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { CheckCircle2, Mail, MessageSquare, ShieldCheck } from 'lucide-react';
import { publicService } from '@/services/api/publicService';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import type { ApiError } from '@/types/common';

const contactSchema = z.object({
  fullName: z.string().min(2, 'Please enter your full name'),
  email: z.string().email('Please enter a valid email address'),
  organization: z.string().optional(),
  topic: z.enum([
    'PATIENT_SUPPORT',
    'DOCTOR_ONBOARDING',
    'HOSPITAL_PARTNERSHIP',
    'SECURITY_PRIVACY',
    'OTHER',
  ]),
  message: z.string().min(15, 'Please provide at least 15 characters describing your inquiry'),
});

type ContactFormValues = z.infer<typeof contactSchema>;

export function ContactPage() {
  const [submitSuccess, setSubmitSuccess] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    setValue,
    watch,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<ContactFormValues>({
    resolver: zodResolver(contactSchema),
    defaultValues: {
      topic: 'PATIENT_SUPPORT',
    },
  });

  const topicValue = watch('topic');

  const onSubmit = async (values: ContactFormValues) => {
    setSubmitSuccess(null);
    setSubmitError(null);
    try {
      const response = await publicService.submitContactInquiry(values);
      setSubmitSuccess(
        response.message || 'Your message has been received. Our support team will follow up via email.',
      );
      reset({ topic: 'PATIENT_SUPPORT', fullName: '', email: '', organization: '', message: '' });
    } catch (err) {
      const apiErr = err as ApiError;
      setSubmitError(apiErr.message || 'Unable to send your inquiry right now.');
    }
  };

  return (
    <div className="container py-12">
      <div className="mx-auto max-w-5xl space-y-10">
        <div className="text-center space-y-3">
          <Badge variant="secondary">Contact MediBridge AI</Badge>
          <h1 className="text-3xl font-bold text-navy-900 sm:text-4xl">Get in Touch</h1>
          <p className="mx-auto max-w-2xl text-base text-muted-foreground">
            Questions about patient navigation, clinician credential verification, hospital
            onboarding, or platform security? Reach our operations team directly.
          </p>
        </div>

        <div className="grid gap-8 lg:grid-cols-3">
          <div className="space-y-4">
            <Card>
              <CardHeader>
                <Mail className="mb-1 h-5 w-5 text-teal-600" aria-hidden="true" />
                <CardTitle className="text-base">General &amp; Hospital Onboarding</CardTitle>
              </CardHeader>
              <CardContent className="text-sm text-muted-foreground">
                Hospital administrators seeking network verification can use the Hospital
                Partnership inquiry topic for onboarding credentials.
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <ShieldCheck className="mb-1 h-5 w-5 text-navy-700" aria-hidden="true" />
                <CardTitle className="text-base">Security &amp; Privacy Office</CardTitle>
              </CardHeader>
              <CardContent className="text-sm text-muted-foreground">
                Please do not include sensitive personal health records or medical PDFs in this
                general contact form.
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <MessageSquare className="mb-1 h-5 w-5 text-teal-600" aria-hidden="true" />
                <CardTitle className="text-base">Clinical Emergencies</CardTitle>
              </CardHeader>
              <CardContent className="text-sm text-muted-foreground">
                This form is not monitored for medical emergencies. For urgent clinical symptoms,
                call your local emergency services immediately.
              </CardContent>
            </Card>
          </div>

          <Card className="lg:col-span-2">
            <CardHeader>
              <CardTitle>Send an Inquiry</CardTitle>
              <CardDescription>
                Submissions are routed directly to `/api/v1/public/contact`.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {submitSuccess && (
                <Alert variant="success" className="mb-5">
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  <AlertTitle>Inquiry Submitted</AlertTitle>
                  <AlertDescription>{submitSuccess}</AlertDescription>
                </Alert>
              )}

              {submitError && (
                <Alert variant="destructive" className="mb-5">
                  <AlertTitle>Submission Error</AlertTitle>
                  <AlertDescription>{submitError}</AlertDescription>
                </Alert>
              )}

              <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="contact-fullName">Full Name</Label>
                    <Input id="contact-fullName" {...register('fullName')} placeholder="Dr. Maya Lin" />
                    {errors.fullName && (
                      <p className="text-xs text-red-600">{errors.fullName.message}</p>
                    )}
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="contact-email">Email Address</Label>
                    <Input
                      id="contact-email"
                      type="email"
                      {...register('email')}
                      placeholder="name@hospital.org"
                    />
                    {errors.email && (
                      <p className="text-xs text-red-600">{errors.email.message}</p>
                    )}
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="contact-org">Hospital / Organization (Optional)</Label>
                    <Input
                      id="contact-org"
                      {...register('organization')}
                      placeholder="Clinic or Hospital Name"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="contact-topic">Inquiry Topic</Label>
                    <Select
                      value={topicValue}
                      onValueChange={(val) =>
                        setValue('topic', val as ContactFormValues['topic'], {
                          shouldValidate: true,
                        })
                      }
                    >
                      <SelectTrigger id="contact-topic">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="PATIENT_SUPPORT">Patient Account &amp; Support</SelectItem>
                        <SelectItem value="DOCTOR_ONBOARDING">Doctor Verification &amp; Onboarding</SelectItem>
                        <SelectItem value="HOSPITAL_PARTNERSHIP">Hospital Partnership</SelectItem>
                        <SelectItem value="SECURITY_PRIVACY">Security &amp; Privacy</SelectItem>
                        <SelectItem value="OTHER">Other Inquiry</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="contact-message">Message</Label>
                  <Textarea
                    id="contact-message"
                    rows={5}
                    {...register('message')}
                    placeholder="Describe how we can assist..."
                  />
                  {errors.message && (
                    <p className="text-xs text-red-600">{errors.message.message}</p>
                  )}
                </div>

                <Button type="submit" variant="secondary" isLoading={isSubmitting}>
                  Submit Inquiry
                </Button>
              </form>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
