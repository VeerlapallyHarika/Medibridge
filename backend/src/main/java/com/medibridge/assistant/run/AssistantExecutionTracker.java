package com.medibridge.assistant.run;

import com.medibridge.assistant.agent.AssistantAgentResult;
import com.medibridge.assistant.agent.AssistantAgentResultStatus;
import com.medibridge.assistant.agent.AssistantAgentType;
import org.springframework.stereotype.Component;

import java.time.Instant;
import java.util.ArrayList;
import java.util.Collections;
import java.util.EnumMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.function.Consumer;

/**
 * Bounded, in-memory live execution ledger for in-flight assistant runs.
 *
 * <p>This is only a real-time view over the actual orchestration callbacks; the persisted
 * {@link AssistantRun} remains the source of truth for completed runs. Listeners subscribed per
 * conversation receive immediate notifications on every state transition so SSE streams stay
 * synchronized without polling.</p>
 */
@Component
public class AssistantExecutionTracker {

    private static final int MAX_TRACKED_RUNS = 200;
    private static final long LIVE_TTL_MS = 15 * 60 * 1000L;
    private static final int MAX_SUMMARY_CHARS = 600;

    private final Map<String, LiveRun> runs = new ConcurrentHashMap<>();
    private final Map<String, CopyOnWriteArrayList<Consumer<String>>> conversationListeners =
            new ConcurrentHashMap<>();

    public AutoCloseable subscribe(String conversationId, Consumer<String> listener) {
        if (conversationId == null || conversationId.isBlank() || listener == null) {
            return () -> {};
        }
        conversationListeners
                .computeIfAbsent(conversationId, ignored -> new CopyOnWriteArrayList<>())
                .add(listener);
        return () -> {
            CopyOnWriteArrayList<Consumer<String>> listeners = conversationListeners.get(conversationId);
            if (listeners != null) {
                listeners.remove(listener);
                if (listeners.isEmpty()) {
                    conversationListeners.remove(conversationId, listeners);
                }
            }
        };
    }

    public void start(
            String runId,
            String conversationId,
            List<AssistantAgentType> selectedAgents,
            Instant startedAt
    ) {
        if (runId == null || runId.isBlank()) {
            return;
        }
        evictIfNeeded();
        LiveRun live = new LiveRun(runId, conversationId, startedAt == null ? Instant.now() : startedAt);
        if (selectedAgents != null) {
            for (AssistantAgentType type : selectedAgents) {
                if (type != null) {
                    live.agents.put(type, new AgentState(type));
                }
            }
        }
        runs.put(runId, live);
        notifyConversation(conversationId, runId);
    }

    public void markRunning(String runId, AssistantAgentType type, int stage, String parallelGroup) {
        LiveRun live = runs.get(runId);
        if (live == null) {
            return;
        }
        String conversationId;
        synchronized (live) {
            if (live.cancelled) {
                return;
            }
            AgentState state = live.agents.computeIfAbsent(type, AgentState::new);
            state.status = "RUNNING";
            state.stage = stage;
            state.parallelGroup = parallelGroup;
            state.startedAt = Instant.now();
            state.completedAt = null;
            state.durationMs = null;
            conversationId = live.conversationId;
        }
        notifyConversation(conversationId, runId);
    }

    public void markFinished(String runId, AssistantAgentResult result) {
        if (result == null) {
            return;
        }
        LiveRun live = runs.get(runId);
        if (live == null) {
            return;
        }
        String conversationId;
        synchronized (live) {
            AgentState state = live.agents.computeIfAbsent(result.agentType(), AgentState::new);
            state.status = toUiStatus(result.status());
            Instant now = Instant.now();
            if (state.startedAt == null) {
                state.startedAt = now.minusMillis(result.latencyMs());
            }
            state.completedAt = now;
            state.durationMs = result.latencyMs();
            state.summary = truncate(result.summary(), MAX_SUMMARY_CHARS);
            state.limitations = safeList(result.limitations(), 6, 400);
            state.safetyFlags = safeList(result.safetyFlags(), 6, 300);
            conversationId = live.conversationId;
        }
        notifyConversation(conversationId, runId);
    }

