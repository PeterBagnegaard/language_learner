import {
  DomainError,
  realtimeToolCallToSessionEvent,
  textConversationContext,
  textTutorReplySchema,
  type TextConversationProvider,
  type Session,
  type Turn,
} from '@language-learner/backend';
import { textConversationRequests } from '@language-learner/database';
import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { Phase1Repository } from '../phase1/phase1.repository.js';
import { Phase1Service } from '../phase1/phase1.service.js';

export const TEXT_CONVERSATION_PROVIDER = Symbol('TEXT_CONVERSATION_PROVIDER');
const leaseMs = 90_000;
export const maxWrittenContext = 60_000;
@Injectable()
export class TextConversationService {
  constructor(
    @Inject(Phase1Repository) private readonly repository: Phase1Repository,
    @Inject(Phase1Service) private readonly phase1: Phase1Service,
    @Inject(TEXT_CONVERSATION_PROVIDER)
    private readonly provider: TextConversationProvider,
  ) {}

  async state(subject: string, sessionId: string) {
    // Ownership and the request state are read under the same session lock.
    return this.repository.mutateOwnedSession(
      subject,
      sessionId,
      async (session, tx) => {
        requireText(session);
        const requests = await tx
          .select()
          .from(textConversationRequests)
          .where(eq(textConversationRequests.sessionId, sessionId))
          .orderBy(asc(textConversationRequests.createdAt));
        const outstanding = ['created', 'active'].includes(
          session.snapshot.status,
        )
          ? requests.find((r) => r.status !== 'completed')
          : undefined;
        return {
          session: session.snapshot,
          pendingRequest: outstanding
            ? {
                requestId: outstanding.requestId,
                text: outstanding.text,
                retryable:
                  outstanding.status === 'failed' ||
                  outstanding.leaseUntil.getTime() <= Date.now(),
                retryAfterMs: Math.max(
                  0,
                  outstanding.leaseUntil.getTime() - Date.now(),
                ),
              }
            : null,
        };
      },
    );
  }

