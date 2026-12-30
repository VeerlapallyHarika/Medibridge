import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Ban,
  BookOpen,
  Bot,
  BrainCircuit,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  FileText,
  GitBranch,
  Info,
  Loader2,
  MinusCircle,
  ShieldAlert,
  SkipForward,
  Slash,
  Sparkles,
  Stethoscope,
  Workflow,
  X,
  XCircle,
} from 'lucide-react';
import type { WorkflowAgentExecution, WorkflowAgentStatus, WorkflowSnapshot } from '@/types/ai';
import { cn } from '@/lib/utils';

type DisplayAgentStatus = WorkflowAgentStatus | 'NOT_SELECTED' | 'IDLE';

const REGISTERED_AGENTS: {
  agent: string;
  displayName: string;
  description: string;
}[] = [
  {
    agent: 'SAFETY',
    displayName: 'Safety Agent',
    description: 'Runs local deterministic emergency warning-sign screening before any AI processing.',
  },
  {
    agent: 'SYMPTOM_ANALYSIS',
    displayName: 'Symptom Analysis Agent',
    description: 'Reviews reported symptoms and structured symptom details.',
  },
  {
    agent: 'REPORT_ANALYSIS',
    displayName: 'Report Analysis Agent',
    description: 'Grounds findings in extracted values from your uploaded medical reports.',
  },
  {
    agent: 'KNOWLEDGE_RETRIEVAL',
    displayName: 'Knowledge Retrieval Agent',
    description: 'Retrieves curated, traceable medical information sources.',
  },
  {
    agent: 'EXPLAINABILITY',
    displayName: 'Explainability Agent',
    description: 'Summarizes evidence, uncertainty, and limitations from prior agent results.',
  },
  {
    agent: 'GENERAL_GUIDANCE',
    displayName: 'General Guidance Agent',
    description: 'Provides patient-friendly general health education.',
  },
];

const STATUS_META: Record<
  DisplayAgentStatus,
  {
    label: string;
    pillClassName: string;
    circleClassName: string;
    iconClassName: string;
    badgeClassName: string;
    connectorClassName: string;
    badgeIcon: typeof CheckCircle2;
  }
> = {
  IDLE: {
    label: 'Ready',
    pillClassName: 'border-slate-200 bg-slate-50 text-slate-500',
    circleClassName: 'border-slate-200 bg-white text-slate-400',
    iconClassName: 'text-slate-400',
    badgeClassName: 'bg-white text-slate-400 border-slate-200',
    connectorClassName: 'bg-slate-200',
    badgeIcon: Clock,
  },
  PENDING: {
    label: 'Waiting',
    pillClassName: 'border-slate-200 bg-slate-100 text-slate-600',
    circleClassName: 'border-slate-300 bg-slate-50 text-slate-500',
    iconClassName: 'text-slate-500',
    badgeClassName: 'bg-slate-100 text-slate-500 border-slate-300',
    connectorClassName: 'bg-slate-200',
    badgeIcon: Clock,
  },
  RUNNING: {
    label: 'Running...',
    pillClassName: 'border-teal-300 bg-teal-600 text-white',
    circleClassName:
      'border-teal-500 bg-teal-50 text-teal-700 ring-4 ring-teal-500/20 shadow-sm',
    iconClassName: 'text-teal-700',
    badgeClassName: 'bg-teal-600 text-white border-white',
    connectorClassName: 'bg-teal-400',
    badgeIcon: Loader2,
  },
  COMPLETED: {
    label: 'Completed',
    pillClassName: 'border-emerald-200 bg-emerald-50 text-emerald-700',
    circleClassName: 'border-emerald-500 bg-emerald-50 text-emerald-700',
    iconClassName: 'text-emerald-700',
    badgeClassName: 'bg-emerald-600 text-white border-white',
    connectorClassName: 'bg-emerald-400',
    badgeIcon: CheckCircle2,
  },
  PARTIAL: {
    label: 'Partial',
    pillClassName: 'border-amber-200 bg-amber-50 text-amber-800',
    circleClassName: 'border-amber-400 bg-amber-50 text-amber-700',
    iconClassName: 'text-amber-700',
    badgeClassName: 'bg-amber-500 text-white border-white',
    connectorClassName: 'bg-amber-300',
    badgeIcon: Info,
  },
  FAILED: {
    label: 'Failed',
    pillClassName: 'border-red-200 bg-red-50 text-red-700',
    circleClassName: 'border-red-500 bg-red-50 text-red-700',
    iconClassName: 'text-red-700',
    badgeClassName: 'bg-red-600 text-white border-white',
    connectorClassName: 'bg-red-300',
    badgeIcon: XCircle,
  },
  BLOCKED: {
    label: 'Blocked',
    pillClassName: 'border-amber-200 bg-amber-50 text-amber-800',
    circleClassName: 'border-amber-500 bg-amber-50 text-amber-700',
    iconClassName: 'text-amber-700',
    badgeClassName: 'bg-amber-500 text-white border-white',
    connectorClassName: 'bg-amber-300',
    badgeIcon: Ban,
  },
  SKIPPED: {
    label: 'Skipped',
    pillClassName: 'border-slate-200 bg-slate-100 text-slate-500',
    circleClassName: 'border-slate-300 bg-slate-50 text-slate-400',
    iconClassName: 'text-slate-400',
    badgeClassName: 'bg-slate-400 text-white border-white',
    connectorClassName: 'bg-slate-200',
    badgeIcon: SkipForward,
  },
  NOT_SELECTED: {
    label: 'Not Selected',
    pillClassName: 'border-slate-200/80 bg-slate-50 text-slate-400',
    circleClassName: 'border-slate-200 bg-slate-50 text-slate-300',
    iconClassName: 'text-slate-300',
    badgeClassName: 'bg-slate-100 text-slate-400 border-slate-200',
    connectorClassName: 'bg-slate-200/60',
    badgeIcon: MinusCircle,
  },
  CANCELLED: {
    label: 'Cancelled',
    pillClassName: 'border-slate-300 bg-slate-200/70 text-slate-700',
    circleClassName: 'border-slate-400 bg-slate-100 text-slate-600',
    iconClassName: 'text-slate-600',
    badgeClassName: 'bg-slate-500 text-white border-white',
    connectorClassName: 'bg-slate-300',
    badgeIcon: Slash,
  },
};