    public void markAgentFailed(String runId, AssistantAgentType type, int stage, String parallelGroup) {
        LiveRun live = runs.get(runId);
        if (live == null) {
            return;
        }
        String conversationId;
        synchronized (live) {
            AgentState state = live.agents.computeIfAbsent(type, AgentState::new);
            state.status = "FAILED";
            state.stage = stage;
            state.parallelGroup = parallelGroup;
            Instant now = Instant.now();
            if (state.startedAt == null) {
                state.startedAt = now;
            }
            state.completedAt = now;
            state.durationMs = Math.max(0L, now.toEpochMilli() - state.startedAt.toEpochMilli());
            state.summary = "This agent did not complete successfully. No result was produced.";
            conversationId = live.conversationId;
        }
        notifyConversation(conversationId, runId);
    }

    public void markRunEnded(String runId, String errorCode) {
        LiveRun live = runs.get(runId);
        if (live == null) {
            return;
        }
        String conversationId;
        synchronized (live) {
            Instant now = Instant.now();
            live.completedAt = now;
            live.errorCode = errorCode;
            for (AgentState state : live.agents.values()) {
                if ("RUNNING".equals(state.status)) {
                    state.status = live.cancelled ? "CANCELLED" : "FAILED";
                    state.completedAt = now;
                    if (state.startedAt != null && state.durationMs == null) {
                        state.durationMs = Math.max(0L, now.toEpochMilli() - state.startedAt.toEpochMilli());
                    }
                } else if ("PENDING".equals(state.status)) {
                    state.status = live.cancelled ? "CANCELLED" : "SKIPPED";
                }
            }
            conversationId = live.conversationId;
        }
        notifyConversation(conversationId, runId);
    }

    public void markRunCancelled(String runId) {
        LiveRun live = runs.get(runId);
        if (live == null) {
            return;
        }
        String conversationId;
        synchronized (live) {
            Instant now = Instant.now();
            live.cancelled = true;
            if (live.completedAt == null) {
                live.completedAt = now;
            }
            live.errorCode = "CANCELLED";
            for (AgentState state : live.agents.values()) {
                if ("RUNNING".equals(state.status)) {
                    state.status = "CANCELLED";
                    state.completedAt = now;
                    if (state.startedAt != null && state.durationMs == null) {
                        state.durationMs = Math.max(0L, now.toEpochMilli() - state.startedAt.toEpochMilli());
                    }
                } else if ("PENDING".equals(state.status)) {
                    state.status = "CANCELLED";
                }
            }
            conversationId = live.conversationId;
        }
        notifyConversation(conversationId, runId);
    }

    public boolean isCancelled(String runId) {
        LiveRun live = runs.get(runId);
        if (live == null) {
            return false;
        }
        synchronized (live) {
            return live.cancelled;
        }
    }

    public void evictConversation(String conversationId) {
        if (conversationId == null || conversationId.isBlank()) {
            return;
        }
        runs.entrySet().removeIf(entry -> conversationId.equals(entry.getValue().conversationId));
        conversationListeners.remove(conversationId);
    }

    public LiveSnapshot snapshot(String runId) {
        LiveRun live = runs.get(runId);
        if (live == null) {
            return null;
        }
        synchronized (live) {
            Map<AssistantAgentType, AgentSnapshot> agents = new EnumMap<>(AssistantAgentType.class);
            for (Map.Entry<AssistantAgentType, AgentState> entry : live.agents.entrySet()) {
                agents.put(entry.getKey(), entry.getValue().snapshot());
            }
            return new LiveSnapshot(
                    live.runId,
                    live.conversationId,
                    live.startedAt,
                    live.completedAt,
                    live.errorCode,
                    live.cancelled,
                    Collections.unmodifiableMap(agents)
            );
        }
    }

    public String convertStatus(AssistantAgentResultStatus status) {
        return toUiStatus(status);
    }

