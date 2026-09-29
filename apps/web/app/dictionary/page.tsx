'use client';
import { DictionaryManager, DictionaryProvider } from './dictionary-ui';
import { useLearnerLanguage } from '../i18n/learner-language-provider';
export default function DictionaryPage() {
  const { learner, loading, error } = useLearnerLanguage();
  if (!learner)
    return (
      <main className="dictionary-shell">
        <p>
          {loading ? 'Loading…' : (error ?? 'Create a learner profile first.')}
        </p>
      </main>
    );
  return (
    <DictionaryProvider>
      <DictionaryManager language={learner.targetLanguage} />
    </DictionaryProvider>
  );
}
