export type OpenAIRealtimeEvent = {
  type: string;
  [key: string]: unknown;
};

export type OpenAIFunctionCall = {
  callId: string;
  name: string;
  argumentsJson: string;
  responseId: string | null;
};

export type OpenAIRealtimeResponseDone = {
  responseId: string;
  status: string;
  error: unknown;
  incompleteDetails: unknown;
};

export type RealtimeDataChannel = {
  readyState: string;
  send(data: string): void;
};

export type RealtimeDiagnostic =
  | {
      code: 'response_created';
      responseId: string;
    }
  | {
      code: 'tool_call_observed';
      responseId: string | null;
      callId: string;
      toolName: string;
    }
  | {
      code: 'response_finished';
      responseId: string;
      status: string;
      nextAction: RealtimeResponseCoordinatorAction['type'];
      toolCallCount: number;
      submittedToolOutputCount: number;
    }
  | {
      code: 'tool_output_submitted';
      responseId: string | null;
      callId: string;
      nextAction: RealtimeResponseCoordinatorAction['type'];
    }
  | {
      code: 'transcription_prompt_hallucination';
      providerItemId: string;
      providerEventId: string;
    }
  | {
      code: 'learner_interruption';
      responseId: string;
      providerItemId: string | null;
      providerEventId: string | null;
      audioStartMs: number | null;
    }
  | {
      code: 'tutor_transcript_item_excluded';
      responseId: string;
      providerItemId: string;
      itemStatus: string;
    }
  | {
      code: 'tutor_evidence_lifecycle';
      responseId: string;
      providerEventType: string;
      providerItemId: string | null;
      elapsedMs: number;
      playbackStarted: boolean;
      playbackEnded: boolean;
      responseFinished: boolean;
      transcriptItemCount: number;
      missing: string[];
    }
  | {
      code: 'tutor_turn_emitted';
      responseId: string;
      elapsedMs: number;
      playbackEndReason: 'stopped' | 'cleared';
      providerItemCount: number;
    };

export type RealtimeDiagnosticHandler = (
  diagnostic: RealtimeDiagnostic,
) => void;

export function buildOpenAIRealtimeTranscriptionPrompt(input: {
  primaryLanguage: string;
  targetLanguage: string;
}): string {
  return `Spoken language-learning roleplay. The learner mainly speaks ${input.targetLanguage} and may briefly use ${input.primaryLanguage}.`;
}

export function describeRealtimeDiagnostic(
  diagnostic: RealtimeDiagnostic,
): string {
  switch (diagnostic.code) {
    case 'response_created':
      return `Orchestration response created: ${diagnostic.responseId}`;
    case 'tool_call_observed':
      return `Orchestration tool observed: ${diagnostic.toolName} call=${diagnostic.callId} response=${diagnostic.responseId ?? 'unknown'}`;
    case 'response_finished':
      return `Orchestration response finished: ${diagnostic.responseId} status=${diagnostic.status} tools=${diagnostic.submittedToolOutputCount}/${diagnostic.toolCallCount} next=${diagnostic.nextAction}`;
    case 'tool_output_submitted':
      return `Orchestration tool output submitted: call=${diagnostic.callId} response=${diagnostic.responseId ?? 'unknown'} next=${diagnostic.nextAction}`;
    case 'transcription_prompt_hallucination':
      return `Transcription prompt hallucination filtered: item=${diagnostic.providerItemId} event=${diagnostic.providerEventId}`;
    case 'learner_interruption':
      return `Learner interruption detected: response=${diagnostic.responseId} item=${diagnostic.providerItemId ?? 'unknown'} event=${diagnostic.providerEventId ?? 'unknown'} audioStartMs=${diagnostic.audioStartMs ?? 'unknown'}`;
    case 'tutor_transcript_item_excluded':
      return `Incomplete sibling tutor transcript excluded: response=${diagnostic.responseId} item=${diagnostic.providerItemId} status=${diagnostic.itemStatus}`;
    case 'tutor_evidence_lifecycle':
      return `Tutor evidence: event=${diagnostic.providerEventType} response=${diagnostic.responseId} item=${diagnostic.providerItemId ?? 'none'} elapsedMs=${diagnostic.elapsedMs} playback=${diagnostic.playbackStarted ? 'started' : 'waiting'}/${diagnostic.playbackEnded ? 'ended' : 'waiting'} response=${diagnostic.responseFinished ? 'finished' : 'waiting'} transcripts=${diagnostic.transcriptItemCount} missing=${diagnostic.missing.join(',') || 'none'}`;
    case 'tutor_turn_emitted':
      return `Tutor turn emitted: response=${diagnostic.responseId} elapsedMs=${diagnostic.elapsedMs} end=${diagnostic.playbackEndReason} items=${diagnostic.providerItemCount}`;
  }
}

