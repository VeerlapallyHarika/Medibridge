package com.medibridge.support;

import com.medibridge.ai.AiProvider;
import com.medibridge.ai.AiProviderException;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Queue;
import java.util.concurrent.ConcurrentLinkedQueue;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Deterministic, offline {@link AiProvider} for tests.
 *
 * <p>No network calls and no generated clinical content are produced unless a test explicitly
 * enqueues the response it expects.</p>
 */
public class MockAiProvider implements AiProvider {

    private final Queue<Object> queuedResponses = new ConcurrentLinkedQueue<>();
    private final List<AiProviderRequest> requests = Collections.synchronizedList(new ArrayList<>());
    private final AtomicInteger callCount = new AtomicInteger();

    public void enqueueContent(String content) {
        queuedResponses.add(content);
    }

    public void enqueueFailure(AiProviderException failure) {
        if (failure == null) {
            throw new IllegalArgumentException("failure is required.");
        }
        queuedResponses.add(failure);
    }

    public int callCount() {
        return callCount.get();
    }

    public List<AiProviderRequest> requests() {
        synchronized (requests) {
            return List.copyOf(requests);
        }
    }

    public void reset() {
        queuedResponses.clear();
        synchronized (requests) {
            requests.clear();
        }
        callCount.set(0);
    }

    @Override
    public String name() {
        return "mock";
    }

    @Override
    public AiProviderResponse complete(AiProviderRequest request) throws AiProviderException {
        callCount.incrementAndGet();
        requests.add(request);

        Object next = queuedResponses.poll();
        if (next == null) {
            throw new IllegalStateException("No mock AI response was queued for this test.");
        }
        if (next instanceof AiProviderException failure) {
            throw failure;
        }
        return new AiProviderResponse((String) next, "mock-model", null);
    }
}
