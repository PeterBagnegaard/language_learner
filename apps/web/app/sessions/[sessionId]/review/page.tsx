'use client';

import {
  askEvaluationTutor,
  createClient,
  getMediaPlayback,
  getSession,
  getSessionEvaluation,
  listSessionMedia,
  type MediaPlayback,
  type Session,
  type SessionEvaluation,
} from '@language-learner/api-client';
import {
  DictionaryProvider,
  DictionaryText,
} from '../../../dictionary/dictionary-ui';
import { useParams } from 'next/navigation';
import {
  FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useConversationPlayback } from '../../../conversation-playback';
import { useLearnerLanguage } from '../../../i18n/learner-language-provider';
import type { Translate } from '../../../i18n/messages';
import { TutorMarkdown } from '../../../tutor-markdown';

const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';
const platformClient = createClient({ baseUrl: apiUrl });

type Evaluation = NonNullable<SessionEvaluation['evaluation']>;
type Observation = Evaluation['observations'][number];
type Segment = Evaluation['transcript'][number];
type TutorMessage = { role: 'user' | 'assistant'; content: string };

export default function ConversationReview() {
  const { t } = useLearnerLanguage();
  const { sessionId } = useParams<{ sessionId: string }>();
  const [session, setSession] = useState<Session | null>(null);
  const [evaluationState, setEvaluationState] =
    useState<SessionEvaluation | null>(null);
  const [tracks, setTracks] = useState<MediaPlayback[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [sessionResult, evaluationResult, mediaResult] = await Promise.all([
      getSession({ client: platformClient, path: { sessionId } }),
      getSessionEvaluation({ client: platformClient, path: { sessionId } }),
      listSessionMedia({ client: platformClient, path: { sessionId } }),
    ]);
    if (sessionResult.error) throw new Error(sessionResult.error.error.message);
    if (evaluationResult.error)
      throw new Error(evaluationResult.error.error.message);
    if (mediaResult.error) throw new Error(mediaResult.error.error.message);
    setSession(sessionResult.data);
    setEvaluationState(evaluationResult.data);

    const playable = mediaResult.data.items.filter(
      (media) =>
        media.status === 'available' && media.playbackStatus === 'available',
    );
    const playbackResults = await Promise.all(
      playable.map((media) =>
        getMediaPlayback({
          client: platformClient,
          path: { sessionId, mediaId: media.id },
        }),
      ),
    );
    setTracks(
      playbackResults.flatMap((result) => (result.error ? [] : [result.data])),
    );
    return evaluationResult.data;
  }, [sessionId]);

  useEffect(() => {
    let cancelled = false;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const pollEvaluation = async () => {
      try {
        const result = await getSessionEvaluation({
          client: platformClient,
          path: { sessionId },
        });
        if (cancelled) return;
        if (result.error) throw new Error(result.error.error.message);
        setEvaluationState(result.data);
        if (
          !['completed', 'failed'].includes(
            result.data.evaluation?.status ?? '',
          )
        ) {
          timeout = setTimeout(() => void pollEvaluation(), 2_000);
        }
      } catch (caught) {
        if (cancelled) return;
        setError(
          caught instanceof Error ? caught.message : t('review.couldNotUpdate'),
        );
      }
    };
    const initialize = async () => {
      try {
        const initialEvaluation = await load();
        if (cancelled) return;
        setLoading(false);
        setError(null);
        if (
          !['completed', 'failed'].includes(
            initialEvaluation.evaluation?.status ?? '',
          )
        ) {
          timeout = setTimeout(() => void pollEvaluation(), 2_000);
        }
      } catch (caught) {
        if (cancelled) return;
        setLoading(false);
        setError(
          caught instanceof Error ? caught.message : t('review.couldNotLoad'),
        );
      }
    };
    void initialize();
    return () => {
      cancelled = true;
      if (timeout) clearTimeout(timeout);
    };
  }, [load, sessionId, t]);

  const evaluation = evaluationState?.evaluation ?? null;

  if (loading) {
    return <ReviewPending title={t('review.loading')} />;
  }
  if (error) {
    return (
      <main className="review-shell">
        <a className="back-link" href="/">
          {t('common.backHome')}
        </a>
        <section className="card error-banner">{error}</section>
      </main>
    );
  }
  if (!evaluation || evaluation.status !== 'completed' || !session) {
    if (evaluation?.status === 'failed') {
      return (
        <main className="review-shell">
          <a className="back-link" href="/">
            {t('common.backHome')}
          </a>
          <section className="card">
            <p className="eyebrow">{t('review.label')}</p>
            <h1>{t('review.failedTitle')}</h1>
            <p>{evaluation.failureMessage ?? t('review.tryLater')}</p>
          </section>
        </main>
      );
    }
    return <ReviewPending title={t('review.preparing')} />;
  }

  return (
    <CompletedReview
      evaluation={evaluation}
      session={session}
      sessionId={sessionId}
      tracks={tracks}
    />
  );
}