export function shouldEndAfterRealtimeClosingResponse(status: string): boolean {
  return status === 'completed' || status === 'incomplete';
}

export function parseOpenAIRealtimeEvent(
  data: unknown,
): OpenAIRealtimeEvent | null {
  if (typeof data !== 'string') return null;

  try {
    const parsed: unknown = JSON.parse(data);
    if (!isRecord(parsed) || typeof parsed.type !== 'string') return null;
    return parsed as OpenAIRealtimeEvent;
  } catch {
    return null;
  }
}

export function getCompletedFunctionCall(
  event: OpenAIRealtimeEvent,
): OpenAIFunctionCall | null {
  if (event.type === 'response.function_call_arguments.done') {
    if (
      typeof event.call_id === 'string' &&
      typeof event.name === 'string' &&
      typeof event.arguments === 'string'
    ) {
      return {
        callId: event.call_id,
        name: event.name,
        argumentsJson: event.arguments,
        responseId:
          typeof event.response_id === 'string' ? event.response_id : null,
      };
    }
    return null;
  }
  if (event.type !== 'response.output_item.done' || !isRecord(event.item)) {
    return null;
  }

  const item = event.item;
  if (
    item.type !== 'function_call' ||
    typeof item.call_id !== 'string' ||
    typeof item.name !== 'string' ||
    typeof item.arguments !== 'string'
  ) {
    return null;
  }

  return {
    callId: item.call_id,
    name: item.name,
    argumentsJson: item.arguments,
    responseId:
      typeof event.response_id === 'string' ? event.response_id : null,
  };
}

export function getRealtimeResponseDone(
  event: OpenAIRealtimeEvent,
): OpenAIRealtimeResponseDone | null {
  if (event.type !== 'response.done' || !isRecord(event.response)) return null;
  if (
    typeof event.response.id !== 'string' ||
    typeof event.response.status !== 'string'
  ) {
    return null;
  }

  return {
    responseId: event.response.id,
    status: event.response.status,
    error: event.response.error ?? null,
    incompleteDetails: event.response.status_details ?? null,
  };
}

export type RealtimeResponseCoordinatorAction =
  | { type: 'none' }
  | { type: 'create_response'; responseId: string }
  | { type: 'response_finished'; response: OpenAIRealtimeResponseDone };

type CoordinatedResponse = {
  calls: Set<string>;
  submittedOutputs: Set<string>;
  done: OpenAIRealtimeResponseDone | null;
  continuationRequested: boolean;
};

type PendingLearnerSpeech = {
  providerItemId: string | null;
  providerEventId: string | null;
  audioStartMs: number | null;
};

/**
 * Serializes provider responses around asynchronous application tool calls.
 * A response may contain several calls, so its outputs are collected before one
 * follow-up response is requested.
 */
export class OpenAIRealtimeResponseCoordinator {
  private readonly responses = new Map<string, CoordinatedResponse>();
  private readonly callResponses = new Map<string, string>();
  private readonly interruptedResponseIds = new Set<string>();
  private activeResponseId: string | null = null;
  private pendingLearnerSpeech: PendingLearnerSpeech | null = null;

