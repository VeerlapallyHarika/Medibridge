import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BrowserSpeechRecognitionProvider,
  mapSpeechRecognitionErrorCode,
  requestMicrophonePermission,
  type SpeechRecognitionConstructor,
} from '../speechRecognitionService';
import {
  BrowserSpeechSynthesisProvider,
  buildSpeakableResponseText,
  sanitizeTextForSpeech,
  selectBestVoice,
} from '../speechSynthesisService';
import { detectVoiceCapabilities } from '../voiceCapabilities';
import { createVoiceError, type VoiceError, type VoiceLanguageCode } from '../voiceTypes';

type RecognitionHandlers = Parameters<BrowserSpeechRecognitionProvider['start']>[0]['handlers'];

class FakeRecognition {
  static instances: FakeRecognition[] = [];
  continuous = false;
  interimResults = false;
  lang = '';
  maxAlternatives = 0;
  onstart: (() => void) | null = null;
  onresult: ((event: unknown) => void) | null = null;
  onerror: ((event: { error: string; message?: string }) => void) | null = null;
  onend: (() => void) | null = null;
  onspeechstart: (() => void) | null = null;
  onspeechend: (() => void) | null = null;
  onaudiostart: (() => void) | null = null;
  start = vi.fn(() => {
    this.onstart?.();
  });
  stop = vi.fn(() => {
    this.onend?.();
  });
  abort = vi.fn(() => {
    this.onerror?.({ error: 'aborted' });
    this.onend?.();
  });

  constructor() {
    FakeRecognition.instances.push(this);
  }
}

function speechResult(
  transcript: string,
  isFinal: boolean,
  confidence = 0.9,
  alternatives: string[] = [],
): unknown {
  const entries = [transcript, ...alternatives].map((text, index) => ({
    transcript: text,
    confidence: index === 0 ? confidence : 0.5,
  }));
  return Object.assign(entries, { isFinal, length: entries.length });
}

function resultEvent(...results: unknown[]) {
  return {
    resultIndex: 0,
    results: Object.assign(results, { length: results.length }),
  };
}

function createHandlers(): RecognitionHandlers {
  return {
    onStart: vi.fn(),
    onSpeechStart: vi.fn(),
    onSpeechEnd: vi.fn(),
    onInterim: vi.fn(),
    onFinal: vi.fn(),
    onEnd: vi.fn(),
    onError: vi.fn(),
  };
}

function makeProvider(restartDelayMs = 10) {
  return new BrowserSpeechRecognitionProvider({
    constructorOverride: FakeRecognition as unknown as SpeechRecognitionConstructor,
    restartDelayMs,
  });
}

describe('mapSpeechRecognitionErrorCode', () => {
  const cases: Array<[string, VoiceError['code']]> = [
    ['not-allowed', 'permission-denied'],
    ['permission-denied', 'permission-denied'],
    ['service-not-allowed', 'service-unavailable'],
    ['no-speech', 'no-speech'],
    ['audio-capture', 'audio-capture'],
    ['network', 'network'],
    ['language-not-supported', 'language-not-supported'],
    ['aborted', 'recognition-interrupted'],
    ['something-else', 'unknown'],
  ];

  it.each(cases)('maps %s to %s', (input, expected) => {
    expect(mapSpeechRecognitionErrorCode(input).code).toBe(expected);
  });
});

