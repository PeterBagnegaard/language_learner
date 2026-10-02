'use client';

import { createClient, createTask } from '@language-learner/api-client';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { useLearnerLanguage } from '../../i18n/learner-language-provider';
import type { MessageKey } from '../../i18n/messages';

const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';
const platformClient = createClient({ baseUrl: apiUrl });
const levels = [
  'beginner',
  'elementary',
  'intermediate',
  'upper_intermediate',
  'advanced',
] as const;

export default function CreateTaskPage() {
  const router = useRouter();
  const {
    learner,
    loading,
    error: profileError,
    language,
    t,
  } = useLearnerLanguage();
  const [title, setTitle] = useState('');
  const [scenario, setScenario] = useState('');
  const [learnerRole, setLearnerRole] = useState('');
  const [tutorRole, setTutorRole] = useState('');
  const [objective, setObjective] = useState('');
  const [approximateLevel, setApproximateLevel] =
    useState<(typeof levels)[number]>('beginner');
  const [criteria, setCriteria] = useState(['', '', '']);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (learner && levels.includes(learner.approximateLevel)) {
      setApproximateLevel(learner.approximateLevel);
    }
  }, [learner]);

  function updateCriterion(index: number, value: string) {
    setCriteria((current) =>
      current.map((criterion, itemIndex) =>
        itemIndex === index ? value : criterion,
      ),
    );
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!learner || submitting) return;
    setSubmitting(true);
    setError(null);
    const result = await createTask({
      client: platformClient,
      body: {
        title,
        scenario,
        learnerRole,
        tutorRole,
        objective,
        approximateLevel,
        criteria: criteria.filter((criterion) => criterion.trim().length > 0),
      },
    });
    if (result.error) {
      setError(result.error.error.message || t('create.failed'));
      setSubmitting(false);
      return;
    }
    router.push(`/practice?taskId=${result.data.id}`);
  }

  if (loading || !learner) {
    return (
      <main className="task-create-shell dashboard-loading" aria-live="polite">
        {profileError ? (
          <p className="error-banner">{profileError}</p>
        ) : (
          <>
            <span className="spinner large" aria-hidden="true" />
            <p>{t('review.loading')}</p>
          </>
        )}
      </main>
    );
  }

  const primaryLanguage = displayLanguage(learner.primaryLanguage, language);
  const targetLanguage = displayLanguage(learner.targetLanguage, language);

  return (
    <main className="task-create-shell">
      <section className="task-create-heading">
        <div>
          <p className="eyebrow">{t('create.eyebrow')}</p>
          <h1>{t('create.title')}</h1>
          <p>{t('create.intro')}</p>
        </div>
        <div className="task-create-context">
          <strong>{t('create.roleplayOnly')}</strong>
          <span>
            {t('create.languagePair', { primaryLanguage, targetLanguage })}
          </span>
        </div>
      </section>

      <form
        className="task-create-form"
        onSubmit={(event) => void submit(event)}
      >
        <section className="dashboard-panel task-create-details">
          <h2>{t('create.details')}</h2>
          <p id="task-perspective-help" className="muted">
            {t('create.perspectiveHelp')}
          </p>
          <FormField label={t('create.taskTitle')}>
            <input
              maxLength={120}
              minLength={3}
              onChange={(event) => setTitle(event.target.value)}
              placeholder={t('create.taskTitlePlaceholder')}
              required
              value={title}
            />
          </FormField>
          <FormField label={t('create.scenario')} wide>
            <textarea
              maxLength={1_000}
              minLength={10}
              onChange={(event) => setScenario(event.target.value)}
              placeholder={t('create.scenarioPlaceholder')}
              aria-describedby="task-perspective-help"
              required
              rows={4}
              value={scenario}
            />
          </FormField>
          <FormField label={t('create.learnerRole')}>
            <input
              maxLength={120}
              minLength={2}
              onChange={(event) => setLearnerRole(event.target.value)}
              placeholder={t('create.learnerRolePlaceholder')}
              required
              value={learnerRole}
            />
          </FormField>
          <FormField label={t('create.tutorRole')}>
            <input
              maxLength={120}
              minLength={2}
              onChange={(event) => setTutorRole(event.target.value)}
              placeholder={t('create.tutorRolePlaceholder')}
              required
              value={tutorRole}
            />
          </FormField>
          <FormField label={t('create.objective')} wide>
            <textarea
              maxLength={500}
              minLength={5}
              onChange={(event) => setObjective(event.target.value)}
              placeholder={t('create.objectivePlaceholder')}
              required
              rows={3}
              value={objective}
            />
          </FormField>
          <FormField label={t('create.level')}>
            <select
              onChange={(event) =>
                setApproximateLevel(
                  event.target.value as (typeof levels)[number],
                )
              }
              value={approximateLevel}
            >
              {levels.map((level) => (
                <option key={level} value={level}>
                  {t(`level.${level}` as MessageKey)}
                </option>
              ))}
            </select>
          </FormField>
        </section>

        <section className="dashboard-panel task-create-goals">
          <div>
            <h2>{t('create.goals')}</h2>
            <p>{t('create.goalsHelp')}</p>
          </div>
          <ol>
            {criteria.map((criterion, index) => (
              <li key={index}>
                <label>
                  <span>{t('create.goalLabel', { count: index + 1 })}</span>
                  <input
                    maxLength={300}
                    minLength={3}
                    onChange={(event) =>
                      updateCriterion(index, event.target.value)
                    }
                    placeholder={t('create.goalPlaceholder')}
                    required={index === 0}
                    value={criterion}
                  />
                </label>
                {criteria.length > 1 ? (
                  <button
                    aria-label={t('create.removeGoal', { count: index + 1 })}
                    className="remove-goal"
                    onClick={() =>
                      setCriteria((current) =>
                        current.filter((_, itemIndex) => itemIndex !== index),
                      )
                    }
                    type="button"
                  >
                    ×
                  </button>
                ) : null}
              </li>
            ))}
          </ol>
          {criteria.length < 8 ? (
            <button
              className="add-goal"
              onClick={() => setCriteria((current) => [...current, ''])}
              type="button"
            >
              + {t('create.addGoal')}
            </button>
          ) : null}
        </section>

        {error ? (
          <p className="error-banner" role="alert">
            {error}
          </p>
        ) : null}
        <div className="task-create-submit">
          <span>{t('create.privateNote')}</span>
          <button disabled={submitting} type="submit">
            {submitting ? t('create.submitting') : t('create.submit')}
            {!submitting ? <span aria-hidden="true">→</span> : null}
          </button>
        </div>
      </form>
    </main>
  );
}

function FormField({
  label,
  wide = false,
  children,
}: {
  label: string;
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <label className={wide ? 'wide' : undefined}>
      <span>{label}</span>
      {children}
    </label>
  );
}

function displayLanguage(code: string, locale: string): string {
  try {
    return (
      new Intl.DisplayNames([locale], { type: 'language' }).of(code) ?? code
    );
  } catch {
    return code;
  }
}
