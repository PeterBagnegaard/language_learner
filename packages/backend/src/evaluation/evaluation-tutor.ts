import type { LinguisticClassificationV1 } from './classification.js';
import type { ObservationType } from './evaluation.js';

export type EvaluationTutorMessage = {
  role: 'user' | 'assistant';
  content: string;
};

export type EvaluationTutorContext = {
  primaryLanguage: string;
  targetLanguage: string;
  approximateLevel: string;
  task: {
    title: string;
    objective: string;
    learnerRole: string;
    tutorRole: string;
  };
  conversation: ReadonlyArray<{
    id: string;
    turnId: string | null;
    speaker: 'learner' | 'tutor';
    startMs: number;
    endMs: number;
    text: string;
  }>;
  selectedSegment: {
    id: string;
    turnId: string | null;
    speaker: 'learner' | 'tutor';
    startMs: number;
    endMs: number;
    text: string;
  };
  writtenFindings?: readonly import('./written-evaluation.js').WrittenFinding[];
  conversationMode?: 'speech' | 'text';
  simpleFindings?: readonly import('./simple-evaluation.js').SimpleFinding[];
  observations: ReadonlyArray<{
    id: string;
    type: ObservationType;
    classification: LinguisticClassificationV1;
    observedForm: string | null;
    expectedForm: string | null;
    explanation: string;
    evidence: readonly Readonly<Record<string, unknown>>[];
  }>;
};

export interface EvaluationTutorProvider {
  answer(
    context: EvaluationTutorContext,
    messages: readonly EvaluationTutorMessage[],
    safetyIdentifier: string,
  ): Promise<string>;
}
