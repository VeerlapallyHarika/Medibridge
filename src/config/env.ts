export const env = {
  apiBaseUrl: (import.meta.env.VITE_API_BASE_URL as string | undefined) || '/api/v1',
  appName: (import.meta.env.VITE_APP_NAME as string | undefined) || 'MediBridge AI',
  appTagline:
    (import.meta.env.VITE_APP_TAGLINE as string | undefined) || 'Your Health Journey, Connected.',
  requestTimeoutMs: 15000,
  assistantRequestTimeoutMs: 180000,
} as const;
