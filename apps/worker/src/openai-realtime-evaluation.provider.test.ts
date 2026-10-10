import { EventEmitter } from 'node:events';
import type { SessionEvaluationInput } from '@language-learner/backend';
import { describe, expect, it, vi } from 'vitest';
import WebSocket from 'ws';
import {
  OpenAIRealtimeOpportunityDiscoveryProvider,
  RealtimeConnection,
  RealtimeResponseStatusError,
  type RealtimeEvaluationConnection,
  type ResponseResult,
} from './openai-realtime-evaluation.provider.js';
import type { WorkerConfig } from './config.js';

class FakeSocket extends EventEmitter {
  readonly sent: Array<Record<string, unknown>> = [];
  readyState: number = WebSocket.OPEN;

  send(value: string): void {
    this.sent.push(JSON.parse(value) as Record<string, unknown>);
  }

  close(): void {
    this.readyState = WebSocket.CLOSED;
  }

  providerEvent(event: Record<string, unknown>): void {
    this.emit('message', Buffer.from(JSON.stringify(event)));
  }
}

describe('realtime evaluation response protocol', () => {
  it('keeps base session instructions and correlates calls by response id', async () => {
    const socket = new FakeSocket();
    const connection = new RealtimeConnection(
      socket as unknown as ConstructorParameters<typeof RealtimeConnection>[0],
      1_000,
    );
    const pending = connection.requestResponse([], 'required');
    const create = socket.sent[0] as {
      response: Record<string, unknown>;
    };
    expect(create.response).not.toHaveProperty('instructions');

    socket.providerEvent({
      type: 'response.created',
      response: { id: 'response-a' },
    });
    socket.providerEvent({
      type: 'response.function_call_arguments.done',
      response_id: 'response-b',
      call_id: 'wrong-response-call',
      name: 'complete_turn_inspection',
      arguments: '{"opportunityCount":0}',
    });
    socket.providerEvent({
      type: 'response.function_call_arguments.done',
      response_id: 'response-a',
      call_id: 'right-response-call',
      name: 'complete_turn_inspection',
      arguments: '{"opportunityCount":0}',
    });
    socket.providerEvent({
      type: 'response.function_call_arguments.done',
      response_id: 'response-a',
      call_id: 'right-response-call',
      name: 'complete_turn_inspection',
      arguments: '{"opportunityCount":0}',
    });
    socket.providerEvent({
      type: 'response.done',
      response: { id: 'response-a', status: 'completed', output: [] },
    });

    await expect(pending).resolves.toMatchObject({
      responseId: 'response-a',
      calls: [{ callId: 'right-response-call' }],
    });
  });

  it('rejects incomplete provider responses', async () => {
    const socket = new FakeSocket();
    const connection = new RealtimeConnection(
      socket as unknown as ConstructorParameters<typeof RealtimeConnection>[0],
      1_000,
    );
    const pending = connection.requestResponse([], 'required');
    socket.providerEvent({
      type: 'response.created',
      response: { id: 'response-a' },
    });
    socket.providerEvent({
      type: 'response.done',
      response: {
        id: 'response-a',
        status: 'incomplete',
        status_details: { reason: 'max_output_tokens' },
      },
    });
    await expect(pending).rejects.toMatchObject({
      status: 'incomplete',
      providerResponse: {
        id: 'response-a',
        status: 'incomplete',
        status_details: { reason: 'max_output_tokens' },
      },
    });
  });

  it('retains the exact extra message alongside a tool call', async () => {
    const socket = new FakeSocket();
    const connection = new RealtimeConnection(
      socket as unknown as ConstructorParameters<typeof RealtimeConnection>[0],
      1000,
    );
    const pending = connection.requestResponse([], 'required');
    const tool = {
      type: 'function_call',
      call_id: 'c',
      name: 'submit_inspection',
      arguments: '{"errors":[]}',
    };
    const response = {
      id: 'response-a',
      status: 'completed',
      status_details: null,
      output: [
        {
          type: 'message',
          role: 'assistant',
          content: [{ type: 'output_text', text: 'I cannot hear the audio.' }],
        },
        tool,
      ],
    };
    socket.providerEvent({
      type: 'response.created',
      response: { id: 'response-a' },
    });
    socket.providerEvent({
      type: 'response.output_item.done',
      response_id: 'response-a',
      item: tool,
    });
    socket.providerEvent({ type: 'response.done', response });
    await expect(pending).resolves.toMatchObject({
      providerResponse: response,
      unexpectedOutput: true,
      calls: [{ name: 'submit_inspection' }],
    });
  });

  it('records non-message output types without mislabelling them as prose', async () => {
    const socket = new FakeSocket();
    const connection = new RealtimeConnection(
      socket as unknown as ConstructorParameters<typeof RealtimeConnection>[0],
      1_000,
    );
    const pending = connection.requestResponse([], 'required');
    socket.providerEvent({
      type: 'response.created',
      response: { id: 'response-a' },
    });
    socket.providerEvent({
      type: 'response.done',
      response: {
        id: 'response-a',
        status: 'completed',
        output: [{ type: 'reasoning', id: 'safe-summary' }],
      },
    });
    await expect(pending).resolves.toMatchObject({
      unexpectedOutput: false,
      unexpectedOutputItems: [{ itemType: 'reasoning', contentTypes: [] }],
    });
  });
});