function ReviewPending({ title }: { title: string }) {
  const { t } = useLearnerLanguage();
  return (
    <main className="review-shell">
      <a className="back-link" href="/">
        {t('common.backHome')}
      </a>
      <section className="card review-pending">
        <span className="spinner large" aria-hidden="true" />
        <div>
          <p className="eyebrow">{t('review.label')}</p>
          <h1>{title}</h1>
          <p>{t('review.pendingDescription')}</p>
        </div>
      </section>
    </main>
  );
}

function CompletedReview({
  evaluation,
  session,
  sessionId,
  tracks,
}: {
  evaluation: Evaluation;
  session: Session;
  sessionId: string;
  tracks: MediaPlayback[];
}) {
  const { t } = useLearnerLanguage();
  const isWritten = session.conversationMode === 'text';
  const writtenFindings = evaluation.writtenFindings ?? [];
  const timelineEndMs = Math.max(
    1,
    ...evaluation.transcript.map(({ endMs }) => endMs),
    ...session.turns.map(({ endedAtMs }) => endedAtMs),
  );
  const playback = useConversationPlayback(tracks, timelineEndMs);
  const observations = useMemo(
    () =>
      [...evaluation.observations].sort(
        (left, right) =>
          Number(right.recommendedForReview) -
            Number(left.recommendedForReview) ||
          (left.priorityRank ?? 99) - (right.priorityRank ?? 99) ||
          observationStart(left) - observationStart(right),
      ),
    [evaluation.observations],
  );
  const defaultSegment =
    evaluation.transcript.find((segment) =>
      observations.some(
        (observation) =>
          observation.recommendedForReview &&
          observationMatchesSegment(observation, segment),
      ),
    ) ??
    evaluation.transcript.find(({ speaker }) => speaker === 'learner') ??
    evaluation.transcript[0] ??
    null;
  const [selectedSegmentId, setSelectedSegmentId] = useState(
    defaultSegment?.id ?? null,
  );
  const selectedSegment =
    evaluation.transcript.find(({ id }) => id === selectedSegmentId) ?? null;
  const transcriptItemRefs = useRef(new Map<string, HTMLLIElement>());
  const scrollToTranscript = useCallback(
    (timestampMs: number, preferredSegmentId?: string) => {
      const segment =
        evaluation.transcript.find(({ id }) => id === preferredSegmentId) ??
        evaluation.transcript.find(
          ({ startMs, endMs }) =>
            timestampMs >= startMs && timestampMs <= endMs,
        ) ??
        evaluation.transcript.reduce<Segment | null>((closest, candidate) => {
          if (!closest) return candidate;
          return Math.abs(candidate.startMs - timestampMs) <
            Math.abs(closest.startMs - timestampMs)
            ? candidate
            : closest;
        }, null);
      if (!segment) return;
      requestAnimationFrame(() => {
        transcriptItemRefs.current.get(segment.id)?.scrollIntoView({
          behavior: 'smooth',
          block: 'center',
        });
      });
    },
    [evaluation.transcript],
  );
  const observationsByTurn = useMemo(() => {
    const result = new Map<string, Observation[]>();
    for (const observation of observations) {
      const turnId = evidenceTurnId(observation);
      if (!turnId) continue;
      result.set(turnId, [...(result.get(turnId) ?? []), observation]);
    }
    return result;
  }, [observations]);
  const simpleFindings = (evaluation.simpleFindings ?? []).filter(
    (finding) => finding.status !== 'not_an_error',
  );
  const recommended = observations.filter(
    ({ recommendedForReview }) => recommendedForReview,
  );

  return (
    <DictionaryProvider>
      <main className="review-shell">
        <a className="back-link" href="/">
          {t('common.backHome')}
        </a>
        <section className="review-summary">
          <div className="review-hero">
            <div>
              <p className="eyebrow">{t('review.label')}</p>
              <h1>{session.task.title}</h1>
              <p>{session.task.objective}</p>
            </div>
            <div className="review-score" aria-label={t('review.taskResult')}>
              <strong>
                {session.completedCriterionIds.length}/
                {session.task.criteria.length}
              </strong>
              <span>{t('review.taskGoalsCompleted')}</span>
            </div>
          </div>
          <div className="review-overview">
            <div>
              <h2>
                {recommended.length +
                  simpleFindings.length +
                  writtenFindings.length >
                0
                  ? t(
                      recommended.length +
                        simpleFindings.length +
                        writtenFindings.length ===
                        1
                        ? 'review.learningOpportunityOne'
                        : 'review.learningOpportunityMany',
                      {
                        count:
                          recommended.length +
                          simpleFindings.length +
                          writtenFindings.length,
                      },
                    )
                  : t('review.conversationComplete')}
              </h2>
              <p>
                {t(
                  isWritten
                    ? 'written.reviewInstructions'
                    : 'review.instructions',
                )}
              </p>
            </div>
            <div className="review-chips">
              {recommended.map((observation) => (
                <button
                  className="review-chip"
                  key={observation.id}
                  onClick={() => {
                    const segment = evaluation.transcript.find((item) =>
                      observationMatchesSegment(observation, item),
                    );
                    if (segment) setSelectedSegmentId(segment.id);
                    const seekMs = Math.max(
                      0,
                      observationStart(observation) - 750,
                    );
                    playback.seek(seekMs);
                    scrollToTranscript(seekMs, segment?.id);
                  }}
                >
                  {phenomenonLabel(observation, t)}
                </button>
              ))}
            </div>
          </div>
        </section>

        {!isWritten && (
          <section className="card conversation-player">
            <div className="compact-playback-controls">
              <button
                aria-label={
                  playback.playing
                    ? t('review.pauseConversation')
                    : t('review.playConversation')
                }
                className="playback-toggle"
                onClick={playback.playing ? playback.pause : playback.play}
                title={
                  playback.playing
                    ? t('review.pauseConversation')
                    : t('review.playConversation')
                }
              >
                {playback.playing ? <PauseIcon /> : <PlayIcon />}
              </button>
              <div className="timeline learner-timeline">
                <input
                  aria-label={t('review.position')}
                  type="range"
                  min={0}
                  max={playback.durationMs}
                  value={Math.min(playback.currentMs, playback.durationMs)}
                  onChange={(event) => {
                    const seekMs = Number(event.target.value);
                    playback.seek(seekMs);
                    scrollToTranscript(seekMs);
                  }}
                />
                <div className="timeline-markers">
                  {simpleFindings.map((finding) => (
                    <button
                      key={finding.id}
                      className="timeline-marker learning"
                      aria-label={`${finding.status}: ${finding.description}`}
                      data-tooltip={`${finding.status}: ${finding.description}`}
                      style={{
                        left: `${(finding.startMs / playback.durationMs) * 100}%`,
                      }}
                      onClick={() => {
                        const segment = evaluation.transcript.find(
                          (s) =>
                            s.turnId !== null &&
                            finding.turnIds.includes(s.turnId),
                        );
                        if (segment) setSelectedSegmentId(segment.id);
                        playback.seek(finding.startMs);
                        scrollToTranscript(finding.startMs, segment?.id);
                      }}
                    />
                  ))}
                  {observations.map((observation) => (
                    <button
                      aria-label={t('review.jumpTo', {
                        label: phenomenonLabel(observation, t),
                      })}
                      className={`timeline-marker learning ${
                        selectedSegment &&
                        observationMatchesSegment(observation, selectedSegment)
                          ? 'selected'
                          : ''
                      }`}
                      data-tooltip={phenomenonLabel(observation, t)}
                      key={observation.id}
                      onClick={() => {
                        const segment = evaluation.transcript.find((item) =>
                          observationMatchesSegment(observation, item),
                        );
                        if (segment) setSelectedSegmentId(segment.id);
                        const seekMs = observationStart(observation);
                        playback.seek(seekMs);
                        scrollToTranscript(seekMs, segment?.id);
                      }}
                      style={{
                        left: `${(observationStart(observation) / playback.durationMs) * 100}%`,
                      }}
                    />
                  ))}
                </div>
                <div className="timeline-time">
                  <span>{formatTime(playback.currentMs)}</span>
                  <span>{formatTime(playback.durationMs)}</span>
                </div>
              </div>
            </div>
            {playback.playbackError ? (
              <p className="error-banner">{playback.playbackError}</p>
            ) : null}
            {tracks.length === 0 ? (
              <p className="muted">{t('review.audioUnavailable')}</p>
            ) : null}
            {tracks.map((track) => (
              <audio
                key={track.media.id}
                preload="metadata"
                ref={(element) =>
                  playback.registerAudio(track.media.id, element)
                }
                src={track.playback.url}
              />
            ))}
          </section>
        )}

        {writtenFindings.length > 0 && (
          <section className="card written-findings">
            <h2>{t('written.feedback')}</h2>
            {writtenFindings.map((finding) => (
              <aside key={finding.id} className="learning-note">
                <button
                  className="secondary"
                  onClick={() => {
                    const segment = evaluation.transcript.find(
                      (s) => s.turnId === finding.turnId,
                    );
                    if (segment) {
                      setSelectedSegmentId(segment.id);
                      scrollToTranscript(segment.startMs, segment.id);
                    }
                  }}
                >
                  {t('written.viewMessage')}
                </button>
                <WrittenFindingNote finding={finding} />
              </aside>
            ))}
          </section>
        )}
        {simpleFindings.length > 0 ? (
          <section className="card">
            <h2>Learning opportunities</h2>
            <p>
              Uncertain findings are included while this evaluator is being
              developed.
            </p>
            {simpleFindings.map((finding) => (
              <aside className="learning-note" key={finding.id}>
                <div className="learning-note-heading">
                  <strong>
                    {finding.status === 'uncertain'
                      ? 'Uncertain'
                      : 'Supported finding'}
                  </strong>
                  <button
                    onClick={() => {
                      const segment = evaluation.transcript.find(
                        (s) =>
                          s.turnId !== null &&
                          finding.turnIds.includes(s.turnId),
                      );
                      if (segment) setSelectedSegmentId(segment.id);
                      playback.playFrom(finding.startMs);
                      scrollToTranscript(finding.startMs, segment?.id);
                    }}
                  >
                    Listen · {formatTime(finding.startMs)}
                  </button>
                </div>
                <p>
                  <span>{finding.evidence}</span>
                </p>
                <p>{finding.description}</p>
                {finding.status === 'uncertain' ? (
                  <p>
                    <strong>Why uncertain:</strong> {finding.reason}
                  </p>
                ) : null}
                {finding.candidates.length > 0 ? (
                  <details>
                    <summary>Evidence from the evaluators</summary>
                    {finding.candidates.map((candidate) => (
                      <p key={candidate.id}>
                        <strong>
                          {candidate.source === 'audio'
                            ? 'Heard in audio'
                            : 'Transcript'}
                          :
                        </strong>{' '}
                        <q>{candidate.evidence}</q> — {candidate.description}
                        {candidate.uncertainty
                          ? ` (${candidate.uncertainty})`
                          : ''}
                      </p>
                    ))}
                  </details>
                ) : null}
              </aside>
            ))}
          </section>
        ) : null}
        <div className="review-columns">
          <section className="card learner-transcript">
            <a href="/dictionary">Your dictionary →</a>
            <p>
              Select a word to see your notes. Enable “Select multiple words” to
              save a phrase or separated words.
            </p>
            <p className="eyebrow">{t('review.transcript')}</p>
            <ol>
              {evaluation.transcript.map((segment) => {
                const segmentObservations = segment.turnId
                  ? (observationsByTurn.get(segment.turnId) ?? [])
                  : observations.filter((observation) =>
                      overlapsObservation(segment, observation),
                    );
                const active =
                  !isWritten &&
                  playback.currentMs >= segment.startMs &&
                  playback.currentMs <= segment.endMs;
                return (
                  <li
                    className={`${segment.speaker} ${active ? 'active-turn' : ''} ${segment.id === selectedSegmentId ? 'selected-for-tutor' : ''}`}
                    key={segment.id}
                    ref={(element) => {
                      if (element)
                        transcriptItemRefs.current.set(segment.id, element);
                      else transcriptItemRefs.current.delete(segment.id);
                    }}
                  >
                    {!isWritten && (
                      <button
                        className="transcript-time"
                        onClick={() => playback.playFrom(segment.startMs)}
                      >
                        {formatTime(segment.startMs)}
                      </button>
                    )}
                    <div>
                      <div className="transcript-turn-heading">
                        <span className="speaker-label">{segment.speaker}</span>
                        <button
                          className="ask-sentence-button"
                          onClick={() => setSelectedSegmentId(segment.id)}
                        >
                          {t('review.askTutor')}{' '}
                          <span aria-hidden="true">→</span>
                        </button>
                      </div>
                      <DictionaryText
                        text={segment.text}
                        language={session.task.targetLanguage}
                      />
                      {writtenFindings
                        .filter((f) => f.turnId === segment.turnId)
                        .map((f) => (
                          <aside className="learning-note" key={f.id}>
                            <WrittenFindingNote finding={f} />
                          </aside>
                        ))}
                      {simpleFindings
                        .filter((f) => f.turnIds[0] === segment.turnId)
                        .map((f) => (
                          <aside className="learning-note" key={f.id}>
                            <strong>
                              {f.status === 'uncertain' ? 'Uncertain: ' : ''}
                            </strong>
                            {f.description}
                            {f.status === 'uncertain' ? (
                              <p>{f.reason}</p>
                            ) : null}
                          </aside>
                        ))}
                      {segment.speaker === 'learner'
                        ? segmentObservations.map((observation) => (
                            <ObservationCard
                              key={observation.id}
                              observation={observation}
                            />
                          ))
                        : null}
                    </div>
                  </li>
                );
              })}
            </ol>
          </section>

          <TutorPanel segment={selectedSegment} sessionId={sessionId} />
        </div>
      </main>
    </DictionaryProvider>
  );
}