describe('BrowserSpeechRecognitionProvider', () => {
  beforeEach(() => {
    FakeRecognition.instances = [];
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('detects support through the constructor override', () => {
    expect(makeProvider().isSupported()).toBe(true);
    expect(
      new BrowserSpeechRecognitionProvider({ constructorOverride: null }).isSupported(),
    ).toBe(false);
  });

  it('configures the browser recognizer for the selected locale and reports start/interim/final', async () => {
    const provider = makeProvider();
    const handlers = createHandlers();

    await provider.start({ locale: 'hi-IN', continuous: true, handlers });

    const instance = FakeRecognition.instances[0];
    expect(instance.lang).toBe('hi-IN');
    expect(instance.continuous).toBe(true);
    expect(instance.interimResults).toBe(true);
    expect(instance.maxAlternatives).toBe(1);
    expect(instance.start).toHaveBeenCalledTimes(1);
    expect(provider.isActive()).toBe(true);
    expect(handlers.onStart).toHaveBeenCalledTimes(1);

    instance.onspeechstart?.();
    expect(handlers.onSpeechStart).toHaveBeenCalledTimes(1);

    instance.onresult?.(resultEvent(speechResult('मुझे', false, 0.6)));
    expect(handlers.onInterim).toHaveBeenCalledWith('मुझे');
    expect(handlers.onFinal).not.toHaveBeenCalled();

    instance.onresult?.(
      resultEvent(speechResult('मुझे सिरदर्द है', true, 0.8, ['मुझे सरदर्द है'])),
    );
    expect(handlers.onFinal).toHaveBeenCalledWith(
      'मुझे सिरदर्द है',
      0.8,
      ['मुझे सरदर्द है'],
    );

    instance.onspeechend?.();
    expect(handlers.onSpeechEnd).toHaveBeenCalledTimes(1);
  });

  it('joins multiple final segments from one result event', async () => {
    const provider = makeProvider();
    const handlers = createHandlers();
    await provider.start({ locale: 'en-IN', handlers });

    FakeRecognition.instances[0].onresult?.(
      resultEvent(speechResult('I have fever', true, 0.9), speechResult('and cough', true, 0.8)),
    );
    expect(handlers.onFinal).toHaveBeenCalledWith('I have fever and cough', 0.85, undefined);
    expect(handlers.onInterim).not.toHaveBeenCalled();
  });

  it('maps provider errors and stops restarting on non-recoverable errors', async () => {
    const provider = makeProvider();
    const handlers = createHandlers();
    await provider.start({ locale: 'en-IN', autoRestart: true, handlers });
    const instance = FakeRecognition.instances[0];

    instance.onerror?.({ error: 'not-allowed' });
    expect((handlers.onError as ReturnType<typeof vi.fn>).mock.calls[0][0].code).toBe(
      'permission-denied',
    );
    expect(provider.isActive()).toBe(false);

    instance.onend?.();
    vi.advanceTimersByTime(100);
    expect(FakeRecognition.instances).toHaveLength(1);
  });

  it('auto-restarts after unexpected end in hands-free mode and applies language changes', async () => {
    const provider = makeProvider();
    const handlers = createHandlers();
    await provider.start({ locale: 'en-IN', continuous: true, autoRestart: true, handlers });
    const first = FakeRecognition.instances[0];

    provider.setLanguage('te-IN');
    first.onend?.();
    expect(handlers.onEnd).toHaveBeenCalledTimes(1);
    expect(FakeRecognition.instances).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(10);
    expect(FakeRecognition.instances).toHaveLength(2);
    const second = FakeRecognition.instances[1];
    expect(second.lang).toBe('te-IN');
    expect(second.start).toHaveBeenCalledTimes(1);

    provider.stop();
    expect(second.stop).toHaveBeenCalledTimes(1);
    second.onend?.();
    await vi.advanceTimersByTimeAsync(100);
    expect(FakeRecognition.instances).toHaveLength(2);
    expect(provider.isActive()).toBe(false);
  });

  it('does not auto-restart after an intentional stop or abort and suppresses abort errors', async () => {
    const provider = makeProvider();
    const handlers = createHandlers();
    await provider.start({ locale: 'en-IN', autoRestart: false, handlers });
    const first = FakeRecognition.instances[0];

    provider.abort();
    expect(first.abort).toHaveBeenCalledTimes(1);
    expect(handlers.onError).not.toHaveBeenCalled();
    first.onend?.();
    vi.advanceTimersByTime(100);
    expect(FakeRecognition.instances).toHaveLength(1);

    const stopHandlers = createHandlers();
    await provider.start({ locale: 'en-IN', autoRestart: true, handlers: stopHandlers });
    const second = FakeRecognition.instances[1];
    provider.stop();
    second.onend?.();
    vi.advanceTimersByTime(100);
    expect(FakeRecognition.instances).toHaveLength(2);
  });

  it('rejects start when the browser recognizer cannot be constructed', async () => {
    const provider = new BrowserSpeechRecognitionProvider({ constructorOverride: null });
    await expect(provider.start({ locale: 'en-IN', handlers: createHandlers() })).rejects.toMatchObject({
      code: 'unsupported-recognition',
    });
  });
});

describe('requestMicrophonePermission', () => {
  const originalMediaDevices = navigator.mediaDevices;

  afterEach(() => {
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: originalMediaDevices,
    });
  });

  it('requests audio only and stops the temporary tracks immediately', async () => {
    const stopOne = vi.fn();
    const stopTwo = vi.fn();
    const getUserMedia = vi.fn(async () => ({
      getTracks: () => [{ stop: stopOne }, { stop: stopTwo }],
    }));
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia },
    });

    await requestMicrophonePermission();

    expect(getUserMedia).toHaveBeenCalledWith({ audio: true });
    expect(stopOne).toHaveBeenCalledTimes(1);
    expect(stopTwo).toHaveBeenCalledTimes(1);
  });

  it('maps permission and device failures to clear voice errors', async () => {
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: vi.fn(async () => {
          throw Object.assign(new Error('denied'), { name: 'NotAllowedError' });
        }),
      },
    });
    await expect(requestMicrophonePermission()).rejects.toMatchObject({ code: 'permission-denied' });

    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: vi.fn(async () => {
          throw Object.assign(new Error('missing'), { name: 'NotFoundError' });
        }),
      },
    });
    await expect(requestMicrophonePermission()).rejects.toMatchObject({
      code: 'microphone-unavailable',
    });

    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: undefined });
    await expect(requestMicrophonePermission()).rejects.toMatchObject({
      code: 'microphone-unavailable',
    });
  });
});