  constructor(private readonly onDiagnostic?: RealtimeDiagnosticHandler) {}

  observe(event: OpenAIRealtimeEvent): RealtimeResponseCoordinatorAction {
    if (
      event.type === 'response.created' &&
      isRecord(event.response) &&
      typeof event.response.id === 'string'
    ) {
      this.activeResponseId = event.response.id;
      this.pendingLearnerSpeech = null;
      this.response(event.response.id);
      this.onDiagnostic?.({
        code: 'response_created',
        responseId: event.response.id,
      });
      return { type: 'none' };
    }

    if (event.type === 'input_audio_buffer.speech_started') {
      const learnerSpeech = {
        providerItemId:
          typeof event.item_id === 'string' ? event.item_id : null,
        providerEventId:
          typeof event.event_id === 'string' ? event.event_id : null,
        audioStartMs:
          typeof event.audio_start_ms === 'number'
            ? event.audio_start_ms
            : null,
      };
      if (this.activeResponseId) {
        this.reportInterruption(this.activeResponseId, learnerSpeech);
      } else {
        // response.done means generation has ended, but WebRTC may still be
        // playing provider-buffered audio. Correlate the subsequent buffer
        // clear with this speech event before deciding it was an interruption.
        this.pendingLearnerSpeech = learnerSpeech;
      }
      return { type: 'none' };
    }

    if (
      event.type === 'output_audio_buffer.cleared' &&
      typeof event.response_id === 'string'
    ) {
      if (this.pendingLearnerSpeech) {
        this.reportInterruption(event.response_id, this.pendingLearnerSpeech);
        this.pendingLearnerSpeech = null;
      }
      if (this.activeResponseId === event.response_id) {
        this.activeResponseId = null;
      }
      return { type: 'none' };
    }

    const call = getCompletedFunctionCall(event);
    if (call) {
      const responseId = call.responseId ?? this.activeResponseId;
      let firstObservation = true;
      if (responseId) {
        const response = this.response(responseId);
        firstObservation = !response.calls.has(call.callId);
        response.calls.add(call.callId);
        this.callResponses.set(call.callId, responseId);
      }
      if (firstObservation) {
        this.onDiagnostic?.({
          code: 'tool_call_observed',
          responseId,
          callId: call.callId,
          toolName: call.name,
        });
      }
      return { type: 'none' };
    }

    const done = getRealtimeResponseDone(event);
    if (!done) return { type: 'none' };

    const response = this.response(done.responseId);
    response.done = done;
    if (this.activeResponseId === done.responseId) this.activeResponseId = null;
    const action = this.nextAction(done.responseId, response);
    this.onDiagnostic?.({
      code: 'response_finished',
      responseId: done.responseId,
      status: done.status,
      nextAction: action.type,
      toolCallCount: response.calls.size,
      submittedToolOutputCount: response.submittedOutputs.size,
    });
    return action;
  }

  toolOutputSubmitted(callId: string): RealtimeResponseCoordinatorAction {
    const responseId = this.callResponses.get(callId);
    let action: RealtimeResponseCoordinatorAction = { type: 'none' };
    if (responseId) {
      const response = this.response(responseId);
      response.submittedOutputs.add(callId);
      action = this.nextAction(responseId, response);
    }
    this.onDiagnostic?.({
      code: 'tool_output_submitted',
      responseId: responseId ?? null,
      callId,
      nextAction: action.type,
    });
    return action;
  }

  private nextAction(
    responseId: string,
    response: CoordinatedResponse,
  ): RealtimeResponseCoordinatorAction {
    if (!response.done) return { type: 'none' };
    if (response.calls.size === 0) {
      return { type: 'response_finished', response: response.done };
    }
    if (
      !response.continuationRequested &&
      response.calls.size === response.submittedOutputs.size
    ) {
      response.continuationRequested = true;
      return { type: 'create_response', responseId };
    }
    return { type: 'none' };
  }

