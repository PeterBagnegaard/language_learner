'use client';

import {
  createClient,
  getLearnerProfile,
  updateLearnerProfile,
  type Learner,
} from '@language-learner/api-client';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  createTranslator,
  isSupportedLanguage,
  type SupportedLanguage,
  type Translate,
} from './messages';

const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';
const platformClient = createClient({ baseUrl: apiUrl });

type LearnerLanguageContextValue = {
  learner: Learner | null;
  loading: boolean;
  error: string | null;
  language: SupportedLanguage;
  t: Translate;
  setLanguages(primaryLanguage: string, targetLanguage: string): Promise<void>;
};

const LearnerLanguageContext =
  createContext<LearnerLanguageContextValue | null>(null);

export function LearnerLanguageProvider({ children }: { children: ReactNode }) {
  const [learner, setLearner] = useState<Learner | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void getLearnerProfile({ client: platformClient }).then((result) => {
      if (cancelled) return;
      setLoading(false);
      if (result.error || !result.data) {
        setError(result.error?.error.message ?? 'Learner profile unavailable');
        return;
      }
      setLearner(result.data);
      setError(null);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const setLanguages = useCallback(
    async (primaryLanguage: string, targetLanguage: string) => {
      if (!learner) throw new Error('Learner profile unavailable');
      const result = await updateLearnerProfile({
        client: platformClient,
        body: {
          primaryLanguage,
          targetLanguage,
          approximateLevel: learner.approximateLevel,
          tutorSpeechSpeed: learner.tutorSpeechSpeed,
          correctionPreference: learner.correctionPreference,
        },
      });
      if (result.error || !result.data) {
        throw new Error(
          result.error?.error.message ?? 'Could not save languages',
        );
      }
      setLearner(result.data);
      setError(null);
    },
    [learner],
  );

  const language =
    learner && isSupportedLanguage(learner.primaryLanguage)
      ? learner.primaryLanguage
      : 'en';

  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  const value = useMemo<LearnerLanguageContextValue>(
    () => ({
      learner,
      loading,
      error,
      language,
      t: createTranslator(language),
      setLanguages,
    }),
    [error, language, learner, loading, setLanguages],
  );

  return (
    <LearnerLanguageContext.Provider value={value}>
      {children}
    </LearnerLanguageContext.Provider>
  );
}

export function useLearnerLanguage(): LearnerLanguageContextValue {
  const value = useContext(LearnerLanguageContext);
  if (!value) {
    throw new Error(
      'useLearnerLanguage must be used inside LearnerLanguageProvider',
    );
  }
  return value;
}
