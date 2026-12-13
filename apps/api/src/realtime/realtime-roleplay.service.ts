import {
  buildRealtimeTutorConfiguration,
  DomainError,
  realtimeToolCallToSessionEvent,
  type RealtimeTutorToolName,
} from '@language-learner/backend';
import { Inject, Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { Phase1Repository } from '../phase1/phase1.repository.js';
import { Phase1Service } from '../phase1/phase1.service.js';
import { OpenAIRealtimeProvider } from './openai-realtime.provider.js';

@Injectable()
export class RealtimeRoleplayService {
  constructor(
    @Inject(OpenAIRealtimeProvider)
    private readonly provider: OpenAIRealtimeProvider,
    @Inject(Phase1Service) private readonly phase1: Phase1Service,
    @Inject(Phase1Repository)
    private readonly repository: Phase1Repository,
  ) {}

  async createConnection(externalSubject: string, sessionId: string) {
    const session = await this.phase1.getSession(externalSubject, sessionId);
    if (session.conversationMode === 'text')
      throw new DomainError(
        'invalid_command',
        'Written sessions use the text conversation endpoint',
      );
    if (session.status !== 'created' && session.status !== 'active') {
      throw new DomainError(
        'invalid_state',
        `Cannot connect a session in status ${session.status}`,
      );
    }
    const learner = await this.phase1.getLearner(externalSubject);
    if (!learner) throw new DomainError('not_found', 'Learner not found');

    const configuration = buildRealtimeTutorConfiguration({
      learner,
      session,
    });
    const safetyIdentifier = createHash('sha256')
      .update(externalSubject)
      .digest('hex');
    const secret = await this.provider.createClientSecret(
      safetyIdentifier,
      configuration,
    );
    const activeSession =
      session.status === 'created'
        ? await this.phase1.activateSession(externalSubject, sessionId)
        : session;

    return {
      applicationSessionId: activeSession.id,
      clientSecret: secret.value,
      ...(secret.expiresAt ? { expiresAt: secret.expiresAt } : {}),
    };
  }

  ingestToolCall(
    externalSubject: string,
    sessionId: string,
    input: {
      clientEventId: string;
      providerCallId: string;
      name: RealtimeTutorToolName;
      arguments: unknown;
    },
  ) {
    return this.repository.mutateOwnedSession(
      externalSubject,
      sessionId,
      (session) => {
        if (session.snapshot.conversationMode === 'text')
          throw new DomainError(
            'invalid_command',
            'Written sessions use the text conversation endpoint',
          );
        const latestLearnerTurn = [...session.snapshot.turns]
          .reverse()
          .find(({ speaker }) => speaker === 'learner');
        const event = realtimeToolCallToSessionEvent({
          clientEventId: input.clientEventId,
          name: input.name,
          arguments: input.arguments,
          latestLearnerTurn: latestLearnerTurn ?? null,
          criteria: session.snapshot.task.criteria,
          createdAt: new Date(),
        });
        const result = session.ingestEvent(event);
        return {
          accepted: true,
          duplicate: !result.inserted,
          eventType: event.type,
          completionRequested: event.type === 'task_completion_requested',
          providerCallId: input.providerCallId,
        };
      },
    );
  }
}
