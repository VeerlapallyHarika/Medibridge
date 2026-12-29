/**
 * Real-time microphone RMS amplitude and frequency-band monitor for Advanced Voice Mode.
 *
 * Reads short-term RMS energy and voice-range FFT bins from an in-memory Web Audio AnalyserNode
 * strictly to animate the central audio waveform in response to actual microphone input. No audio
 * is recorded, buffered to disk, or transmitted anywhere. Cleans up tracks and AudioContext
 * immediately on stop().
 */

import { computeRms } from './voiceActivityDetector';

export const DEFAULT_SPECTRUM_BANDS = 9;

export interface AudioLevelMonitorOptions {
  onLevel: (level: number) => void;
  /** Optional real-time normalized voice-range frequency bands (0–1) for the waveform bars. */
  onSpectrum?: (bands: number[]) => void;
  /** Number of symmetrical frequency bands to emit (default 9). */
  bandCount?: number;
  /** Sample interval in milliseconds. */
  intervalMs?: number;
  /** RMS value that maps to 1.0 normalized level. */
  gainScale?: number;
}

export interface AudioLevelMonitor {
  start(): Promise<void>;
  stop(): void;
  isActive(): boolean;
}

interface AudioContextWindow extends Window {
  AudioContext?: typeof AudioContext;
  webkitAudioContext?: typeof AudioContext;
}

export function createAudioLevelMonitor(options: AudioLevelMonitorOptions): AudioLevelMonitor {
  const intervalMs = options.intervalMs ?? 55;
  const gainScale = options.gainScale ?? 0.18;
  const bandCount = Math.max(3, options.bandCount ?? DEFAULT_SPECTRUM_BANDS);

  let active = false;
  let stream: MediaStream | null = null;
  let audioContext: AudioContext | null = null;
  let source: MediaStreamAudioSourceNode | null = null;
  let analyser: AnalyserNode | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;
  let samples: Float32Array | null = null;
  let frequencyData: Uint8Array | null = null;
  let smoothed = 0;
  let smoothedBands = new Array<number>(bandCount).fill(0);

  const stop = () => {
    const wasActive = active;
    active = false;
    smoothed = 0;
    smoothedBands = new Array<number>(bandCount).fill(0);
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
    frequencyData = null;
    if (wasActive) {
      options.onLevel(0);
      options.onSpectrum?.(new Array<number>(bandCount).fill(0));
    }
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
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.45;
      source.connect(analyser);
      samples = new Float32Array(analyser.fftSize);
      frequencyData = new Uint8Array(analyser.frequencyBinCount);
      active = true;

      timer = setInterval(() => {
        if (!active || !analyser || !samples) return;
        try {
          analyser.getFloatTimeDomainData(
            samples as Parameters<AnalyserNode['getFloatTimeDomainData']>[0],
          );
        } catch {
          return;
        }
        const rms = computeRms(samples);
        const normalized = Math.min(1, Math.max(0, (rms - 0.008) / gainScale));
        // Fast attack, smooth decay for natural waveform responsiveness.
        smoothed = normalized > smoothed ? smoothed * 0.32 + normalized * 0.68 : smoothed * 0.72 + normalized * 0.28;
        options.onLevel(smoothed < 0.01 ? 0 : smoothed);

        if (options.onSpectrum && frequencyData) {
          try {
            analyser.getByteFrequencyData(
              frequencyData as Parameters<AnalyserNode['getByteFrequencyData']>[0],
            );
            // Sample voice-dominant lower frequency bins (~100 Hz – 4 kHz).
            const usableBins = Math.min(frequencyData.length, 32);
            const nextBands = new Array<number>(bandCount);
            const center = (bandCount - 1) / 2;
            for (let i = 0; i < bandCount; i++) {
              // Map symmetric outer->inner indices to voice frequency bins for balanced aesthetics.
              const distFromCenter = Math.abs(i - center);
              const startBin = Math.floor((distFromCenter / Math.max(1, center)) * (usableBins - 4));
              const endBin = Math.min(usableBins, startBin + 4);
              let sum = 0;
              let count = 0;
              for (let bin = startBin; bin < endBin; bin++) {
                sum += frequencyData[bin];
                count += 1;
              }
              const raw = count > 0 ? Math.max(0, (sum / count - 20) / 185) : 0;
              const target = Math.min(1, raw * (0.55 + normalized * 0.9));
              const prev = smoothedBands[i];
              const next = target > prev ? prev * 0.3 + target * 0.7 : prev * 0.72 + target * 0.28;
              smoothedBands[i] = next < 0.015 ? 0 : next;
              nextBands[i] = smoothedBands[i];
            }
            options.onSpectrum(nextBands);
          } catch {
            // Ignore frequency read failure; RMS level still drives the waveform.
          }
        }
      }, intervalMs);
    } catch (error) {
      stop();
      throw error;
    }
  };

  return {
    start,
    stop,
    isActive: () => active,
  };
}
