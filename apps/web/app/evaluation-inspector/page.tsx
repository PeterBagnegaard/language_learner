'use client';

import {
  createClient,
  getMediaPlayback,
  getSession,
  getSessionEvaluation,
  listSessions,
  listSessionMedia,
  type MediaPlayback,
  type Session,
  type SessionEvaluation,
  type Sessions,
} from '@language-learner/api-client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { EvaluationWorkbench } from './evaluation-workbench';

const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';
const platformClient = createClient({ baseUrl: apiUrl });

type Proposal = NonNullable<
  SessionEvaluation['evaluation']
>['proposals'][number];
type EvidenceSpan = {
  startMs: number;
  endMs: number;
  turnId: string | null;
  transcriptExcerpt: string | null;
};

export default function EvaluationInspector() {
  const [sessionId, setSessionId] = useState('');
  const [sessionOptions, setSessionOptions] = useState<Sessions['items']>([]);
  const [sessionOptionsLoading, setSessionOptionsLoading] = useState(true);
  const [session, setSession] = useState<Session | null>(null);
  const [evaluation, setEvaluation] = useState<SessionEvaluation | null>(null);
  const [tracks, setTracks] = useState<MediaPlayback[]>([]);
  const [offsets, setOffsets] = useState<Record<string, number>>({});
  const [currentMs, setCurrentMs] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [showDiagnostics, setShowDiagnostics] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [playbackError, setPlaybackError] = useState<string | null>(null);
  const audioRefs = useRef(new Map<string, HTMLAudioElement>());
  const animationRef = useRef<number | null>(null);
  const playOriginRef = useRef({ timelineMs: 0, wallMs: 0 });
  const queryLoadedRef = useRef(false);

  useEffect(() => {
    void listSessions({ client: platformClient }).then((result) => {
      setSessionOptionsLoading(false);
      if (result.error) {
        setError(result.error.error.message);
        return;
      }
      setSessionOptions(result.data.items);
    });
  }, []);

  const durationMs = useMemo(
    () =>
      Math.max(
        1,
        ...tracks.map(
          ({ media }) =>
            (offsets[media.id] ?? media.timelineStartMs ?? 0) +
            (media.durationMs ?? 0),
        ),
        ...(session?.turns.map(({ endedAtMs }) => endedAtMs) ?? []),
      ),
    [offsets, session, tracks],
  );

  const reportPlaybackError = useCallback((message: string) => {
    setPlaybackError(message);
    setPlaying(false);
    if (animationRef.current !== null) {
      cancelAnimationFrame(animationRef.current);
      animationRef.current = null;
    }
    for (const audio of audioRefs.current.values()) audio.pause();
  }, []);

  const syncTracks = useCallback(
    (timelineMs: number, shouldPlay: boolean, forceSeek = false) => {
      for (const track of tracks) {
        const audio = audioRefs.current.get(track.media.id);
        if (!audio) continue;
        const offset = offsets[track.media.id] ?? 0;
        const localSeconds = (timelineMs - offset) / 1_000;
        const playable =
          localSeconds >= 0 &&
          (track.media.durationMs === null ||
            localSeconds * 1_000 < track.media.durationMs);
        if (!playable) {
          audio.pause();
          continue;
        }
        const driftSeconds = Math.abs(audio.currentTime - localSeconds);
        const startingAfterOffset =
          shouldPlay && audio.paused && driftSeconds > 0.5;
        // Do not continuously seek a playing element to the animation clock.
        // WebKit applies those corrections as audible stop/start cycles.
        if (forceSeek || startingAfterOffset) {
          audio.currentTime = localSeconds;
        }
        if (shouldPlay && audio.paused) {
          void audio.play().catch((caught: unknown) => {
            const detail = caught instanceof Error ? `: ${caught.message}` : '';
            reportPlaybackError(
              `Could not play the ${track.media.trackKind.replace('_', ' ')} track${detail}`,
            );
          });
        }
        if (!shouldPlay && !audio.paused) audio.pause();
      }
    },
    [offsets, reportPlaybackError, tracks],
  );

  const playbackClockMs = useCallback((): number | null => {
    for (const track of tracks) {
      const audio = audioRefs.current.get(track.media.id);
      if (!audio || audio.paused || audio.ended) continue;
      return (offsets[track.media.id] ?? 0) + audio.currentTime * 1_000;
    }
    return null;
  }, [offsets, tracks]);

  const pause = useCallback(() => {
    setPlaying(false);
    if (animationRef.current !== null) {
      cancelAnimationFrame(animationRef.current);
      animationRef.current = null;
    }
    syncTracks(currentMs, false);
  }, [currentMs, syncTracks]);

  const seek = useCallback(
    (nextMs: number) => {
      const bounded = Math.max(0, Math.min(durationMs, nextMs));
      setCurrentMs(bounded);
      playOriginRef.current = {
        timelineMs: bounded,
        wallMs: performance.now(),
      };
      syncTracks(bounded, playing, true);
    },
    [durationMs, playing, syncTracks],
  );

  const play = useCallback(() => {
    setPlaybackError(null);
    const start = currentMs >= durationMs ? 0 : currentMs;
    playOriginRef.current = {
      timelineMs: start,
      wallMs: performance.now(),
    };
    setCurrentMs(start);
    setPlaying(true);
    syncTracks(start, true, true);

    const frame = () => {
      const next =
        playbackClockMs() ??
        playOriginRef.current.timelineMs +
          (performance.now() - playOriginRef.current.wallMs);
      if (next >= durationMs) {
        setCurrentMs(durationMs);
        setPlaying(false);
        syncTracks(durationMs, false);
        animationRef.current = null;
        return;
      }
      setCurrentMs(next);
      syncTracks(next, true);
      animationRef.current = requestAnimationFrame(frame);
    };
    animationRef.current = requestAnimationFrame(frame);
  }, [currentMs, durationMs, playbackClockMs, syncTracks]);

  useEffect(
    () => () => {
      if (animationRef.current !== null) {
        cancelAnimationFrame(animationRef.current);
      }
      for (const audio of audioRefs.current.values()) audio.pause();
    },
    [],
  );

  const load = useCallback(
    async (requestedSessionId?: string) => {
      const id = (requestedSessionId ?? sessionId).trim();
      if (!id) return;
      pause();
      setLoading(true);
      setError(null);
      setPlaybackError(null);
      try {
        const [sessionResult, evaluationResult, mediaResult] =
          await Promise.all([
            getSession({ client: platformClient, path: { sessionId: id } }),
            getSessionEvaluation({
              client: platformClient,
              path: { sessionId: id },
            }),
            listSessionMedia({
              client: platformClient,
              path: { sessionId: id },
            }),
          ]);
        if (sessionResult.error)
          throw new Error(sessionResult.error.error.message);
        if (evaluationResult.error)
          throw new Error(evaluationResult.error.error.message);
        if (mediaResult.error) throw new Error(mediaResult.error.error.message);

        const playable = mediaResult.data.items.filter(
          ({ status }) => status === 'available',
        );
        const playbackResults = await Promise.all(
          playable.map((media) =>
            getMediaPlayback({
              client: platformClient,
              path: { sessionId: id, mediaId: media.id },
            }),
          ),
        );
        const loadedTracks = playbackResults.flatMap((result) =>
          result.data ? [result.data] : [],
        );
        setSession(sessionResult.data);
        setEvaluation(evaluationResult.data);
        setTracks(loadedTracks);
        setOffsets(
          Object.fromEntries(
            loadedTracks.map(({ media }) => [
              media.id,
              media.timelineStartMs ?? 0,
            ]),
          ),
        );
        setCurrentMs(0);
        window.history.replaceState(null, '', `?sessionId=${id}`);
      } catch (caught) {
        setError(
          caught instanceof Error ? caught.message : 'Could not load session',
        );
        setSession(null);
        setEvaluation(null);
        setTracks([]);
      } finally {
        setLoading(false);
      }
    },
    [pause, sessionId],
  );

  useEffect(() => {
    if (queryLoadedRef.current) return;
    queryLoadedRef.current = true;
    const fromQuery = new URLSearchParams(window.location.search).get(
      'sessionId',
    );
    if (!fromQuery) return;
    setSessionId(fromQuery);
    void load(fromQuery);
  }, [load]);

  useEffect(() => {
    if (!session) return;
    const status = evaluation?.evaluation?.status;
    if (status === 'completed' || status === 'failed') return;
    const interval = window.setInterval(() => {
      void getSessionEvaluation({
        client: platformClient,
        path: { sessionId: session.id },
      }).then((result) => {
        if (result.data) setEvaluation(result.data);
      });
    }, 2_000);
    return () => window.clearInterval(interval);
  }, [evaluation?.evaluation?.status, session]);

  const proposals = useMemo(
    () =>
      (evaluation?.evaluation?.proposals ?? [])
        .filter(
          ({ disposition }) => showDiagnostics || disposition === 'accepted',
        )
        .map((proposal) => ({ proposal, span: evidenceSpan(proposal) }))
        .sort(
          (left, right) =>
            (left.span?.startMs ?? 0) - (right.span?.startMs ?? 0),
        ),
    [evaluation, showDiagnostics],
  );

  return (
    <main className="inspector">
      <section className="card">
        <p className="eyebrow">Annotated conversation</p>
        <h1>Evaluation inspector</h1>
        <p>
          Replay retained tracks against the shared session timeline and inspect
          every timestamped evaluator decision.
        </p>
        <form
          className="inspector-form"
          onSubmit={(event) => {
            event.preventDefault();
            void load();
          }}
        >
          <label>
            Session
            <select
              value={sessionId}
              disabled={sessionOptionsLoading}
              onChange={(event) => {
                const id = event.target.value;
                setSessionId(id);
                if (id) void load(id);
              }}
            >
              <option value="">
                {sessionOptionsLoading
                  ? 'Loading sessions…'
                  : sessionOptions.length === 0
                    ? 'No sessions available'
                    : 'Choose a session'}
              </option>
              {sessionOptions.map((option) => (
                <option value={option.id} key={option.id}>
                  {formatSessionOption(option)}
                </option>
              ))}
            </select>
          </label>
          <button disabled={loading || !sessionId}>
            {loading ? 'Loading…' : 'Load'}
          </button>
        </form>
        {error ? <p className="error-banner">{error}</p> : null}
      </section>

      {session ? (
        <>
          <section className="card session-summary">
            <div>
              <p className="eyebrow">{session.task.title}</p>
              <h2>{session.taskOutcome ?? session.status}</h2>
            </div>
            <div>
              <span>Session</span>
              <code>{session.id}</code>
            </div>
            <div>
              <span>Evaluation</span>
              <strong>
                {evaluation?.evaluation
                  ? `v${evaluation.evaluation.version} · ${evaluation.evaluation.status}`
                  : 'not run'}
              </strong>
            </div>
          </section>

          <section className="card playback-card">
            <div className="playback-heading">
              <div>
                <p className="eyebrow">Conversation timeline</p>
                <h2>
                  {formatTime(currentMs)} / {formatTime(durationMs)}
                </h2>
              </div>
              <button
                onClick={playing ? pause : play}
                disabled={tracks.length === 0}
              >
                {playing ? 'Pause' : 'Play conversation'}
              </button>
            </div>
            <div className="timeline">
              <input
                aria-label="Conversation position"
                type="range"
                min={0}
                max={durationMs}
                value={Math.round(currentMs)}
                onChange={(event) => seek(Number(event.target.value))}
              />
              <div className="timeline-markers" aria-label="Evaluation markers">
                {proposals.map(({ proposal, span }) =>
                  span ? (
                    <button
                      className={`timeline-marker ${proposal.disposition}`}
                      key={proposal.id}
                      style={{ left: `${(span.startMs / durationMs) * 100}%` }}
                      title={`${proposal.disposition}: ${proposal.utterance}`}
                      onClick={() => seek(Math.max(0, span.startMs - 750))}
                    />
                  ) : null,
                )}
              </div>
            </div>
            {playbackError ? (
              <p className="error-banner">{playbackError}</p>
            ) : null}
            {tracks.length === 0 ? (
              <p>
                No retained audio is available. Transcript review still works.
              </p>
            ) : (
              <div className="track-list">
                {tracks.map((track) => (
                  <div className="track" key={track.media.id}>
                    <audio
                      preload="metadata"
                      src={track.playback.url}
                      onError={(event) => {
                        const mediaError = event.currentTarget.error;
                        reportPlaybackError(
                          `Could not load the ${track.media.trackKind.replace('_', ' ')} track${mediaError?.message ? `: ${mediaError.message}` : ''}`,
                        );
                      }}
                      ref={(element) => {
                        if (element)
                          audioRefs.current.set(track.media.id, element);
                        else audioRefs.current.delete(track.media.id);
                      }}
                    />
                    <strong>{track.media.trackKind.replace('_', ' ')}</strong>
                    <span>
                      {track.playback.mediaType}
                      {track.playback.normalized ? ' playback derivative' : ''}
                    </span>
                    <span>{formatAlignment(track.media)}</span>
                    <label>
                      Offset
                      <input
                        type="number"
                        step={100}
                        value={offsets[track.media.id] ?? 0}
                        onChange={(event) => {
                          pause();
                          setOffsets((current) => ({
                            ...current,
                            [track.media.id]: Number(event.target.value),
                          }));
                        }}
                      />
                      ms
                    </label>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="inspector-columns">
            <section className="card transcript-panel">
              <p className="eyebrow">Timestamped transcript</p>
              <h2>Conversation</h2>
              <ol>
                {[...session.turns]
                  .sort((left, right) => left.startedAtMs - right.startedAtMs)
                  .map((turn) => {
                    const evaluated = evaluation?.evaluation?.transcript.find(
                      ({ turnId }) => turnId === turn.id,
                    );
                    const active =
                      currentMs >= turn.startedAtMs &&
                      currentMs <= turn.endedAtMs;
                    return (
                      <li className={active ? 'active-turn' : ''} key={turn.id}>
                        <button onClick={() => seek(turn.startedAtMs)}>
                          {formatTime(turn.startedAtMs)}
                        </button>
                        <div>
                          <strong>{turn.speaker}</strong>
                          <p>{turn.liveTranscript}</p>
                          {evaluated &&
                          evaluated.text !== turn.liveTranscript ? (
                            <small>
                              Evaluation transcript: {evaluated.text}
                            </small>
                          ) : null}
                        </div>
                      </li>
                    );
                  })}
              </ol>
            </section>

            <section className="card proposal-panel">
              <div className="proposal-heading">
                <div>
                  <p className="eyebrow">Structured evidence</p>
                  <h2>Utterance findings</h2>
                </div>
                <label>
                  <input
                    type="checkbox"
                    checked={showDiagnostics}
                    onChange={(event) =>
                      setShowDiagnostics(event.target.checked)
                    }
                  />
                  Diagnostics
                </label>
              </div>
              {proposals.length === 0 ? <p>No findings to show.</p> : null}
              <ol>
                {proposals.map(({ proposal, span }) => (
                  <li
                    className={`proposal ${proposal.disposition}`}
                    key={proposal.id}
                  >
                    <button
                      className="proposal-time"
                      onClick={() =>
                        seek(Math.max(0, (span?.startMs ?? 0) - 750))
                      }
                    >
                      {formatTime(span?.startMs ?? 0)}
                    </button>
                    <div>
                      <div className="proposal-meta">
                        <span>{proposal.disposition}</span>
                        <span>{proposal.assessment.replaceAll('_', ' ')}</span>
                        <span>{Math.round(proposal.confidence * 100)}%</span>
                      </div>
                      <h3>“{proposal.utterance}”</h3>
                      {proposal.intendedMeaning ? (
                        <p>Intended meaning: {proposal.intendedMeaning}</p>
                      ) : null}
                      <p>{proposal.explanation}</p>
                      <ul>
                        {(proposal.annotations.length > 0
                          ? proposal.annotations
                          : [
                              {
                                id: proposal.id,
                                type: proposal.type,
                                classification: proposal.classification,
                                explanation: proposal.explanation,
                                confidence: proposal.confidence,
                              },
                            ]
                        ).map((annotation) => (
                          <li key={annotation.id}>
                            <code>
                              {classificationLabel(
                                annotation.classification.phenomenon,
                              )}
                            </code>{' '}
                            · {annotation.type} ·{' '}
                            {Math.round(annotation.confidence * 100)}%
                            <p>{annotation.explanation}</p>
                          </li>
                        ))}
                      </ul>
                      <small>{proposal.dispositionReason}</small>
                      {span?.transcriptExcerpt ? (
                        <blockquote>{span.transcriptExcerpt}</blockquote>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ol>
            </section>
          </section>
          {evaluation ? (
            <EvaluationWorkbench
              sessionId={session.id}
              evaluation={evaluation}
              onSelectEvaluation={setEvaluation}
              onSeek={seek}
            />
          ) : null}
        </>
      ) : null}
    </main>
  );
}

function classificationLabel(
  phenomenon: Proposal['classification']['phenomenon'],
): string {
  if (phenomenon.status === 'classified') return phenomenon.primaryId;
  if (phenomenon.status === 'ambiguous') {
    return `ambiguous: ${phenomenon.candidateIds.join(' / ')}`;
  }
  return 'unclassified';
}

function evidenceSpan(proposal: Proposal): EvidenceSpan | null {
  const value = proposal.evidence[0];
  if (!value) return null;
  const startMs = value.startMs;
  const endMs = value.endMs;
  if (typeof startMs !== 'number' || typeof endMs !== 'number') return null;
  return {
    startMs,
    endMs,
    turnId: typeof value.turnId === 'string' ? value.turnId : null,
    transcriptExcerpt:
      typeof value.transcriptExcerpt === 'string'
        ? value.transcriptExcerpt
        : null,
  };
}

function formatTime(milliseconds: number): string {
  const totalSeconds = Math.max(0, Math.floor(milliseconds / 1_000));
  return `${Math.floor(totalSeconds / 60)}:${String(totalSeconds % 60).padStart(2, '0')}`;
}

function formatSessionOption(session: Sessions['items'][number]): string {
  const timestamp = session.endedAt ?? session.startedAt ?? session.createdAt;
  const date = new Date(timestamp).toLocaleString(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
  return `${date} · ${session.taskTitle} · ${session.taskOutcome ?? session.status} · ${session.id.slice(0, 8)}`;
}

function formatAlignment(media: MediaPlayback['media']): string {
  if (media.timelineAlignment === 'unknown') return 'alignment unknown';
  const method = media.timelineAlignmentMethod
    ?.replaceAll('_', ' ')
    .replace('legacy client clock', 'legacy clock');
  const uncertainty =
    media.timelineUncertaintyMs === null
      ? ''
      : ` · ±${media.timelineUncertaintyMs} ms`;
  return `${media.timelineAlignment} alignment${method ? ` · ${method}` : ''}${uncertainty}`;
}
