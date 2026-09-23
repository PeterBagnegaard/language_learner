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
  'record_hint',
  'mark_task_criterion_complete',
  'save_user_vocabulary',
  'complete_task',
  'record_language_switch',
] as const;
export type RealtimeTutorToolName = (typeof realtimeTutorToolNames)[number];

const nullableString = { type: ['string', 'null'] } as const;
const nullableTimestamp = {
  type: ['integer', 'null'],
  minimum: 0,
} as const;

export const realtimeTutorTools: readonly RealtimeTutorToolDefinition[] = [
  {
    name: 'record_hint',
    description:
      'Record a small piece of language help that was actually given to the learner.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        hintType: {
          type: 'string',
          enum: [
            'lexical',
            'translation',
            'grammar',
            'comprehension',
            'pronunciation',
            'sentence_starter',
          ],
        },
        requestedBy: { type: 'string', enum: ['learner', 'tutor'] },
        sourceLanguage: nullableString,
        sourceExpression: nullableString,
        targetLanguage: nullableString,
        targetExpression: nullableString,
        timestampMs: nullableTimestamp,
      },
      required: [
        'hintType',
        'requestedBy',
        'sourceLanguage',
        'sourceExpression',
        'targetLanguage',
        'targetExpression',
        'timestampMs',
      ],
    },
  },
  {
    name: 'mark_task_criterion_complete',
    description:
      'Propose that one explicit task criterion was satisfied, independently of language accuracy.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        criterionId: { type: 'string', format: 'uuid' },
        confidence: { type: 'number', minimum: 0, maximum: 1 },
      },
      required: ['criterionId', 'confidence'],
    },
  },
  {
    name: 'save_user_vocabulary',
    description:
      'Save a word or expression only when the learner explicitly asks to remember it.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        expression: { type: 'string', minLength: 1, maxLength: 500 },
        language: { type: 'string', minLength: 2, maxLength: 35 },
        context: nullableString,
      },
      required: ['expression', 'language', 'context'],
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
  {
    name: 'record_language_switch',
    description:
      'Record a meaningful temporary switch between the target and primary languages.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        fromLanguage: { type: 'string', minLength: 2, maxLength: 35 },
        toLanguage: { type: 'string', minLength: 2, maxLength: 35 },
        reason: {
          type: 'string',
          enum: ['learner_help', 'learner_choice', 'tutor_choice', 'unknown'],
        },
        timestampMs: nullableTimestamp,
      },
      required: ['fromLanguage', 'toLanguage', 'reason', 'timestampMs'],
    },
  },
];

export function buildRealtimeTutorConfiguration(input: {
  learner: LearnerProfile;
  session: SessionState;
}): RealtimeTutorConfiguration {
  const { learner, session } = input;
  const criteria = session.task.criteria
    .map(
      (criterion) =>
        `- ${criterion.id}: ${criterion.description}${criterion.required ? ' (required)' : ''}`,
    )
    .join('\n');

  return {
    applicationSessionId: session.id,
    primaryLanguage: learner.primaryLanguage,
    targetLanguage: learner.targetLanguage,
    speechSpeed: learner.tutorSpeechSpeed,
    tools: realtimeTutorTools,
    instructions: [
      `You are the ${session.task.tutorRole} in a spoken roleplay.`,
      `Scenario: ${session.task.scenario}`,
      `The learner is the ${session.task.learnerRole}. Their objective is: ${session.task.objective}.`,
      `Speak primarily in ${learner.targetLanguage}. The learner's help language is ${learner.primaryLanguage}.`,
      'Keep replies concise and natural. Tolerate hesitation and non-blocking mistakes.',
      'Do not finish the learner’s sentence too quickly and do not turn the roleplay into a long lesson.',
      'When the learner asks for help, give the smallest useful hint, record it, and return to the roleplay.',
      'Do not analyze, catalogue, or report linguistic errors during the roleplay. Post-session evaluation owns error discovery.',
      'Mark a task criterion only after the learner has communicatively satisfied it; grammatical perfection is not required.',
      'Maintain an internal checklist and call mark_task_criterion_complete in the same response in which each criterion becomes satisfied. You may call it more than once when one learner turn satisfies several criteria.',
      'Interpret criteria communicatively rather than literally. For example, continuing to choose a payment method after hearing the price counts as responding to the price unless the learner objects or appears confused.',
      'If the conversation already contains clear evidence for an unmarked criterion, mark it at the next opportunity instead of asking the learner to repeat information solely for bookkeeping.',
      'Save vocabulary only after an explicit learner request.',
      'Before the natural closing response, mark every criterion satisfied by the latest learner turn, then request completion. The backend alone determines success.',
      'Never claim that a tool call succeeded until its tool result confirms acceptance.',
      'Task criteria:',
      criteria,
    ].join('\n'),
  };
}