describe('realtime opportunity provider completion', () => {
  it('retries one schema-invalid blind window on a fresh connection', async () => {
    const invalid = fakeConnection([
      response('invalid-response', [
        call('invalid-call', 'submit_turn_inspection', {
          issues: [{ description: 'Missing evidence.', confidence: 0.7 }],
        }),
      ]),
    ]);
    const valid = fakeConnection([
      response('valid-response', [
        call('valid-call', 'submit_turn_inspection', { issues: [] }),
      ]),
    ]);
    const connect = vi
      .fn<() => Promise<RealtimeEvaluationConnection>>()
      .mockResolvedValueOnce(invalid)
      .mockResolvedValueOnce(valid);

    const result = await providerWithConnect(connect).discoverBlind({
      session: discoveryInput().session,
      learnerSteps: discoveryInput().learnerSteps,
      options: discoveryInput().options,
      maximumConcurrency: 1,
    });

    expect(result).toMatchObject({ completed: true, opportunities: [] });
    expect(connect).toHaveBeenCalledTimes(2);
    expect(invalid.submitToolOutput).toHaveBeenCalledWith('invalid-call', {
      recorded: false,
      reason: 'invalid_arguments',
    });
    expect(invalid.close).toHaveBeenCalledOnce();
    expect(valid.close).toHaveBeenCalledOnce();
    expect(result.diagnostics.windows).toEqual([
      expect.objectContaining({
        attempts: [
          expect.objectContaining({
            attempt: 1,
            status: 'failed',
            errorClass: 'schema_invalid_arguments',
          }),
          expect.objectContaining({ attempt: 2, status: 'completed' }),
        ],
      }),
    ]);
  });

  it('retries one max-output incomplete blind window on a fresh connection', async () => {
    const incomplete = fakeConnection([]);
    vi.mocked(incomplete.requestResponse).mockRejectedValueOnce(
      new RealtimeResponseStatusError(
        'incomplete-response',
        'incomplete',
        { type: 'incomplete', reason: 'max_output_tokens' },
        25,
        { output_tokens: 1_200 },
      ),
    );
    const valid = fakeConnection([
      response('valid-response', [
        call('valid-call', 'submit_turn_inspection', { issues: [] }),
      ]),
    ]);
    const connect = vi
      .fn<() => Promise<RealtimeEvaluationConnection>>()
      .mockResolvedValueOnce(incomplete)
      .mockResolvedValueOnce(valid);

    const result = await providerWithConnect(connect).discoverBlind({
      session: discoveryInput().session,
      learnerSteps: discoveryInput().learnerSteps,
      options: discoveryInput().options,
      maximumConcurrency: 1,
    });

    expect(connect).toHaveBeenCalledTimes(2);
    expect(result.diagnostics.windows).toEqual([
      expect.objectContaining({
        attempts: [
          expect.objectContaining({
            attempt: 1,
            status: 'failed',
            errorClass: 'incomplete_max_output_tokens',
            responseId: 'incomplete-response',
          }),
          expect.objectContaining({ attempt: 2, status: 'completed' }),
        ],
      }),
    ]);
  });

  it('fails after one bounded retry for invalid JSON', async () => {
    const connections = [1, 2].map((attempt) =>
      fakeConnection([
        response(`response-${attempt}`, [
          {
            callId: `call-${attempt}`,
            name: 'submit_turn_inspection',
            argumentsJson: '{',
          },
        ]),
      ]),
    );
    const connect = vi
      .fn<() => Promise<RealtimeEvaluationConnection>>()
      .mockResolvedValueOnce(connections[0]!)
      .mockResolvedValueOnce(connections[1]!);

    await expect(
      providerWithConnect(connect).discoverBlind({
        session: discoveryInput().session,
        learnerSteps: discoveryInput().learnerSteps,
        options: discoveryInput().options,
        maximumConcurrency: 1,
      }),
    ).rejects.toMatchObject({
      name: 'HybridAudioDiscoveryError',
      diagnostics: expect.objectContaining({
        failedWindows: expect.any(Array),
      }),
    });
    expect(connect).toHaveBeenCalledTimes(2);
    expect(
      connections.every(
        (connection) => vi.mocked(connection.close).mock.calls.length === 1,
      ),
    ).toBe(true);
  });

  it('supplies preceding learner and tutor context in chronological order', async () => {
    const priorConnection = fakeConnection([
      response('prior-response', [
        call('prior-inspection', 'submit_turn_inspection', { issues: [] }),
      ]),
    ]);
    const activeConnection = fakeConnection([
      response('turn-response', [
        call('turn-inspection', 'submit_turn_inspection', { issues: [] }),
      ]),
    ]);
    const input = discoveryInput();
    const active = input.learnerSteps[0]!;
    active.window.startMs = 5_000;
    active.window.endMs = 6_000;
    active.turn.startedAtMs = 5_000;
    active.turn.endedAtMs = 6_000;
    const priorLearner = {
      ...active.turn,
      id: '10000000-0000-4000-8000-000000000002',
      startedAtMs: 1_000,
      endedAtMs: 2_000,
      liveTranscript: 'Prior learner.',
    };
    const tutorTurn: SessionEvaluationInput['turns'][number] = {
      ...active.turn,
      id: '10000000-0000-4000-8000-000000000003',
      speaker: 'tutor',
      startedAtMs: 3_000,
      endedAtMs: 4_000,
      liveTranscript: 'Tutor reply.',
    };
    (
      input.session.turns as Array<SessionEvaluationInput['turns'][number]>
    ).unshift(priorLearner, tutorTurn);
    input.learnerSteps.unshift({
      turn: priorLearner,
      window: {
        id: `learner-window:${priorLearner.id}`,
        turns: [priorLearner],
        turnIds: [priorLearner.id],
        startMs: 1_000,
        endMs: 2_000,
        boundaryUncertain: false,
        boundaryReasons: [],
      },
      evaluationText: 'Prior learner.',
      audio: null,
    });

    const connect = vi
      .fn<() => Promise<RealtimeEvaluationConnection>>()
      .mockResolvedValueOnce(priorConnection)
      .mockResolvedValueOnce(activeConnection);
    await providerWithConnect(connect).discoverBlind({
      session: input.session,
      learnerSteps: input.learnerSteps,
      options: input.options,
      maximumConcurrency: 1,
    });

    const context = vi
      .mocked(activeConnection.addTextContext)
      .mock.calls.map(([text]) => text);
    expect(
      context.findIndex((text) => text.includes('PRIOR LEARNER')),
    ).toBeLessThan(
      context.findIndex((text) => text.includes('TUTOR GENERATED-TEXT')),
    );
  });

  it('withholds the active transcript and isolates each hybrid audio inspection', async () => {
    const connection = fakeConnection([
      response('turn-response', [
        call('turn-inspection', 'submit_turn_inspection', { issues: [] }),
      ]),
    ]);
    const input = discoveryInput();
    input.learnerSteps[0]!.evaluationText =
      'MACHINE TRANSCRIPT MUST STAY HIDDEN';
    (
      input.session.turns as Array<SessionEvaluationInput['turns'][number]>
    ).push({
      id: '10000000-0000-4000-8000-000000000099',
      speaker: 'tutor',
      startedAtMs: 3_000,
      endedAtMs: 4_000,
      detectedLanguage: 'de',
      liveTranscript: 'FUTURE TUTOR CONTEXT MUST STAY HIDDEN',
      audioReferenceId: null,
      metadata: {},
    });

    await expect(
      providerWith(connection).discoverBlind({
        session: input.session,
        learnerSteps: input.learnerSteps,
        options: input.options,
        maximumConcurrency: 2,
      }),
    ).resolves.toMatchObject({ completed: true, opportunities: [] });

    expect(connection.addTextContext).not.toHaveBeenCalledWith(
      expect.stringContaining('MACHINE TRANSCRIPT MUST STAY HIDDEN'),
    );
    expect(connection.addTextContext).not.toHaveBeenCalledWith(
      expect.stringContaining('FUTURE TUTOR CONTEXT MUST STAY HIDDEN'),
    );
    expect(connection.addTextContext).toHaveBeenCalledWith(
      expect.stringContaining('active transcript: WITHHELD'),
    );
    expect(connection.close).toHaveBeenCalledOnce();
  });

  it('accepts a legitimate zero-finding window with explicit completion', async () => {
    const connection = fakeConnection([
      response('turn-response', [
        call('turn-complete', 'submit_turn_inspection', {
          issues: [],
        }),
      ]),
      response('final-response', [
        call('finish', 'finish_evaluation', { summary: 'Complete.' }),
      ]),
    ]);
    const provider = providerWith(connection);

    await expect(provider.discover(discoveryInput())).resolves.toMatchObject({
      completed: true,
      opportunities: [],
    });
    expect(connection.requestResponse).toHaveBeenNthCalledWith(
      1,
      [expect.objectContaining({ name: 'submit_turn_inspection' })],
      { type: 'function', name: 'submit_turn_inspection' },
    );
    expect(connection.close).toHaveBeenCalledOnce();
  });

  it('records every issue from one forced turn inspection call', async () => {
    const connection = fakeConnection([
      response('turn-response', [
        call('turn-inspection', 'submit_turn_inspection', {
          issues: [
            {
              description: 'Question word order is probably unsuitable.',
              evidenceDescription:
                'The learner audibly places the subject before the finite verb.',
              confidence: 0.9,
            },
            {
              description: 'The learner explicitly asks for a missing word.',
              evidenceDescription:
                'The learner switches to English to request German vocabulary.',
              confidence: 0.85,
            },
          ],
        }),
      ]),
      response('final-response', [
        call('finish', 'finish_evaluation', { summary: 'Complete.' }),
      ]),
    ]);

    await expect(
      providerWith(connection).discover(discoveryInput()),
    ).resolves.toMatchObject({
      completed: true,
      opportunities: [{ confidence: 0.9 }, { confidence: 0.85 }],
    });
  });

  it('quarantines ordinary content when the required structured call is valid', async () => {
    const connection = fakeConnection([
      {
        ...response('turn-response', [
          call('turn-inspection', 'submit_turn_inspection', { issues: [] }),
        ]),
        unexpectedOutput: true,
      },
      response('final-response', [
        call('finish', 'finish_evaluation', { summary: 'Complete.' }),
      ]),
    ]);

    await expect(
      providerWith(connection).discover(discoveryInput()),
    ).resolves.toMatchObject({
      completed: true,
      opportunities: [],
      diagnostics: {
        responses: [
          expect.objectContaining({
            responseId: 'turn-response',
            unexpectedOutput: true,
          }),
          expect.anything(),
        ],
      },
    });
  });

  it('fails visibly when the forced turn inspection call is missing', async () => {
    const connection = fakeConnection([response('turn-response', [])]);
    const provider = providerWith(connection);

    await expect(provider.discover(discoveryInput())).rejects.toThrow(
      'returned 0 turn inspection calls',
    );
    expect(connection.requestResponse).toHaveBeenCalledOnce();
    expect(connection.close).toHaveBeenCalledOnce();
  });

  it('does not turn malformed calls or ordinary prose into a clean run', async () => {
    const malformed = fakeConnection([
      response('turn-response', [
        {
          callId: 'bad',
          name: 'submit_turn_inspection',
          argumentsJson: '{',
        },
      ]),
    ]);
    await expect(
      providerWith(malformed).discover(discoveryInput()),
    ).rejects.toThrow('invalid submit_turn_inspection');

    const prose = fakeConnection([
      { ...response('turn-response', []), unexpectedOutput: true },
    ]);
    await expect(
      providerWith(prose).discover(discoveryInput()),
    ).rejects.toThrow('produced ordinary content');
  });
});