  private response(responseId: string): CoordinatedResponse {
    const existing = this.responses.get(responseId);
    if (existing) return existing;
    const created: CoordinatedResponse = {
      calls: new Set(),
      submittedOutputs: new Set(),
      done: null,
      continuationRequested: false,
    };
    this.responses.set(responseId, created);
    return created;
  }

  private reportInterruption(
    responseId: string,
    learnerSpeech: PendingLearnerSpeech,
  ): void {
    if (this.interruptedResponseIds.has(responseId)) return;
    this.interruptedResponseIds.add(responseId);
    this.onDiagnostic?.({
      code: 'learner_interruption',
      responseId,
      ...learnerSpeech,
    });
  }
}

export type RealtimeTranscriptEvidence = {
  providerEventId: string;
  providerItemId: string;
  speaker: 'learner' | 'tutor';
  startedAtMs: number;
  endedAtMs: number;
  transcript: string;
  metadata: Readonly<Record<string, unknown>>;
};

export type RealtimeEvidenceAction =
  | { type: 'turn_completed'; turn: RealtimeTranscriptEvidence }
  | { type: 'tool_call'; call: OpenAIFunctionCall; providerEventId: string };

type TutorTranscriptItem = {
  providerItemId: string;
  providerEventId: string;
  outputIndex: number;
  transcript: string;
  status: string | null;
};

type TutorResponseEvidence = {
  responseStatus: string | null;
  items: Map<string, TutorTranscriptItem>;
};

type TutorPlaybackRun = {
  startedAtMs: number;
  endedAtMs: number | null;
  playbackEndReason: 'stopped' | 'cleared' | null;
  endingResponseId: string | null;
  responseIds: string[];
  emitted: boolean;
};

export class OpenAIRealtimeEvidenceCollector {
  private readonly learnerTimings = new Map<
    string,
    { startedAtMs: number; endedAtMs?: number }
  >();
  private readonly tutorResponses = new Map<string, TutorResponseEvidence>();
  private readonly tutorRunsByResponse = new Map<string, TutorPlaybackRun>();
  private readonly pendingTutorAudioResponseIds: string[] = [];
  private activeTutorRun: TutorPlaybackRun | null = null;
  private readonly completedItems = new Set<string>();
  private readonly completedCalls = new Set<string>();
  private readonly observedTutorMilestones = new Set<string>();

  constructor(
    private readonly options: {
      transcriptionPrompt?: string;
      onDiagnostic?: RealtimeDiagnosticHandler;
    } = {},
  ) {}