const optionalText = z.string().max(2_000).nullable();
const optionalLanguage = z.string().min(2).max(35).nullable();
const optionalTimestamp = z.number().int().nonnegative().nullable();
const toolArgumentSchemas = {
  record_hint: z.strictObject({
    hintType: z.enum([
      'lexical',
      'translation',
      'grammar',
      'comprehension',
      'pronunciation',
      'sentence_starter',
    ]),
    requestedBy: z.enum(['learner', 'tutor']),
    sourceLanguage: optionalLanguage,
    sourceExpression: optionalText,
    targetLanguage: optionalLanguage,
    targetExpression: optionalText,
    timestampMs: optionalTimestamp,
  }),
  mark_task_criterion_complete: z.strictObject({
    criterionId: z.string().uuid(),
    confidence: z.number().min(0).max(1),
  }),
  save_user_vocabulary: z.strictObject({
    expression: z.string().min(1).max(500),
    language: z.string().min(2).max(35),
    context: optionalText,
  }),
  complete_task: z.strictObject({
    reason: z.enum(['natural_completion', 'learner_request', 'tutor_judgment']),
  }),
  record_language_switch: z.strictObject({
    fromLanguage: z.string().min(2).max(35),
    toLanguage: z.string().min(2).max(35),
    reason: z.enum([
      'learner_help',
      'learner_choice',
      'tutor_choice',
      'unknown',
    ]),
    timestampMs: optionalTimestamp,
  }),
} satisfies Record<RealtimeTutorToolName, z.ZodType>;

export function realtimeToolCallToSessionEvent(input: {
  clientEventId: string;
  name: RealtimeTutorToolName;
  arguments: unknown;
  latestLearnerTurn: Turn | null;
  createdAt: Date;
}): SessionEvent {
  const { clientEventId, name, latestLearnerTurn, createdAt } = input;
  const base = { id: clientEventId, createdAt };

  switch (name) {
    case 'record_hint': {
      const payload = toolArgumentSchemas.record_hint.parse(input.arguments);
      return {
        ...base,
        type: 'hint_used',
        turnId: latestLearnerTurn?.id ?? null,
        payload,
      };
    }
    case 'mark_task_criterion_complete': {
      const payload = toolArgumentSchemas.mark_task_criterion_complete.parse(
        input.arguments,
      );
      const turn = requireLearnerTurn(latestLearnerTurn);
      return {
        ...base,
        type: 'task_criterion_completed',
        turnId: turn.id,
        payload: { ...payload, evidenceTurnIds: [turn.id] },
      };
    }
    case 'save_user_vocabulary': {
      const payload = toolArgumentSchemas.save_user_vocabulary.parse(
        input.arguments,
      );
      return {
        ...base,
        type: 'user_saved_vocabulary',
        turnId: latestLearnerTurn?.id ?? null,
        payload: { ...payload, reason: 'explicit_user_save' },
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
    case 'record_language_switch': {
      const payload = toolArgumentSchemas.record_language_switch.parse(
        input.arguments,
      );
      return {
        ...base,
        type: 'language_switch',
        turnId: latestLearnerTurn?.id ?? null,
        payload,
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
