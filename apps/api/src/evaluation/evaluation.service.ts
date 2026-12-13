import { DomainError } from '@language-learner/backend';
import { Inject, Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { Phase1Service } from '../phase1/phase1.service.js';
import { EvaluationQueryRepository } from './evaluation.repository.js';
import { OpenAIEvaluationTutorProvider } from './openai-evaluation-tutor.provider.js';

@Injectable()
export class EvaluationService {
  constructor(
    @Inject(EvaluationQueryRepository)
    private readonly repository: EvaluationQueryRepository,
    @Inject(Phase1Service) private readonly sessions: Phase1Service,
    @Inject(OpenAIEvaluationTutorProvider)
    private readonly tutorProvider: OpenAIEvaluationTutorProvider,
  ) {}

  latest(externalSubject: string, sessionId: string, version?: number) {
    return this.repository.getLatestOwned(externalSubject, sessionId, version);
  }

  versions(externalSubject: string, sessionId: string) {
    return this.repository.listVersionsOwned(externalSubject, sessionId);
  }

  rerun(
    externalSubject: string,
    sessionId: string,
    options: {
      strategyKey:
        | 'transcript_first_v1'
        | 'realtime_audio_v1'
        | 'hybrid_audio_text_v1'
        | 'simple_audio_text_v1'
        | 'written_text_v1';
      policyKey: 'balanced_v1' | 'communication_first_v1';
      promptOverlay: string | null;
      transcriptOverride: import('@language-learner/backend').EvaluationRunOptions['transcriptOverride'];
      replaySourceVersion: number | null;
    },
  ) {
    return this.repository.queueRerun(externalSubject, sessionId, options);
  }

  feedback(
    externalSubject: string,
    sessionId: string,
    evaluationId: string,
    input: {
      proposalId: string | null;
      annotationId: string | null;
      verdict:
        | 'useful'
        | 'correct_but_unimportant'
        | 'incorrect'
        | 'missed_error';
      note: string | null;
    },
  ) {
    return this.repository.saveFeedback(
      externalSubject,
      sessionId,
      evaluationId,
      input,
    );
  }

  setHumanReview(
    externalSubject: string,
    sessionId: string,
    evaluationId: string,
    input: {
      status: 'unreviewed' | 'in_review' | 'reviewed';
      representative: boolean;
      note: string | null;
    },
  ) {
    return this.repository.setHumanReview(
      externalSubject,
      sessionId,
      evaluationId,
      input,
    );
  }

  async tutor(
    externalSubject: string,
    sessionId: string,
    input: {
      segmentId: string;
      messages: Array<{ role: 'user' | 'assistant'; content: string }>;
    },
  ) {
    const [session, learner, evaluationResult] = await Promise.all([
      this.sessions.getSession(externalSubject, sessionId),
      this.sessions.getLearner(externalSubject),
      this.repository.getLatestOwned(externalSubject, sessionId),
    ]);
    const evaluation = evaluationResult.evaluation;
    if (!learner) throw new DomainError('not_found', 'Learner not found');
    if (!evaluation || evaluation.status !== 'completed') {
      throw new DomainError(
        'invalid_command',
        'Evaluation tutoring requires a completed evaluation',
      );
    }
    const selectedSegment = evaluation.transcript.find(
      ({ id }) => id === input.segmentId,
    );
    if (!selectedSegment) {
      throw new DomainError(
        'not_found',
        'Evaluation transcript segment not found',
      );
    }
    const observations = evaluation.observations.filter((observation) =>
      observation.evidence.some((evidence) =>
        evidenceMatchesSegment(evidence, selectedSegment),
      ),
    );
    const answer = await this.tutorProvider.answer(
      {
        primaryLanguage: session.task.primaryLanguage,
        targetLanguage: session.task.targetLanguage,
        conversationMode: session.conversationMode ?? 'speech',
        writtenFindings: evaluation.writtenFindings.filter(
          (f) => f.turnId === selectedSegment.turnId,
        ),
        approximateLevel: learner.approximateLevel,
        task: {
          title: session.task.title,
          objective: session.task.objective,
          learnerRole: session.task.learnerRole,
          tutorRole: session.task.tutorRole,
        },
        conversation: evaluation.transcript.map((segment) => ({
          id: segment.id,
          turnId: segment.turnId,
          speaker: segment.speaker,
          startMs: segment.startMs,
          endMs: segment.endMs,
          text: segment.text,
        })),
        selectedSegment: {
          id: selectedSegment.id,
          turnId: selectedSegment.turnId,
          speaker: selectedSegment.speaker,
          startMs: selectedSegment.startMs,
          endMs: selectedSegment.endMs,
          text: selectedSegment.text,
        },
        simpleFindings: evaluation.simpleFindings.filter(
          (finding) =>
            finding.status !== 'not_an_error' &&
            selectedSegment.turnId !== null &&
            finding.turnIds.includes(selectedSegment.turnId),
        ),
        observations: observations.map((observation) => ({
          id: observation.id,
          type: observation.type,
          classification: observation.classification,
          observedForm: observation.observedForm,
          expectedForm: observation.expectedForm,
          explanation: observation.explanation,
          evidence: observation.evidence,
        })),
      },
      input.messages,
      createHash('sha256').update(externalSubject).digest('hex'),
    );
    return { answer };
  }
}

function evidenceMatchesSegment(
  evidence: Readonly<Record<string, unknown>>,
  segment: { turnId: string | null; startMs: number; endMs: number },
): boolean {
  if (
    segment.turnId &&
    typeof evidence.turnId === 'string' &&
    evidence.turnId === segment.turnId
  ) {
    return true;
  }
  const startMs = evidence.startMs;
  const endMs = evidence.endMs;
  return (
    typeof startMs === 'number' &&
    typeof endMs === 'number' &&
    startMs <= segment.endMs &&
    endMs >= segment.startMs
  );
}
