import { describe, expect, it, vi } from 'vitest';
import {
  buildOpenAIRealtimeTranscriptionPrompt,
  describeRealtimeDiagnostic,
  getCompletedFunctionCall,
  getRealtimeResponseDone,
  OpenAIRealtimeEvidenceCollector,
  OpenAIRealtimeResponseCoordinator,
  parseOpenAIRealtimeEvent,
  sendFunctionCallOutput,
  sendResponseCreate,
  shouldEndAfterRealtimeClosingResponse,
} from './index';

describe('OpenAI Realtime integration boundary', () => {
  it('rejects malformed provider events', () => {
    expect(parseOpenAIRealtimeEvent('{')).toBeNull();
    expect(parseOpenAIRealtimeEvent(JSON.stringify({ nope: true }))).toBeNull();
  });

  it('extracts a completed function call', () => {
    const event = parseOpenAIRealtimeEvent(
      JSON.stringify({
        type: 'response.output_item.done',
        item: {
          type: 'function_call',
          call_id: 'call_1',
          name: 'record_spike_event',
          arguments: '{"proof":"tool-call"}',
        },
      }),
    );

    expect(event && getCompletedFunctionCall(event)).toEqual({
      callId: 'call_1',
      name: 'record_spike_event',
      argumentsJson: '{"proof":"tool-call"}',
      responseId: null,
    });
  });

  it('sends function results separately from requesting continuation', () => {
    const send = vi.fn();
    const channel = { readyState: 'open', send };
    sendFunctionCallOutput(channel, 'call_1', {
      accepted: true,
    });

    expect(send).toHaveBeenCalledTimes(1);
    expect(JSON.parse(send.mock.calls[0]?.[0] as string)).toMatchObject({
      type: 'conversation.item.create',
      item: { call_id: 'call_1', type: 'function_call_output' },
    });

    sendResponseCreate(channel);
    expect(JSON.parse(send.mock.calls[1]?.[0] as string)).toEqual({
      type: 'response.create',
    });
  });

  it('requests one continuation after all tool outputs and response completion', () => {
    const diagnostics = vi.fn();
    const coordinator = new OpenAIRealtimeResponseCoordinator(diagnostics);
    coordinator.observe({
      type: 'response.created',
      response: { id: 'response-1' },
    });
    coordinator.observe({
      type: 'response.function_call_arguments.done',
      response_id: 'response-1',
      call_id: 'call-1',
      name: 'first',
      arguments: '{}',
    });
    coordinator.observe({
      type: 'response.function_call_arguments.done',
      response_id: 'response-1',
      call_id: 'call-2',
      name: 'second',
      arguments: '{}',
    });

    expect(coordinator.toolOutputSubmitted('call-1')).toEqual({ type: 'none' });
    expect(
      coordinator.observe({
        type: 'response.done',
        response: { id: 'response-1', status: 'completed' },
      }),
    ).toEqual({ type: 'none' });
    expect(coordinator.toolOutputSubmitted('call-2')).toEqual({
      type: 'create_response',
      responseId: 'response-1',
    });
    expect(coordinator.toolOutputSubmitted('call-2')).toEqual({ type: 'none' });
    expect(diagnostics).toHaveBeenCalledWith({
      code: 'response_finished',
      responseId: 'response-1',
      status: 'completed',
      nextAction: 'none',
      toolCallCount: 2,
      submittedToolOutputCount: 1,
    });
    expect(diagnostics).toHaveBeenCalledWith({
      code: 'tool_output_submitted',
      responseId: 'response-1',
      callId: 'call-2',
      nextAction: 'create_response',
    });
  });

  it('reports a tool-free response as finished with its provider status', () => {
    const coordinator = new OpenAIRealtimeResponseCoordinator();
    coordinator.observe({
      type: 'response.created',
      response: { id: 'response-2' },
    });
    const event = {
      type: 'response.done',
      response: {
        id: 'response-2',
        status: 'incomplete',
        status_details: { reason: 'max_output_tokens' },
      },
    };

    expect(getRealtimeResponseDone(event)).toEqual({
      responseId: 'response-2',
      status: 'incomplete',
      error: null,
      incompleteDetails: { reason: 'max_output_tokens' },
    });
    expect(coordinator.observe(event)).toMatchObject({
      type: 'response_finished',
      response: { responseId: 'response-2', status: 'incomplete' },
    });
  });

  it('treats completed and incomplete closing responses as terminal', () => {
    expect(shouldEndAfterRealtimeClosingResponse('completed')).toBe(true);
    expect(shouldEndAfterRealtimeClosingResponse('incomplete')).toBe(true);
    expect(shouldEndAfterRealtimeClosingResponse('cancelled')).toBe(false);
    expect(shouldEndAfterRealtimeClosingResponse('failed')).toBe(false);
  });

  it('emits a content-free diagnostic when learner speech interrupts an active response', () => {
    const diagnostics = vi.fn();
    const coordinator = new OpenAIRealtimeResponseCoordinator(diagnostics);
    coordinator.observe({
      type: 'response.created',
      response: { id: 'response-interrupted' },
    });

    coordinator.observe({
      type: 'input_audio_buffer.speech_started',
      event_id: 'event-speech',
      item_id: 'item-learner',
      audio_start_ms: 1_250,
      transcript: 'must not be copied to the diagnostic',
    });

    const diagnostic = diagnostics.mock.calls[1]?.[0];
    expect(diagnostic).toEqual({
      code: 'learner_interruption',
      responseId: 'response-interrupted',
      providerItemId: 'item-learner',
      providerEventId: 'event-speech',
      audioStartMs: 1_250,
    });
    expect(describeRealtimeDiagnostic(diagnostic)).not.toContain('must not');
  });

  it('correlates an interruption after response generation ends but buffered WebRTC audio is cleared', () => {
    const diagnostics = vi.fn();
    const coordinator = new OpenAIRealtimeResponseCoordinator(diagnostics);
    coordinator.observe({
      type: 'response.created',
      response: { id: 'response-buffered' },
    });
    coordinator.observe({
      type: 'response.done',
      response: { id: 'response-buffered', status: 'completed' },
    });
    coordinator.observe({
      type: 'input_audio_buffer.speech_started',
      event_id: 'event-buffered-speech',
      item_id: 'item-buffered-learner',
      audio_start_ms: 2_500,
      transcript: 'must not be copied to the diagnostic',
    });

    expect(
      diagnostics.mock.calls.some(
        ([diagnostic]) => diagnostic.code === 'learner_interruption',
      ),
    ).toBe(false);

    coordinator.observe({
      type: 'output_audio_buffer.cleared',
      event_id: 'event-buffer-cleared',
      response_id: 'response-buffered',
    });

    const diagnostic = diagnostics.mock.calls
      .map(([value]) => value)
      .find((value) => value.code === 'learner_interruption');
    expect(diagnostic).toEqual({
      code: 'learner_interruption',
      responseId: 'response-buffered',
      providerItemId: 'item-buffered-learner',
      providerEventId: 'event-buffered-speech',
      audioStartMs: 2_500,
    });
    expect(describeRealtimeDiagnostic(diagnostic)).not.toContain('must not');
  });

  it('does not duplicate an interruption when WebRTC clears an active response', () => {
    const diagnostics = vi.fn();
    const coordinator = new OpenAIRealtimeResponseCoordinator(diagnostics);
    coordinator.observe({
      type: 'response.created',
      response: { id: 'response-active' },
    });
    coordinator.observe({
      type: 'input_audio_buffer.speech_started',
      event_id: 'event-active-speech',
      item_id: 'item-active-learner',
      audio_start_ms: 1_000,
    });
    coordinator.observe({
      type: 'output_audio_buffer.cleared',
      event_id: 'event-active-buffer-cleared',
      response_id: 'response-active',
    });

    expect(
      diagnostics.mock.calls.filter(
        ([diagnostic]) => diagnostic.code === 'learner_interruption',
      ),
    ).toHaveLength(1);
  });

  it('collects timed learner and tutor transcript evidence once', () => {
    const collector = new OpenAIRealtimeEvidenceCollector();
    collector.observe(
      {
        type: 'input_audio_buffer.speech_started',
        item_id: 'learner-item',
        audio_start_ms: 100,
      },
      110,
    );
    collector.observe(
      {
        type: 'input_audio_buffer.speech_stopped',
        item_id: 'learner-item',
        audio_end_ms: 900,
      },
      910,
    );
    expect(
      collector.observe(
        {
          type: 'conversation.item.input_audio_transcription.completed',
          event_id: 'event-1',
          item_id: 'learner-item',
          transcript: 'Eine Kugel Schokolade, bitte.',
        },
        1_000,
      ),
    ).toMatchObject({
      type: 'turn_completed',
      turn: { speaker: 'learner', startedAtMs: 100, endedAtMs: 900 },
    });
    expect(
      collector.observe(
        {
          type: 'conversation.item.input_audio_transcription.completed',
          item_id: 'learner-item',
          transcript: 'duplicate',
        },
        1_100,
      ),
    ).toBeNull();

    collector.observe(
      { type: 'response.created', response: { id: 'response-1' } },
      1_200,
    );
    collector.observe(
      {
        type: 'output_audio_buffer.started',
        response_id: 'response-1',
      },
      1_300,
    );
    expect(
      collector.observe(
        {
          type: 'response.output_audio_transcript.done',
          event_id: 'event-2',
          response_id: 'response-1',
          item_id: 'tutor-item',
          transcript: 'Das macht vier Euro.',
        },
        1_800,
      ),
    ).toBeNull();
    expect(
      collector.observe(
        {
          type: 'response.done',
          response: {
            id: 'response-1',
            status: 'completed',
            output: [
              {
                id: 'tutor-item',
                type: 'message',
                status: 'completed',
              },
            ],
          },
        },
        1_900,
      ),
    ).toBeNull();
    expect(
      collector.observe(
        {
          type: 'output_audio_buffer.stopped',
          event_id: 'event-playback-stopped',
          response_id: 'response-1',
        },
        4_100,
      ),
    ).toMatchObject({
      type: 'turn_completed',
      turn: {
        speaker: 'tutor',
        startedAtMs: 1_300,
        endedAtMs: 4_100,
        transcript: 'Das macht vier Euro.',
        metadata: {
          providerResponseId: 'response-1',
          tutorTimingSource: 'openai_output_audio_buffer',
          tutorPlaybackEndReason: 'stopped',
        },
      },
    });
  });

  it('reports content-free tutor evidence lifecycle milestones', () => {
    const diagnostics = vi.fn();
    const collector = new OpenAIRealtimeEvidenceCollector({
      onDiagnostic: diagnostics,
    });

    collector.observe(
      {
        type: 'response.output_audio_transcript.delta',
        response_id: 'response-diagnostic',
        item_id: 'item-diagnostic',
        delta: 'conversation content must not enter diagnostics',
      },
      2_000,
    );
    collector.observe(
      {
        type: 'response.output_audio_transcript.delta',
        response_id: 'response-diagnostic',
        item_id: 'item-diagnostic',
        delta: 'a second content delta',
      },
      2_050,
    );

    expect(diagnostics).toHaveBeenCalledTimes(1);
    const diagnostic = diagnostics.mock.calls[0]?.[0];
    expect(diagnostic).toEqual({
      code: 'tutor_evidence_lifecycle',
      responseId: 'response-diagnostic',
      providerEventType: 'response.output_audio_transcript.delta',
      providerItemId: 'item-diagnostic',
      elapsedMs: 2_000,
      playbackStarted: false,
      playbackEnded: false,
      responseFinished: false,
      transcriptItemCount: 0,
      missing: [
        'playback_start',
        'playback_end',
        'response_done',
        'transcript',
      ],
    });
    expect(describeRealtimeDiagnostic(diagnostic)).not.toContain(
      'conversation content',
    );
  });

  it('groups completed audible tutor items by response and excludes incomplete siblings', () => {
    const diagnostics = vi.fn();
    const collector = new OpenAIRealtimeEvidenceCollector({
      onDiagnostic: diagnostics,
    });
    collector.observe(
      { type: 'response.created', response: { id: 'response-multiple' } },
      1_000,
    );
    collector.observe(
      {
        type: 'output_audio_buffer.started',
        response_id: 'response-multiple',
      },
      1_100,
    );
    collector.observe(
      {
        type: 'response.output_audio_transcript.done',
        event_id: 'event-completed-transcript',
        response_id: 'response-multiple',
        item_id: 'item-completed',
        output_index: 0,
        transcript: 'Der vollständig hörbare Satz.',
      },
      1_500,
    );
    collector.observe(
      {
        type: 'response.output_audio_transcript.done',
        event_id: 'event-incomplete-transcript',
        response_id: 'response-multiple',
        item_id: 'item-incomplete',
        output_index: 1,
        transcript: 'Nicht hörbarer Anfang',
      },
      1_600,
    );
    collector.observe(
      {
        type: 'response.done',
        response: {
          id: 'response-multiple',
          status: 'completed',
          output: [
            { id: 'item-completed', status: 'completed', type: 'message' },
            { id: 'item-incomplete', status: 'incomplete', type: 'message' },
          ],
        },
      },
      1_700,
    );

    expect(
      collector.observe(
        {
          type: 'output_audio_buffer.stopped',
          response_id: 'response-multiple',
        },
        6_000,
      ),
    ).toMatchObject({
      type: 'turn_completed',
      turn: {
        startedAtMs: 1_100,
        endedAtMs: 6_000,
        transcript: 'Der vollständig hörbare Satz.',
        metadata: { providerItemIds: ['item-completed'] },
      },
    });
    expect(diagnostics).toHaveBeenCalledWith({
      code: 'tutor_transcript_item_excluded',
      responseId: 'response-multiple',
      providerItemId: 'item-incomplete',
      itemStatus: 'incomplete',
    });
  });

  it('persists consecutive completed output items as one playback interval', () => {
    const collector = new OpenAIRealtimeEvidenceCollector();
    collector.observe(
      { type: 'response.created', response: { id: 'response-consecutive' } },
      10_000,
    );
    collector.observe(
      {
        type: 'output_audio_buffer.started',
        response_id: 'response-consecutive',
      },
      10_200,
    );
    for (const [outputIndex, itemId, transcript] of [
      [0, 'item-first', 'Erster Satz.'],
      [1, 'item-second', 'Zweiter Satz.'],
    ] as const) {
      collector.observe(
        {
          type: 'response.output_audio_transcript.done',
          response_id: 'response-consecutive',
          item_id: itemId,
          output_index: outputIndex,
          transcript,
        },
        10_500 + outputIndex * 100,
      );
    }
    collector.observe(
      {
        type: 'response.done',
        response: {
          id: 'response-consecutive',
          status: 'completed',
          output: [
            { id: 'item-first', status: 'completed', type: 'message' },
            { id: 'item-second', status: 'completed', type: 'message' },
          ],
        },
      },
      11_000,
    );

    expect(
      collector.observe(
        {
          type: 'output_audio_buffer.stopped',
          response_id: 'response-consecutive',
        },
        14_800,
      ),
    ).toMatchObject({
      type: 'turn_completed',
      turn: {
        startedAtMs: 10_200,
        endedAtMs: 14_800,
        transcript: 'Erster Satz.\n\nZweiter Satz.',
        metadata: { providerItemIds: ['item-first', 'item-second'] },
      },
    });
  });

  it('groups tool-call continuation responses in one continuous playback run', () => {
    const collector = new OpenAIRealtimeEvidenceCollector();
    collector.observe(
      { type: 'response.created', response: { id: 'response-before-tool' } },
      1_000,
    );
    collector.observe(
      {
        type: 'output_audio_buffer.started',
        response_id: 'response-before-tool',
      },
      1_100,
    );
    collector.observe(
      {
        type: 'response.output_audio_transcript.done',
        response_id: 'response-before-tool',
        item_id: 'item-before-tool',
        output_index: 0,
        transcript: 'Ich bestätige die Größe.',
      },
      1_500,
    );
    collector.observe(
      {
        type: 'response.done',
        response: {
          id: 'response-before-tool',
          status: 'completed',
          output: [
            { id: 'item-before-tool', status: 'completed', type: 'message' },
          ],
        },
      },
      1_600,
    );

    collector.observe(
      { type: 'response.created', response: { id: 'response-continuation' } },
      1_700,
    );
    collector.observe(
      {
        type: 'response.output_audio_transcript.delta',
        response_id: 'response-continuation',
        item_id: 'item-continuation',
        delta: 'Und ',
      },
      1_800,
    );
    collector.observe(
      {
        type: 'response.output_audio_transcript.done',
        response_id: 'response-continuation',
        item_id: 'item-continuation',
        output_index: 0,
        transcript: 'Und welche Sorte möchtest du?',
      },
      2_100,
    );
    collector.observe(
      {
        type: 'response.done',
        response: {
          id: 'response-continuation',
          status: 'completed',
          output: [
            { id: 'item-continuation', status: 'completed', type: 'message' },
          ],
        },
      },
      2_200,
    );

    expect(
      collector.observe(
        {
          type: 'output_audio_buffer.stopped',
          response_id: 'response-continuation',
        },
        5_000,
      ),
    ).toMatchObject({
      type: 'turn_completed',
      turn: {
        startedAtMs: 1_100,
        endedAtMs: 5_000,
        transcript: 'Ich bestätige die Größe.\n\nUnd welche Sorte möchtest du?',
        metadata: {
          providerResponseId: 'response-continuation',
          providerResponseIds: [
            'response-before-tool',
            'response-continuation',
          ],
          providerItemIds: ['item-before-tool', 'item-continuation'],
        },
      },
    });
  });

  it('does not attach a generating response until playback-run events establish its boundary', () => {
    const collector = new OpenAIRealtimeEvidenceCollector();
    collector.observe(
      { type: 'response.created', response: { id: 'response-playing' } },
      1_000,
    );
    collector.observe(
      {
        type: 'output_audio_buffer.started',
        response_id: 'response-playing',
      },
      1_100,
    );
    collector.observe(
      {
        type: 'response.output_audio_transcript.done',
        response_id: 'response-playing',
        item_id: 'item-playing',
        transcript: 'Der erste Wiedergabelauf.',
      },
      1_500,
    );
    collector.observe(
      {
        type: 'response.done',
        response: {
          id: 'response-playing',
          status: 'completed',
          output: [
            { id: 'item-playing', status: 'completed', type: 'message' },
          ],
        },
      },
      1_600,
    );

    collector.observe(
      { type: 'response.created', response: { id: 'response-generating' } },
      1_700,
    );
    collector.observe(
      {
        type: 'response.output_audio_transcript.delta',
        response_id: 'response-generating',
        item_id: 'item-generating',
        delta: 'Der ',
      },
      1_800,
    );

    expect(
      collector.observe(
        {
          type: 'output_audio_buffer.stopped',
          response_id: 'response-playing',
        },
        2_000,
      ),
    ).toMatchObject({
      type: 'turn_completed',
      turn: {
        startedAtMs: 1_100,
        endedAtMs: 2_000,
        transcript: 'Der erste Wiedergabelauf.',
        metadata: { providerResponseIds: ['response-playing'] },
      },
    });

    collector.observe(
      {
        type: 'output_audio_buffer.started',
        response_id: 'response-generating',
      },
      2_100,
    );
    collector.observe(
      {
        type: 'response.output_audio_transcript.done',
        response_id: 'response-generating',
        item_id: 'item-generating',
        transcript: 'Der zweite Wiedergabelauf.',
      },
      2_500,
    );
    collector.observe(
      {
        type: 'response.done',
        response: {
          id: 'response-generating',
          status: 'completed',
          output: [
            { id: 'item-generating', status: 'completed', type: 'message' },
          ],
        },
      },
      2_600,
    );
    expect(
      collector.observe(
        {
          type: 'output_audio_buffer.stopped',
          response_id: 'response-generating',
        },
        3_000,
      ),
    ).toMatchObject({
      type: 'turn_completed',
      turn: {
        startedAtMs: 2_100,
        endedAtMs: 3_000,
        transcript: 'Der zweite Wiedergabelauf.',
        metadata: { providerResponseIds: ['response-generating'] },
      },
    });
  });

  it('keeps an interrupted partial tutor turn and ends it when playback is cleared', () => {
    const collector = new OpenAIRealtimeEvidenceCollector();
    collector.observe(
      { type: 'response.created', response: { id: 'response-cleared' } },
      2_000,
    );
    collector.observe(
      {
        type: 'output_audio_buffer.started',
        response_id: 'response-cleared',
      },
      2_100,
    );
    collector.observe(
      {
        type: 'response.output_audio_transcript.done',
        event_id: 'event-partial-transcript',
        response_id: 'response-cleared',
        item_id: 'item-partial',
        output_index: 0,
        transcript: 'Dieser Satz wurde unterbrochen',
      },
      2_500,
    );
    collector.observe(
      {
        type: 'output_audio_buffer.cleared',
        response_id: 'response-cleared',
      },
      3_200,
    );

    expect(
      collector.observe(
        {
          type: 'response.done',
          response: {
            id: 'response-cleared',
            status: 'cancelled',
            output: [
              { id: 'item-partial', status: 'incomplete', type: 'message' },
            ],
          },
        },
        3_300,
      ),
    ).toMatchObject({
      type: 'turn_completed',
      turn: {
        startedAtMs: 2_100,
        endedAtMs: 3_200,
        transcript: 'Dieser Satz wurde unterbrochen',
        metadata: {
          providerResponseStatus: 'cancelled',
          tutorPlaybackEndReason: 'cleared',
        },
      },
    });
  });

  it('filters a normalized transcription-prompt echo and emits a content-free diagnostic', () => {
    const prompt = buildOpenAIRealtimeTranscriptionPrompt({
      primaryLanguage: 'en',
      targetLanguage: 'de',
    });
    const diagnostics = vi.fn();
    const collector = new OpenAIRealtimeEvidenceCollector({
      transcriptionPrompt: prompt,
      onDiagnostic: diagnostics,
    });

    const result = collector.observe(
      {
        type: 'conversation.item.input_audio_transcription.completed',
        event_id: 'event-prompt',
        item_id: 'item-prompt',
        transcript:
          'SPOKEN LANGUAGE LEARNING ROLEPLAY — the learner mainly speaks de, and may briefly use en!',
      },
      500,
    );

    expect(result).toBeNull();
    expect(diagnostics).toHaveBeenCalledWith({
      code: 'transcription_prompt_hallucination',
      providerItemId: 'item-prompt',
      providerEventId: 'event-prompt',
    });
    expect(
      describeRealtimeDiagnostic(diagnostics.mock.calls[0]?.[0]),
    ).not.toContain(prompt);
  });
});