  observe(
    event: OpenAIRealtimeEvent,
    elapsedMs: number,
  ): RealtimeEvidenceAction | null {
    if (
      event.type === 'input_audio_buffer.speech_started' &&
      typeof event.item_id === 'string'
    ) {
      this.learnerTimings.set(event.item_id, {
        startedAtMs: numberOr(event.audio_start_ms, elapsedMs),
      });
      return null;
    }
    if (
      event.type === 'input_audio_buffer.speech_stopped' &&
      typeof event.item_id === 'string'
    ) {
      const timing = this.learnerTimings.get(event.item_id) ?? {
        startedAtMs: elapsedMs,
      };
      timing.endedAtMs = numberOr(event.audio_end_ms, elapsedMs);
      this.learnerTimings.set(event.item_id, timing);
      return null;
    }
    if (
      event.type === 'response.created' &&
      isRecord(event.response) &&
      typeof event.response.id === 'string'
    ) {
      this.traceTutorEvidence(event.response.id, event.type, null, elapsedMs);
      return null;
    }

    if (
      (event.type === 'response.output_audio_transcript.delta' ||
        event.type === 'response.output_audio.delta' ||
        event.type === 'response.output_audio.done' ||
        event.type === 'response.content_part.added' ||
        event.type === 'response.content_part.done') &&
      typeof event.response_id === 'string'
    ) {
      const providerItemId =
        typeof event.item_id === 'string' ? event.item_id : null;
      this.markTutorAudioResponse(event.response_id);
      const milestoneKey = `${event.response_id}:${providerItemId ?? 'none'}:${event.type}`;
      if (!this.observedTutorMilestones.has(milestoneKey)) {
        this.observedTutorMilestones.add(milestoneKey);
        this.traceTutorEvidence(
          event.response_id,
          event.type,
          providerItemId,
          elapsedMs,
        );
      }
      return null;
    }
    if (
      event.type === 'conversation.item.input_audio_transcription.completed' &&
      typeof event.item_id === 'string' &&
      typeof event.transcript === 'string'
    ) {
      if (this.completedItems.has(event.item_id)) return null;
      this.completedItems.add(event.item_id);
      if (
        this.options.transcriptionPrompt &&
        normalizedTranscript(event.transcript) ===
          normalizedTranscript(this.options.transcriptionPrompt)
      ) {
        this.options.onDiagnostic?.({
          code: 'transcription_prompt_hallucination',
          providerItemId: event.item_id,
          providerEventId: eventId(event, event.item_id),
        });
        return null;
      }
      const timing = this.learnerTimings.get(event.item_id);
      return {
        type: 'turn_completed',
        turn: {
          providerEventId: eventId(event, event.item_id),
          providerItemId: event.item_id,
          speaker: 'learner',
          startedAtMs: timing?.startedAtMs ?? elapsedMs,
          endedAtMs: timing?.endedAtMs ?? elapsedMs,
          transcript: event.transcript,
          metadata: { transcriptSource: 'openai_realtime_input' },
        },
      };
    }
    if (
      event.type === 'response.output_audio_transcript.done' &&
      typeof event.item_id === 'string' &&
      typeof event.transcript === 'string' &&
      typeof event.response_id === 'string'
    ) {
      if (this.completedItems.has(event.item_id)) return null;
      this.completedItems.add(event.item_id);
      const response = this.tutorResponse(event.response_id);
      response.items.set(event.item_id, {
        providerEventId: eventId(event, event.item_id),
        providerItemId: event.item_id,
        outputIndex: numberOr(event.output_index, response.items.size),
        transcript: event.transcript,
        status: response.items.get(event.item_id)?.status ?? null,
      });
      this.markTutorAudioResponse(event.response_id);
      this.traceTutorEvidence(
        event.response_id,
        event.type,
        event.item_id,
        elapsedMs,
      );
      return this.finalizeTutorRunForResponse(event.response_id, elapsedMs);
    }

    if (
      event.type === 'response.output_item.done' &&
      typeof event.response_id === 'string' &&
      isRecord(event.item) &&
      typeof event.item.id === 'string'
    ) {
      const transcript = transcriptFromTutorItem(event.item);
      this.recordTutorItemStatus(
        event.response_id,
        event.item.id,
        typeof event.item.status === 'string' ? event.item.status : null,
        numberOr(event.output_index, 0),
        eventId(event, event.item.id),
        transcript,
      );
      if (transcript) this.markTutorAudioResponse(event.response_id);
      this.traceTutorEvidence(
        event.response_id,
        event.type,
        event.item.id,
        elapsedMs,
      );
      const finalized = this.finalizeTutorRunForResponse(
        event.response_id,
        elapsedMs,
      );
      if (finalized) return finalized;
    }

    if (event.type === 'response.done' && isRecord(event.response)) {
      const responseId =
        typeof event.response.id === 'string' ? event.response.id : null;
      if (responseId) {
        const response = this.tutorResponse(responseId);
        response.responseStatus =
          typeof event.response.status === 'string'
            ? event.response.status
            : 'unknown';
        if (Array.isArray(event.response.output)) {
          event.response.output.forEach((item, outputIndex) => {
            if (!isRecord(item) || typeof item.id !== 'string') return;
            this.recordTutorItemStatus(
              responseId,
              item.id,
              typeof item.status === 'string' ? item.status : null,
              outputIndex,
              eventId(event, item.id),
              transcriptFromTutorItem(item),
            );
          });
        }
        if (response.items.size > 0) {
          this.markTutorAudioResponse(responseId);
        }
        this.traceTutorEvidence(responseId, event.type, null, elapsedMs);
        const finalized = this.finalizeTutorRunForResponse(
          responseId,
          elapsedMs,
        );
        if (finalized) return finalized;
      }
    }

    if (
      (event.type === 'output_audio_buffer.started' ||
        event.type === 'output_audio_buffer.stopped' ||
        event.type === 'output_audio_buffer.cleared') &&
      typeof event.response_id === 'string'
    ) {
      if (event.type === 'output_audio_buffer.started') {
        this.startTutorPlaybackRun(event.response_id, elapsedMs);
      } else {
        this.endTutorPlaybackRun(
          event.response_id,
          elapsedMs,
          event.type === 'output_audio_buffer.stopped' ? 'stopped' : 'cleared',
        );
      }
      this.traceTutorEvidence(event.response_id, event.type, null, elapsedMs);
      return this.finalizeTutorRunForResponse(event.response_id, elapsedMs);
    }

    const call = getCompletedFunctionCall(event);
    if (!call || this.completedCalls.has(call.callId)) return null;
    this.completedCalls.add(call.callId);
    return {
      type: 'tool_call',
      call,
      providerEventId: eventId(event, call.callId),
    };
  }