// ---------------------------------------------------------------------------
// Speech synthesis
// ---------------------------------------------------------------------------

class FakeUtterance {
  text: string;
  lang = '';
  voice: unknown = null;
  rate = 1;
  pitch = 1;
  volume = 1;
  onstart: (() => void) | null = null;
  onend: (() => void) | null = null;
  onerror: ((event: { error: string }) => void) | null = null;
  onpause: (() => void) | null = null;
  onresume: (() => void) | null = null;

  constructor(text = '') {
    this.text = text;
  }
}

interface FakeVoice {
  name: string;
  lang: string;
  default: boolean;
  localService: boolean;
}

function createFakeSynthesis(voices: FakeVoice[] = []) {
  const synthesis = {
    speaking: false,
    pending: false,
    paused: false,
    spoken: [] as FakeUtterance[],
    cancel: vi.fn(),
    pause: vi.fn(),
    resume: vi.fn(),
    getVoices: vi.fn(() => voices),
    speak: vi.fn((utterance: FakeUtterance) => {
      synthesis.spoken.push(utterance);
    }),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  };
  return synthesis;
}

function makeSynthesisProvider(voices: FakeVoice[] = []) {
  const synthesis = createFakeSynthesis(voices);
  const provider = new BrowserSpeechSynthesisProvider({
    synthesis: synthesis as unknown as SpeechSynthesis,
    utteranceConstructor: FakeUtterance as unknown as new (
      text?: string,
    ) => SpeechSynthesisUtterance,
  });
  return { provider, synthesis };
}

