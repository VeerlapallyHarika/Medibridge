/**
 * Lightweight voice-activity detector used only for spoken barge-in while the assistant is
 * speaking. It computes short-term RMS energy from a temporary microphone stream and stops
 * immediately when speech is detected. No audio is recorded, buffered to disk, or uploaded.
 *
 * This is an enhancement on top of the explicit microphone/stop-speaking interrupt control; if the
 * browser cannot provide Web Audio or microphone access, barge-in is skipped safely.
 */

export interface BargeInDetectorOptions {
  onSpeechStart: () => void;
  /** Minimum RMS threshold (0-1). */
  threshold?: number;
  /** Time spent measuring ambient/speaker baseline before detection starts. */
  calibrationMs?: number;
  /** How long energy must stay above threshold before it counts as speech. */
  holdMs?: number;
  /** Poll interval for energy sampling. */
  pollIntervalMs?: number;
}

export interface BargeInDetector {
  start(): Promise<void>;
  stop(): void;
  isActive(): boolean;
}

interface AudioContextWindow extends Window {
  AudioContext?: typeof AudioContext;
  webkitAudioContext?: typeof AudioContext;
}

export function computeRms(samples: Float32Array): number {
  if (samples.length === 0) return 0;
  let sumSquares = 0;
  for (let i = 0; i < samples.length; i++) {
    const value = samples[i];
    sumSquares += value * value;
  }
  return Math.sqrt(sumSquares / samples.length);
}

export function createBargeInDetector(options: BargeInDetectorOptions): BargeInDetector {
  const baseThreshold = options.threshold ?? 0.055;
  const calibrationMs = options.calibrationMs ?? 300;
  const holdMs = options.holdMs ?? 160;
  const pollIntervalMs = options.pollIntervalMs ?? 50;

  let active = false;
  let triggered = false;
  let stream: MediaStream | null = null;
  let audioContext: AudioContext | null = null;
  let source: MediaStreamAudioSourceNode | null = null;
  let analyser: AnalyserNode | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;
  let samples: Float32Array | null = null;
  let startTime = 0;
  let baselineSum = 0;
  let baselineCount = 0;
  let baselineRms = 0;
  let consecutiveSpeechMs = 0;

  const cleanup = () => {
    if (timer !== null) {
      clearInterval(timer);
      timer = null;
    }
    if (source) {
      try {
        source.disconnect();
      } catch {
        // Ignore disconnect failure.
      }
      source = null;
    }
    if (analyser) {
      try {
        analyser.disconnect();
      } catch {
        // Ignore disconnect failure.
      }
      analyser = null;
    }
    if (audioContext) {
      try {
        void audioContext.close();
      } catch {
        // Ignore close failure.
      }
      audioContext = null;
    }
    if (stream) {
      stream.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // Track may already be stopped.
        }
      });
      stream = null;
    }
    samples = null;
    active = false;
  };

  const start = async (): Promise<void> => {
    if (active) return;
    if (typeof window === 'undefined' || typeof navigator === 'undefined') {
      throw new Error('Audio APIs are unavailable.');
    }
    const audioWindow = window as AudioContextWindow;
    const AudioContextCtor = audioWindow.AudioContext ?? audioWindow.webkitAudioContext;
    if (!AudioContextCtor || !navigator.mediaDevices?.getUserMedia) {
      throw new Error('Web Audio or microphone APIs are unavailable.');
    }

    triggered = false;
    baselineSum = 0;
    baselineCount = 0;
    baselineRms = 0;
    consecutiveSpeechMs = 0;

    stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });

    try {
      audioContext = new AudioContextCtor();
      if (audioContext.state === 'suspended') {
        await audioContext.resume().catch(() => undefined);
      }
      source = audioContext.createMediaStreamSource(stream);
      analyser = audioContext.createAnalyser();
      analyser.fftSize = 512;
      analyser.smoothingTimeConstant = 0.2;
      source.connect(analyser);
      samples = new Float32Array(analyser.fftSize);
      active = true;
      startTime = Date.now();

      timer = setInterval(() => {
        if (!active || triggered || !analyser || !samples) return;
        try {
          analyser.getFloatTimeDomainData(
            samples as Parameters<AnalyserNode['getFloatTimeDomainData']>[0],
          );
        } catch {
          return;
        }
        const rms = computeRms(samples);
        const elapsed = Date.now() - startTime;

        if (elapsed < calibrationMs) {
          baselineSum += rms;
          baselineCount += 1;
          baselineRms = baselineCount > 0 ? baselineSum / baselineCount : 0;
          return;
        }

        const effectiveThreshold = Math.max(baseThreshold, baselineRms * 3 + 0.02);
        if (rms > effectiveThreshold) {
          consecutiveSpeechMs += pollIntervalMs;
        } else {
          consecutiveSpeechMs = 0;
        }

        if (consecutiveSpeechMs >= holdMs) {
          triggered = true;
          cleanup();
          options.onSpeechStart();
        }
      }, pollIntervalMs);
    } catch (error) {
      cleanup();
      throw error;
    }
  };

  return {
    start,
    stop: cleanup,
    isActive: () => active,
  };
}
