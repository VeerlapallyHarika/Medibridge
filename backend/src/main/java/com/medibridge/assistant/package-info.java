/**
 * Multi-agent assistant foundation.
 *
 * <p>Phase 0 contains only typed agent contracts, conversation/run persistence, feature gating, and
 * test support. It deliberately contains no agent implementations, retrieval, embeddings, assistant
 * controller, or patient-facing UI.</p>
 *
 * <p>The module is disabled by default through {@code app.assistant.*}. Deterministic emergency
 * screening in the existing symptom workflow remains authoritative and independent of these
 * feature flags.</p>
 */
package com.medibridge.assistant;
