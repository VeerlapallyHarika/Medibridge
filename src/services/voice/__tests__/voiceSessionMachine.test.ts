import { describe, expect, it } from 'vitest';
import {
  DEFAULT_HANDS_FREE_SILENCE_MS,
  createInitialVoiceSessionState,
  voiceSessionReducer,
  type VoiceSessionAction,
  type VoiceSessionState,
} from '../voiceSessionMachine';
import { createVoiceError } from '../voiceTypes';

function run(
  actions: VoiceSessionAction[],
  initial: VoiceSessionState = createInitialVoiceSessionState(),
): VoiceSessionState {
  return actions.reduce(voiceSessionReducer, initial);
}

const listeningState = (): VoiceSessionState =>
  run([{ type: 'START_SESSION_REQUESTED' }, { type: 'MICROPHONE_GRANTED' }]);

describe('voiceSessionReducer', () => {
  it('starts idle with safe defaults and manual confirmation', () => {
    const state = createInitialVoiceSessionState();
    expect(state.status).toBe('IDLE');
    expect(state.sessionActive).toBe(false);
    expect(state.language).toBe('en-IN');
    expect(state.handsFree).toBe(false);
    expect(state.handsFreeSilenceMs).toBe(DEFAULT_HANDS_FREE_SILENCE_MS);
    expect(state.speakResponses).toBe(true);
    expect(state.transcript).toBe('');
    expect(state.interimTranscript).toBe('');
  });

  it('walks the full manual review, agent execution, speaking and replay lifecycle', () => {
    let state = run([
      { type: 'START_SESSION_REQUESTED' },
      { type: 'MICROPHONE_GRANTED' },
      { type: 'RECOGNITION_STARTED' },
      { type: 'INTERIM_RESULT', text: 'I have a' },
    ]);
    expect(state.status).toBe('LISTENING');
    expect(state.interimTranscript).toBe('I have a');

    state = voiceSessionReducer(state, {
      type: 'FINAL_RESULT',
      text: 'I have a headache',
      confidence: 0.91,
      language: 'en-IN',
    });
    expect(state.status).toBe('TRANSCRIPT_REVIEW');
    expect(state.transcript).toBe('I have a headache');
    expect(state.interimTranscript).toBe('');
    expect(state.confidence).toBe(0.91);
    expect(state.confidenceAvailable).toBe(true);
    expect(state.lowConfidence).toBe(false);
    expect(state.turnLanguage).toBe('en-IN');

    state = voiceSessionReducer(state, { type: 'EDIT_TRANSCRIPT', text: 'I have a headache and fever' });
    expect(state.transcript).toBe('I have a headache and fever');
    expect(state.transcriptEdited).toBe(true);

    state = voiceSessionReducer(state, { type: 'CONFIRM_TRANSCRIPT' });
    expect(state.status).toBe('SUBMITTING');

    // Repeated confirms while submitting are ignored (same state object, no re-entry).
    expect(voiceSessionReducer(state, { type: 'CONFIRM_TRANSCRIPT' })).toBe(state);

    state = voiceSessionReducer(state, { type: 'AGENT_EXECUTION_STARTED' });
    expect(state.status).toBe('AGENT_EXECUTION');

    state = voiceSessionReducer(state, {
      type: 'ASSISTANT_RESPONSE_RECEIVED',
      speechText: 'Stay hydrated and rest.',
      willSpeak: true,
      runId: 'run-1',
    });
    expect(state.status).toBe('SPEAKING');
    expect(state.lastAssistantText).toBe('Stay hydrated and rest.');
    expect(state.lastAssistantLanguage).toBe('en-IN');
    expect(state.lastRunId).toBe('run-1');
    expect(state.turnCount).toBe(1);
    expect(state.transcript).toBe('');

    state = voiceSessionReducer(state, { type: 'SPEECH_PAUSED' });
    expect(state.speechPaused).toBe(true);
    state = voiceSessionReducer(state, { type: 'SPEECH_RESUMED' });
    expect(state.speechPaused).toBe(false);

    state = voiceSessionReducer(state, { type: 'INTERRUPT' });
    expect(state.status).toBe('INTERRUPTED');
    expect(state.lastAssistantText).toBe('Stay hydrated and rest.');
    expect(state.speechPaused).toBe(false);

    state = voiceSessionReducer(state, { type: 'RESUME_AFTER_INTERRUPT' });
    expect(state.status).toBe('LISTENING');

    state = voiceSessionReducer(state, { type: 'SPEECH_REPLAY_REQUESTED' });
    expect(state.status).toBe('SPEAKING');
    state = voiceSessionReducer(state, { type: 'SPEECH_ENDED' });
    expect(state.status).toBe('LISTENING');
    expect(state.lastAssistantText).toBe('Stay hydrated and rest.');
  });

  it('never submits partial speech and moves interim text to review only on explicit stop', () => {
    let state = listeningState();
    state = voiceSessionReducer(state, { type: 'INTERIM_RESULT', text: 'my medicine is' });
    expect(state.status).toBe('LISTENING');
    expect(state.transcript).toBe('');

    const stopped = voiceSessionReducer(state, { type: 'STOP_LISTENING' });
    expect(stopped.status).toBe('TRANSCRIPT_REVIEW');
    expect(stopped.transcript).toBe('my medicine is');
    expect(stopped.interimTranscript).toBe('');

    const emptyStop = voiceSessionReducer(listeningState(), { type: 'STOP_LISTENING' });
    expect(emptyStop.status).toBe('ERROR');
    expect(emptyStop.error?.code).toBe('no-speech');
    expect(emptyStop.transcript).toBe('');

    const cancelled = voiceSessionReducer(stopped, { type: 'CANCEL_REVIEW' });
    expect(cancelled.status).toBe('LISTENING');
    expect(cancelled.transcript).toBe('');
    expect(cancelled.interimTranscript).toBe('');
  });

  it('requires manual review by default even for high-confidence speech', () => {
    let state = listeningState();
    state = voiceSessionReducer(state, {
      type: 'FINAL_RESULT',
      text: 'Take metformin 500 mg',
      confidence: 0.95,
    });
    expect(state.status).toBe('TRANSCRIPT_REVIEW');
    expect(state.confidenceAvailable).toBe(true);
    expect(state.lowConfidence).toBe(false);
  });

  it('flags low confidence and treats missing confidence honestly', () => {
    let state = listeningState();
    state = voiceSessionReducer(state, {
      type: 'FINAL_RESULT',
      text: 'Take 50 mg',
      confidence: 0.4,
    });
    expect(state.status).toBe('TRANSCRIPT_REVIEW');
    expect(state.lowConfidence).toBe(true);
    expect(state.confidence).toBe(0.4);

    let missing = listeningState();
    missing = voiceSessionReducer(missing, {
      type: 'FINAL_RESULT',
      text: 'Take 50 mg',
      confidence: 0,
    });
    expect(missing.confidenceAvailable).toBe(false);
    expect(missing.lowConfidence).toBe(false);
    expect(missing.confidence).toBe(null);
  });

  it('hands-free waits for silence confirmation after a final result and blocks low confidence', () => {
    const handsFree = createInitialVoiceSessionState({ handsFree: true, handsFreeSilenceMs: 1200 });
    let state = run(
      [
        { type: 'START_SESSION_REQUESTED' },
        { type: 'MICROPHONE_GRANTED' },
        { type: 'INTERIM_RESULT', text: 'I have fever' },
      ],
      handsFree,
    );
    expect(state.status).toBe('LISTENING');

    // Partial speech alone never requests hands-free submission.
    expect(voiceSessionReducer(state, { type: 'HANDS_FREE_SILENCE_CONFIRMED' }).status).toBe(
      'LISTENING',
    );

    state = voiceSessionReducer(state, {
      type: 'FINAL_RESULT',
      text: 'I have fever',
      confidence: 0.9,
      language: 'en-IN',
    });
    expect(state.status).toBe('PROCESSING_SPEECH');
    expect(state.transcript).toBe('I have fever');

    // New interim speech cancels the pending countdown and goes back to listening.
    const interruptedBySpeech = voiceSessionReducer(state, {
      type: 'INTERIM_RESULT',
      text: 'and cough',
    });
    expect(interruptedBySpeech.status).toBe('LISTENING');
    expect(interruptedBySpeech.interimTranscript).toBe('and cough');
    expect(
      voiceSessionReducer(interruptedBySpeech, { type: 'HANDS_FREE_SILENCE_CONFIRMED' }).status,
    ).toBe('LISTENING');

    const confirmed = voiceSessionReducer(state, { type: 'HANDS_FREE_SILENCE_CONFIRMED' });
    expect(confirmed.status).toBe('SUBMITTING');

    // Low confidence always falls back to explicit review, even in hands-free mode.
    const lowConfidence = voiceSessionReducer(
      listeningStateWithHandsFree(),
      { type: 'FINAL_RESULT', text: 'Take 5 mg', confidence: 0.3 },
    );
    expect(lowConfidence.status).toBe('TRANSCRIPT_REVIEW');
    expect(lowConfidence.lowConfidence).toBe(true);
    expect(voiceSessionReducer(lowConfidence, { type: 'HANDS_FREE_SILENCE_CONFIRMED' })).toBe(
      lowConfidence,
    );

    // Turning hands-free off during the countdown moves the final transcript to manual review.
    const manual = voiceSessionReducer(state, { type: 'SET_HANDS_FREE', enabled: false });
    expect(manual.status).toBe('TRANSCRIPT_REVIEW');
    expect(manual.transcript).toBe('I have fever');
    expect(manual.handsFree).toBe(false);
  });

  it('combines multiple final segments in hands-free mode while preserving review fallback', () => {
    let state = listeningStateWithHandsFree();
    state = voiceSessionReducer(state, {
      type: 'FINAL_RESULT',
      text: 'I have fever',
      confidence: 0.9,
    });
    expect(state.status).toBe('PROCESSING_SPEECH');
    state = voiceSessionReducer(state, { type: 'INTERIM_RESULT', text: 'for' });
    state = voiceSessionReducer(state, {
      type: 'FINAL_RESULT',
      text: 'for two days',
      confidence: 0.9,
    });
    expect(state.status).toBe('PROCESSING_SPEECH');
    expect(state.transcript).toBe('I have fever for two days');
  });

  it('handles recognition errors without losing a completed hands-free final transcript', () => {
    const listening = listeningState();
    const error = createVoiceError('network');

    const failed = voiceSessionReducer(listening, { type: 'RECOGNITION_ERROR', error });
    expect(failed.status).toBe('ERROR');
    expect(failed.error?.code).toBe('network');
    expect(failed.interimTranscript).toBe('');

    const handsFree = listeningStateWithHandsFree();
    const withFinal = voiceSessionReducer(handsFree, {
      type: 'FINAL_RESULT',
      text: 'I have a rash',
      confidence: 0.9,
    });
    const afterError = voiceSessionReducer(withFinal, {
      type: 'RECOGNITION_ERROR',
      error,
    });
    expect(afterError.status).toBe('TRANSCRIPT_REVIEW');
    expect(afterError.transcript).toBe('I have a rash');
    expect(afterError.notice).toContain('Review or edit');
    expect(afterError.error).toBe(null);
  });

  it('suspends audio states on hidden tabs and preserves the response for replay', () => {
    const listening = voiceSessionReducer(listeningState(), {
      type: 'INTERIM_RESULT',
      text: 'partial words',
    });
    const suspendedListening = voiceSessionReducer(listening, {
      type: 'SUSPEND_VOICE',
      message: 'paused',
    });
    expect(suspendedListening.status).toBe('INTERRUPTED');
    expect(suspendedListening.transcript).toBe('');
    expect(suspendedListening.interimTranscript).toBe('');
    expect(suspendedListening.notice).toBe('paused');

    let speaking = voiceSessionReducer(listeningState(), {
      type: 'FINAL_RESULT',
      text: 'hello',
      confidence: 0.9,
    });
    speaking = run(
      [
        { type: 'CONFIRM_TRANSCRIPT' },
        {
          type: 'ASSISTANT_RESPONSE_RECEIVED',
          speechText: 'Spoken answer.',
          willSpeak: true,
        },
      ],
      speaking,
    );
    expect(speaking.status).toBe('SPEAKING');
    const suspendedSpeaking = voiceSessionReducer(speaking, { type: 'SUSPEND_VOICE' });
    expect(suspendedSpeaking.status).toBe('INTERRUPTED');
    expect(suspendedSpeaking.lastAssistantText).toBe('Spoken answer.');
    expect(suspendedSpeaking.notice).toBeTruthy();
  });

  it('language switching clears an in-progress utterance and preserves language across end session', () => {
    let state = listeningState();
    state = voiceSessionReducer(state, { type: 'INTERIM_RESULT', text: 'namaste' });
    state = voiceSessionReducer(state, { type: 'SET_LANGUAGE', language: 'hi-IN' });
    expect(state.language).toBe('hi-IN');
    expect(state.status).toBe('LISTENING');
    expect(state.interimTranscript).toBe('');
    expect(state.transcript).toBe('');

    state = voiceSessionReducer(state, {
      type: 'FINAL_RESULT',
      text: 'मुझे सिरदर्द है',
      confidence: 0.9,
      language: 'hi-IN',
    });
    expect(state.turnLanguage).toBe('hi-IN');

    const ended = voiceSessionReducer(state, { type: 'END_SESSION' });
    expect(ended.status).toBe('IDLE');
    expect(ended.sessionActive).toBe(false);
    expect(ended.language).toBe('hi-IN');
    expect(ended.transcript).toBe('');
    expect(ended.turnLanguage).toBe(null);
  });

  it('supports submit failure retry with preserved transcript, cancellation and speech errors', () => {
    let state = listeningState();
    state = voiceSessionReducer(state, {
      type: 'FINAL_RESULT',
      text: 'Please check my report',
      confidence: 0.9,
    });
    state = voiceSessionReducer(state, { type: 'CONFIRM_TRANSCRIPT' });
    const failed = voiceSessionReducer(state, {
      type: 'SUBMIT_FAILED',
      error: createVoiceError('submit-failed', 'Network offline'),
    });
    expect(failed.status).toBe('ERROR');
    expect(failed.error?.code).toBe('submit-failed');
    expect(failed.transcript).toBe('Please check my report');

    const retried = voiceSessionReducer(failed, { type: 'CONFIRM_TRANSCRIPT' });
    expect(retried.status).toBe('SUBMITTING');

    const cancelled = voiceSessionReducer(retried, {
      type: 'TURN_CANCELLED',
      message: 'Cancelled.',
    });
    expect(cancelled.status).toBe('LISTENING');
    expect(cancelled.transcript).toBe('');
    expect(cancelled.notice).toBe('Cancelled.');

    // A non-submit error must not be confirmed as if the transcript were ready.
    const permissionError = voiceSessionReducer(listeningState(), {
      type: 'MICROPHONE_DENIED',
      error: createVoiceError('permission-denied'),
    });
    expect(voiceSessionReducer(permissionError, { type: 'CONFIRM_TRANSCRIPT' })).toBe(
      permissionError,
    );

    let speaking = voiceSessionReducer(retried, {
      type: 'ASSISTANT_RESPONSE_RECEIVED',
      speechText: 'Answer.',
      willSpeak: true,
    });
    speaking = voiceSessionReducer(speaking, {
      type: 'SPEECH_ERROR',
      message: 'Voice unavailable',
    });
    expect(speaking.status).toBe('LISTENING');
    expect(speaking.notice).toBe('Voice unavailable');
  });

  it('ignores session actions while no session is active', () => {
    const idle = createInitialVoiceSessionState();
    expect(voiceSessionReducer(idle, { type: 'INTERIM_RESULT', text: 'x' })).toBe(idle);
    expect(voiceSessionReducer(idle, { type: 'FINAL_RESULT', text: 'x' })).toBe(idle);
    expect(voiceSessionReducer(idle, { type: 'CONFIRM_TRANSCRIPT' })).toBe(idle);
    expect(voiceSessionReducer(idle, { type: 'RECOGNITION_ERROR', error: createVoiceError('network') })).toBe(idle);
    expect(voiceSessionReducer(idle, { type: 'SPEECH_ERROR', message: 'x' }).status).toBe('IDLE');
  });

  it('clamps hands-free silence configuration to supported bounds', () => {
    const state = createInitialVoiceSessionState({ handsFreeSilenceMs: 50 });
    expect(state.handsFreeSilenceMs).toBe(600);
    const updated = voiceSessionReducer(state, { type: 'SET_HANDS_FREE_SILENCE_MS', ms: 60000 });
    expect(updated.handsFreeSilenceMs).toBe(10000);
  });
});

function listeningStateWithHandsFree(): VoiceSessionState {
  return run(
    [{ type: 'START_SESSION_REQUESTED' }, { type: 'MICROPHONE_GRANTED' }],
    createInitialVoiceSessionState({ handsFree: true }),
  );
}
