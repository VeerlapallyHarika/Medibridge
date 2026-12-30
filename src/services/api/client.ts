import { env } from '@/config/env';
import type { ApiError, ApiErrorCode } from '@/types/common';

const ACCESS_TOKEN_KEY = 'medibridge_access_token';
const REFRESH_TOKEN_KEY = 'medibridge_refresh_token';
const STORAGE_MODE_KEY = 'medibridge_storage_mode';

type UnauthorizedListener = () => void;
let onUnauthorizedCallback: UnauthorizedListener | null = null;

export function registerUnauthorizedListener(listener: UnauthorizedListener | null) {
  onUnauthorizedCallback = listener;
}

export function getStoredToken(): string | null {
  return localStorage.getItem(ACCESS_TOKEN_KEY) || sessionStorage.getItem(ACCESS_TOKEN_KEY);
}

export function getStoredRefreshToken(): string | null {
  return localStorage.getItem(REFRESH_TOKEN_KEY) || sessionStorage.getItem(REFRESH_TOKEN_KEY);
}

export function setStoredTokens(accessToken: string, refreshToken?: string, persistent = false) {
  clearStoredTokens();
  const storage = persistent ? localStorage : sessionStorage;
  storage.setItem(ACCESS_TOKEN_KEY, accessToken);
  if (refreshToken) {
    storage.setItem(REFRESH_TOKEN_KEY, refreshToken);
  }
  localStorage.setItem(STORAGE_MODE_KEY, persistent ? 'local' : 'session');
}

export function clearStoredTokens() {
  localStorage.removeItem(ACCESS_TOKEN_KEY);
  localStorage.removeItem(REFRESH_TOKEN_KEY);
  sessionStorage.removeItem(ACCESS_TOKEN_KEY);
  sessionStorage.removeItem(REFRESH_TOKEN_KEY);
}

export function toApiError(
  status: number,
  message?: string,
  code?: ApiErrorCode,
  fieldErrors?: ApiError['fieldErrors'],
): ApiError {
  const isServiceUnavailable = status === 0 || status === 502 || status === 503 || status === 504;

  let resolvedCode: ApiErrorCode = code ?? 'UNKNOWN_ERROR';
  if (!code) {
    if (status === 0) resolvedCode = 'NETWORK_ERROR';
    else if (status === 401) resolvedCode = 'UNAUTHORIZED';
    else if (status === 403) resolvedCode = 'FORBIDDEN';
    else if (status === 404) resolvedCode = 'NOT_FOUND';
    else if (status === 400 || status === 422) resolvedCode = 'VALIDATION_ERROR';
    else if (isServiceUnavailable) resolvedCode = 'SERVICE_UNAVAILABLE';
    else if (status >= 500) resolvedCode = 'SERVER_ERROR';
  }

  const defaultMessage = isServiceUnavailable
    ? 'Unable to connect to the MediBridge API service (/api/v1). Ensure the Spring Boot backend is running and try again.'
    : status === 401
      ? 'Your session is invalid or has expired. Please sign in again.'
      : status === 403
        ? 'You do not have permission to perform this action.'
        : status === 404
          ? 'The requested resource could not be found.'
          : 'An unexpected error occurred while communicating with the server.';

  return {
    status,
    code: resolvedCode,
    message: message || defaultMessage,
    fieldErrors,
    isServiceUnavailable,
  };
}

export function buildQueryString(params?: Record<string, string | number | boolean | undefined | null>): string {
  if (!params) return '';
  const search = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') {
      search.append(key, String(value));
    }
  });
  const qs = search.toString();
  return qs ? `?${qs}` : '';
}

interface RequestOptions extends Omit<RequestInit, 'body'> {
  body?: unknown;
  skipAuth?: boolean;
  timeoutMs?: number;
}

async function parseErrorResponse(response: Response): Promise<ApiError> {
  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    try {
      const payload = (await response.json()) as {
        message?: string;
        error?: string;
        code?: ApiErrorCode;
        fieldErrors?: ApiError['fieldErrors'];
      };
      return toApiError(
        response.status,
        payload.message || payload.error,
        payload.code,
        payload.fieldErrors,
      );
    } catch {
      return toApiError(response.status);
    }
  }

  // Vite dev proxy returns 500/502 plain text when backend port is unreachable
  if (response.status >= 500) {
    return toApiError(503);
  }
  return toApiError(response.status);
}

let activeRefreshPromise: Promise<string | null> | null = null;

