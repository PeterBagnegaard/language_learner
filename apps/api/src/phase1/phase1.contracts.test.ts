import { describe, expect, it } from 'vitest';
import {
  createTaskInputSchema,
  sessionEventInputSchema,
} from './phase1.contracts.js';

const clientEventId = '40000000-0000-4000-8000-000000000001';
const turnId = '30000000-0000-4000-8000-000000000001';

const validEvents = [
  {
    clientEventId,
    type: 'hint_used',
    turnId,
    payload: {
      hintType: 'lexical',
      requestedBy: 'learner',
      sourceLanguage: 'en',
      sourceExpression: 'ice cream',
      targetLanguage: 'de',
      targetExpression: 'Eis',
      timestampMs: 100,
    },
  },
  {
    clientEventId,
    type: 'task_criterion_completed',
    turnId,
    payload: {
      criterionId: '20000000-0000-4000-8000-000000000001',
      evidenceTurnIds: [turnId],
      confidence: 0.95,
    },
  },
  {
    clientEventId,
    type: 'user_saved_vocabulary',
    turnId,
    payload: {
      expression: 'Bestellung',
      language: 'de',
      context: 'Ihre Bestellung, bitte.',
      reason: 'explicit_user_save',
    },
  },
  {
    clientEventId,
    type: 'task_completion_requested',
    turnId: null,
    payload: { reason: 'natural_completion', evidenceTurnIds: [turnId] },
  },
  {
    clientEventId,
    type: 'language_switch',
    turnId,
    payload: {
      fromLanguage: 'de',
      toLanguage: 'en',
      reason: 'learner_help',
      timestampMs: 200,
    },
  },
] as const;

describe('sessionEventInputSchema', () => {
  it('accepts every client-ingestible session event contract', () => {
    for (const event of validEvents) {
      expect(sessionEventInputSchema.safeParse(event).success).toBe(true);
    }
  });

  it('rejects the legacy realtime learning-candidate event', () => {
    expect(
      sessionEventInputSchema.safeParse({
        clientEventId,
        type: 'learning_candidate',
        turnId,
        payload: {
          candidateType: 'grammar',
          observedText: 'ein Kugel',
          suggestedText: 'eine Kugel',
          concept: 'german.noun.gender',
          confidence: 0.9,
          startTimestampMs: 100,
          endTimestampMs: 500,
          impact: 'non_blocking',
        },
      }).success,
    ).toBe(false);
  });

  it('rejects arbitrary, incomplete, and extended payloads', () => {
    expect(
      sessionEventInputSchema.safeParse({
        ...validEvents[0],
        payload: { arbitrary: true },
      }).success,
    ).toBe(false);
    expect(
      sessionEventInputSchema.safeParse({
        ...validEvents[1],
        payload: { ...validEvents[1].payload, unexpected: true },
      }).success,
    ).toBe(false);
    expect(
      sessionEventInputSchema.safeParse({
        ...validEvents[4],
        turnId: 'not-a-uuid',
      }).success,
    ).toBe(false);
  });
});

describe('createTaskInputSchema', () => {
  const input = {
    title: 'Check in at a hotel',
    scenario: 'The learner arrives at a hotel and speaks to reception.',
    learnerRole: 'hotel guest',
    tutorRole: 'hotel receptionist',
    objective: 'Check in and ask about breakfast',
    approximateLevel: 'beginner',
    criteria: ['Confirm the reservation', 'Ask about breakfast'],
  };

  it('accepts a bounded roleplay definition', () => {
    expect(createTaskInputSchema.safeParse(input).success).toBe(true);
    expect(
      createTaskInputSchema.safeParse({
        ...input,
        criteria: [
          { description: 'Confirm the reservation', required: true },
          { description: 'Ask about breakfast', required: false },
        ],
      }).success,
    ).toBe(true);
  });

  it('requires unique completion goals and rejects unknown fields', () => {
    expect(
      createTaskInputSchema.safeParse({
        ...input,
        criteria: ['Check in', 'Check in'],
      }).success,
    ).toBe(false);
    expect(
      createTaskInputSchema.safeParse({ ...input, visualAsset: 'image-1' })
        .success,
    ).toBe(false);
  });
});