describe('selectBestVoice', () => {
  const voices = [
    { name: 'Hindi', lang: 'hi-IN', default: true, localService: false },
    { name: 'Hindi local', lang: 'hi-IN', default: false, localService: true },
    { name: 'Telugu', lang: 'te', default: false, localService: false },
    { name: 'US English', lang: 'en-US', default: true, localService: false },
  ];

  it('prefers exact regional matches, then same-language voices, then none', () => {
    expect(selectBestVoice(voices, 'hi-IN')).toMatchObject({ match: 'exact', voice: { name: 'Hindi' } });
    expect(selectBestVoice(voices, 'te-IN')).toMatchObject({ match: 'language', voice: { name: 'Telugu' } });
    expect(selectBestVoice(voices, 'en-IN')).toMatchObject({ match: 'language', voice: { name: 'US English' } });
    expect(selectBestVoice(voices, 'fr-FR')).toMatchObject({ match: 'none', voice: null });
  });

  it('prefers a local voice when only a broader language match exists', () => {
    expect(selectBestVoice(voices, 'hi')).toMatchObject({
      match: 'language',
      voice: { name: 'Hindi local' },
    });
    // Among broader language matches, a local voice wins over a remote one.
    const broaderMatches = [
      { name: 'Hindi generic local', lang: 'hi', default: false, localService: true },
      { name: 'Hindi India remote', lang: 'hi-IN', default: false, localService: false },
    ];
    expect(selectBestVoice(broaderMatches, 'hi-IN')).toMatchObject({
      match: 'exact',
      voice: { name: 'Hindi India remote' },
    });
    const languageOnly = [
      { name: 'Hindi remote A', lang: 'hi', default: false, localService: false },
      { name: 'Hindi local B', lang: 'hi', default: false, localService: true },
    ];
    expect(selectBestVoice(languageOnly, 'hi-IN')).toMatchObject({
      match: 'language',
      voice: { name: 'Hindi local B' },
    });
  });
});

describe('sanitizeTextForSpeech and buildSpeakableResponseText', () => {
  it('removes markdown, links, code fences and tables while preserving medical values verbatim', () => {
    const raw = [
      '## Follow-up',
      'Take **Metformin 500 mg** twice daily with `water`.',
      '- Check blood pressure: 120/80 mmHg',
      '- [WHO guidance](https://example.org) and ![chart](chart.png)',
      '```json',
      '{"secret":"workflow"}',
      '```',
      '| Test | Value |',
      '| --- | --- |',
      '| HbA1c | 6.2 % |',
      '> Call your clinician if symptoms worsen',
    ].join('\n');

    const spoken = sanitizeTextForSpeech(raw);
    expect(spoken).toContain('Follow-up.');
    expect(spoken).toContain('Metformin 500 mg');
    expect(spoken).toContain('120/80 mmHg');
    expect(spoken).toContain('WHO guidance');
    expect(spoken).toContain('HbA1c, 6.2 %');
    expect(spoken).not.toContain('**');
    expect(spoken).not.toContain('https://');
    expect(spoken).not.toContain('```');
    expect(spoken).not.toContain('secret');
    expect(spoken).not.toContain('|');
  });

  it('handles structured JSON safely and never speaks arbitrary raw JSON as markup', () => {
    expect(sanitizeTextForSpeech('{"summary":"Rest and hydrate.","keyPoints":["Monitor fever"]}')).toBe(
      'Rest and hydrate. Monitor fever.',
    );
    expect(sanitizeTextForSpeech('{"unexpected":{"a":1}}')).toBe(
      'The assistant returned a structured response. Please review it on screen.',
    );
    expect(sanitizeTextForSpeech('   ')).toBe('');
  });

  it('builds speech only from patient-facing response fields and puts emergency guidance first', () => {
    const source = {
      summary: 'Your report looks mostly normal.',
      keyPoints: ['Hemoglobin is 13.5 g/dL.', 'Hemoglobin is 13.5 g/dL.'],
      nextSteps: ['Repeat the test in 3 months.'],
      disclaimer: 'This is not a diagnosis.',
      emergencyGuidance: 'Call emergency services now.',
      emergencyAlertTriggered: true,
      responseType: 'EMERGENCY_ESCALATION',
      // Fields below are not part of the speakable source contract and must be ignored at runtime.
      routingReasons: ['INTERNAL_ROUTING'],
      selectedAgents: ['SAFETY'],
      structuredOutput: { secretWorkflow: true },
    };
    const spoken = buildSpeakableResponseText(source);
    expect(spoken.startsWith('Call emergency services now.')).toBe(true);
    expect(spoken).toContain('Your report looks mostly normal.');
    expect(spoken).toContain('Hemoglobin is 13.5 g/dL.');
    expect(spoken).toContain('Repeat the test in 3 months.');
    expect(spoken).toContain('This is not a diagnosis.');
    expect(spoken.match(/Hemoglobin is 13\.5 g\/dL\./g)).toHaveLength(1);
    expect(spoken).not.toContain('INTERNAL_ROUTING');
    expect(spoken).not.toContain('SAFETY');
    expect(spoken).not.toContain('secretWorkflow');
  });
});