async function attemptTokenRefresh(): Promise<string | null> {
  const refreshToken = getStoredRefreshToken();
  if (!refreshToken) return null;

  if (!activeRefreshPromise) {
    activeRefreshPromise = (async () => {
      try {
        const res = await fetch(`${env.apiBaseUrl}/auth/refresh`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ refreshToken }),
        });
        if (!res.ok) return null;
        const data = (await res.json()) as { accessToken?: string; refreshToken?: string };
        if (!data.accessToken) return null;
        const persistent = localStorage.getItem(STORAGE_MODE_KEY) === 'local';
        setStoredTokens(data.accessToken, data.refreshToken ?? refreshToken, persistent);
        return data.accessToken;
      } catch {
        return null;
      } finally {
        activeRefreshPromise = null;
      }
    })();
  }
  return activeRefreshPromise;
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const {
    body,
    headers,
    skipAuth = false,
    signal: externalSignal,
    timeoutMs,
    ...rest
  } = options;
  const resolvedTimeoutMs =
    typeof timeoutMs === 'number' && Number.isFinite(timeoutMs) && timeoutMs > 0
      ? timeoutMs
      : env.requestTimeoutMs;
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), resolvedTimeoutMs);
  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  const buildHeaders = (tokenOverride?: string | null): HeadersInit => {
    const token = tokenOverride !== undefined ? tokenOverride : skipAuth ? null : getStoredToken();
    const resolved: Record<string, string> = {
      Accept: 'application/json',
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(headers as Record<string, string> | undefined),
    };
    if (token) {
      resolved.Authorization = `Bearer ${token}`;
    }
    return resolved;
  };

  try {
    let response = await fetch(`${env.apiBaseUrl}${path}`, {
      ...rest,
      headers: buildHeaders(),
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });

    if (response.status === 401 && !skipAuth) {
      const refreshedToken = await attemptTokenRefresh();
      if (refreshedToken) {
        response = await fetch(`${env.apiBaseUrl}${path}`, {
          ...rest,
          headers: buildHeaders(refreshedToken),
          body: body !== undefined ? JSON.stringify(body) : undefined,
          signal: controller.signal,
        });
      } else {
        clearStoredTokens();
        onUnauthorizedCallback?.();
      }
    }

    if (!response.ok) {
      throw await parseErrorResponse(response);
    }

    if (response.status === 204) {
      return undefined as T;
    }

    const contentType = response.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      // Unexpected non-JSON response (e.g. HTML fallback when API is absent)
      throw toApiError(503, 'API endpoint returned an unexpected format. Backend service may be offline.');
    }

    return (await response.json()) as T;
  } catch (err) {
    if (err && typeof err === 'object' && 'isServiceUnavailable' in err) {
      throw err as ApiError;
    }
    if (err instanceof DOMException && err.name === 'AbortError') {
      if (externalSignal?.aborted) {
        throw toApiError(499, 'Execution cancelled by user.', 'TIMEOUT');
      }
      throw toApiError(504, 'The request timed out while waiting for the MediBridge server.', 'TIMEOUT');
    }
    throw toApiError(0);
  } finally {
    window.clearTimeout(timeoutId);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}

export function uploadMultipart<T>(
  path: string,
  formData: FormData,
  onProgress?: (percent: number) => void,
  signal?: AbortSignal,
  timeoutMs?: number,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${env.apiBaseUrl}${path}`);
    if (typeof timeoutMs === 'number' && Number.isFinite(timeoutMs) && timeoutMs > 0) {
      xhr.timeout = timeoutMs;
    }

    const onAbort = () => {
      xhr.abort();
      reject(toApiError(0, 'Request was cancelled.', 'TIMEOUT'));
    };
    if (signal) {
      if (signal.aborted) {
        onAbort();
        return;
      }
      signal.addEventListener('abort', onAbort, { once: true });
    }
    const cleanupSignal = () => {
      if (signal) {
        signal.removeEventListener('abort', onAbort);
      }
    };

    const token = getStoredToken();
    if (token) {
      xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    }

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && onProgress) {
        onProgress(Math.round((event.loaded / event.total) * 100));
      }
    };

    xhr.onload = () => {
      cleanupSignal();
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          resolve(JSON.parse(xhr.responseText) as T);
        } catch {
          reject(toApiError(503, 'Invalid server response received after file upload.'));
        }
        return;
      }

      if (xhr.status === 401) {
        clearStoredTokens();
        onUnauthorizedCallback?.();
      }

      try {
        const parsed = JSON.parse(xhr.responseText) as { message?: string; code?: ApiErrorCode };
        reject(toApiError(xhr.status, parsed.message, parsed.code));
      } catch {
        reject(toApiError(xhr.status >= 500 ? 503 : xhr.status));
      }
    };

    xhr.onerror = () => {
      cleanupSignal();
      reject(toApiError(0));
    };

    xhr.ontimeout = () => {
      cleanupSignal();
      reject(toApiError(504, 'The request timed out while waiting for the MediBridge server.', 'TIMEOUT'));
    };

    xhr.onabort = () => {
      cleanupSignal();
    };

    xhr.send(formData);
  });
}