    private void notifyConversation(String conversationId, String runId) {
        if (conversationId == null) {
            return;
        }
        CopyOnWriteArrayList<Consumer<String>> listeners = conversationListeners.get(conversationId);
        if (listeners == null || listeners.isEmpty()) {
            return;
        }
        for (Consumer<String> listener : listeners) {
            try {
                listener.accept(runId);
            } catch (RuntimeException ignored) {
                // Broken emitter listeners clean themselves up via their error/completion callbacks.
            }
        }
    }

    private static String toUiStatus(AssistantAgentResultStatus status) {
        if (status == null) {
            return "SKIPPED";
        }
        return switch (status) {
            case SUCCEEDED -> "COMPLETED";
            case FAILED -> "FAILED";
            case BLOCKED -> "BLOCKED";
            case SKIPPED -> "SKIPPED";
        };
    }

    private void evictIfNeeded() {
        Instant cutoff = Instant.now().minusMillis(LIVE_TTL_MS);
        runs.entrySet().removeIf(entry -> entry.getValue().completedAt != null
                && entry.getValue().completedAt.isBefore(cutoff));
        if (runs.size() < MAX_TRACKED_RUNS) {
            return;
        }
        List<Map.Entry<String, LiveRun>> oldest = new ArrayList<>(runs.entrySet());
        oldest.sort((a, b) -> a.getValue().startedAt.compareTo(b.getValue().startedAt));
        int excess = runs.size() - MAX_TRACKED_RUNS + 1;
        for (int i = 0; i < excess; i++) {
            runs.remove(oldest.get(i).getKey());
        }
    }

    private static List<String> safeList(List<String> values, int maxItems, int maxChars) {
        if (values == null || values.isEmpty()) {
            return List.of();
        }
        List<String> result = new ArrayList<>();
        for (String value : values) {
            if (result.size() >= maxItems) {
                break;
            }
            String truncated = truncate(value, maxChars);
            if (truncated != null) {
                result.add(truncated);
            }
        }
        return List.copyOf(result);
    }

    private static String truncate(String value, int maxChars) {
        if (value == null || value.isBlank()) {
            return null;
        }
        String trimmed = value.trim();
        return trimmed.length() <= maxChars ? trimmed : trimmed.substring(0, maxChars) + "...";
    }

    private static final class LiveRun {
        private final String runId;
        private final String conversationId;
        private final Instant startedAt;
        private Instant completedAt;
        private String errorCode;
        private boolean cancelled;
        private final Map<AssistantAgentType, AgentState> agents = new EnumMap<>(AssistantAgentType.class);

        private LiveRun(String runId, String conversationId, Instant startedAt) {
            this.runId = runId;
            this.conversationId = conversationId;
            this.startedAt = startedAt;
        }
    }

    private static final class AgentState {
        private final AssistantAgentType type;
        private String status = "PENDING";
        private int stage = -1;
        private String parallelGroup;
        private Instant startedAt;
        private Instant completedAt;
        private Long durationMs;
        private String summary;
        private List<String> limitations = List.of();
        private List<String> safetyFlags = List.of();

        private AgentState(AssistantAgentType type) {
            this.type = type;
        }

        private AgentSnapshot snapshot() {
            return new AgentSnapshot(
                    status,
                    stage,
                    parallelGroup,
                    startedAt,
                    completedAt,
                    durationMs,
                    summary,
                    limitations,
                    safetyFlags
            );
        }
    }

    public record AgentSnapshot(
            String status,
            int stage,
            String parallelGroup,
            Instant startedAt,
            Instant completedAt,
            Long durationMs,
            String summary,
            List<String> limitations,
            List<String> safetyFlags
    ) {
    }

    public record LiveSnapshot(
            String runId,
            String conversationId,
            Instant startedAt,
            Instant completedAt,
            String errorCode,
            boolean cancelled,
            Map<AssistantAgentType, AgentSnapshot> agents
    ) {
    }
}