function WrittenFindingNote({
  finding,
}: {
  finding: NonNullable<Evaluation['writtenFindings']>[number];
}) {
  const { t } = useLearnerLanguage();
  return (
    <>
      <blockquote>{finding.quote}</blockquote>
      <p>
        {finding.status === 'uncertain' && (
          <strong>{t('written.uncertain')}: </strong>
        )}
        {finding.explanation}
      </p>
      {finding.suggestedCorrection && (
        <p>
          <strong>{t('written.correction')}: </strong>
          {finding.suggestedCorrection}
        </p>
      )}
      {finding.status === 'uncertain' && (
        <p className="muted">{finding.reason}</p>
      )}
    </>
  );
}

function PlayIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24">
      <path d="M8 5v14l11-7z" fill="currentColor" />
    </svg>
  );
}

function PauseIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24">
      <path d="M6 5h4v14H6zM14 5h4v14h-4z" fill="currentColor" />
    </svg>
  );
}

function SendIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24">
      <path d="m4 4 17 8-17 8 3-7 8-1-8-1-3-7Z" fill="currentColor" />
    </svg>
  );
}

function ObservationCard({ observation }: { observation: Observation }) {
  const { t } = useLearnerLanguage();
  return (
    <aside className="learning-note">
      <div className="learning-note-heading">
        <span>{phenomenonLabel(observation, t)}</span>
        {observation.recommendedForReview ? (
          <strong>{t('review.focus')}</strong>
        ) : null}
      </div>
      {observation.observedForm ? (
        <p>
          {t('review.youSaid')} <q>{observation.observedForm}</q>
        </p>
      ) : null}
      {observation.expectedForm ? (
        <p>
          {t('review.alternative')} <q>{observation.expectedForm}</q>
        </p>
      ) : null}
      <p>{observation.explanation}</p>
    </aside>
  );
}