  private tutorResponse(responseId: string): TutorResponseEvidence {
    const existing = this.tutorResponses.get(responseId);
    if (existing) return existing;
    const created: TutorResponseEvidence = {
      responseStatus: null,
      items: new Map(),
    };
    this.tutorResponses.set(responseId, created);
    return created;
  }

  private recordTutorItemStatus(
    responseId: string,
    providerItemId: string,
    status: string | null,
    outputIndex: number,
    providerEventId: string,
    transcript: string | null,
  ): void {
    const response = this.tutorResponse(responseId);
    const existing = response.items.get(providerItemId);
    if (existing) {
      existing.status = status ?? existing.status;
      existing.outputIndex = outputIndex;
      if (!existing.transcript && transcript) existing.transcript = transcript;
      return;
    }
    if (!transcript) return;
    response.items.set(providerItemId, {
      providerItemId,
      providerEventId,
      outputIndex,
      transcript,
      status,
    });
  }

  private startTutorPlaybackRun(responseId: string, elapsedMs: number): void {
    if (!this.activeTutorRun) {
      this.activeTutorRun = {
        startedAtMs: elapsedMs,
        endedAtMs: null,
        playbackEndReason: null,
        endingResponseId: null,
        responseIds: [],
        emitted: false,
      };
    }
    this.associateResponseWithTutorRun(this.activeTutorRun, responseId);
    this.removePendingTutorAudioResponse(responseId);
  }

  private associateResponseWithTutorRun(
    run: TutorPlaybackRun,
    responseId: string,
  ): void {
    const existing = this.tutorRunsByResponse.get(responseId);
    if (existing) return;
    run.responseIds.push(responseId);
    this.tutorRunsByResponse.set(responseId, run);
  }

  private endTutorPlaybackRun(
    responseId: string,
    elapsedMs: number,
    playbackEndReason: 'stopped' | 'cleared',
  ): void {
    const run = this.activeTutorRun ?? this.tutorRunsByResponse.get(responseId);
    if (!run) return;
    const pendingEndIndex =
      this.pendingTutorAudioResponseIds.indexOf(responseId);
    if (pendingEndIndex >= 0) {
      const responsesInRun = this.pendingTutorAudioResponseIds.splice(
        0,
        pendingEndIndex + 1,
      );
      for (const pendingResponseId of responsesInRun) {
        this.associateResponseWithTutorRun(run, pendingResponseId);
      }
    } else {
      this.associateResponseWithTutorRun(run, responseId);
    }
    run.endedAtMs = elapsedMs;
    run.playbackEndReason = playbackEndReason;
    run.endingResponseId = responseId;
    if (this.activeTutorRun === run) this.activeTutorRun = null;
  }

