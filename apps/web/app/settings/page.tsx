'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { useLearnerLanguage } from '../i18n/learner-language-provider';
import { supportedLanguages } from '../i18n/messages';

export default function SettingsPage() {
  const { learner, loading, error, setLanguages } = useLearnerLanguage();
  const [primary, setPrimary] = useState(learner?.primaryLanguage ?? 'en');
  const [target, setTarget] = useState(learner?.targetLanguage ?? 'de');
  const [message, setMessage] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!learner) return;
    setPrimary(learner.primaryLanguage);
    setTarget(learner.targetLanguage);
  }, [learner]);

  if (loading) {
    return <main className="placeholder-page">Loading settings…</main>;
  }
  if (!learner) {
    return (
      <main className="placeholder-page">
        <h1>Settings</h1>
        <p role="alert">{error ?? 'Your learner profile is unavailable.'}</p>
      </main>
    );
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    setMessage('');
    if (primary === target) {
      setMessage('Choose two different languages.');
      return;
    }
    setSaving(true);
    try {
      await setLanguages(primary, target);
      setMessage('Language settings saved.');
    } catch (cause) {
      setMessage(
        cause instanceof Error ? cause.message : 'Could not save settings.',
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <main className="placeholder-page settings-page">
      <p className="eyebrow">Make it yours</p>
      <h1>Settings</h1>
      <form onSubmit={save}>
        <label>
          Comfortable with
          <select
            value={primary}
            onChange={(event) => setPrimary(event.target.value)}
          >
            {supportedLanguages.map((code) => (
              <option key={code} value={code}>
                {languageLabel(code)}
              </option>
            ))}
          </select>
        </label>
        <label>
          Learning
          <select
            value={target}
            onChange={(event) => setTarget(event.target.value)}
          >
            {supportedLanguages.map((code) => (
              <option key={code} value={code}>
                {languageLabel(code)}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" disabled={saving}>
          {saving ? 'Saving…' : 'Save settings'}
        </button>
        {message && <p role="status">{message}</p>}
      </form>
    </main>
  );
}

function languageLabel(code: string) {
  return new Intl.DisplayNames(['en'], { type: 'language' }).of(code) ?? code;
}
