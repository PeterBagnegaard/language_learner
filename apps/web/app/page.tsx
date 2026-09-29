'use client';

import {
  createClient,
  listSessions,
  listTasks,
  type Sessions,
  type Task,
} from '@language-learner/api-client';
import Link from 'next/link';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useLearnerLanguage } from './i18n/learner-language-provider';
import {
  supportedLanguages,
  type MessageKey,
  type SupportedLanguage,
  type Translate,
} from './i18n/messages';

const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';
const platformClient = createClient({ baseUrl: apiUrl });

type DashboardData = { tasks: Task[]; sessions: Sessions['items'] };

export default function Home() {
  const {
    learner,
    loading: learnerLoading,
    error: learnerError,
    language,
    t,
    setLanguages,
  } = useLearnerLanguage();
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [primaryDraft, setPrimaryDraft] = useState('en');
  const [targetDraft, setTargetDraft] = useState('de');
  const [savingLanguages, setSavingLanguages] = useState(false);
  const [languageMessage, setLanguageMessage] = useState<string | null>(null);
  const [selectedTaskId, setSelectedTaskId] = useState('');

  useEffect(() => {
    if (!learner) return;
    setPrimaryDraft(learner.primaryLanguage);
    setTargetDraft(learner.targetLanguage);
  }, [learner]);

  useEffect(() => {
    let cancelled = false;
    void Promise.all([
      listTasks({ client: platformClient }),
      listSessions({ client: platformClient }),
    ]).then(([tasks, sessions]) => {
      if (cancelled) return;
      const requestError = tasks.error ?? sessions.error;
      if (requestError) {
        setError(requestError.error.message);
      } else if (!tasks.data || !sessions.data) {
        setError(t('dashboard.incompleteData'));
      } else {
        setData({ tasks: tasks.data.items, sessions: sessions.data.items });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [t]);

  const completedSessions = useMemo(
    () =>
      (data?.sessions ?? []).filter(({ taskOutcome }) =>
        ['completed', 'partially_completed'].includes(taskOutcome ?? ''),
      ),
    [data],
  );

  const availableTasks = useMemo(
    () =>
      (data?.tasks ?? []).filter(
        (task) =>
          task.primaryLanguage === learner?.primaryLanguage &&
          task.targetLanguage === learner?.targetLanguage,
      ),
    [data, learner],
  );

  useEffect(() => {
    setSelectedTaskId((current) =>
      availableTasks.some(({ id }) => id === current)
        ? current
        : (availableTasks[0]?.id ?? ''),
    );
  }, [availableTasks]);

  async function saveLanguagePair(event: FormEvent) {
    event.preventDefault();
    setLanguageMessage(null);
    if (primaryDraft === targetDraft) {
      setLanguageMessage(t('dashboard.sameLanguage'));
      return;
    }
    setSavingLanguages(true);
    try {
      await setLanguages(primaryDraft, targetDraft);
      setLanguageMessage(t('common.saved'));
    } catch (cause) {
      setLanguageMessage(
        cause instanceof Error ? cause.message : t('review.couldNotUpdate'),
      );
    } finally {
      setSavingLanguages(false);
    }
  }

  const pageError = learnerError ?? error;
  if (pageError) {
    return (
      <main className="dashboard-shell">
        <section className="dashboard-error" role="alert">
          <p className="eyebrow">{t('dashboard.unavailableEyebrow')}</p>
          <h1>{t('dashboard.unavailableTitle')}</h1>
          <p>{pageError}</p>
          <button onClick={() => window.location.reload()}>
            {t('common.tryAgain')}
          </button>
        </section>
      </main>
    );
  }

  if (learnerLoading || !learner || !data) {
    return (
      <main className="dashboard-shell dashboard-loading" aria-live="polite">
        <span className="spinner large" aria-hidden="true" />
        <p>{t('review.loading')}</p>
      </main>
    );
  }

  const selectedTask =
    availableTasks.find(({ id }) => id === selectedTaskId) ??
    availableTasks[0] ??
    null;
  const targetLanguage = languageName(learner.targetLanguage, language);

  return (
    <main className="dashboard-shell">
      <header className="dashboard-header">
        <Link className="brand" href="/" aria-label={t('app.name')}>
          <span aria-hidden="true">L</span>
          {t('app.name')}
        </Link>
        <p>{t('app.practice', { language: targetLanguage })}</p>
        <Link href="/dictionary">Your dictionary →</Link>
      </header>

      <section className="dashboard-hero">
        <div>
          <p className="eyebrow">{t('dashboard.overview')}</p>
          <h1>{t('dashboard.hero', { language: targetLanguage })}</h1>
          <p className="dashboard-intro">{t('dashboard.intro')}</p>
          <div className="dashboard-actions">
            <div className="dashboard-task-launcher">
              <Link
                className={`button-link dashboard-primary-action${selectedTask ? '' : ' disabled'}`}
                href={
                  selectedTask
                    ? `/practice?taskId=${encodeURIComponent(selectedTask.id)}`
                    : '#available-tasks'
                }
                aria-disabled={!selectedTask}
              >
                <PlayIcon />
                <span>
                  <small>{t('dashboard.startTask')}</small>
                  <strong>
                    {selectedTask?.title ?? t('dashboard.noTaskTitle')}
                  </strong>
                </span>
              </Link>
              <label className="dashboard-task-menu">
                <span className="sr-only">{t('dashboard.chooseTask')}</span>
                <select
                  aria-label={t('dashboard.chooseTask')}
                  disabled={availableTasks.length === 0}
                  value={selectedTask?.id ?? ''}
                  onChange={(event) => setSelectedTaskId(event.target.value)}
                >
                  {availableTasks.map((task) => (
                    <option key={task.id} value={task.id}>
                      {task.title}
                    </option>
                  ))}
                </select>
                <span aria-hidden="true">⌄</span>
              </label>
            </div>
            <Link
              className="button-link dashboard-secondary-action"
              href="/tasks/create"
            >
              <PlusIcon /> {t('dashboard.createTask')}
            </Link>
          </div>
        </div>
        <form
          className="language-route"
          aria-label={t('dashboard.languageSettings')}
          onSubmit={saveLanguagePair}
        >
          <LanguageSelect
            label={t('dashboard.comfortableWith')}
            value={primaryDraft}
            onChange={setPrimaryDraft}
            locale={language}
          />
          <span className="language-arrow" aria-hidden="true">
            →
          </span>
          <LanguageSelect
            label={t('dashboard.learning')}
            value={targetDraft}
            onChange={setTargetDraft}
            locale={language}
            emphasis
          />
          <div className="language-save-row">
            <button type="submit" disabled={savingLanguages}>
              {savingLanguages ? t('common.saving') : t('common.save')}
            </button>
            {languageMessage ? (
              <span role="status">{languageMessage}</span>
            ) : null}
          </div>
        </form>
      </section>

      <section
        className="dashboard-grid"
        aria-label={t('dashboard.currentGoals')}
      >
        <article className="dashboard-panel learning-profile-panel">
          <p className="eyebrow">{t('dashboard.currentGoals')}</p>
          <h2>{t('dashboard.focusNow')}</h2>
          <ul className="goal-list">
            <GoalItem
              icon="◎"
              title={t('dashboard.levelGoal', {
                level: levelLabel(learner.approximateLevel, t),
                language: targetLanguage,
              })}
              description={t('dashboard.levelGoalDescription')}
            />
            <GoalItem
              icon="↗"
              title={t('dashboard.feedbackGoal', {
                style: t(`correction.${learner.correctionPreference}`),
              })}
              description={t('dashboard.feedbackGoalDescription')}
            />
            <GoalItem
              icon="◷"
              title={t('dashboard.paceGoal', {
                pace: t(`pace.${learner.tutorSpeechSpeed}`),
              })}
              description={t('dashboard.paceGoalDescription')}
            />
          </ul>
        </article>

        <article
          className="dashboard-panel next-task-panel"
          id="available-tasks"
        >
          <p className="eyebrow">{t('dashboard.nextConversation')}</p>
          {selectedTask ? (
            <>
              <div className="task-illustration" aria-hidden="true">
                🍨
              </div>
              <h2>{selectedTask.title}</h2>
              <p>{selectedTask.objective}</p>
              <dl className="task-meta">
                <div>
                  <dt>{t('dashboard.level')}</dt>
                  <dd>{levelLabel(selectedTask.approximateLevel, t)}</dd>
                </div>
                <div>
                  <dt>{t('dashboard.goals')}</dt>
                  <dd>
                    {t('dashboard.steps', {
                      count: selectedTask.criteria.length,
                    })}
                  </dd>
                </div>
              </dl>
              <Link
                className="text-link"
                href={`/practice?taskId=${encodeURIComponent(selectedTask.id)}`}
              >
                {t('dashboard.viewTask')} <span aria-hidden="true">→</span>
              </Link>
            </>
          ) : (
            <>
              <h2>{t('dashboard.noTaskTitle')}</h2>
              <p>{t('dashboard.noTaskDescription')}</p>
            </>
          )}
        </article>
      </section>

      <section className="dashboard-panel task-history-panel">
        <div className="panel-heading">
          <div>
            <p className="eyebrow">{t('dashboard.completedTasks')}</p>
            <h2>{t('dashboard.history')}</h2>
          </div>
          <span className="task-count">
            {t(
              completedSessions.length === 1
                ? 'dashboard.taskCountOne'
                : 'dashboard.taskCountMany',
              { count: completedSessions.length },
            )}
          </span>
        </div>
        {completedSessions.length === 0 ? (
          <div className="empty-history">
            <span aria-hidden="true">◌</span>
            <div>
              <h3>{t('dashboard.emptyHistoryTitle')}</h3>
              <p>{t('dashboard.emptyHistoryDescription')}</p>
            </div>
          </div>
        ) : (
          <ol className="task-history-list">
            {completedSessions.slice(0, 8).map((session) => (
              <li key={session.id}>
                <span className="history-icon" aria-hidden="true">
                  ✓
                </span>
                <div className="history-title">
                  <strong>{session.taskTitle}</strong>
                  <span>
                    {formatSessionDate(
                      session.endedAt ?? session.createdAt,
                      language,
                    )}
                  </span>
                </div>
                <StatusPill
                  status={session.status}
                  outcome={session.taskOutcome}
                  t={t}
                />
                {['review_ready', 'completed'].includes(session.status) ? (
                  <Link href={`/sessions/${session.id}/review`}>
                    {t('dashboard.openReview')}{' '}
                    <span aria-hidden="true">→</span>
                  </Link>
                ) : (
                  <span className="history-preparing">
                    <span className="spinner small" aria-hidden="true" />
                    {t('dashboard.preparingReview')}
                  </span>
                )}
              </li>
            ))}
          </ol>
        )}
      </section>
    </main>
  );
}

function LanguageSelect({
  label,
  value,
  onChange,
  locale,
  emphasis = false,
}: {
  label: string;
  value: string;
  onChange(value: string): void;
  locale: SupportedLanguage;
  emphasis?: boolean;
}) {
  return (
    <label className={`language-badge${emphasis ? ' emphasis' : ''}`}>
      <span className="language-code">
        {value.split('-')[0]?.toUpperCase()}
      </span>
      <span>
        <small>{label}</small>
        <select
          value={value}
          onChange={(event) => onChange(event.target.value)}
        >
          {supportedLanguages.map((code) => (
            <option value={code} key={code}>
              {languageName(code, locale)}
            </option>
          ))}
        </select>
      </span>
    </label>
  );
}

function GoalItem({
  icon,
  title,
  description,
}: {
  icon: string;
  title: string;
  description: string;
}) {
  return (
    <li>
      <span aria-hidden="true">{icon}</span>
      <div>
        <strong>{title}</strong>
        <p>{description}</p>
      </div>
    </li>
  );
}

function StatusPill({
  status,
  outcome,
  t,
}: {
  status: Sessions['items'][number]['status'];
  outcome: Sessions['items'][number]['taskOutcome'];
  t: Translate;
}) {
  const preparing = ['awaiting_evaluation', 'evaluating'].includes(status);
  const key: MessageKey = preparing
    ? 'status.reviewPending'
    : outcome === 'partially_completed'
      ? 'status.partlyCompleted'
      : outcome === 'abandoned'
        ? 'status.endedEarly'
        : outcome === 'timed_out'
          ? 'status.timedOut'
          : 'status.completed';
  return (
    <span className={`status-pill${preparing ? ' pending' : ''}`}>
      {t(key)}
    </span>
  );
}

function languageName(code: string, locale: SupportedLanguage): string {
  try {
    return (
      new Intl.DisplayNames([locale], { type: 'language' }).of(code) ?? code
    );
  } catch {
    return code.toUpperCase();
  }
}

function levelLabel(level: string, t: Translate): string {
  return t(`level.${level}` as MessageKey);
}

function formatSessionDate(value: string, locale: SupportedLanguage): string {
  return new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(new Date(value));
}

function PlayIcon() {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true">
      <path d="M6.5 4.8v10.4L15 10 6.5 4.8Z" fill="currentColor" />
    </svg>
  );
}

function PlusIcon() {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true">
      <path
        d="M10 4v12M4 10h12"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
    </svg>
  );
}