  private markTutorAudioResponse(responseId: string): void {
    if (
      this.tutorRunsByResponse.has(responseId) ||
      this.pendingTutorAudioResponseIds.includes(responseId)
    ) {
      return;
    }
    this.pendingTutorAudioResponseIds.push(responseId);
  }

  private removePendingTutorAudioResponse(responseId: string): void {
    const index = this.pendingTutorAudioResponseIds.indexOf(responseId);
    if (index >= 0) this.pendingTutorAudioResponseIds.splice(index, 1);
  }

  private finalizeTutorRunForResponse(
    responseId: string,
    elapsedMs: number,
  ): RealtimeEvidenceAction | null {
    const run = this.tutorRunsByResponse.get(responseId);
    if (
      !run ||
      run.emitted ||
      run.endedAtMs === null ||
      run.playbackEndReason === null
    ) {
      return null;
    }

    const responsesWithTranscript = run.responseIds
      .map((id) => ({ id, evidence: this.tutorResponses.get(id) }))
      .filter(
        (value): value is { id: string; evidence: TutorResponseEvidence } =>
          Boolean(value.evidence && value.evidence.items.size > 0),
      );
    if (
      responsesWithTranscript.length === 0 ||
      responsesWithTranscript.some(
        ({ evidence }) => evidence.responseStatus === null,
      )
    ) {
      return null;
    }

    const included: TutorTranscriptItem[] = [];
    for (const { id, evidence } of responsesWithTranscript) {
      const ordered = [...evidence.items.values()].sort(
        (left, right) => left.outputIndex - right.outputIndex,
      );
      const completed = ordered.filter(({ status }) => status === 'completed');
      const responseItems =
        run.playbackEndReason === 'stopped' && completed.length > 0
          ? completed
          : ordered;
      const includedIds = new Set(
        responseItems.map(({ providerItemId }) => providerItemId),
      );
      for (const item of ordered) {
        if (includedIds.has(item.providerItemId)) continue;
        this.options.onDiagnostic?.({
          code: 'tutor_transcript_item_excluded',
          responseId: id,
          providerItemId: item.providerItemId,
          itemStatus: item.status ?? 'unknown',
        });
      }
      included.push(...responseItems);
    }

    const first = included[0];
    if (!first) return null;
    const endingResponseId =
      run.endingResponseId ??
      responsesWithTranscript[responsesWithTranscript.length - 1]?.id ??
      responseId;
    const endingResponse = this.tutorResponses.get(endingResponseId);
    run.emitted = true;
    this.options.onDiagnostic?.({
      code: 'tutor_turn_emitted',
      responseId: endingResponseId,
      elapsedMs,
      playbackEndReason: run.playbackEndReason,
      providerItemCount: included.length,
    });
    return {
      type: 'turn_completed',
      turn: {
        providerEventId: first.providerEventId,
        providerItemId: first.providerItemId,
        speaker: 'tutor',
        startedAtMs: run.startedAtMs,
        endedAtMs: Math.max(run.startedAtMs, run.endedAtMs),
        transcript: included.map(({ transcript }) => transcript).join('\n\n'),
        metadata: {
          transcriptSource: 'openai_realtime_output',
          providerResponseId: endingResponseId,
          providerResponseIds: responsesWithTranscript.map(({ id }) => id),
          providerResponseStatus: endingResponse?.responseStatus ?? 'unknown',
          providerResponseStatuses: Object.fromEntries(
            responsesWithTranscript.map(({ id, evidence }) => [
              id,
              evidence.responseStatus,
            ]),
          ),
          providerItemIds: included.map(({ providerItemId }) => providerItemId),
          tutorTimingSource: 'openai_output_audio_buffer',
          tutorPlaybackEndReason: run.playbackEndReason,
        },
      },
    };
  }