describe('BrowserSpeechSynthesisProvider', () => {
  it('reports support based on speechSynthesis and utterance availability', () => {
    const { provider } = makeSynthesisProvider();
    expect(provider.isSupported()).toBe(true);
    expect(
      new BrowserSpeechSynthesisProvider({ synthesis: null, utteranceConstructor: null }).isSupported(),
    ).toBe(false);
  });

  it('cancels any previous utterance before speaking sanitized response text with a matching voice', () => {
    const voices: FakeVoice[] = [
      { name: 'English India', lang: 'en-IN', default: true, localService: true },
      { name: 'Hindi', lang: 'hi-IN', default: false, localService: true },
    ];
    const { provider, synthesis } = makeSynthesisProvider(voices);
    synthesis.speaking = true;
    const handlers = { onStart: vi.fn(), onEnd: vi.fn(), onError: vi.fn() };

    provider.speak('**Hello** patient', { locale: 'hi-IN', handlers });

    expect(synthesis.cancel).toHaveBeenCalledTimes(1);
    expect(synthesis.speak).toHaveBeenCalledTimes(1);
    const utterance = synthesis.spoken[0];
    expect(utterance.text).toBe('Hello patient.');
    expect(utterance.lang).toBe('hi-IN');
    expect((utterance.voice as FakeVoice).name).toBe('Hindi');
    expect(handlers.onError).not.toHaveBeenCalled();

    utterance.onstart?.();
    expect(handlers.onStart).toHaveBeenCalledTimes(1);
    utterance.onend?.();
    expect(handlers.onEnd).toHaveBeenCalledTimes(1);
  });

  it('never overlaps speech and ignores callbacks from superseded utterances', () => {
    const { provider, synthesis } = makeSynthesisProvider();
    const firstHandlers = { onStart: vi.fn(), onEnd: vi.fn(), onError: vi.fn() };
    const secondHandlers = { onStart: vi.fn(), onEnd: vi.fn(), onError: vi.fn() };

    provider.speak('First answer.', { locale: 'en-IN', handlers: firstHandlers });
    provider.speak('Second answer.', { locale: 'en-IN', handlers: secondHandlers });

    const [first, second] = synthesis.spoken;
    expect(synthesis.cancel).toHaveBeenCalledTimes(1);
    first.onstart?.();
    first.onend?.();
    first.onerror?.({ error: 'synthesis-failed' });
    expect(firstHandlers.onStart).not.toHaveBeenCalled();
    expect(firstHandlers.onEnd).not.toHaveBeenCalled();
    expect(firstHandlers.onError).not.toHaveBeenCalled();

    second.onstart?.();
    second.onpause?.();
    second.onresume?.();
    second.onend?.();
    expect(secondHandlers.onStart).toHaveBeenCalledTimes(1);
    expect(secondHandlers.onEnd).toHaveBeenCalledTimes(1);
  });

  it('delegates pause/resume/stop and maps speech errors without throwing', () => {
    const { provider, synthesis } = makeSynthesisProvider();
    const handlers = { onStart: vi.fn(), onEnd: vi.fn(), onError: vi.fn() };

    provider.speak('Read this.', { locale: 'en-IN', handlers });
    const utterance = synthesis.spoken[0];
    provider.pause();
    provider.resume();
    expect(synthesis.pause).toHaveBeenCalledTimes(1);
    expect(synthesis.resume).toHaveBeenCalledTimes(1);

    utterance.onerror?.({ error: 'not-allowed' });
    expect(handlers.onError.mock.calls[0][0].code).toBe('unsupported-synthesis');

    provider.speak('Try again.', { locale: 'en-IN', handlers });
    const second = synthesis.spoken[1];
    second.onerror?.({ error: 'synthesis-failed' });
    expect(handlers.onError.mock.calls[1][0].code).toBe('service-unavailable');

    provider.stop();
    expect(synthesis.cancel).toHaveBeenCalledTimes(1);
    expect(provider.isSpeaking()).toBe(false);
  });

  it('reports a clear error when synthesis APIs are missing or text is empty', () => {
    const missing = new BrowserSpeechSynthesisProvider({
      synthesis: null,
      utteranceConstructor: null,
    });
    const handlers = { onStart: vi.fn(), onEnd: vi.fn(), onError: vi.fn() };
    missing.speak('Hello', { locale: 'en-IN', handlers });
    expect(handlers.onError.mock.calls[0][0].code).toBe('unsupported-synthesis');

    const { provider } = makeSynthesisProvider();
    const emptyHandlers = { onStart: vi.fn(), onEnd: vi.fn(), onError: vi.fn() };
    provider.speak('   ', { locale: 'en-IN', handlers: emptyHandlers });
    expect(emptyHandlers.onError).toHaveBeenCalledTimes(1);
  });
});