function TutorPanel({
  segment,
  sessionId,
}: {
  segment: Segment | null;
  sessionId: string;
}) {
  const { t } = useLearnerLanguage();
  const [messagesBySegment, setMessagesBySegment] = useState<
    Record<string, TutorMessage[]>
  >({});
  const [question, setQuestion] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const messages = segment ? (messagesBySegment[segment.id] ?? []) : [];

  const send = async (event?: FormEvent) => {
    event?.preventDefault();
    if (!segment || !question.trim() || sending) return;
    const nextMessages: TutorMessage[] = [
      ...messages,
      { role: 'user', content: question.trim() },
    ];
    setMessagesBySegment((current) => ({
      ...current,
      [segment.id]: nextMessages,
    }));
    setQuestion('');
    setSending(true);
    setError(null);
    const result = await askEvaluationTutor({
      client: platformClient,
      path: { sessionId },
      body: { segmentId: segment.id, messages: nextMessages },
    });
    setSending(false);
    if (result.error) {
      setError(
        result.error.error.code === 'invalid_request'
          ? t('review.tutorTooLong')
          : t('review.tutorUnavailable'),
      );
      return;
    }
    setMessagesBySegment((current) => ({
      ...current,
      [segment.id]: [
        ...(current[segment.id] ?? nextMessages),
        { role: 'assistant', content: result.data.answer },
      ],
    }));
  };

  return (
    <section className="card tutor-panel">
      <p className="eyebrow">{t('review.askYourTutor')}</p>
      {segment ? (
        <p className="tutor-selected-sentence">
          {t('review.aboutSentence')} <q>{sentenceSnippet(segment.text)}</q>
        </p>
      ) : null}
      {!segment ? (
        <p>{t('review.chooseSentence')}</p>
      ) : (
        <>
          {messages.length > 0 ? (
            <ol className="tutor-messages" aria-live="polite">
              {messages.map((message, index) => (
                <li className={message.role} key={`${message.role}-${index}`}>
                  <span>
                    {message.role === 'user'
                      ? t('review.you')
                      : t('review.tutor')}
                  </span>
                  {message.role === 'assistant' ? (
                    <TutorMarkdown content={message.content} />
                  ) : (
                    <p>{message.content}</p>
                  )}
                </li>
              ))}
              {sending ? (
                <li className="assistant typing">
                  <span>{t('review.tutor')}</span>
                  <p>{t('review.thinking')}</p>
                </li>
              ) : null}
            </ol>
          ) : null}
          {error ? <p className="error-banner">{error}</p> : null}
          <form className="tutor-form" onSubmit={(event) => void send(event)}>
            <div className="tutor-input-shell">
              <textarea
                aria-label={t('review.questionLabel')}
                id="tutor-question"
                maxLength={2_000}
                onChange={(event) => setQuestion(event.target.value)}
                placeholder={t('review.questionPlaceholder')}
                rows={3}
                value={question}
              />
              <button
                aria-label={
                  sending ? t('review.tutorAnswering') : t('review.askTutor')
                }
                className="tutor-send-button"
                disabled={sending || !question.trim()}
                title={
                  sending ? t('review.tutorAnswering') : t('review.askTutor')
                }
                type="submit"
              >
                <SendIcon />
              </button>
            </div>
          </form>
        </>
      )}
    </section>
  );
}