const AGENT_ICONS: Record<string, typeof Bot> = {
  SAFETY: ShieldAlert,
  SYMPTOM_ANALYSIS: Stethoscope,
  REPORT_ANALYSIS: FileText,
  KNOWLEDGE_RETRIEVAL: BookOpen,
  EXPLAINABILITY: BrainCircuit,
  GENERAL_GUIDANCE: Sparkles,
};

function formatDuration(ms?: number | null): string | null {
  if (ms === null || ms === undefined || !Number.isFinite(ms) || ms < 0) return null;
  if (ms < 1000) return `${Math.round(ms)} ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)} s`;
  const mins = Math.floor(ms / 60_000);
  const secs = Math.round((ms % 60_000) / 1000);
  return `${mins}m ${secs}s`;
}

function formatTime(iso?: string | null): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit',
  }).format(date);
}

function resolveDisplayStatus(
  agent: WorkflowAgentExecution,
  hasRun: boolean,
): DisplayAgentStatus {
  if (!hasRun) return 'IDLE';
  if (!agent.selected) return 'NOT_SELECTED';
  return agent.status;
}

function resolveAgentDuration(
  agent: WorkflowAgentExecution,
  displayStatus: DisplayAgentStatus,
  nowMs: number,
): string | null {
  if (displayStatus === 'NOT_SELECTED' || displayStatus === 'IDLE' || displayStatus === 'PENDING') {
    return null;
  }
  const fixed = formatDuration(agent.durationMs);
  if (fixed) return fixed;
  if (displayStatus === 'RUNNING' && agent.startedAt) {
    const startedMs = new Date(agent.startedAt).getTime();
    if (Number.isFinite(startedMs)) {
      return formatDuration(Math.max(0, nowMs - startedMs));
    }
  }
  return null;
}

function resolveStageStatus(
  agents: WorkflowAgentExecution[],
  hasRun: boolean,
): DisplayAgentStatus {
  const statuses = agents.map((a) => resolveDisplayStatus(a, hasRun));
  if (statuses.includes('RUNNING')) return 'RUNNING';
  if (statuses.includes('FAILED')) return 'FAILED';
  if (statuses.includes('CANCELLED')) return 'CANCELLED';
  if (statuses.every((s) => s === 'COMPLETED')) return 'COMPLETED';
  if (statuses.includes('BLOCKED')) return 'BLOCKED';
  if (statuses.includes('PENDING')) return 'PENDING';
  if (statuses.includes('SKIPPED')) return 'SKIPPED';
  if (statuses.every((s) => s === 'IDLE')) return 'IDLE';
  return 'NOT_SELECTED';
}

function StatusPill({ status }: { status: DisplayAgentStatus }) {
  const meta = STATUS_META[status] ?? STATUS_META.IDLE;
  const BadgeIcon = meta.badgeIcon;
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold',
        meta.pillClassName,
      )}
    >
      <BadgeIcon className={cn('h-3 w-3', status === 'RUNNING' && 'animate-spin')} aria-hidden="true" />
      {meta.label}
    </span>
  );
}