describe('detectVoiceCapabilities', () => {
  it('reports provider support, per-language voice availability, manual-only language support and privacy limits', () => {
    const capabilities = detectVoiceCapabilities(
      [
        { name: 'English India', lang: 'en-IN', default: true, localService: true },
        { name: 'Hindi', lang: 'hi', default: false, localService: true },
      ],
      {
        recognitionSupported: true,
        synthesisSupported: true,
        microphonePermissionApiSupported: true,
        bargeInDetectionSupported: false,
      },
    );

    expect(capabilities.recognitionSupported).toBe(true);
    expect(capabilities.synthesisSupported).toBe(true);
    expect(capabilities.automaticLanguageDetectionSupported).toBe(false);
    expect(capabilities.recognitionProvider).toBe('browser-web-speech');
    expect(capabilities.synthesisProvider).toBe('browser-speech-synthesis');
    expect(capabilities.languages['en-IN' as VoiceLanguageCode].synthesisVoice).toBe('installed');
    expect(capabilities.languages['hi-IN' as VoiceLanguageCode].synthesisVoice).toBe(
      'language-match-only',
    );
    expect(capabilities.languages['te-IN' as VoiceLanguageCode].synthesisVoice).toBe('missing');
    expect(capabilities.limitations.join(' ')).toContain('Automatic language detection is not provided');
    expect(capabilities.limitations.join(' ')).toContain('does not record or store raw microphone audio');
  });

  it('honestly reports unavailable support when browser APIs are missing', () => {
    const capabilities = detectVoiceCapabilities([], {
      recognitionSupported: false,
      synthesisSupported: false,
      microphonePermissionApiSupported: false,
      bargeInDetectionSupported: false,
    });
    expect(capabilities.recognitionProvider).toBe('none');
    expect(capabilities.synthesisProvider).toBe('none');
    expect(capabilities.languages['en-IN' as VoiceLanguageCode].recognition).toBe('unavailable');
    expect(capabilities.limitations[0]).toContain('Speech recognition is not supported');
  });

  it('exposes createVoiceError metadata for UI fallbacks', () => {
    const error = createVoiceError('permission-denied');
    expect(error.recoverable).toBe(true);
    expect(error.fallbackToText).toBe(true);
    expect(createVoiceError('unsupported-recognition').recoverable).toBe(false);
  });
});