  async send(
    subject: string,
    sessionId: string,
    command: {
      requestId: string;
      text: string | null;
      expectedSessionVersion?: number | undefined;
    },
  ) {
    const claimToken = randomUUID();
    const claim = await this.repository.mutateOwnedSession(
      subject,
      sessionId,
      async (session, tx) => {
        requireText(session);
        const requests = await tx
          .select()
          .from(textConversationRequests)
          .where(eq(textConversationRequests.sessionId, sessionId));
        const previous = requests.find(
          (r) => r.requestId === command.requestId,
        );
        if (previous && previous.text !== command.text)
          throw new DomainError(
            'conflict',
            'Request ID was used for another message',
          );
        if (previous?.status === 'completed')
          return { completed: true as const, session: session.snapshot };
        if (!['created', 'active'].includes(session.snapshot.status))
          throw new DomainError('invalid_state', 'Conversation has ended');
        const outstanding = requests.find((r) => r.status !== 'completed');
        if (outstanding && outstanding.requestId !== command.requestId)
          throw new DomainError(
            'conflict',
            'Retry the pending message before sending another',
          );
        if (
          previous?.status === 'pending' &&
          previous.leaseUntil.getTime() > Date.now()
        )
          throw new DomainError('conflict', 'The tutor is still replying');
        if (
          !previous &&
          command.expectedSessionVersion !== undefined &&
          session.snapshot.version !== command.expectedSessionVersion
        )
          throw new DomainError(
            'conflict',
            'Conversation changed. Reload and retry.',
          );
        const snapshot = session.snapshot;
        if (!previous && command.text === null && snapshot.turns.length)
          throw new DomainError('conflict', 'Conversation already started');
        if (
          !previous &&
          command.text !== null &&
          (snapshot.status !== 'active' ||
            !snapshot.turns.some((t) => t.speaker === 'tutor'))
        )
          throw new DomainError(
            'invalid_state',
            'Start the conversation first',
          );
        if (
          snapshot.turns.reduce((n, t) => n + t.liveTranscript.length, 0) +
            (previous ? 0 : (command.text?.length ?? 0)) >
            maxWrittenContext - 8_000 ||
          snapshot.turns.length >= 200
        )
          throw new DomainError(
            'invalid_command',
            'Conversation limit reached. Leave this task to review it.',
          );
        if (snapshot.status === 'created') session.activate(new Date());
        const learnerTurnId =
          previous?.learnerTurnId ??
          (command.text === null ? null : randomUUID());
        if (!previous && learnerTurnId && command.text !== null)
          session.addTurn(
            writtenTurn(session, learnerTurnId, 'learner', command.text),
          );
        const values = {
          status: 'pending' as const,
          claimToken,
          leaseUntil: new Date(Date.now() + leaseMs),
        };
        if (previous)
          await tx
            .update(textConversationRequests)
            .set(values)
            .where(
              and(
                eq(textConversationRequests.sessionId, sessionId),
                eq(textConversationRequests.requestId, command.requestId),
              ),
            );
        else
          await tx.insert(textConversationRequests).values({
            ...values,
            sessionId,
            requestId: command.requestId,
            text: command.text,
            learnerTurnId,
          });
        return {
          completed: false as const,
          session: session.snapshot,
          learnerTurnId,
        };
      },
    );
    if (claim.completed) return claim.session;
    try {
      const learner = await this.phase1.getLearner(subject);
      if (!learner) throw new DomainError('not_found', 'Learner not found');
      const reply = textTutorReplySchema.parse(
        await this.provider.reply(
          textConversationContext(claim.session, learner),
        ),
      );
      return await this.repository.mutateOwnedSession(
        subject,
        sessionId,
        async (session, tx) => {
          const [request] = await tx
            .select()
            .from(textConversationRequests)
            .where(
              and(
                eq(textConversationRequests.sessionId, sessionId),
                eq(textConversationRequests.requestId, command.requestId),
              ),
            );
          if (
            !request ||
            request.claimToken !== claimToken ||
            request.status !== 'pending' ||
            request.leaseUntil.getTime() <= Date.now()
          )
            throw new DomainError(
              'conflict',
              'Reply attempt expired. Retry the pending message.',
            );
          if (session.snapshot.status !== 'active')
            throw new DomainError('invalid_state', 'Conversation has ended');
          if (
            !claim.learnerTurnId &&
            (reply.completedCriteria.length || reply.completionRequested)
          )
            throw new DomainError(
              'invalid_command',
              'Opening reply cannot complete task goals',
            );
          session.addTurn(
            writtenTurn(session, randomUUID(), 'tutor', reply.reply),
          );
          const latestLearnerTurn =
            session.snapshot.turns.find((t) => t.id === claim.learnerTurnId) ??
            null;
          for (const criterion of reply.completedCriteria)
            session.ingestEvent(
              realtimeToolCallToSessionEvent({
                clientEventId: randomUUID(),
                name: 'mark_task_criterion_complete',
                arguments: criterion,
                latestLearnerTurn,
                criteria: session.snapshot.task.criteria,
                createdAt: new Date(),
              }),
            );
          if (reply.completionRequested) {
            session.ingestEvent(
              realtimeToolCallToSessionEvent({
                clientEventId: randomUUID(),
                name: 'complete_task',
                arguments: { reason: 'natural_completion' },
                latestLearnerTurn,
                criteria: session.snapshot.task.criteria,
                createdAt: new Date(),
              }),
            );
            session.end('natural', new Date());
          }
          await tx
            .update(textConversationRequests)
            .set({ status: 'completed' })
            .where(
              and(
                eq(textConversationRequests.sessionId, sessionId),
                eq(textConversationRequests.requestId, command.requestId),
              ),
            );
          return session.snapshot;
        },
        { enqueueEvaluation: true },
      );
    } catch (error) {
      await this.repository.mutateOwnedSession(
        subject,
        sessionId,
        async (_session, tx) => {
          await tx
            .update(textConversationRequests)
            .set({ status: 'failed' })
            .where(
              and(
                eq(textConversationRequests.sessionId, sessionId),
                eq(textConversationRequests.requestId, command.requestId),
                eq(textConversationRequests.claimToken, claimToken),
                eq(textConversationRequests.status, 'pending'),
              ),
            );
        },
      );
      throw error;
    }
  }
}
function requireText(session: Session) {
  if (session.snapshot.conversationMode !== 'text')
    throw new DomainError(
      'invalid_command',
      'This is not a written conversation',
    );
}
function writtenTurn(
  session: Session,
  id: string,
  speaker: Turn['speaker'],
  text: string,
): Turn {
  const at = Math.max(
    0,
    Date.now() - (session.snapshot.startedAt?.getTime() ?? Date.now()),
  );
  return {
    id,
    speaker,
    sequence: session.snapshot.turns.length,
    startedAtMs: at,
    endedAtMs: at,
    detectedLanguage: null,
    liveTranscript: text,
    evaluationTranscript: null,
    audioReferenceId: null,
    metadata: { source: 'written_text' },
  };
}
