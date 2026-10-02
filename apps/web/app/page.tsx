'use client';

import {
  createClient,
  listTasks,
  type Task,
} from '@language-learner/api-client';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { useLearnerLanguage } from './i18n/learner-language-provider';
import {
  type MessageKey,
  type SupportedLanguage,
  type Translate,
} from './i18n/messages';

const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';
const platformClient = createClient({ baseUrl: apiUrl });

type DashboardData = { tasks: Task[] };

export default function Home() {
  const {
    learner,
    loading: learnerLoading,
    error: learnerError,
    language,
    t,
  } = useLearnerLanguage();
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedTaskId, setSelectedTaskId] = useState('');

  useEffect(() => {
    let cancelled = false;
    void listTasks({ client: platformClient }).then((tasks) => {
      if (cancelled) return;
      if (tasks.error) {
        setError(tasks.error.error.message);
      } else if (!tasks.data) {
        setError(t('dashboard.incompleteData'));
      } else {
        setData({ tasks: tasks.data.items });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [t]);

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
    </main>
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
