import { cn } from '@/lib/utils';

export interface VoiceWaveformProps {
  active: boolean;
  variant?: 'listening' | 'speaking' | 'paused' | 'idle';
  barCount?: number;
  className?: string;
}

const BAR_HEIGHTS = [35, 60, 85, 50, 100, 70, 45, 90, 65, 40, 80, 55, 95, 60, 45, 75, 50, 30];

/**
 * Decorative activity bars. They do not visualize actual audio amplitude or capture audio — they
 * only give visual feedback for listening/speaking states and are hidden from assistive tech because
 * VoiceStatusIndicator already announces the state in text.
 */
export function VoiceWaveform({
  active,
  variant = 'listening',
  barCount = 16,
  className,
}: VoiceWaveformProps) {
  const colorClass =
    variant === 'speaking'
      ? 'bg-navy-700'
      : variant === 'paused'
        ? 'bg-amber-500'
        : variant === 'listening'
          ? 'bg-teal-600'
          : 'bg-slate-300';

  return (
    <div
      aria-hidden="true"
      data-testid="voice-waveform"
      data-active={active ? 'true' : 'false'}
      data-variant={variant}
      className={cn(
        'flex h-8 items-center justify-center gap-[3px] rounded-lg border border-border/70 bg-white/80 px-2.5',
        className,
      )}
    >
      {Array.from({ length: barCount }, (_, index) => {
        const height = BAR_HEIGHTS[index % BAR_HEIGHTS.length];
        return (
          <span
            key={index}
            className={cn(
              'w-[3px] rounded-full transition-all duration-300',
              colorClass,
              active ? 'animate-pulse motion-reduce:animate-none' : 'opacity-50',
            )}
            style={{
              height: active ? `${Math.max(20, height)}%` : '22%',
              animationDuration: `${700 + (index % 5) * 160}ms`,
              animationDelay: `${(index % 7) * 90}ms`,
            }}
          />
        );
      })}
    </div>
  );
}
