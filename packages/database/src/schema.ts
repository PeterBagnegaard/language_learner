import {
  type AnyPgColumn,
  boolean,
  check,
  index,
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
export const mediaReferenceStatus = pgEnum('media_reference_status', [
  'pending',
  'available',
  'failed',
  'deleted',
]);
export const mediaTrackKind = pgEnum('media_track_kind', [
  'learner_audio',
  'tutor_audio',
]);
export const mediaTimelineAlignment = pgEnum('media_timeline_alignment', [
  'exact',
  'estimated',
  'unknown',
]);
export const mediaTimelineAlignmentMethod = pgEnum(
  'media_timeline_alignment_method',
  [
    'legacy_client_clock',
    'recorder_request',
    'recorder_start_bounds',
    'recorder_stop_duration_bounds',
    'native_sample_clock',
  ],
);
export const mediaPlaybackStatus = pgEnum('media_playback_status', [
  'not_required',
  'pending',
  'available',
  'failed',
]);
export const evaluationRunStatus = pgEnum('evaluation_run_status', [
  'queued',
  'transcribing',
  'analyzing',
  'verifying',
  'completed',
  'failed',
]);
export const evaluationProposalDisposition = pgEnum(
  'evaluation_proposal_disposition',
  ['accepted', 'rejected', 'uncertain', 'merged'],
);
export const learningObservationType = pgEnum('learning_observation_type', [
  'grammar',
  'vocabulary_gap',
  'word_choice',
  'syntax',
  'pragmatics',
  'discourse',
  'comprehension',
  'fluency',
  'pronunciation',
  'successful_reuse',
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
    ownerUserId: uuid('owner_user_id').references(() => appUsers.id, {
      onDelete: 'cascade',
    }),
    stableKey: text('stable_key').notNull(),
    version: integer('version').notNull(),
    type: taskType('type').notNull(),
    title: text('title').notNull(),
    scenario: text('scenario').notNull(),
    primaryLanguage: text('primary_language').notNull(),
    targetLanguage: text('target_language').notNull(),
    approximateLevel: approximateLevel('approximate_level').notNull(),
    learnerRole: text('learner_role').notNull(),
    tutorRole: text('tutor_role').notNull(),
    objective: text('objective').notNull(),
    targetConcepts: jsonb('target_concepts').$type<string[]>().notNull(),
    keywords: jsonb('keywords')
      .$type<{ target: string; meaning: string }[]>()
      .notNull()
      .default([]),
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
    conversationMode: text('conversation_mode')
      .$type<'speech' | 'text'>()
      .notNull()
      .default('speech'),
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
    check(
      'sessions_conversation_mode_valid',
      sql`${table.conversationMode} IN ('speech', 'text')`,
    ),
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
    sequence: integer('sequence'),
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
    uniqueIndex('turns_session_sequence_uq')
      .on(table.sessionId, table.sequence)
      .where(sql`${table.sequence} IS NOT NULL`),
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

export const mediaReferences = pgTable(
  'media_references',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    sessionId: uuid('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    ownerUserId: uuid('owner_user_id')
      .notNull()
      .references(() => appUsers.id, { onDelete: 'cascade' }),
    trackKind: mediaTrackKind('track_kind').notNull(),
    storageProvider: text('storage_provider').notNull(),
    storageBucket: text('storage_bucket').notNull(),
    objectKey: text('object_key').notNull(),
    mediaType: text('media_type').notNull(),
    byteLength: integer('byte_length'),
    durationMs: integer('duration_ms'),
    timelineStartMs: integer('timeline_start_ms'),
    timelineAlignment: mediaTimelineAlignment('timeline_alignment')
      .notNull()
      .default('unknown'),
    timelineAlignmentMethod: mediaTimelineAlignmentMethod(
      'timeline_alignment_method',
    ),
    timelineUncertaintyMs: integer('timeline_uncertainty_ms'),
    playbackStatus: mediaPlaybackStatus('playback_status')
      .notNull()
      .default('pending'),
    playbackObjectKey: text('playback_object_key'),
    playbackMediaType: text('playback_media_type'),
    playbackByteLength: integer('playback_byte_length'),
    playbackFailureCode: text('playback_failure_code'),
    checksumSha256: text('checksum_sha256'),
    status: mediaReferenceStatus('status').notNull().default('pending'),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    finalizedAt: timestamp('finalized_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check(
      'media_references_byte_length_valid',
      sql`${table.byteLength} IS NULL OR ${table.byteLength} >= 0`,
    ),
    check(
      'media_references_duration_valid',
      sql`${table.durationMs} IS NULL OR ${table.durationMs} >= 0`,
    ),
    check(
      'media_references_timeline_start_valid',
      sql`${table.timelineStartMs} IS NULL OR (${table.timelineStartMs} >= -600000 AND ${table.timelineStartMs} <= 7200000)`,
    ),
    check(
      'media_references_timeline_uncertainty_valid',
      sql`${table.timelineUncertaintyMs} IS NULL OR (${table.timelineUncertaintyMs} >= 0 AND ${table.timelineUncertaintyMs} <= 60000)`,
    ),
    check(
      'media_references_timeline_alignment_consistent',
      sql`(${table.timelineAlignment} = 'unknown' AND ${table.timelineStartMs} IS NULL) OR (${table.timelineAlignment} <> 'unknown' AND ${table.timelineStartMs} IS NOT NULL)`,
    ),
    check(
      'media_references_timeline_evidence_consistent',
      sql`(${table.timelineAlignment} = 'unknown' AND ${table.timelineAlignmentMethod} IS NULL AND ${table.timelineUncertaintyMs} IS NULL) OR (${table.timelineAlignment} <> 'unknown' AND ${table.timelineAlignmentMethod} IS NOT NULL)`,
    ),
    check(
      'media_references_checksum_valid',
      sql`${table.checksumSha256} IS NULL OR ${table.checksumSha256} ~ '^[a-f0-9]{64}$'`,
    ),
    check(
      'media_references_playback_byte_length_valid',
      sql`${table.playbackByteLength} IS NULL OR ${table.playbackByteLength} >= 0`,
    ),
    check(
      'media_references_playback_state_consistent',
      sql`(${table.playbackStatus} = 'available' AND ${table.playbackObjectKey} IS NOT NULL AND ${table.playbackMediaType} IS NOT NULL AND ${table.playbackByteLength} IS NOT NULL AND ${table.playbackFailureCode} IS NULL) OR (${table.playbackStatus} = 'failed' AND ${table.playbackObjectKey} IS NULL AND ${table.playbackMediaType} IS NULL AND ${table.playbackByteLength} IS NULL AND ${table.playbackFailureCode} IS NOT NULL) OR (${table.playbackStatus} IN ('not_required', 'pending') AND ${table.playbackObjectKey} IS NULL AND ${table.playbackMediaType} IS NULL AND ${table.playbackByteLength} IS NULL AND ${table.playbackFailureCode} IS NULL)`,
    ),
    uniqueIndex('media_references_object_uq').on(
      table.storageProvider,
      table.storageBucket,
      table.objectKey,
    ),
    uniqueIndex('media_references_playback_object_uq')
      .on(table.storageProvider, table.storageBucket, table.playbackObjectKey)
      .where(sql`${table.playbackObjectKey} IS NOT NULL`),
  ],
);

export const jobOutbox = pgTable(
  'job_outbox',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    jobType: text('job_type').notNull(),
    aggregateId: uuid('aggregate_id').notNull(),
    dedupeKey: text('dedupe_key').notNull(),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
    availableAt: timestamp('available_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    processedAt: timestamp('processed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check(
      'job_outbox_type_valid',
      sql`${table.jobType} IN ('evaluate_session', 'normalize_media')`,
    ),
    uniqueIndex('job_outbox_dedupe_uq').on(table.dedupeKey),
  ],
);

export const evaluations = pgTable(
  'evaluations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    sessionId: uuid('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    version: integer('version').notNull(),
    status: evaluationRunStatus('status').notNull().default('queued'),
    strategyKey: text('strategy_key').notNull(),
    purpose: text('purpose').notNull().default('learner'),
    publicationEligible: boolean('publication_eligible')
      .notNull()
      .default(true),
    measurementEligible: boolean('measurement_eligible')
      .notNull()
      .default(true),
    policyKey: text('policy_key').notNull().default('balanced_v1'),
    policySnapshot: jsonb('policy_snapshot')
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    promptOverlay: text('prompt_overlay'),
    providerMetadata: jsonb('provider_metadata')
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    failureCode: text('failure_code'),
    failureMessage: text('failure_message'),
    startedAt: timestamp('started_at', { withTimezone: true }),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    claimToken: uuid('claim_token'),
    claimExpiresAt: timestamp('claim_expires_at', { withTimezone: true }),
    humanReviewStatus: text('human_review_status')
      .notNull()
      .default('unreviewed'),
    representative: boolean('representative').notNull().default(false),
    humanReviewNote: text('human_review_note'),
    humanReviewedAt: timestamp('human_reviewed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check('evaluations_version_positive', sql`${table.version} > 0`),
    check(
      'evaluations_purpose_valid',
      sql`${table.purpose} IN ('learner', 'diagnostic')`,
    ),
    check(
      'evaluations_measurement_eligibility_valid',
      sql`NOT ${table.measurementEligible} OR (${table.purpose} = 'learner' AND ${table.publicationEligible} AND ${table.strategyKey} = 'transcript_first_v1')`,
    ),
    check(
      'evaluations_policy_key_valid',
      sql`${table.policyKey} IN ('balanced_v1', 'communication_first_v1')`,
    ),
    check(
      'evaluations_prompt_overlay_length',
      sql`${table.promptOverlay} IS NULL OR length(${table.promptOverlay}) <= 8000`,
    ),
    check(
      'evaluations_human_review_status_valid',
      sql`${table.humanReviewStatus} IN ('unreviewed', 'in_review', 'reviewed')`,
    ),
    check(
      'evaluations_human_review_note_length',
      sql`${table.humanReviewNote} IS NULL OR length(${table.humanReviewNote}) <= 4000`,
    ),
    check(
      'evaluations_representative_reviewed',
      sql`NOT ${table.representative} OR ${table.humanReviewStatus} = 'reviewed'`,
    ),
    check(
      'evaluations_failure_fields_consistent',
      sql`(${table.status} = 'failed' AND ${table.failureCode} IS NOT NULL AND ${table.failureMessage} IS NOT NULL) OR (${table.status} <> 'failed' AND ${table.failureCode} IS NULL AND ${table.failureMessage} IS NULL)`,
    ),
    check(
      'evaluations_claim_lease_consistent',
      sql`(${table.claimToken} IS NULL AND ${table.claimExpiresAt} IS NULL) OR (${table.claimToken} IS NOT NULL AND ${table.claimExpiresAt} IS NOT NULL)`,
    ),
    uniqueIndex('evaluations_session_version_uq').on(
      table.sessionId,
      table.version,
    ),
    index('evaluations_session_created_idx').on(table.sessionId, table.version),
  ],
);

export const evaluationStageTraces = pgTable(
  'evaluation_stage_traces',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    evaluationId: uuid('evaluation_id')
      .notNull()
      .references(() => evaluations.id, { onDelete: 'cascade' }),
    stage: text('stage').notNull(),
    status: text('status').notNull(),
    configuration: jsonb('configuration')
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    output: jsonb('output')
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check(
      'evaluation_stage_traces_stage_valid',
      sql`${table.stage} IN ('transcription', 'evidence_preparation', 'audio_discovery', 'text_discovery', 'candidate_merge', 'linguistic_adjudication', 'proposal_generation', 'audio_verification', 'adjudication', 'recommendation_selection')`,
    ),
    check(
      'evaluation_stage_traces_status_valid',
      sql`${table.status} IN ('completed', 'failed', 'skipped')`,
    ),
    uniqueIndex('evaluation_stage_traces_evaluation_stage_uq').on(
      table.evaluationId,
      table.stage,
    ),
    index('evaluation_stage_traces_evaluation_idx').on(
      table.evaluationId,
      table.createdAt,
    ),
  ],
);

export const evaluationFeedback = pgTable(
  'evaluation_feedback',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    evaluationId: uuid('evaluation_id')
      .notNull()
      .references(() => evaluations.id, { onDelete: 'cascade' }),
    legacyProposalKey: text('legacy_proposal_key'),
    proposalId: uuid('proposal_id').references(() => evaluationProposals.id, {
      onDelete: 'cascade',
    }),
    annotationId: uuid('annotation_id').references(
      () => evaluationProposalAnnotations.id,
      { onDelete: 'cascade' },
    ),
    verdict: text('verdict').notNull(),
    note: text('note'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check(
      'evaluation_feedback_verdict_valid',
      sql`${table.verdict} IN ('useful', 'correct_but_unimportant', 'incorrect', 'missed_error')`,
    ),
    check(
      'evaluation_feedback_note_length',
      sql`${table.note} IS NULL OR length(${table.note}) <= 4000`,
    ),
    check(
      'evaluation_feedback_target_valid',
      sql`(${table.verdict} = 'missed_error' AND ${table.proposalId} IS NULL AND ${table.annotationId} IS NULL AND ${table.legacyProposalKey} IS NULL) OR (${table.verdict} <> 'missed_error' AND ((${table.proposalId} IS NOT NULL AND ${table.legacyProposalKey} IS NULL) OR (${table.proposalId} IS NULL AND ${table.annotationId} IS NULL AND ${table.legacyProposalKey} IS NOT NULL)))`,
    ),
    uniqueIndex('evaluation_feedback_finding_uq')
      .on(table.evaluationId, table.proposalId)
      .where(
        sql`${table.proposalId} IS NOT NULL AND ${table.annotationId} IS NULL`,
      ),
    uniqueIndex('evaluation_feedback_annotation_uq')
      .on(table.evaluationId, table.annotationId)
      .where(sql`${table.annotationId} IS NOT NULL`),
    uniqueIndex('evaluation_feedback_missed_error_uq')
      .on(table.evaluationId)
      .where(sql`${table.proposalId} IS NULL`),
    index('evaluation_feedback_evaluation_idx').on(
      table.evaluationId,
      table.createdAt,
    ),
  ],
);

export const evaluationTranscriptSegments = pgTable(
  'evaluation_transcript_segments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    evaluationId: uuid('evaluation_id')
      .notNull()
      .references(() => evaluations.id, { onDelete: 'cascade' }),
    providerSegmentId: text('provider_segment_id').notNull(),
    turnId: uuid('turn_id').references(() => turns.id, {
      onDelete: 'set null',
    }),
    speaker: turnSpeaker('speaker').notNull(),
    startMs: integer('start_ms').notNull(),
    endMs: integer('end_ms').notNull(),
    transcriptText: text('transcript_text').notNull(),
    confidence: real('confidence'),
    source: text('source').notNull(),
    providerMetadata: jsonb('provider_metadata')
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check(
      'evaluation_transcript_timing_valid',
      sql`${table.startMs} >= 0 AND ${table.endMs} >= ${table.startMs}`,
    ),
    check(
      'evaluation_transcript_confidence_valid',
      sql`${table.confidence} IS NULL OR (${table.confidence} >= 0 AND ${table.confidence} <= 1)`,
    ),
    check(
      'evaluation_transcript_source_valid',
      sql`${table.source} IN ('audio_transcription', 'live_fallback', 'golden', 'written_text')`,
    ),
    uniqueIndex('evaluation_transcript_segment_uq').on(
      table.evaluationId,
      table.providerSegmentId,
    ),
    index('evaluation_transcript_evaluation_time_idx').on(
      table.evaluationId,
      table.startMs,
      table.endMs,
    ),
  ],
);

export const evaluationProposals = pgTable(
  'evaluation_proposals',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    evaluationId: uuid('evaluation_id')
      .notNull()
      .references(() => evaluations.id, { onDelete: 'cascade' }),
    legacyProposalKey: text('legacy_proposal_key'),
    legacyConceptKey: text('legacy_concept_key'),
    observationType: learningObservationType('observation_type').notNull(),
    taxonomyId: text('taxonomy_id'),
    taxonomyVersion: integer('taxonomy_version'),
    classification: jsonb('classification').$type<Record<string, unknown>>(),
    findingKind: text('finding_kind'),
    assessment: text('assessment'),
    utterance: text('utterance'),
    intendedMeaning: text('intended_meaning'),
    observedForm: text('observed_form'),
    expectedForm: text('expected_form'),
    explanation: text('explanation').notNull(),
    confidence: real('confidence').notNull(),
    importance: text('importance').notNull(),
    recommendedForReview: boolean('recommended_for_review').notNull(),
    disposition: evaluationProposalDisposition('disposition').notNull(),
    dispositionReason: text('disposition_reason').notNull(),
    requiresAudioVerification: boolean('requires_audio_verification').notNull(),
    uncertaintyReasons: jsonb('uncertainty_reasons')
      .$type<string[]>()
      .notNull(),
    evidence: jsonb('evidence')
      .$type<Array<Record<string, unknown>>>()
      .notNull(),
    audioVerification: jsonb('audio_verification').$type<Record<
      string,
      unknown
    > | null>(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check(
      'evaluation_proposals_confidence_valid',
      sql`${table.confidence} >= 0 AND ${table.confidence} <= 1`,
    ),
    check(
      'evaluation_proposals_importance_valid',
      sql`${table.importance} IN ('low', 'medium', 'high')`,
    ),
    check(
      'evaluation_proposals_finding_kind_valid',
      sql`${table.findingKind} IS NULL OR ${table.findingKind} IN ('error', 'gap', 'successful_use')`,
    ),
    check(
      'evaluation_proposals_assessment_valid',
      sql`${table.assessment} IS NULL OR ${table.assessment} IN ('confirmed_issue', 'acceptable_variant', 'uncertain')`,
    ),
    check(
      'evaluation_proposals_classification_consistent',
      sql`(${table.taxonomyId} IS NULL AND ${table.taxonomyVersion} IS NULL AND ${table.classification} IS NULL AND ${table.legacyProposalKey} IS NOT NULL) OR (${table.taxonomyId} IS NOT NULL AND ${table.taxonomyVersion} > 0 AND jsonb_typeof(${table.classification}) = 'object' AND ${table.legacyProposalKey} IS NULL)`,
    ),
    index('evaluation_proposals_evaluation_disposition_idx').on(
      table.evaluationId,
      table.disposition,
    ),
  ],
);

export const evaluationProposalAnnotations = pgTable(
  'evaluation_proposal_annotations',
  {
    id: uuid('id').primaryKey(),
    proposalId: uuid('proposal_id')
      .notNull()
      .references(() => evaluationProposals.id, { onDelete: 'cascade' }),
    position: integer('position').notNull(),
    observationType: learningObservationType('observation_type').notNull(),
    taxonomyId: text('taxonomy_id').notNull(),
    taxonomyVersion: integer('taxonomy_version').notNull(),
    classification: jsonb('classification')
      .$type<Record<string, unknown>>()
      .notNull(),
    explanation: text('explanation').notNull(),
    confidence: real('confidence').notNull(),
    disposition: text('disposition').notNull().default('uncertain'),
    dispositionReason: text('disposition_reason')
      .notNull()
      .default('Historical annotation did not retain an independent decision'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check(
      'evaluation_proposal_annotations_position_valid',
      sql`${table.position} >= 0`,
    ),
    check(
      'evaluation_proposal_annotations_taxonomy_version_valid',
      sql`${table.taxonomyVersion} > 0`,
    ),
    check(
      'evaluation_proposal_annotations_classification_valid',
      sql`jsonb_typeof(${table.classification}) = 'object'`,
    ),
    check(
      'evaluation_proposal_annotations_confidence_valid',
      sql`${table.confidence} >= 0 AND ${table.confidence} <= 1`,
    ),
    check(
      'evaluation_proposal_annotations_disposition_valid',
      sql`${table.disposition} IN ('accepted', 'rejected', 'uncertain')`,
    ),
    uniqueIndex('evaluation_proposal_annotations_position_uq').on(
      table.proposalId,
      table.position,
    ),
    uniqueIndex('evaluation_proposal_annotations_identity_uq').on(
      table.proposalId,
      table.id,
    ),
    index('evaluation_proposal_annotations_proposal_idx').on(table.proposalId),
  ],
);

export const learningObservations = pgTable(
  'learning_observations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    evaluationId: uuid('evaluation_id')
      .notNull()
      .references(() => evaluations.id, { onDelete: 'cascade' }),
    learnerId: uuid('learner_id')
      .notNull()
      .references(() => learners.id, { onDelete: 'cascade' }),
    sourceProposalId: uuid('source_proposal_id')
      .notNull()
      .references(() => evaluationProposals.id, { onDelete: 'restrict' }),
    sourceAnnotationId: uuid('source_annotation_id').references(
      () => evaluationProposalAnnotations.id,
      { onDelete: 'restrict' },
    ),
    observationType: learningObservationType('observation_type').notNull(),
    legacyConceptKey: text('legacy_concept_key'),
    taxonomyId: text('taxonomy_id'),
    taxonomyVersion: integer('taxonomy_version'),
    classification: jsonb('classification').$type<Record<string, unknown>>(),
    observedForm: text('observed_form'),
    expectedForm: text('expected_form'),
    explanation: text('explanation').notNull(),
    confidence: real('confidence').notNull(),
    importance: text('importance').notNull(),
    evidence: jsonb('evidence')
      .$type<Array<Record<string, unknown>>>()
      .notNull(),
    recommendedForReview: boolean('recommended_for_review').notNull(),
    priorityRank: integer('priority_rank'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check(
      'learning_observations_confidence_valid',
      sql`${table.confidence} >= 0 AND ${table.confidence} <= 1`,
    ),
    check(
      'learning_observations_importance_valid',
      sql`${table.importance} IN ('low', 'medium', 'high')`,
    ),
    check(
      'learning_observations_classification_consistent',
      sql`(${table.taxonomyId} IS NULL AND ${table.taxonomyVersion} IS NULL AND ${table.classification} IS NULL) OR (${table.taxonomyId} IS NOT NULL AND ${table.taxonomyVersion} > 0 AND jsonb_typeof(${table.classification}) = 'object')`,
    ),
    check(
      'learning_observations_priority_valid',
      sql`${table.priorityRank} IS NULL OR (${table.priorityRank} >= 1 AND ${table.priorityRank} <= 4)`,
    ),
    check(
      'learning_observations_recommendation_consistent',
      sql`(${table.recommendedForReview} AND ${table.priorityRank} IS NOT NULL) OR (NOT ${table.recommendedForReview} AND ${table.priorityRank} IS NULL)`,
    ),
    uniqueIndex('learning_observations_annotation_uq').on(
      table.evaluationId,
      table.sourceAnnotationId,
    ),
    uniqueIndex('learning_observations_priority_uq').on(
      table.evaluationId,
      table.priorityRank,
    ),
    index('learning_observations_learner_created_idx').on(
      table.learnerId,
      table.createdAt,
    ),
  ],
);

export const dictionaryEntries = pgTable(
  'dictionary_entries',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    parentId: uuid('parent_id').references(
      (): AnyPgColumn => dictionaryEntries.id,
    ),
    learnerId: uuid('learner_id')
      .notNull()
      .references(() => learners.id, { onDelete: 'cascade' }),
    language: text('language').notNull(),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    forms: jsonb('forms')
      .$type<Array<{ parts: string[]; maxGap: number }>>()
      .notNull(),
    revision: integer('revision').notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index('dictionary_entries_parent_idx').on(table.parentId),
    check(
      'dictionary_entries_not_own_parent',
      sql`${table.parentId} IS NULL OR ${table.parentId} <> ${table.id}`,
    ),
    index('dictionary_entries_learner_language_idx').on(
      table.learnerId,
      table.language,
    ),
  ],
);

export const textConversationRequests = pgTable(
  'text_conversation_requests',
  {
    sessionId: uuid('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    requestId: uuid('request_id').notNull(),
    text: text('message_text'),
    learnerTurnId: uuid('learner_turn_id'),
    status: text('status')
      .$type<'pending' | 'completed' | 'failed'>()
      .notNull(),
    claimToken: uuid('claim_token').notNull(),
    leaseUntil: timestamp('lease_until', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex('text_requests_identity_uq').on(
      table.sessionId,
      table.requestId,
    ),
  ],
);