  private traceTutorEvidence(
    responseId: string,
    providerEventType: string,
    providerItemId: string | null,
    elapsedMs: number,
  ): void {
    const response = this.tutorResponse(responseId);
    const run = this.tutorRunsByResponse.get(responseId);
    const missing: string[] = [];
    if (!run) missing.push('playback_start');
    if (!run || run.endedAtMs === null) missing.push('playback_end');
    if (response.responseStatus === null) missing.push('response_done');
    if (response.items.size === 0) missing.push('transcript');
    this.options.onDiagnostic?.({
      code: 'tutor_evidence_lifecycle',
      responseId,
      providerEventType,
      providerItemId,
      elapsedMs,
      playbackStarted: Boolean(run),
      playbackEnded: Boolean(run && run.endedAtMs !== null),
      responseFinished: response.responseStatus !== null,
      transcriptItemCount: response.items.size,
      missing,
    });
  }
}

function transcriptFromTutorItem(item: Record<string, unknown>): string | null {
  if (!Array.isArray(item.content)) return null;
  for (const content of item.content) {
    if (isRecord(content) && typeof content.transcript === 'string') {
      return content.transcript;
    }
  }
  return null;
}

export function sendFunctionCallOutput(
  channel: RealtimeDataChannel,
  callId: string,
  output: unknown,
): void {
  if (channel.readyState !== 'open') {
    throw new Error('Realtime data channel is not open');
  }

  channel.send(
    JSON.stringify({
      type: 'conversation.item.create',
      item: {
        type: 'function_call_output',
        call_id: callId,
        output: JSON.stringify(output),
      },
    }),
  );
}

export function sendResponseCreate(channel: RealtimeDataChannel): void {
  if (channel.readyState !== 'open') {
    throw new Error('Realtime data channel is not open');
  }
  channel.send(JSON.stringify({ type: 'response.create' }));
}

export function describeRealtimeEvent(
  event: OpenAIRealtimeEvent,
): string | null {
  switch (event.type) {
    case 'session.created':
      return 'OpenAI session created';
    case 'session.updated':
      return 'OpenAI session configured';
    case 'input_audio_buffer.speech_started':
      return 'Learner speech started';
    case 'input_audio_buffer.speech_stopped':
      return 'Learner speech stopped';
    case 'response.created':
      return 'Tutor response started';
    case 'response.done':
      return describeResponseDone(event);
    case 'error':
      return 'OpenAI realtime error';
    default:
      return null;
  }
}

function describeResponseDone(event: OpenAIRealtimeEvent): string {
  const response = getRealtimeResponseDone(event);
  if (!response) return 'Tutor response ended (unknown status)';
  const detail = responseDetail(response);
  const suffix = detail ? ` (${detail})` : '';
  switch (response.status) {
    case 'completed':
      return 'Tutor response completed';
    case 'cancelled':
      return `Tutor response cancelled${suffix}`;
    case 'incomplete':
      return `Tutor response incomplete${suffix}`;
    case 'failed':
      return `Tutor response failed${suffix}`;
    default:
      return `Tutor response ended: ${response.status}`;
  }
}

function responseDetail(response: OpenAIRealtimeResponseDone): string | null {
  for (const value of [response.error, response.incompleteDetails]) {
    if (!isRecord(value)) continue;
    if (typeof value.reason === 'string') return value.reason;
    if (typeof value.message === 'string') return value.message.slice(0, 160);
    if (typeof value.type === 'string') return value.type;
  }
  return null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function numberOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? Math.round(value)
    : fallback;
}

function eventId(event: OpenAIRealtimeEvent, fallback: string): string {
  return typeof event.event_id === 'string' ? event.event_id : fallback;
}

function normalizedTranscript(value: string): string {
  return value
    .normalize('NFKC')
    .toLocaleLowerCase('en-US')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}