function sentenceSnippet(text: string): string {
  const compact = text.replace(/\s+/g, ' ').trim();
  if (compact.length <= 54) return compact;
  const candidate = compact.slice(0, 54);
  const wordBoundary = candidate.lastIndexOf(' ');
  return `${candidate.slice(0, wordBoundary > 32 ? wordBoundary : 54).trimEnd()}…`;
}

function evidenceTurnId(observation: Observation): string | null {
  const value = observation.evidence[0]?.turnId;
  return typeof value === 'string' ? value : null;
}

function observationStart(observation: Observation): number {
  const value = observation.evidence[0]?.startMs;
  return typeof value === 'number' ? value : 0;
}

function observationEnd(observation: Observation): number {
  const value = observation.evidence[0]?.endMs;
  return typeof value === 'number' ? value : observationStart(observation);
}

function overlapsObservation(segment: Segment, observation: Observation) {
  return (
    observationStart(observation) <= segment.endMs &&
    observationEnd(observation) >= segment.startMs
  );
}

function observationMatchesSegment(
  observation: Observation,
  segment: Segment,
): boolean {
  const turnId = evidenceTurnId(observation);
  return turnId !== null && segment.turnId === turnId
    ? true
    : overlapsObservation(segment, observation);
}

function phenomenonLabel(observation: Observation, t: Translate): string {
  const phenomenon = observation.classification.phenomenon;
  if (phenomenon.status !== 'classified') {
    return observation.type === 'pragmatics'
      ? t('phenomenon.naturalPhrasing')
      : titleCase(observation.type);
  }
  const labels: Record<string, string> = {
    'syntax.word_order': t('phenomenon.wordOrder'),
    'morphosyntax.gender_realization': t('phenomenon.wordFormGender'),
    'pragmatics.communicative_function': t('phenomenon.situationPhrasing'),
  };
  return (
    labels[phenomenon.primaryId] ??
    titleCase(phenomenon.primaryId.split('.').at(-1) ?? observation.type)
  );
}

function titleCase(value: string) {
  return value
    .replaceAll('_', ' ')
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function formatTime(milliseconds: number): string {
  const totalSeconds = Math.max(0, Math.floor(milliseconds / 1_000));
  return `${Math.floor(totalSeconds / 60)}:${String(totalSeconds % 60).padStart(2, '0')}`;
}