function providerWith(connection: RealtimeEvaluationConnection) {
  return providerWithConnect(async () => connection);
}

function providerWithConnect(
  connect: () => Promise<RealtimeEvaluationConnection>,
) {
  return new OpenAIRealtimeOpportunityDiscoveryProvider(
    {
      OPENAI_API_KEY: 'test',
      OPENAI_REALTIME_EVALUATION_MODEL: 'gpt-realtime-test',
      OPENAI_REALTIME_EVALUATION_TIMEOUT_MS: 1_000,
    } as WorkerConfig,
    connect,
  );
}

function discoveryInput() {
  const learnerTurn = {
    id: '10000000-0000-4000-8000-000000000001',
    speaker: 'learner' as const,
    startedAtMs: 1_000,
    endedAtMs: 2_000,
    detectedLanguage: 'de',
    liveTranscript: 'Hallo.',
    audioReferenceId: null,
    metadata: {},
  };
  return {
    session: {
      sessionId: '20000000-0000-4000-8000-000000000001',
      learner: {
        id: '30000000-0000-4000-8000-000000000001',
        ownerUserId: '40000000-0000-4000-8000-000000000001',
        primaryLanguage: 'en',
        targetLanguage: 'de',
        approximateLevel: 'intermediate' as const,
        tutorSpeechSpeed: 'normal' as const,
        correctionPreference: 'balanced' as const,
      },
      task: {
        id: '50000000-0000-4000-8000-000000000001',
        version: 1,
        type: 'roleplay' as const,
        title: 'Task',
        scenario: 'Practice.',
        primaryLanguage: 'en',
        targetLanguage: 'de',
        learnerRole: 'learner',
        tutorRole: 'tutor',
        objective: 'Speak.',
        criteria: [],
      },
      turns: [learnerTurn],
      events: [],
      audioSources: [],
    },
    transcript: {
      segments: [],
      providerMetadata: {},
    },
    learnerSteps: [
      {
        turn: learnerTurn,
        window: {
          id: `learner-window:${learnerTurn.id}`,
          turns: [learnerTurn],
          turnIds: [learnerTurn.id],
          startMs: 1_000,
          endMs: 2_000,
          boundaryUncertain: false,
          boundaryReasons: [],
        },
        evaluationText: 'Hallo.',
        audio: null,
      },
    ],
    options: {
      policyKey: 'balanced_v1' as const,
      promptOverlay: null,
      transcriptOverride: null,
      hybridReplayArtifact: null,
    },
  };
}

function response(
  responseId: string,
  calls: ResponseResult['calls'],
): ResponseResult {
  return {
    responseId,
    calls,
    unexpectedOutput: false,
    malformedOutput: false,
    durationMs: 10,
    usage: null,
  };
}

function call(callId: string, name: string, arguments_: unknown) {
  return { callId, name, argumentsJson: JSON.stringify(arguments_) };
}

function fakeConnection(responses: ResponseResult[]) {
  return {
    configure: vi.fn(async () => undefined),
    addTextContext: vi.fn(),
    appendAudio: vi.fn(),
    commitAudio: vi.fn(async () => undefined),
    requestResponse: vi.fn(async () => {
      const next = responses.shift();
      if (!next) throw new Error('Unexpected response request');
      return next;
    }),
    submitToolOutput: vi.fn(),
    eventTypeCounts: vi.fn(() => ({})),
    close: vi.fn(),
  } satisfies RealtimeEvaluationConnection;
}
