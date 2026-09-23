import { describe, expect, it } from 'vitest';
import {
  createTranslator,
  englishMessages,
  messageCatalogs,
  supportedLanguages,
} from './messages';

describe('interface translations', () => {
  it('keeps every supported catalog structurally complete', () => {
    const expectedKeys = Object.keys(englishMessages).sort();
    for (const language of supportedLanguages) {
      expect(Object.keys(messageCatalogs[language]).sort()).toEqual(
        expectedKeys,
      );
    }
  });

  it('translates and interpolates in the comfortable language', () => {
    expect(
      createTranslator('de')('dashboard.hero', { language: 'Deutsch' }),
    ).toBe('Finde deine Stimme auf Deutsch.');
    expect(createTranslator('es')('dashboard.steps', { count: 4 })).toBe(
      '4 pasos',
    );
    expect(createTranslator('da')('review.questionPlaceholder')).toBe(
      'Hvad betyder det?',
    );
  });

  it('falls back to English for an unsupported comfortable language', () => {
    expect(createTranslator('fr')('dashboard.startTask')).toBe(
      'Start a new task',
    );
  });
});
