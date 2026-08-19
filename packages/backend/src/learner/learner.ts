import { DomainError } from '../shared/domain-error.js';

export const approximateLevels = [
  'beginner',
  'elementary',
  'intermediate',
  'upper_intermediate',
  'advanced',
] as const;
export type ApproximateLevel = (typeof approximateLevels)[number];

export const tutorSpeechSpeeds = ['slow', 'normal'] as const;
export type TutorSpeechSpeed = (typeof tutorSpeechSpeeds)[number];

export type LearnerProfile = {
  id: string;
  ownerUserId: string;
  primaryLanguage: string;
  targetLanguage: string;
  approximateLevel: ApproximateLevel;
  tutorSpeechSpeed: TutorSpeechSpeed;
  correctionPreference: 'minimal' | 'balanced' | 'frequent';
};

const bcp47Pattern = /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/;

export function createLearnerProfile(input: LearnerProfile): LearnerProfile {
  if (!bcp47Pattern.test(input.primaryLanguage)) {
    throw new DomainError('invalid_command', 'Invalid primary language tag');
  }
  if (!bcp47Pattern.test(input.targetLanguage)) {
    throw new DomainError('invalid_command', 'Invalid target language tag');
  }
  if (input.primaryLanguage === input.targetLanguage) {
    throw new DomainError(
      'invalid_command',
      'Primary and target languages must differ',
    );
  }
  return { ...input };
}