function AgentTimelineRow({
  agent,
  displayStatus,
  expanded,
  onToggle,
  nowMs,
  hasRun,
  connectorClassName,
  showConnector = false,
  compactCircle = false,
}: {
  agent: WorkflowAgentExecution;
  displayStatus: DisplayAgentStatus;
  expanded: boolean;
  onToggle: () => void;
  nowMs: number;
  hasRun: boolean;
  connectorClassName?: string;
  showConnector?: boolean;
  compactCircle?: boolean;
}) {
  const Icon = AGENT_ICONS[agent.agent] ?? Bot;
  const meta = STATUS_META[displayStatus] ?? STATUS_META.IDLE;
  const BadgeIcon = meta.badgeIcon;
  const duration = resolveAgentDuration(agent, displayStatus, nowMs);
  const isRunning = displayStatus === 'RUNNING';
  const isNotSelected = displayStatus === 'NOT_SELECTED';
  const isIdle = displayStatus === 'IDLE';
  const isSkipped = displayStatus === 'SKIPPED';
  const isCancelled = displayStatus === 'CANCELLED';
  const isCompleted = displayStatus === 'COMPLETED';
  const isFailed = displayStatus === 'FAILED';
  const isBlocked = displayStatus === 'BLOCKED';

  const activityText =
    (isCompleted || isFailed || isBlocked) && agent.summary
      ? agent.summary
      : agent.description;

  return (
    <div
      data-testid={`workflow-agent-card-${agent.agent}`}
      data-status={displayStatus}
      data-selected={agent.selected}
      className="relative flex gap-3.5"
    >
      {/* Left column: Large circular indicator + vertical connector line */}
      <div className="flex shrink-0 flex-col items-center">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={expanded}
          aria-label={`${agent.displayName}: ${meta.label}`}
          className={cn(
            'relative z-10 flex shrink-0 items-center justify-center rounded-full border-2 transition-all duration-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-500',
            compactCircle ? 'h-12 w-12' : 'h-12 w-12 sm:h-14 sm:w-14',
            meta.circleClassName,
          )}
        >
          {isRunning && (
            <span
              className="pointer-events-none absolute -inset-1 animate-pulse rounded-full border border-teal-400/60"
              aria-hidden="true"
            />
          )}
          <Icon
            className={cn(compactCircle ? 'h-5 w-5' : 'h-5 w-5 sm:h-6 sm:w-6', meta.iconClassName)}
            aria-hidden="true"
          />
          {/* Corner status badge indicator */}
          <span
            className={cn(
              'absolute -bottom-0.5 -right-0.5 flex h-5 w-5 items-center justify-center rounded-full border-2 shadow-xs',
              meta.badgeClassName,
            )}
          >
            <BadgeIcon
              className={cn('h-3 w-3', isRunning && 'animate-spin')}
              aria-hidden="true"
            />
          </span>
        </button>

        {showConnector && (
          <div
            className={cn(
              'mt-1.5 w-[2.5px] flex-1 rounded-full transition-colors duration-300',
              connectorClassName ?? meta.connectorClassName,
            )}
            aria-hidden="true"
          />
        )}
      </div>

      {/* Right column: Agent info + expandable details */}
      <div className={cn('min-w-0 flex-1', showConnector && 'pb-5')}>
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={expanded}
          className={cn(
            'group flex w-full flex-col rounded-xl px-2 py-1.5 text-left transition-colors hover:bg-white/90',
            isRunning && 'bg-white/90 ring-1 ring-teal-200/80 shadow-soft',
            isNotSelected && 'opacity-70',
          )}
        >
          <span className="flex w-full items-center justify-between gap-2">
            <span
              className={cn(
                'truncate text-sm font-semibold leading-tight',
                isNotSelected || isIdle ? 'text-slate-500' : 'text-navy-900',
              )}
            >
              {agent.displayName}
            </span>
            {expanded ? (
              <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground opacity-70 group-hover:opacity-100" aria-hidden="true" />
            )}
          </span>

          <span
            className={cn(
              'mt-0.5 line-clamp-2 text-[11px] leading-snug',
              isRunning ? 'font-medium text-teal-900' : 'text-muted-foreground',
            )}
          >
            {activityText}
          </span>

          <span className="mt-2 flex flex-wrap items-center gap-2">
            <StatusPill status={displayStatus} />
            {duration && (
              <span className="inline-flex items-center gap-1 font-mono text-[10px] font-medium text-slate-600">
                <Clock className="h-2.5 w-2.5" aria-hidden="true" />
                {duration}
              </span>
            )}
          </span>
        </button>

        {expanded && (
          <div className="mt-2 space-y-2 rounded-xl border border-border/80 bg-white px-3 py-2.5 text-[11px] leading-relaxed text-navy-800 shadow-soft">
            <p className="text-muted-foreground">{agent.description}</p>

            <dl className="grid grid-cols-2 gap-x-2 gap-y-1.5 text-[10px]">
              <div>
                <dt className="font-semibold uppercase tracking-wider text-muted-foreground">Status</dt>
                <dd className="font-medium text-navy-900">{meta.label}</dd>
              </div>
              <div>
                <dt className="font-semibold uppercase tracking-wider text-muted-foreground">Selected</dt>
                <dd className="font-medium text-navy-900">
                  {!hasRun ? '—' : agent.selected ? 'Yes' : 'No'}
                </dd>
              </div>
              {agent.startedAt && (
                <div>
                  <dt className="font-semibold uppercase tracking-wider text-muted-foreground">Started</dt>
                  <dd className="text-navy-800">{formatTime(agent.startedAt) ?? '—'}</dd>
                </div>
              )}
              {agent.completedAt && (
                <div>
                  <dt className="font-semibold uppercase tracking-wider text-muted-foreground">Completed</dt>
                  <dd className="text-navy-800">{formatTime(agent.completedAt) ?? '—'}</dd>
                </div>
              )}
              {duration && (
                <div className="col-span-2">
                  <dt className="font-semibold uppercase tracking-wider text-muted-foreground">Duration</dt>
                  <dd className="font-mono text-navy-900">{duration}</dd>
                </div>
              )}
            </dl>

            {agent.routingReason && (
              <div className="rounded-lg border border-teal-200/70 bg-teal-50/50 px-2.5 py-1.5">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-teal-800">
                  {agent.selected ? 'Selection reason' : 'Routing note'}
                </p>
                <p className="mt-0.5 text-teal-950">{agent.routingReason}</p>
              </div>
            )}

            {agent.summary && (
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Safe summary
                </p>
                <p className="mt-0.5">{agent.summary}</p>
              </div>
            )}

            {agent.safetyFlags.length > 0 && (
              <div className="rounded-lg border border-amber-200 bg-amber-50/70 px-2.5 py-1.5">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-amber-900">
                  Safety flags
                </p>
                <ul className="mt-0.5 list-disc space-y-0.5 pl-4">
                  {agent.safetyFlags.map((flag, index) => (
                    <li key={`flag-${index}`}>{flag}</li>
                  ))}
                </ul>
              </div>
            )}

            {agent.limitations.length > 0 && (
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Limitations &amp; warnings
                </p>
                <ul className="mt-0.5 list-disc space-y-0.5 pl-4 text-muted-foreground">
                  {agent.limitations.map((item, index) => (
                    <li key={`lim-${index}`}>{item}</li>
                  ))}
                </ul>
              </div>
            )}

            {agent.evidence.length > 0 && (
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Evidence used
                </p>
                <ul className="mt-0.5 list-disc space-y-0.5 pl-4">
                  {agent.evidence.map((item, index) => (
                    <li key={`ev-${index}`}>{item}</li>
                  ))}
                </ul>
              </div>
            )}

            {agent.uncertainties.length > 0 && (
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Uncertainties
                </p>
                <ul className="mt-0.5 list-disc space-y-0.5 pl-4">
                  {agent.uncertainties.map((item, index) => (
                    <li key={`unc-${index}`}>{item}</li>
                  ))}
                </ul>
              </div>
            )}

            {isNotSelected && (
              <p className="text-[10px] text-slate-500">
                Not selected by the routing policy for this query.
              </p>
            )}
            {isSkipped && (
              <p className="text-[10px] text-muted-foreground">
                This agent was selected but did not produce a result before the run ended.
              </p>
            )}
            {isCancelled && (
              <p className="text-[10px] text-slate-600">
                Execution was cancelled before this agent completed.
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export interface AssistantWorkflowPanelProps {
  snapshot: WorkflowSnapshot | null | undefined;
  conversationId?: string | null;
  isLoading?: boolean;
  isLiveConnected?: boolean;
  error?: string | null;
  onRetry?: () => void;
  onClose?: () => void;
  className?: string;
}

export function AssistantWorkflowPanel({
  snapshot,
  conversationId,
  isLoading = false,
  isLiveConnected = false,
  error = null,
  onRetry,
  onClose,
  className,
}: AssistantWorkflowPanelProps) {
  const [expandedAgents, setExpandedAgents] = useState<Record<string, boolean>>({});
  const [detailsExpanded, setDetailsExpanded] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const activeStageRef = useRef<HTMLDivElement | null>(null);

  const hasRun = Boolean(snapshot?.available);
  const isRunningRun = snapshot?.live === true || snapshot?.runStatus === 'RUNNING';

  // Always maintain all 6 registered agents (never RECOMMENDATION).
  const allAgents = useMemo<WorkflowAgentExecution[]>(() => {
    const byName = new Map<string, WorkflowAgentExecution>();
    for (const item of snapshot?.agents ?? []) {
      if (item.agent !== 'RECOMMENDATION') {
        byName.set(item.agent, item);
      }
    }
    return REGISTERED_AGENTS.map((def) => {
      const actual = byName.get(def.agent);
      if (actual) return actual;
      return {
        agent: def.agent,
        displayName: def.displayName,
        description: def.description,
        status: 'SKIPPED',
        selected: false,
        stage: -1,
        parallelGroup: null,
        startedAt: null,
        completedAt: null,
        durationMs: null,
        summary: null,
        routingReason: null,
        limitations: [],
        safetyFlags: [],
        evidence: [],
        uncertainties: [],
      };
    });
  }, [snapshot]);

  const runningAgents = useMemo(
    () => (hasRun ? allAgents.filter((a) => a.selected && a.status === 'RUNNING') : []),
    [allAgents, hasRun],
  );
  const hasRunningAgent = runningAgents.length > 0;
  const activeAgentKey = runningAgents.map((a) => a.agent).join(',');

  useEffect(() => {
    if (!hasRunningAgent && !isRunningRun) return;
    setNowMs(Date.now());
    const timer = window.setInterval(() => setNowMs(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, [hasRunningAgent, isRunningRun]);

  useEffect(() => {
    if (!activeAgentKey) return;
    activeStageRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [activeAgentKey, snapshot?.runId]);

  const selectedAgents = useMemo(
    () => (hasRun ? allAgents.filter((agent) => agent.selected) : []),
    [allAgents, hasRun],
  );
  const unselectedAgents = useMemo(
    () => (hasRun ? allAgents.filter((agent) => !agent.selected) : allAgents),
    [allAgents, hasRun],
  );

  // Stage groups for selected agents (supports true concurrent parallel execution only when backend records it)
  const stages = useMemo(() => {
    const groups = new Map<number, WorkflowAgentExecution[]>();
    let syntheticStage = -1;
    for (const agent of selectedAgents) {
      const stage = agent.stage > 0 ? agent.stage : syntheticStage--;
      const list = groups.get(stage) ?? [];
      list.push(agent);
      groups.set(stage, list);
    }
    return Array.from(groups.entries()).sort((a, b) => {
      const aPositive = a[0] > 0;
      const bPositive = b[0] > 0;
      if (aPositive && !bPositive) return -1;
      if (!aPositive && bPositive) return 1;
      return aPositive ? a[0] - b[0] : b[0] - a[0];
    });
  }, [selectedAgents]);

  const summaryCounts = useMemo(() => {
    const totalRegistered = REGISTERED_AGENTS.length;
    if (!hasRun) {
      return {
        totalRegistered,
        selected: 0,
        executed: 0,
        completed: 0,
        failed: 0,
        skippedOrUnselected: totalRegistered,
      };
    }
    const selected = selectedAgents.length;
    const completed = selectedAgents.filter((a) => a.status === 'COMPLETED').length;
    const failed = selectedAgents.filter((a) => a.status === 'FAILED').length;
    const blocked = selectedAgents.filter((a) => a.status === 'BLOCKED').length;
    const running = selectedAgents.filter((a) => a.status === 'RUNNING').length;
    const executed = completed + failed + blocked + running;
    const selectedSkipped = selectedAgents.filter(
      (a) => a.status === 'SKIPPED' || a.status === 'CANCELLED',
    ).length;
    const unselected = allAgents.filter((a) => !a.selected).length;
    return {
      totalRegistered,
      selected,
      executed,
      completed,
      failed,
      skippedOrUnselected: selectedSkipped + unselected,
    };
  }, [allAgents, selectedAgents, hasRun]);

  const totalElapsedDisplay = useMemo(() => {
    if (!snapshot) return null;
    if (isRunningRun && snapshot.startedAt) {
      const startMs = new Date(snapshot.startedAt).getTime();
      if (Number.isFinite(startMs) && nowMs >= startMs) {
        return formatDuration(nowMs - startMs);
      }
    }
    if (
      typeof snapshot.totalDurationMs === 'number' &&
      Number.isFinite(snapshot.totalDurationMs) &&
      snapshot.totalDurationMs >= 0
    ) {
      return formatDuration(snapshot.totalDurationMs);
    }
    if (snapshot.startedAt && snapshot.completedAt) {
      const startMs = new Date(snapshot.startedAt).getTime();
      const stopMs = new Date(snapshot.completedAt).getTime();
      if (Number.isFinite(startMs) && Number.isFinite(stopMs) && stopMs > startMs) {
        return formatDuration(stopMs - startMs);
      }
    }
    // Fallback wall-clock span across executed agents (never sum durations).
    let minStart = Number.POSITIVE_INFINITY;
    let maxEnd = Number.NEGATIVE_INFINITY;
    for (const agent of snapshot.agents ?? []) {
      if (agent.startedAt) {
        const ms = new Date(agent.startedAt).getTime();
        if (Number.isFinite(ms) && ms < minStart) minStart = ms;
      }
      if (agent.completedAt) {
        const ms = new Date(agent.completedAt).getTime();
        if (Number.isFinite(ms) && ms > maxEnd) maxEnd = ms;
      }
    }
    if (Number.isFinite(minStart) && Number.isFinite(maxEnd) && maxEnd > minStart) {
      return formatDuration(maxEnd - minStart);
    }
    if (snapshot.startedAt && snapshot.completedAt) {
      const startMs = new Date(snapshot.startedAt).getTime();
      const stopMs = new Date(snapshot.completedAt).getTime();
      if (Number.isFinite(startMs) && Number.isFinite(stopMs) && stopMs >= startMs) {
        return formatDuration(stopMs - startMs);
      }
    }
    return null;
  }, [snapshot, isRunningRun, nowMs]);

  const runStatusLabel =
    snapshot?.live || snapshot?.runStatus === 'RUNNING'
      ? 'Running'
      : snapshot?.runStatus === 'COMPLETED'
        ? 'Completed'
        : snapshot?.runStatus === 'BLOCKED'
          ? 'Blocked'
          : snapshot?.runStatus === 'FAILED'
            ? 'Failed'
            : snapshot?.runStatus === 'CANCELLED'
              ? 'Cancelled'
              : snapshot?.runStatus === 'PARTIAL'
                ? 'Partial'
                : snapshot?.runStatus === 'PENDING'
                  ? 'Pending'
                  : 'Ready';

  const effectiveConversationId = snapshot?.conversationId || conversationId || null;

  return (
    <div className={cn('flex h-full min-h-0 w-full flex-col bg-slate-50/70', className)}>
      {/* Workflow panel header */}
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border/80 bg-white px-4 py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-700 ring-1 ring-teal-200/70">
            <Workflow className="h-4 w-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="truncate text-sm font-semibold text-navy-900">Agent Workflow</h2>
              {(isLiveConnected || isRunningRun) && (
                <span className="inline-flex items-center gap-1 rounded-full bg-teal-50 px-2 py-0.5 text-[10px] font-semibold text-teal-700 ring-1 ring-teal-200">
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-teal-600" />
                  Live
                </span>
              )}
            </div>
            <p className="truncate text-[11px] text-muted-foreground">
              {runningAgents.length > 1
                ? `${runningAgents.length} agents running in parallel`
                : runningAgents.length === 1
                  ? `${runningAgents[0].displayName} · Running...`
                  : hasRun
                    ? `${runStatusLabel}${totalElapsedDisplay ? ` · ${totalElapsedDisplay}` : ''}`
                    : 'All 6 registered agents ready'}
            </p>
          </div>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close workflow panel"
            className="rounded-lg p-1.5 text-muted-foreground transition-colors hover:bg-slate-100 hover:text-navy-900"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
      </div>

      {/* Scrollable vertical timeline body */}
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-5">
        {error && (
          <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-800">
            <p>{error}</p>
            {onRetry && (
              <button type="button" onClick={onRetry} className="mt-1 font-semibold underline">
                Try again
              </button>
            )}
          </div>
        )}

        {!hasRun && isLoading && (
          <div className="mb-4 flex items-center gap-2 rounded-xl border border-border bg-white p-3 text-xs text-muted-foreground shadow-soft">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-teal-600" aria-hidden="true" />
            Waiting for routing decision…
          </div>
        )}

        <div className="space-y-5">
          {snapshot?.emergencyEscalation && (
            <div className="flex items-start gap-2.5 rounded-2xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-900">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-red-700" aria-hidden="true" />
              <div>
                <p className="font-semibold">Emergency Early Return</p>
                <p className="mt-0.5 text-[11px] leading-relaxed">
                  Local deterministic safety rules triggered immediate escalation. Optional AI agents were not executed.
                </p>
              </div>
            </div>
          )}

          {snapshot?.runStatus === 'CANCELLED' && (
            <div className="flex items-start gap-2.5 rounded-2xl border border-slate-300 bg-slate-100 px-3.5 py-2.5 text-xs text-slate-800">
              <Slash className="mt-0.5 h-4 w-4 shrink-0 text-slate-600" aria-hidden="true" />
              <div>
                <p className="font-semibold">Execution Cancelled</p>
                <p className="mt-0.5 text-[11px]">
                  This run was stopped before remaining agents completed.
                </p>
              </div>
            </div>
          )}

          {/* Selected agents vertical execution timeline */}
          {hasRun && stages.length > 0 && (
            <div aria-label="Selected agent execution timeline">
              <p className="mb-3 px-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                Execution Timeline ({selectedAgents.length} Selected)
              </p>

              <div role="list">
                {stages.map(([stage, stageAgents], idx) => {
                  const sharedGroup = stageAgents[0]?.parallelGroup;
                  const isParallel =
                    stageAgents.length > 1 &&
                    Boolean(sharedGroup) &&
                    stageAgents.every((a) => a.parallelGroup === sharedGroup);
                  const anyParallelRunning = stageAgents.some((a) => a.status === 'RUNNING');
                  const stageStatus = resolveStageStatus(stageAgents, hasRun);
                  const meta = STATUS_META[stageStatus] ?? STATUS_META.PENDING;
                  const isLast = idx === stages.length - 1;

                  if (!isParallel) {
                    const agent = stageAgents[0];
                    const key = `${snapshot?.runId ?? 'run'}-${agent.agent}`;
                    return (
                      <div
                        key={`stage-${stage}`}
                        ref={stageStatus === 'RUNNING' ? activeStageRef : undefined}
                        role="listitem"
                      >
                        <AgentTimelineRow
                          agent={agent}
                          displayStatus={resolveDisplayStatus(agent, hasRun)}
                          expanded={Boolean(expandedAgents[key])}
                          nowMs={nowMs}
                          hasRun={hasRun}
                          showConnector={!isLast}
                          connectorClassName={meta.connectorClassName}
                          onToggle={() =>
                            setExpandedAgents((current) => ({
                              ...current,
                              [key]: !current[key],
                            }))
                          }
                        />
                      </div>
                    );
                  }

                  return (
                    <div
                      key={`stage-${stage}`}
                      ref={stageStatus === 'RUNNING' ? activeStageRef : undefined}
                      role="listitem"
                      data-testid="parallel-execution-group"
                      className="relative"
                    >
                      <div className="mb-2 flex items-center gap-1.5 pl-1">
                        <span className="inline-flex items-center gap-1 rounded-full bg-teal-50 px-2 py-0.5 text-[10px] font-semibold text-teal-700 ring-1 ring-teal-200/80">
                          <GitBranch className="h-3 w-3" aria-hidden="true" />
                          {anyParallelRunning ? 'Running in Parallel' : 'Executed in Parallel'}
                        </span>
                      </div>
                      <div className="rounded-2xl border border-teal-200/80 bg-teal-50/25 p-3">
                        <div className="space-y-3">
                          {stageAgents.map((agent) => {
                            const key = `${snapshot?.runId ?? 'run'}-${agent.agent}`;
                            return (
                              <AgentTimelineRow
                                key={key}
                                agent={agent}
                                displayStatus={resolveDisplayStatus(agent, hasRun)}
                                expanded={Boolean(expandedAgents[key])}
                                nowMs={nowMs}
                                hasRun={hasRun}
                                compactCircle
                                onToggle={() =>
                                  setExpandedAgents((current) => ({
                                    ...current,
                                    [key]: !current[key],
                                  }))
                                }
                              />
                            );
                          })}
                        </div>
                      </div>
                      {!isLast && (
                        <div className="flex h-6 justify-start pl-[27px] sm:pl-[30px]" aria-hidden="true">
                          <div className={cn('w-[2.5px] rounded-full', meta.connectorClassName)} />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Separate section for unselected (or idle) registered agents */}
          {unselectedAgents.length > 0 && (
            <div className={cn(hasRun && 'border-t border-border/70 pt-4')}>
              <p className="mb-3 px-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                {hasRun
                  ? `Not Selected (${unselectedAgents.length})`
                  : `Registered Agents (${REGISTERED_AGENTS.length})`}
              </p>
              <div className="space-y-2.5">
                {unselectedAgents.map((agent) => {
                  const key = `${snapshot?.runId ?? 'idle'}-${agent.agent}`;
                  return (
                    <AgentTimelineRow
                      key={key}
                      agent={agent}
                      displayStatus={resolveDisplayStatus(agent, hasRun)}
                      expanded={Boolean(expandedAgents[key])}
                      nowMs={nowMs}
                      hasRun={hasRun}
                      compactCircle
                      onToggle={() =>
                        setExpandedAgents((current) => ({
                          ...current,
                          [key]: !current[key],
                        }))
                      }
                    />
                  );
                })}
              </div>
            </div>
          )}

          {/* Expandable Execution Details Section */}
          {hasRun && snapshot && (
            <div className="rounded-2xl border border-border/80 bg-white shadow-soft">
              <button
                type="button"
                onClick={() => setDetailsExpanded((open) => !open)}
                aria-expanded={detailsExpanded}
                className="flex w-full items-center justify-between gap-2 rounded-2xl px-3.5 py-2.5 text-left text-xs font-semibold text-navy-900 transition-colors hover:bg-slate-50/80"
              >
                <span className="flex items-center gap-2">
                  <Info className="h-3.5 w-3.5 text-teal-600" aria-hidden="true" />
                  Execution Details
                </span>
                {detailsExpanded ? (
                  <ChevronDown className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                ) : (
                  <ChevronRight className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                )}
              </button>

              {detailsExpanded && (
                <div className="space-y-3 border-t border-border/70 px-3.5 py-3 text-[11px]">
                  <dl className="grid grid-cols-2 gap-x-3 gap-y-2">
                    <div className="col-span-2">
                      <dt className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                        Conversation ID
                      </dt>
                      <dd className="mt-0.5 break-all font-mono text-[10px] text-navy-900">
                        {effectiveConversationId ?? '—'}
                      </dd>
                    </div>
                    {snapshot.runId && (
                      <div className="col-span-2">
                        <dt className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                          Execution ID
                        </dt>
                        <dd className="mt-0.5 break-all font-mono text-[10px] text-navy-900">
                          {snapshot.runId}
                        </dd>
                      </div>
                    )}
                    <div>
                      <dt className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                        Overall Status
                      </dt>
                      <dd className="mt-0.5 font-semibold text-navy-900">{runStatusLabel}</dd>
                    </div>
                    <div>
                      <dt className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                        Total Elapsed Time
                      </dt>
                      <dd className="mt-0.5 font-semibold text-navy-900">
                        {totalElapsedDisplay ?? '—'}
                      </dd>
                    </div>
                    {snapshot.startedAt && (
                      <div>
                        <dt className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                          Started
                        </dt>
                        <dd className="mt-0.5 text-navy-800">{formatTime(snapshot.startedAt) ?? '—'}</dd>
                      </div>
                    )}
                    {snapshot.completedAt && (
                      <div>
                        <dt className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                          Completed
                        </dt>
                        <dd className="mt-0.5 text-navy-800">{formatTime(snapshot.completedAt) ?? '—'}</dd>
                      </div>
                    )}
                    {snapshot.responseType && (
                      <div className="col-span-2">
                        <dt className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                          Response Type
                        </dt>
                        <dd className="mt-0.5 font-medium text-navy-900">
                          {snapshot.responseType.replace(/_/g, ' ')}
                        </dd>
                      </div>
                    )}
                  </dl>

                  {selectedAgents.length > 0 && (
                    <div className="border-t border-border/60 pt-2.5">
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                        Agent Durations
                      </p>
                      <ul className="mt-1.5 space-y-1">
                        {selectedAgents.map((agent) => {
                          const d = resolveAgentDuration(
                            agent,
                            resolveDisplayStatus(agent, hasRun),
                            nowMs,
                          );
                          return (
                            <li
                              key={`dur-${agent.agent}`}
                              className="flex items-center justify-between gap-2 text-[11px]"
                            >
                              <span className="truncate text-navy-800">{agent.displayName}</span>
                              <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
                                {d ?? '—'}
                              </span>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  )}

                  {snapshot.routingReasons.length > 0 && (
                    <div className="border-t border-border/60 pt-2.5">
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                        Routing Policy Decisions
                      </p>
                      <ul className="mt-1 space-y-1 text-[11px] text-navy-800">
                        {snapshot.routingReasons.map((reason, index) => (
                          <li key={`reason-${index}`} className="flex items-start gap-1.5">
                            <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-teal-500" />
                            <span>{reason}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {snapshot.errorCode && (
                    <div className="rounded-lg bg-amber-50 px-2.5 py-1.5 text-[10px] font-medium text-amber-900">
                      Status code: {snapshot.errorCode}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Execution Summary footer */}
      <div className="shrink-0 border-t border-border/80 bg-white px-4 py-3">
        <dl className="grid grid-cols-3 gap-x-2 gap-y-1.5 text-[10px]">
          <div>
            <dt className="text-muted-foreground">Registered</dt>
            <dd className="font-semibold text-navy-900">{summaryCounts.totalRegistered}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Selected</dt>
            <dd className="font-semibold text-navy-900">{summaryCounts.selected}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Executed</dt>
            <dd className="font-semibold text-navy-900">{summaryCounts.executed}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Completed</dt>
            <dd className="font-semibold text-emerald-700">{summaryCounts.completed}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Failed</dt>
            <dd className={cn('font-semibold', summaryCounts.failed > 0 ? 'text-red-700' : 'text-navy-900')}>
              {summaryCounts.failed}
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Skipped / Unsel.</dt>
            <dd className="font-semibold text-slate-600">{summaryCounts.skippedOrUnselected}</dd>
          </div>
        </dl>
        {totalElapsedDisplay && (
          <p className="mt-2 flex items-center justify-between border-t border-border/60 pt-1.5 text-[10px]">
            <span className="text-muted-foreground">Total Duration</span>
            <span className="font-mono font-semibold text-navy-900">{totalElapsedDisplay}</span>
          </p>
        )}
      </div>

      {/* Footer privacy note */}
      <div className="shrink-0 border-t border-border/60 bg-slate-50/70 px-4 py-2 text-[10px] leading-snug text-muted-foreground">
        Live backend execution status only — no hidden reasoning, prompts, or raw records.
      </div>
    </div>
  );
}
