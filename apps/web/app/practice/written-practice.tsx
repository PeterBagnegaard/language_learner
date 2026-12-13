'use client';

import {
  createClient,
  createSession,
  endSession,
  getSessionEvaluation,
  getTextConversation,
  listTasks,
  sendTextMessage,
  startTextConversation,
  type Session,
  type SessionEvaluation,
  type Task,
} from '@language-learner/api-client';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useLearnerLanguage } from '../i18n/learner-language-provider';
import {
  DictionaryProvider,
  DictionaryText,
} from '../dictionary/dictionary-ui';
import { TaskKeywords } from '../task-keywords/keyword-box';

const client = createClient({
  baseUrl: process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001',
});
type Pending = {
  requestId: string;
  text: string | null;
  retryable: boolean;
  retryAfterMs: number;
};
export function WrittenPractice({
  modeSelector,
  initialSessionId,
  onLockedChange,
}: {
  modeSelector: ReactNode;
  initialSessionId: string | null;
  onLockedChange: (locked: boolean) => void;
}) {
  const { learner, t } = useLearnerLanguage();
  const [task, setTask] = useState<Task | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [draft, setDraft] = useState('');
  const [pending, setPending] = useState<Pending | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const creationKey = useRef(crypto.randomUUID());
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadVersion, setLoadVersion] = useState(0);
  const [evaluation, setEvaluation] = useState<SessionEvaluation | null>(null);
  const panel = useRef<HTMLElement | null>(null);
  const active = session?.status === 'active';
  const ended = session && !['created', 'active'].includes(session.status);
  const displayedTask = session?.task ?? task;

  const sync = useCallback((value: Session) => {
    setSession(value);
  }, []);
  const recover = useCallback(
    async (sessionId: string) => {
      const result = await getTextConversation({ client, path: { sessionId } });
      if (result.error)
        throw new Error(
          result.error?.error?.message ?? t('written.unavailable'),
        );
      sync(result.data.session);
      setPending(result.data.pendingRequest);
      return result.data;
    },
    [sync, t],
  );

  useEffect(() => {
    onLockedChange(
      busy || (!!session && ['created', 'active'].includes(session.status)),
    );
  }, [busy, session, onLockedChange]);
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        if (initialSessionId) {
          const result = await getTextConversation({
            client,
            path: { sessionId: initialSessionId },
          });
          if (result.error)
            throw new Error(
              result.error?.error?.message ?? t('written.unavailable'),
            );
          if (!cancelled) {
            sync(result.data.session);
            setPending(result.data.pendingRequest);
          }
        } else if (learner) {
          const result = await listTasks({ client });
          if (result.error)
            throw new Error(
              result.error?.error?.message ?? t('written.unavailable'),
            );
          const requested = new URLSearchParams(window.location.search).get(
            'taskId',
          );
          const compatible = result.data.items.filter(
            (task) =>
              task.primaryLanguage === learner.primaryLanguage &&
              task.targetLanguage === learner.targetLanguage,
          );
          const selected = requested
            ? compatible.find((task) => task.id === requested)
            : compatible[0];
          if (!selected) throw new Error(t('practice.noTask'));
          if (!cancelled) setTask(selected);
        }
      } catch (error) {
        if (!cancelled)
          setError(
            error instanceof Error ? error.message : t('written.unavailable'),
          );
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    if (initialSessionId || learner) void load();
    return () => {
      cancelled = true;
    };
  }, [initialSessionId, learner, sync, t, loadVersion]);

  // A refresh during an outstanding request observes the server-owned lease and
  // result. It never creates an automatic duplicate provider request.
  useEffect(() => {
    if (!session || !pending || pending.retryable || ended || busy) return;
    const timer = setTimeout(
      () => {
        void recover(session.id).catch(() =>
          setError(t('written.unavailable')),
        );
      },
      Math.min(2_000, Math.max(100, pending.retryAfterMs)),
    );
    return () => clearTimeout(timer);
  }, [session, pending, busy, ended, recover, t]);
  useEffect(() => {
    if (!session || !ended) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      const result = await getSessionEvaluation({
        client,
        path: { sessionId: session.id },
      });
      if (cancelled) return;
      if (!result.error) {
        setEvaluation(result.data);
        if (
          ['completed', 'failed'].includes(result.data.evaluation?.status ?? '')
        )
          return;
      }
      timer = setTimeout(() => void poll(), 2_000);
    };
    void poll();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [session?.id, ended]);
  useEffect(() => {
    panel.current?.scrollTo({
      top: panel.current.scrollHeight,
      behavior: 'smooth',
    });
  }, [session?.turns.length]);

  async function perform(message: string | null, retry?: Pending) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    let current = session;
    try {
      if (!current) {
        if (!task) return;
        const created = await createSession({
          client,
          headers: { 'Idempotency-Key': creationKey.current },
          body: { taskId: task.id, conversationMode: 'text' },
        });
        if (created.error)
          throw new Error(
            created.error?.error?.message ?? t('written.unavailable'),
          );
        current = created.data;
        sync(current);
        const url = new URL(window.location.href);
        url.searchParams.set('sessionId', current.id);
        url.searchParams.set('mode', 'write');
        window.history.replaceState(null, '', url);
      }
      const request = retry ?? {
        requestId: crypto.randomUUID(),
        text: message,
        retryable: false,
        retryAfterMs: 90_000,
      };
      setPending(request);
      const result =
        request.text === null
          ? await startTextConversation({
              client,
              path: { sessionId: current.id },
              body: { requestId: request.requestId },
            })
          : await sendTextMessage({
              client,
              path: { sessionId: current.id },
              body: {
                requestId: request.requestId,
                text: request.text,
                expectedSessionVersion: current.version,
              },
            });
      if (result.error) throw new Error(t('written.unavailable'));
      sync(result.data);
      setPending(null);
      setDraft('');
    } catch (error) {
      setError(
        error instanceof Error ? error.message : t('written.unavailable'),
      );
      if (current) {
        try {
          await recover(current.id);
        } catch {
          /* Keep request identity for Retry. */
        }
      }
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }
  async function leave() {
    if (!session || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    try {
      const result = await endSession({
        client,
        path: { sessionId: session.id },
        body: { reason: 'learner_exit' },
      });
      if (result.error)
        throw new Error(
          result.error?.error?.message ?? t('written.unavailable'),
        );
      sync(result.data);
      setPending(null);
    } catch (error) {
      setError(
        error instanceof Error ? error.message : t('written.unavailable'),
      );
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  return (
    <DictionaryProvider enabled={!!ended}>
      <main className="practice-shell">
        <section className="card practice-task-card">
          <p className="eyebrow">{t('written.task')}</p>
          <h1>{displayedTask?.title ?? t('practice.fallbackTitle')}</h1>
          {displayedTask && (
            <div className="practice-task-description">
              <p>{displayedTask.scenario}</p>
              <dl>
                <div>
                  <dt>{t('create.learnerRole')}</dt>
                  <dd>{displayedTask.learnerRole.replaceAll('_', ' ')}</dd>
                </div>
                <div>
                  <dt>{t('create.tutorRole')}</dt>
                  <dd>{displayedTask.tutorRole.replaceAll('_', ' ')}</dd>
                </div>
                <div>
                  <dt>{t('create.objective')}</dt>
                  <dd>{displayedTask.objective}</dd>
                </div>
              </dl>
              <p className="muted">{t('written.instructions')}</p>
            </div>
          )}
          {modeSelector}
          <div className="controls practice-controls">
            {!session || (session.status === 'created' && !pending) ? (
              <button
                onClick={() => void perform(null)}
                disabled={busy || loading || !displayedTask}
              >
                {busy ? t('practice.gettingReady') : t('written.start')}
              </button>
            ) : null}
            {active || session?.status === 'created' ? (
              <button
                className="secondary"
                disabled={busy}
                onClick={() => void leave()}
              >
                {t('practice.leave')}
              </button>
            ) : null}
            {ended && (
              <a
                className="button-link secondary"
                href={`/practice?taskId=${session.task.id}&mode=write`}
              >
                {t('written.again')}
              </a>
            )}
          </div>
          {error && (
            <p className="error-banner" role="alert">
              {error}
            </p>
          )}
          {error && !displayedTask && !loading && (
            <button onClick={() => setLoadVersion((value) => value + 1)}>
              {t('common.tryAgain')}
            </button>
          )}
          {loading && <p role="status">{t('review.loading')}</p>}
        </section>
        <div className="practice-conversation-layout">
          <section
            className="card learner-transcript practice-live-transcript written-conversation"
            ref={panel}
            aria-live="polite"
          >
            <p className="eyebrow">{t('written.conversation')}</p>
            {!session?.turns.length && (
              <p className="muted">{t('practice.noTurns')}</p>
            )}
            <ol>
              {session?.turns.map((turn) => (
                <li className={turn.speaker} key={turn.id}>
                  <div>
                    <div className="transcript-turn-heading">
                      <span className="speaker-label">
                        {turn.speaker === 'learner'
                          ? t('review.you')
                          : t('review.tutor')}
                      </span>
                    </div>
                    {ended ? (
                      <DictionaryText
                        text={turn.liveTranscript}
                        language={session.task.targetLanguage}
                      />
                    ) : (
                      <p className="written-message">{turn.liveTranscript}</p>
                    )}
                  </div>
                </li>
              ))}
            </ol>
            {pending &&
              !(
                session?.turns.at(-1)?.speaker === 'learner' &&
                session.turns.at(-1)?.liveTranscript === pending.text
              ) &&
              pending.text !== null && (
                <p className="muted written-message">{pending.text}</p>
              )}
            {busy || (pending && !pending.retryable) ? (
              <p role="status">{t('written.replying')}</p>
            ) : null}
            {pending && !busy && pending.retryable && !ended && (
              <button onClick={() => void perform(pending.text, pending)}>
                {t('common.tryAgain')}
              </button>
            )}
            {active && (
              <form
                className="written-composer"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (draft.trim() && !busy && !pending) void perform(draft);
                }}
              >
                <label htmlFor="written-message">{t('written.message')}</label>
                <textarea
                  id="written-message"
                  rows={3}
                  maxLength={4_000}
                  value={draft}
                  disabled={busy || !!pending}
                  placeholder={t('written.placeholder')}
                  onChange={(event) => setDraft(event.target.value)}
                  onKeyDown={(event) => {
                    if (
                      event.key === 'Enter' &&
                      !event.shiftKey &&
                      !event.nativeEvent.isComposing
                    ) {
                      event.preventDefault();
                      if (draft.trim() && !busy && !pending)
                        void perform(draft);
                    }
                  }}
                />
                <div className="controls">
                  <small className="muted">{t('written.keyboard')}</small>
                  <button
                    type="submit"
                    disabled={!draft.trim() || busy || !!pending}
                  >
                    {t('written.send')}
                  </button>
                </div>
              </form>
            )}
          </section>
          {displayedTask && (
            <div className="practice-sidebar">
              <aside className="card practice-goals">
                <p className="eyebrow">{t('create.goals')}</p>
                <ol>
                  {displayedTask.criteria.map((criterion) => (
                    <li
                      key={criterion.id}
                      className={
                        session?.completedCriterionIds.includes(criterion.id)
                          ? 'completed'
                          : ''
                      }
                    >
                      <span className="goal-status" aria-hidden="true">
                        {session?.completedCriterionIds.includes(criterion.id)
                          ? '✓'
                          : criterion.position}
                      </span>
                      <span>
                        {criterion.description}
                        {!criterion.required && (
                          <small className="task-goal-optional-label">
                            {t('create.optional')}
                          </small>
                        )}
                      </span>
                    </li>
                  ))}
                </ol>
              </aside>
              <TaskKeywords
                taskId={displayedTask.id}
                initialItems={displayedTask.keywords ?? []}
                primaryLanguage={displayedTask.primaryLanguage}
                targetLanguage={displayedTask.targetLanguage}
              />
            </div>
          )}
        </div>
        {ended && (
          <section className="card review-status" aria-live="polite">
            {evaluation?.evaluation?.status === 'completed' ? (
              <>
                <h2>{t('practice.reviewReady')}</h2>
                <a
                  className="button-link"
                  href={`/sessions/${session.id}/review`}
                >
                  {t('practice.openReview')}
                </a>
              </>
            ) : evaluation?.evaluation?.status === 'failed' ? (
              <>
                <h2>{t('practice.reviewFailed')}</h2>
                <p>{t('practice.tryLater')}</p>
              </>
            ) : (
              <div className="evaluation-progress">
                <span className="spinner" aria-hidden="true" />
                <div>
                  <h2>{t('practice.preparingReview')}</h2>
                  <p>{t('practice.preparingReviewDescription')}</p>
                </div>
              </div>
            )}
          </section>
        )}
      </main>
    </DictionaryProvider>
  );
}
