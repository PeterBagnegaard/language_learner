'use client';

import {
  createClient,
  listSessions,
  type Sessions,
} from '@language-learner/api-client';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { useLearnerLanguage } from '../i18n/learner-language-provider';
import type { MessageKey } from '../i18n/messages';

const client = createClient({
  baseUrl: process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001',
});

export default function ConversationHistoryPage() {
  const { language, t } = useLearnerLanguage();
  const [sessions, setSessions] = useState<Sessions['items']>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void listSessions({ client }).then((result) => {
      if (cancelled) return;
      setLoading(false);
      if (result.error) {
        setError(result.error.error.message);
      } else {
        setSessions(result.data?.items ?? []);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const completedSessions = useMemo(
    () =>
      sessions.filter(({ taskOutcome }) =>
        ['completed', 'partially_completed'].includes(taskOutcome ?? ''),
      ),
    [sessions],
  );

  return (
    <main className="dashboard-shell conversations-page">
      <section className="dashboard-panel task-history-panel">
        <div className="panel-heading">
          <div>
            <p className="eyebrow">{t('dashboard.completedTasks')}</p>
            <h1>{t('dashboard.history')}</h1>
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
        {loading ? (
          <p role="status">{t('review.loading')}</p>
        ) : error ? (
          <p role="alert">{error}</p>
        ) : completedSessions.length === 0 ? (
          <div className="empty-history">
            <span aria-hidden="true">◌</span>
            <div>
              <h2>{t('dashboard.emptyHistoryTitle')}</h2>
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
                  <small>
                    {t(
                      session.conversationMode === 'text'
                        ? 'written.write'
                        : 'written.speak',
                    )}
                  </small>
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

function StatusPill({
  status,
  outcome,
  t,
}: {
  status: Sessions['items'][number]['status'];
  outcome: Sessions['items'][number]['taskOutcome'];
  t: ReturnType<typeof useLearnerLanguage>['t'];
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

function formatSessionDate(
  value: string,
  locale: ReturnType<typeof useLearnerLanguage>['language'],
) {
  return new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(new Date(value));
}
