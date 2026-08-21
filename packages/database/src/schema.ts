import {
  boolean,
  check,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  real,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';

export const approximateLevel = pgEnum('approximate_level', [
  'beginner',
  'elementary',
  'intermediate',
  'upper_intermediate',
  'advanced',
]);
export const tutorSpeechSpeed = pgEnum('tutor_speech_speed', [
  'slow',
  'normal',
]);
export const taskType = pgEnum('task_type', ['roleplay', 'visual_description']);
export const sessionStatus = pgEnum('session_status', [
  'created',
  'active',
  'ending',
  'awaiting_evaluation',
  'evaluating',
  'review_ready',
  'completed',
  'failed',
]);
export const taskOutcome = pgEnum('task_outcome', [
  'completed',
  'partially_completed',
  'abandoned',
  'timed_out',
]);
export const turnSpeaker = pgEnum('turn_speaker', ['learner', 'tutor']);
export const sessionEventType = pgEnum('session_event_type', [
  'hint_used',
  'learning_candidate',
  'task_criterion_completed',
  'user_saved_vocabulary',
  'task_completion_requested',
  'language_switch',
]);

export const appUsers = pgTable(
  'app_users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    externalSubject: text('external_subject').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex('app_users_external_subject_uq').on(table.externalSubject),
  ],
);

export const learners = pgTable(
  'learners',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ownerUserId: uuid('owner_user_id')
      .notNull()
      .references(() => appUsers.id, { onDelete: 'cascade' }),
    primaryLanguage: text('primary_language').notNull(),
    targetLanguage: text('target_language').notNull(),
    approximateLevel: approximateLevel('approximate_level').notNull(),
    tutorSpeechSpeed: tutorSpeechSpeed('tutor_speech_speed').notNull(),
    correctionPreference: text('correction_preference').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check(
      'learners_languages_differ',
      sql`${table.primaryLanguage} <> ${table.targetLanguage}`,
    ),
    check(
      'learners_correction_preference_valid',
      sql`${table.correctionPreference} IN ('minimal', 'balanced', 'frequent')`,
    ),
    uniqueIndex('learners_owner_uq').on(table.ownerUserId),
  ],
);

export const tasks = pgTable(
  'tasks',
  {
    id: uuid('id').primaryKey(),
    stableKey: text('stable_key').notNull(),
    version: integer('version').notNull(),
    type: taskType('type').notNull(),
    title: text('title').notNull(),
    primaryLanguage: text('primary_language').notNull(),
    targetLanguage: text('target_language').notNull(),
    approximateLevel: approximateLevel('approximate_level').notNull(),
    learnerRole: text('learner_role').notNull(),
    tutorRole: text('tutor_role').notNull(),
    objective: text('objective').notNull(),
    targetConcepts: jsonb('target_concepts').$type<string[]>().notNull(),
    published: boolean('published').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check('tasks_version_positive', sql`${table.version} > 0`),
    uniqueIndex('tasks_stable_key_version_uq').on(
      table.stableKey,
      table.version,
    ),
  ],
);

export const taskCriteria = pgTable(
  'task_criteria',
  {
    id: uuid('id').primaryKey(),
    taskId: uuid('task_id')
      .notNull()
      .references(() => tasks.id, { onDelete: 'cascade' }),
    key: text('key').notNull(),
    description: text('description').notNull(),
    required: boolean('required').notNull().default(true),
    position: integer('position').notNull(),
  },
  (table) => [
    check('task_criteria_position_positive', sql`${table.position} > 0`),
    uniqueIndex('task_criteria_task_key_uq').on(table.taskId, table.key),
    uniqueIndex('task_criteria_task_position_uq').on(
      table.taskId,
      table.position,
    ),
  ],
);

export const sessions = pgTable(
  'sessions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    learnerId: uuid('learner_id')
      .notNull()
      .references(() => learners.id, { onDelete: 'restrict' }),
    ownerUserId: uuid('owner_user_id')
      .notNull()
      .references(() => appUsers.id, { onDelete: 'restrict' }),
    taskId: uuid('task_id')
      .notNull()
      .references(() => tasks.id, { onDelete: 'restrict' }),
    taskSnapshot: jsonb('task_snapshot').notNull(),
    status: sessionStatus('status').notNull().default('created'),
    version: integer('version').notNull().default(1),
    idempotencyKey: text('idempotency_key'),
    startedAt: timestamp('started_at', { withTimezone: true }),
    endedAt: timestamp('ended_at', { withTimezone: true }),
    outcome: taskOutcome('task_outcome'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check('sessions_version_positive', sql`${table.version} > 0`),
    uniqueIndex('sessions_owner_idempotency_uq')
      .on(table.ownerUserId, table.idempotencyKey)
      .where(sql`${table.idempotencyKey} IS NOT NULL`),
  ],
);

export const turns = pgTable(
  'turns',
  {
    id: uuid('id').primaryKey(),
    sessionId: uuid('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    speaker: turnSpeaker('speaker').notNull(),
    startedAtMs: integer('started_at_ms').notNull(),
    endedAtMs: integer('ended_at_ms').notNull(),
    detectedLanguage: text('detected_language'),
    liveTranscript: text('live_transcript').notNull(),
    evaluationTranscript: text('evaluation_transcript'),
    audioReferenceId: uuid('audio_reference_id'),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check(
      'turns_timing_valid',
      sql`${table.startedAtMs} >= 0 AND ${table.endedAtMs} >= ${table.startedAtMs}`,
    ),
    uniqueIndex('turns_session_id_uq').on(table.sessionId, table.id),
  ],
);

export const sessionEvents = pgTable(
  'session_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    sessionId: uuid('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    clientEventId: text('client_event_id').notNull(),
    turnId: uuid('turn_id').references(() => turns.id, {
      onDelete: 'restrict',
    }),
    type: sessionEventType('event_type').notNull(),
    criterionId: uuid('criterion_id').references(() => taskCriteria.id, {
      onDelete: 'restrict',
    }),
    confidence: real('confidence'),
    payload: jsonb('event_payload').$type<Record<string, unknown>>().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex('session_events_client_event_uq').on(
      table.sessionId,
      table.clientEventId,
    ),
    uniqueIndex('session_events_criterion_uq')
      .on(table.sessionId, table.criterionId)
      .where(sql`${table.type} = 'task_criterion_completed'`),
    check(
      'session_events_confidence_range',
      sql`${table.confidence} IS NULL OR (${table.confidence} >= 0 AND ${table.confidence} <= 1)`,
    ),
  ],
);
