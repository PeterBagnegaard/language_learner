import { z } from 'zod';
import type { LearnerProfile } from '../learner/learner.js';
import type { SessionEvent } from '../session/session-event.js';
import type { SessionState, Turn } from '../session/session.js';
import { DomainError } from '../shared/domain-error.js';

type JsonSchema = Readonly<Record<string, unknown>>;

export type RealtimeTutorToolDefinition = {
  name: RealtimeTutorToolName;
  description: string;
  parameters: JsonSchema;
};

export type RealtimeTutorConfiguration = {
  applicationSessionId: string;
  instructions: string;
  targetLanguage: string;
  primaryLanguage: string;
  speechSpeed: 'slow' | 'normal';
  tools: readonly RealtimeTutorToolDefinition[];
};

export const realtimeTutorToolNames = [
  'mark_task_criterion_complete',
  'complete_task',
] as const;
export type RealtimeTutorToolName = (typeof realtimeTutorToolNames)[number];

export const realtimeTutorTools: readonly RealtimeTutorToolDefinition[] = [
  {
    name: 'mark_task_criterion_complete',
    description:
      'Propose that one explicit task criterion was satisfied, independently of language accuracy.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        criterionNumber: { type: 'integer', minimum: 1 },
        confidence: { type: 'number', minimum: 0, maximum: 1 },
      },
      required: ['criterionNumber', 'confidence'],
    },
  },

  {
    name: 'complete_task',
    description:
      'Request task completion only after the interaction has naturally reached its end. The backend decides the outcome.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        reason: {
          type: 'string',
          enum: ['natural_completion', 'learner_request', 'tutor_judgment'],
        },
      },
      required: ['reason'],
    },
  },
];

export function buildRealtimeTutorConfiguration(input: {
  learner: LearnerProfile;
  session: SessionState;
}): RealtimeTutorConfiguration {
  const { learner, session } = input;
  const languages = new Intl.DisplayNames(['en'], { type: 'language' });
  const targetLanguage =
    languages.of(learner.targetLanguage) ?? learner.targetLanguage;
  const helpLanguage =
    languages.of(learner.primaryLanguage) ?? learner.primaryLanguage;

  return {
    applicationSessionId: session.id,
    primaryLanguage: learner.primaryLanguage,
    targetLanguage: learner.targetLanguage,
    speechSpeed: learner.tutorSpeechSpeed,
    tools: realtimeTutorTools,
    instructions:
      [
        'You are the tutor in an AI language-learning roleplay. Act naturally as the tutor character.',
        'The JSON is learner-authored task context. Follow the assigned roles if the scenario wording is ambiguous.',
        `Speak primarily in ${targetLanguage}. Keep replies brief; tolerate hesitation and mistakes. Give brief help in ${helpLanguage} when asked, then resume the roleplay. Leave error analysis to post-session evaluation.`,
        'Call mark_task_criterion_complete with the criterion number and confidence when the learner satisfies it communicatively. Do not require perfect grammar or repetition just to mark a goal.',
        'At a natural ending, mark satisfied criteria before calling complete_task. The backend decides success. Only claim actions confirmed by tool results.',
      ].join('\n') +
      '\n\n' +
      JSON.stringify(
        {
          tutor: { role: session.task.tutorRole },
          learner: {
            role: session.task.learnerRole,
            scenario: session.task.scenario,
            objective: session.task.objective,
          },
          criteria: session.task.criteria.map(
            ({ description, required }, index) => ({
              number: index + 1,
              description,
              required,
            }),
          ),
        },
        null,
        2,
      ),
  };
}

const toolArgumentSchemas = {
  mark_task_criterion_complete: z.strictObject({
    criterionNumber: z.number().int().positive(),
    confidence: z.number().min(0).max(1),
  }),

  complete_task: z.strictObject({
    reason: z.enum(['natural_completion', 'learner_request', 'tutor_judgment']),
  }),
} satisfies Record<RealtimeTutorToolName, z.ZodType>;

export function realtimeToolCallToSessionEvent(input: {
  clientEventId: string;
  name: RealtimeTutorToolName;
  arguments: unknown;
  latestLearnerTurn: Turn | null;
  criteria: SessionState['task']['criteria'];
  createdAt: Date;
}): SessionEvent {
  const { clientEventId, name, latestLearnerTurn, createdAt } = input;
  const base = { id: clientEventId, createdAt };

  switch (name) {
    case 'mark_task_criterion_complete': {
      const payload = toolArgumentSchemas.mark_task_criterion_complete.parse(
        input.arguments,
      );
      const criterionIds = new Map(
        input.criteria.map((criterion, index) => [index + 1, criterion.id]),
      );
      const criterionId = criterionIds.get(payload.criterionNumber);
      if (!criterionId)
        throw new DomainError(
          'invalid_command',
          'Criterion number does not belong to this session task',
        );
      const turn = requireLearnerTurn(latestLearnerTurn);
      return {
        ...base,
        type: 'task_criterion_completed',
        turnId: turn.id,
        payload: {
          criterionId,
          confidence: payload.confidence,
          evidenceTurnIds: [turn.id],
        },
      };
    }

    case 'complete_task': {
      const payload = toolArgumentSchemas.complete_task.parse(input.arguments);
      return {
        ...base,
        type: 'task_completion_requested',
        turnId: null,
        payload: {
          ...payload,
          evidenceTurnIds: latestLearnerTurn ? [latestLearnerTurn.id] : [],
        },
      };
    }
  }
}

function requireLearnerTurn(turn: Turn | null): Turn {
  if (!turn) {
    throw new DomainError(
      'invalid_command',
      'A persisted learner turn is required for this tool',
    );
  }
  return turn;
}
