import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { env } from '@/config/env';
import { ASSISTANT_REQUEST_TIMEOUT_MS, assistantService } from '@/services/api/assistantService';
import { apiRequest, clearStoredTokens, setStoredTokens } from '@/services/api/client';

describe('Assistant-specific timeout and global API timeout behavior', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    clearStoredTokens();
    setStoredTokens('jwt-test-token', undefined, false);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    clearStoredTokens();
  });

  it('keeps the global API timeout at 15s and sets assistant timeout to 180s', () => {
    expect(env.requestTimeoutMs).toBe(15_000);
    expect(env.assistantRequestTimeoutMs).toBe(180_000);
    expect(ASSISTANT_REQUEST_TIMEOUT_MS).toBe(180_000);
  });

  it('times out ordinary API requests at 15 seconds without retrying', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(
      (_input, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('Aborted', 'AbortError'));
          });
        }),
    );

    const promise = apiRequest('/patient/profile');
    const expectation = expect(promise).rejects.toMatchObject({
      status: 504,
      code: 'TIMEOUT',
      isServiceUnavailable: true,
    });

    await vi.advanceTimersByTimeAsync(15_000);
    await expectation;
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('allows assistant sendMessage to run past 15s, preserves JWT auth, and targets the Java API', async () => {
    let resolvedUrl = '';
    let resolvedAuth: string | undefined;

    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(
      (input, init) =>
        new Promise<Response>((resolve, reject) => {
          resolvedUrl = String(input);
          const headers = init?.headers as Record<string, string> | undefined;
          resolvedAuth = headers?.Authorization;
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('Aborted', 'AbortError'));
          });
          window.setTimeout(() => {
            resolve(
              new Response(
                JSON.stringify({
                  conversationId: 'conv-1',
                  runId: 'run-1',
                  runStatus: 'COMPLETED',
                  summary: 'Evidence ready',
                }),
                {
                  status: 200,
                  headers: { 'content-type': 'application/json' },
                },
              ),
            );
          }, 45_000);
        }),
    );

    const promise = assistantService.sendMessage('conv-1', {
      message: 'What clinical evidence exists on metformin?',
      aiConsentGranted: true,
    });

    // Must NOT time out at the global 15s mark.
    await vi.advanceTimersByTimeAsync(20_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(25_000);
    const result = await promise;
    expect(result.runId).toBe('run-1');
    expect(resolvedUrl).toBe('/api/v1/patient/assistant/conversations/conv-1/messages');
    expect(resolvedUrl).not.toContain('8090');
    expect(resolvedUrl).not.toContain('127.0.0.1');
    expect(resolvedAuth).toBe('Bearer jwt-test-token');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('times out assistant sendMessage at 180 seconds without automatically retrying', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(
      (_input, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('Aborted', 'AbortError'));
          });
        }),
    );

    const promise = assistantService.sendMessage('conv-1', {
      message: 'Research query',
      aiConsentGranted: true,
    });
    const expectation = expect(promise).rejects.toMatchObject({
      status: 504,
      code: 'TIMEOUT',
      isServiceUnavailable: true,
    });

    await vi.advanceTimersByTimeAsync(179_000);
    await vi.advanceTimersByTimeAsync(1_000);
    await expectation;
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('cancels assistant sendMessage immediately via external AbortSignal', async () => {
    const controller = new AbortController();
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      (_input, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('Aborted', 'AbortError'));
          });
        }),
    );

    const promise = assistantService.sendMessage(
      'conv-1',
      { message: 'Hello', aiConsentGranted: false },
      controller.signal,
    );
    controller.abort();

    await expect(promise).rejects.toMatchObject({
      status: 499,
      code: 'TIMEOUT',
    });
  });

  it('returns sanitized network error without retrying assistant POST requests', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));

    await expect(
      assistantService.sendMessage('conv-1', {
        message: 'Hello',
        aiConsentGranted: false,
      }),
    ).rejects.toMatchObject({
      status: 0,
      code: 'NETWORK_ERROR',
      isServiceUnavailable: true,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('configures uploadReportAndMessage XHR timeout to 180s and handles timeout errors', async () => {
    let capturedTimeout = 0;
    let capturedUrl = '';
    let capturedAuth: string | null = null;
    const xhrState: { triggerTimeout: (() => void) | null } = { triggerTimeout: null };

    class MockXhr {
      timeout = 0;
      status = 0;
      responseText = '';
      upload = { onprogress: null as ((event: ProgressEvent) => void) | null };
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      ontimeout: (() => void) | null = null;
      onabort: (() => void) | null = null;
      open(_method: string, url: string) {
        capturedUrl = url;
      }
      setRequestHeader(name: string, value: string) {
        if (name === 'Authorization') capturedAuth = value;
      }
      send() {
        capturedTimeout = this.timeout;
        xhrState.triggerTimeout = () => this.ontimeout?.();
      }
      abort() {
        this.onabort?.();
      }
    }

    vi.stubGlobal('XMLHttpRequest', MockXhr);

    const file = new File(['%PDF-1.4'], 'report.pdf', { type: 'application/pdf' });
    const promise = assistantService.uploadReportAndMessage('conv-1', {
      file,
      aiConsentGranted: true,
      message: 'Review this report',
    });

    expect(capturedTimeout).toBe(180_000);
    expect(capturedUrl).toBe('/api/v1/patient/assistant/conversations/conv-1/reports');
    expect(capturedAuth).toBe('Bearer jwt-test-token');

    expect(xhrState.triggerTimeout).not.toBeNull();
    xhrState.triggerTimeout?.();
    await expect(promise).rejects.toMatchObject({
      status: 504,
      code: 'TIMEOUT',
    });
  });
});
