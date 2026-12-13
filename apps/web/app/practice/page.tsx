'use client';

import {
  addSessionTurn,
  createClient,
  createMediaUpload,
  createRealtimeConnection,
  createSession as createSessionRequest,
  endSession,
  finalizeMediaUpload,
  getSessionEvaluation,
  listTasks,
  submitRealtimeToolCall,
  type Session,
  type SessionEvaluation,
  type Task,
} from '@language-learner/api-client';
import {
  buildOpenAIRealtimeTranscriptionPrompt,
  describeRealtimeDiagnostic,
  describeRealtimeEvent,
  OpenAIRealtimeEvidenceCollector,
  OpenAIRealtimeResponseCoordinator,
  parseOpenAIRealtimeEvent,
  sendFunctionCallOutput,
  sendResponseCreate,
  shouldEndAfterRealtimeClosingResponse,
  type RealtimeEvidenceAction,
  type RealtimeDiagnostic,
} from '@language-learner/openai-realtime';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { WrittenPractice } from './written-practice';
import { useLearnerLanguage } from '../i18n/learner-language-provider';
import {
  DictionaryProvider,
  DictionaryText,
} from '../dictionary/dictionary-ui';
import { TaskKeywords } from '../task-keywords/keyword-box';
import { webRecordingAlignment } from '../recording-alignment';

const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';
const platformClient = createClient({ baseUrl: apiUrl });

type ConnectionStatus =
  | 'idle'
  | 'connecting'
  | 'connected'
  | 'ending'
  | 'ended'
  | 'failed';

type Recording = {
  kind: 'learner_audio' | 'tutor_audio';
  recorder: MediaRecorder;
  chunks: Blob[];
  requestedAt: number;
  confirmedAt: number | null;
};

export default function PracticePage() {
  const { t } = useLearnerLanguage();
  const [mode, setMode] = useState<'speech' | 'text'>('speech');
  const [initialSessionId, setInitialSessionId] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [locked, setLocked] = useState(false);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    setInitialSessionId(params.get('sessionId'));
    if (params.get('mode') === 'write' || params.has('sessionId'))
      setMode('text');
    setReady(true);
  }, []);
  const chooseMode = (next: 'speech' | 'text') => {
    if (locked || next === mode) return;
    setMode(next);
    setInitialSessionId(null);
    const url = new URL(window.location.href);
    url.searchParams.delete('sessionId');
    if (next === 'text') url.searchParams.set('mode', 'write');
    else url.searchParams.delete('mode');
    window.history.replaceState(null, '', url);
  };
  const modeSelector = (
    <fieldset className="practice-mode" disabled={locked}>
      <legend>{t('written.mode')}</legend>
      <div className="controls">
        {(['speech', 'text'] as const).map((item) => (
          <button
            type="button"
            key={item}
            className={mode === item ? '' : 'secondary'}
            aria-pressed={mode === item}
            onClick={() => chooseMode(item)}
          >
            {t(item === 'speech' ? 'written.speak' : 'written.write')}
          </button>
        ))}
      </div>
    </fieldset>
  );
  if (!ready) return null;
  return mode === 'text' ? (
    <WrittenPractice
      modeSelector={modeSelector}
      initialSessionId={initialSessionId}
      onLockedChange={setLocked}
    />
  ) : (
    <SpeechPractice modeSelector={modeSelector} onLockedChange={setLocked} />
  );
}

function SpeechPractice({
  modeSelector,
  onLockedChange,
}: {
  modeSelector: ReactNode;
  onLockedChange: (locked: boolean) => void;
}) {
  const { learner, language, t } = useLearnerLanguage();
  const [status, setStatus] = useState<ConnectionStatus>('idle');
  useEffect(() => {
    onLockedChange(['connecting', 'connected', 'ending'].includes(status));
  }, [status, onLockedChange]);
  const [conversationStarted, setConversationStarted] = useState(false);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [requestedTaskId, setRequestedTaskId] = useState<string | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [evaluation, setEvaluation] = useState<SessionEvaluation | null>(null);
  const [transcript, setTranscript] = useState<
    Array<{ id: string; speaker: 'learner' | 'tutor'; text: string }>
  >([]);
  const transcriptPanelRef = useRef<HTMLElement | null>(null);
  const peerRef = useRef<RTCPeerConnection | null>(null);
  const channelRef = useRef<RTCDataChannel | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const sessionIdRef = useRef<string | null>(null);
  const startedAtRef = useRef(0);
  const collectorRef = useRef(new OpenAIRealtimeEvidenceCollector());
  const responseCoordinatorRef = useRef(
    new OpenAIRealtimeResponseCoordinator(),
  );
  const processingRef = useRef<Promise<void>>(Promise.resolve());
  const pendingToolsRef = useRef<RealtimeEvidenceAction[]>([]);
  const learnerTurnPersistedRef = useRef(false);
  const completionRequestedRef = useRef(false);
  const closingResponseIdsRef = useRef(new Set<string>());
  const finishingRef = useRef(false);
  const recordingsRef = useRef<Recording[]>([]);

  useEffect(() => {
    setRequestedTaskId(
      new URLSearchParams(window.location.search).get('taskId'),
    );
  }, []);

  useEffect(() => {
    if (
      !session ||
      !['awaiting_evaluation', 'evaluating', 'review_ready'].includes(
        session.status,
      )
    ) {
      return;
    }
    let cancelled = false;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const poll = async () => {
      const result = await getSessionEvaluation({
        client: platformClient,
        path: { sessionId: session.id },
      });
      if (cancelled) return;
      if (!result.error) {
        setEvaluation(result.data);
        if (
          result.data.evaluation?.status === 'completed' ||
          result.data.evaluation?.status === 'failed'
        ) {
          return;
        }
      }
      timeout = setTimeout(() => void poll(), 2_000);
    };
    void poll();
    return () => {
      cancelled = true;
      if (timeout) clearTimeout(timeout);
    };
  }, [session]);

  useEffect(() => {
    const panel = transcriptPanelRef.current;
    if (!panel) return;
    panel.scrollTo({
      top: panel.scrollHeight,
      behavior: transcript.length > 1 ? 'smooth' : 'auto',
    });
  }, [transcript]);

  const append = useCallback((message: string) => {
    console.info(`[practice] ${message}`);
  }, []);

  const recordRealtimeDiagnostic = useCallback(
    (diagnostic: RealtimeDiagnostic) => {
      const message = describeRealtimeDiagnostic(diagnostic);
      append(message);
    },
    [append],
  );

  const loadTasks = useCallback(async () => {
    const result = await listTasks({ client: platformClient });
    if (result.error) throw new Error(result.error.error.message);
    const compatible = learner
      ? result.data.items.filter(
          (task) =>
            task.primaryLanguage === learner.primaryLanguage &&
            task.targetLanguage === learner.targetLanguage,
        )
      : [];
    setTasks(compatible);
    return compatible;
  }, [learner]);

  useEffect(() => {
    if (learner) void loadTasks();
  }, [learner, loadTasks]);

  const persistTurn = useCallback(
    async (
      action: Extract<RealtimeEvidenceAction, { type: 'turn_completed' }>,
    ) => {
      const sessionId = sessionIdRef.current;
      if (!sessionId) return;
      const turnId = crypto.randomUUID();
      const result = await addSessionTurn({
        client: platformClient,
        path: { sessionId },
        body: {
          id: turnId,
          speaker: action.turn.speaker,
          startedAtMs: action.turn.startedAtMs,
          endedAtMs: Math.max(action.turn.startedAtMs, action.turn.endedAtMs),
          detectedLanguage: null,
          liveTranscript: action.turn.transcript,
          evaluationTranscript: null,
          audioReferenceId: null,
          metadata: {
            ...action.turn.metadata,
            provider: 'openai',
            providerEventId: action.turn.providerEventId,
            providerItemId: action.turn.providerItemId,
          },
        },
      });
      if (result.error) throw new Error(result.error.error.message);
      setSession(result.data);
      setTranscript((current) => [
        ...current,
        {
          id: turnId,
          speaker: action.turn.speaker,
          text: action.turn.transcript,
        },
      ]);
      append(`${action.turn.speaker} turn persisted`);
      if (action.turn.speaker === 'learner') {
        learnerTurnPersistedRef.current = true;
      }
    },
    [append],
  );

  const submitTool = useCallback(
    async (action: Extract<RealtimeEvidenceAction, { type: 'tool_call' }>) => {
      const sessionId = sessionIdRef.current;
      const channel = channelRef.current;
      if (!sessionId || !channel) return;
      let argumentsValue: unknown;
      try {
        argumentsValue = JSON.parse(action.call.argumentsJson);
      } catch {
        sendFunctionCallOutput(channel, action.call.callId, {
          accepted: false,
          error: 'Tool arguments were not valid JSON',
        });
        const next = responseCoordinatorRef.current.toolOutputSubmitted(
          action.call.callId,
        );
        if (next.type === 'create_response') sendResponseCreate(channel);
        return;
      }
      const result = await submitRealtimeToolCall({
        client: platformClient,
        path: { sessionId },
        body: {
          clientEventId: crypto.randomUUID(),
          providerCallId: action.call.callId,
          name: action.call.name as
            | 'mark_task_criterion_complete'
            | 'complete_task',
          arguments: argumentsValue,
        },
      });
      if (result.error) {
        sendFunctionCallOutput(channel, action.call.callId, {
          accepted: false,
          error: result.error.error.message,
        });
        const next = responseCoordinatorRef.current.toolOutputSubmitted(
          action.call.callId,
        );
        if (next.type === 'create_response') sendResponseCreate(channel);
        append(`Tool rejected: ${result.error.error.message}`);
        return;
      }
      completionRequestedRef.current ||= result.data.completionRequested;
      sendFunctionCallOutput(channel, action.call.callId, result.data);
      const next = responseCoordinatorRef.current.toolOutputSubmitted(
        action.call.callId,
      );
      if (next.type === 'create_response') sendResponseCreate(channel);
      append(`Recorded ${result.data.eventType}`);
    },
    [append],
  );

  const processEvidence = useCallback(
    async (action: RealtimeEvidenceAction) => {
      if (action.type === 'turn_completed') {
        await persistTurn(action);
        if (action.turn.speaker === 'learner') {
          const waiting = pendingToolsRef.current.splice(0);
          for (const tool of waiting) {
            if (tool.type === 'tool_call') await submitTool(tool);
          }
        }
        return;
      }
      if (!learnerTurnPersistedRef.current) {
        pendingToolsRef.current.push(action);
        append('Tool waiting for learner transcript evidence');
        return;
      }
      await submitTool(action);
    },
    [append, persistTurn, submitTool],
  );

  const beginRecording = useCallback(
    (stream: MediaStream, kind: Recording['kind']) => {
      if (typeof MediaRecorder === 'undefined') return;
      const preferred = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'];
      const mimeType = preferred.find((type) =>
        MediaRecorder.isTypeSupported(type),
      );
      const recorder = new MediaRecorder(
        stream,
        mimeType ? { mimeType } : undefined,
      );
      const recording: Recording = {
        kind,
        recorder,
        chunks: [],
        requestedAt: 0,
        confirmedAt: null,
      };
      recorder.onstart = () => {
        recording.confirmedAt = performance.now();
      };
      recorder.ondataavailable = ({ data }) => {
        if (data.size > 0) recording.chunks.push(data);
      };
      recording.requestedAt = performance.now();
      recorder.start(1_000);
      recordingsRef.current.push(recording);
    },
    [],
  );

  const uploadRecordings = useCallback(async () => {
    const sessionId = sessionIdRef.current;
    if (!sessionId) return;
    const recordings = recordingsRef.current.splice(0);
    for (const recording of recordings) {
      const blob = await stopRecording(recording);
      if (blob.size === 0) continue;
      try {
        const mediaType = blob.type.split(';')[0] || 'audio/webm';
        const created = await createMediaUpload({
          client: platformClient,
          path: { sessionId },
          body: { trackKind: recording.kind, mediaType },
        });
        if (created.error) throw new Error(created.error.error.message);
        const upload = await fetch(created.data.upload.url, {
          method: 'PUT',
          headers: created.data.upload.headers,
          body: blob,
        });
        if (!upload.ok)
          throw new Error(`Media upload failed (${upload.status})`);
        const checksumSha256 = await sha256(blob);
        const finalized = await finalizeMediaUpload({
          client: platformClient,
          path: { sessionId, mediaId: created.data.media.id },
          body: {
            byteLength: blob.size,
            durationMs: Math.round(performance.now() - recording.requestedAt),
            checksumSha256,
            ...webRecordingAlignment(
              startedAtRef.current,
              recording.requestedAt,
              recording.confirmedAt,
            ),
          },
        });
        if (finalized.error) throw new Error(finalized.error.error.message);
        append(`${recording.kind} recording finalized`);
      } catch (error) {
        append(
          `Recording unavailable: ${error instanceof Error ? error.message : 'unknown error'}`,
        );
      }
    }
  }, [append]);

  const closeRealtime = useCallback(() => {
    channelRef.current?.close();
    peerRef.current?.close();
    streamRef.current?.getTracks().forEach((track) => track.stop());
    if (audioRef.current) audioRef.current.srcObject = null;
    channelRef.current = null;
    peerRef.current = null;
    streamRef.current = null;
    audioRef.current = null;
  }, []);

  const finish = useCallback(
    async (reason: 'natural' | 'learner_exit' | 'failure') => {
      if (finishingRef.current) return;
      finishingRef.current = true;
      setStatus('ending');
      closeRealtime();
      await uploadRecordings();
      const sessionId = sessionIdRef.current;
      if (sessionId) {
        const result = await endSession({
          client: platformClient,
          path: { sessionId },
          body: { reason },
        });
        if (result.error) {
          append(`Session end failed: ${result.error.error.message}`);
          setStatus('failed');
          return;
        }
        setSession(result.data);
        append(`Session ended: ${result.data.taskOutcome ?? 'failed'}`);
      }
      sessionIdRef.current = null;
      setStatus('ended');
    },
    [append, closeRealtime, uploadRecordings],
  );

  const start = useCallback(async () => {
    setStatus('connecting');
    setConversationStarted(false);
    setTranscript([]);
    setSession(null);
    setEvaluation(null);
    collectorRef.current = new OpenAIRealtimeEvidenceCollector({
      onDiagnostic: recordRealtimeDiagnostic,
    });
    responseCoordinatorRef.current = new OpenAIRealtimeResponseCoordinator(
      recordRealtimeDiagnostic,
    );
    learnerTurnPersistedRef.current = false;
    completionRequestedRef.current = false;
    closingResponseIdsRef.current.clear();
    finishingRef.current = false;
    pendingToolsRef.current = [];
    recordingsRef.current = [];
    startedAtRef.current = 0;
    try {
      if (!learner) throw new Error(t('dashboard.unavailableTitle'));
      const availableTasks = tasks.length > 0 ? tasks : await loadTasks();
      const task =
        availableTasks.find(({ id }) => id === requestedTaskId) ??
        availableTasks[0];
      if (!task) throw new Error(t('practice.noTask'));
      collectorRef.current = new OpenAIRealtimeEvidenceCollector({
        transcriptionPrompt: buildOpenAIRealtimeTranscriptionPrompt({
          primaryLanguage: task.primaryLanguage,
          targetLanguage: task.targetLanguage,
        }),
        onDiagnostic: recordRealtimeDiagnostic,
      });
      const created = await createSessionRequest({
        client: platformClient,
        headers: { 'Idempotency-Key': crypto.randomUUID() },
        body: { taskId: task.id },
      });
      if (created.error) throw new Error(created.error.error.message);
      setSession(created.data);
      sessionIdRef.current = created.data.id;
      const connection = await createRealtimeConnection({
        client: platformClient,
        path: { sessionId: created.data.id },
      });
      if (connection.error) throw new Error(connection.error.error.message);

      const peer = new RTCPeerConnection();
      peerRef.current = peer;
      const remoteAudio = document.createElement('audio');
      remoteAudio.autoplay = true;
      audioRef.current = remoteAudio;
      peer.ontrack = (event) => {
        const remoteStream = event.streams[0] ?? null;
        remoteAudio.srcObject = remoteStream;
        if (remoteStream) beginRecording(remoteStream, 'tutor_audio');
        append('Tutor audio connected');
      };
      peer.onconnectionstatechange = () => {
        append(`Connection: ${peer.connectionState}`);
        if (peer.connectionState === 'connected') {
          startedAtRef.current ||= performance.now();
          setConversationStarted(true);
          setStatus('connected');
        }
        if (peer.connectionState === 'failed') setStatus('failed');
      };

      const localStream = await navigator.mediaDevices.getUserMedia({
        audio: true,
      });
      streamRef.current = localStream;
      beginRecording(localStream, 'learner_audio');
      for (const track of localStream.getTracks())
        peer.addTrack(track, localStream);

      const channel = peer.createDataChannel('oai-events');
      channelRef.current = channel;
      channel.onopen = () => append('Realtime event channel opened');
      channel.onmessage = (message) => {
        const event = parseOpenAIRealtimeEvent(message.data);
        if (!event) return;
        const responseAction = responseCoordinatorRef.current.observe(event);
        const label = describeRealtimeEvent(event);
        if (label) append(label);
        if (responseAction.type === 'create_response') {
          sendResponseCreate(channel);
        } else if (
          responseAction.type === 'response_finished' &&
          shouldEndAfterRealtimeClosingResponse(
            responseAction.response.status,
          ) &&
          completionRequestedRef.current
        ) {
          closingResponseIdsRef.current.add(responseAction.response.responseId);
        }
        const action = collectorRef.current.observe(
          event,
          Math.max(0, Math.round(performance.now() - startedAtRef.current)),
        );
        const eventResponseId =
          typeof event.response_id === 'string' ? event.response_id : null;
        const actionResponseId =
          action?.type === 'turn_completed' &&
          typeof action.turn.metadata.providerResponseId === 'string'
            ? action.turn.metadata.providerResponseId
            : null;
        const closingResponseId = [eventResponseId, actionResponseId].find(
          (responseId) =>
            responseId !== null &&
            closingResponseIdsRef.current.has(responseId) &&
            (event.type === 'output_audio_buffer.stopped' ||
              event.type === 'output_audio_buffer.cleared' ||
              actionResponseId === responseId),
        );
        if (closingResponseId) {
          closingResponseIdsRef.current.delete(closingResponseId);
        }
        if (action || closingResponseId) {
          processingRef.current = processingRef.current
            .then(async () => {
              if (action) await processEvidence(action);
              if (closingResponseId) await finish('natural');
            })
            .catch((error: unknown) =>
              append(
                error instanceof Error
                  ? error.message
                  : 'Evidence relay failed',
              ),
            );
        }
      };

      const offer = await peer.createOffer();
      await peer.setLocalDescription(offer);
      if (!offer.sdp) throw new Error('Browser did not create an SDP offer');
      const answer = await fetch('https://api.openai.com/v1/realtime/calls', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${connection.data.clientSecret}`,
          'Content-Type': 'application/sdp',
        },
        body: offer.sdp,
      });
      if (!answer.ok) throw new Error(await answer.text());
      await peer.setRemoteDescription({
        type: 'answer',
        sdp: await answer.text(),
      });
    } catch (error) {
      append(error instanceof Error ? error.message : 'Connection failed');
      closeRealtime();
      if (sessionIdRef.current) await finish('failure');
      else setStatus('failed');
    }
  }, [
    append,
    beginRecording,
    closeRealtime,
    finish,
    loadTasks,
    processEvidence,
    recordRealtimeDiagnostic,
    learner,
    requestedTaskId,
    t,
    tasks,
  ]);

  const activeTask =
    tasks.find(({ id }) => id === requestedTaskId) ?? tasks[0] ?? null;
  const displayedTask = session?.task ?? activeTask;
  const completedCriterionIds = new Set(session?.completedCriterionIds ?? []);
  const targetLanguage = learner
    ? displayLanguage(learner.targetLanguage, language)
    : '';
  const primaryLanguage = learner
    ? displayLanguage(learner.primaryLanguage, language)
    : '';
  const waitingForConversation = !conversationStarted;
  const showStart = ['idle', 'connecting', 'ended', 'failed'].includes(status);
  const showLeave =
    conversationStarted && ['connected', 'ending', 'ended'].includes(status);

  const leaveTask = useCallback(() => {
    if (status === 'connected') {
      void finish('learner_exit');
      return;
    }
    if (status === 'ended') window.location.assign('/');
  }, [finish, status]);

  return (
    <DictionaryProvider enabled={status === 'ended'}>
      <main className="practice-shell">
        <section className="card practice-task-card">
          <p className="eyebrow">{t('practice.eyebrow')}</p>
          <h1>{displayedTask?.title ?? t('practice.fallbackTitle')}</h1>
          {displayedTask ? (
            <div className="practice-task-description">
              <p>{displayedTask.scenario}</p>
              <dl>
                <div>
                  <dt>{t('create.learnerRole')}</dt>
                  <dd>{displayRole(displayedTask.learnerRole)}</dd>
                </div>
                <div>
                  <dt>{t('create.tutorRole')}</dt>
                  <dd>{displayRole(displayedTask.tutorRole)}</dd>
                </div>
                <div>
                  <dt>{t('create.objective')}</dt>
                  <dd>{displayedTask.objective}</dd>
                </div>
              </dl>
              <p className="muted">
                {t('practice.description', {
                  targetLanguage,
                  primaryLanguage,
                })}
              </p>
            </div>
          ) : (
            <p>
              {t('practice.description', {
                targetLanguage,
                primaryLanguage,
              })}
            </p>
          )}
          {modeSelector}
          <div className="controls practice-controls">
            {showStart ? (
              <button
                onClick={() => void start()}
                disabled={!activeTask || status === 'connecting'}
              >
                {status === 'connecting'
                  ? t('practice.gettingReady')
                  : t('practice.start')}
              </button>
            ) : null}
            {status === 'connected' ? (
              <div className="practice-live-notice" role="status">
                <span aria-hidden="true" />
                {t('practice.conversationStarted')}
              </div>
            ) : null}
            {showLeave ? (
              <button
                className="secondary practice-leave-button"
                disabled={status === 'ending'}
                onClick={leaveTask}
              >
                {t('practice.leave')}
              </button>
            ) : null}
          </div>
          {!activeTask ? (
            <p className="instruction">{t('practice.noTask')}</p>
          ) : null}
        </section>
        <div className="practice-conversation-layout">
          <section
            className={`card learner-transcript practice-live-transcript ${waitingForConversation ? 'is-waiting' : ''}`}
            aria-live="polite"
            ref={transcriptPanelRef}
          >
            <p className="eyebrow">{t('practice.liveTranscript')}</p>
            {transcript.length === 0 ? (
              <p className="muted">{t('practice.noTurns')}</p>
            ) : null}
            <ol>
              {transcript.map((turn) => (
                <li className={turn.speaker} key={turn.id}>
                  <div>
                    <div className="transcript-turn-heading">
                      <span className="speaker-label">{turn.speaker}</span>
                    </div>
                    {status === 'ended' && session ? (
                      <DictionaryText
                        text={turn.text}
                        language={session.task.targetLanguage}
                      />
                    ) : (
                      <p>{turn.text}</p>
                    )}
                  </div>
                </li>
              ))}
            </ol>
          </section>
          {displayedTask ? (
            <div className="practice-sidebar">
              <aside
                className={`card practice-goals ${waitingForConversation ? 'is-waiting' : ''}`}
              >
                <p className="eyebrow">{t('create.goals')}</p>
                <ol>
                  {displayedTask.criteria.map((criterion) => {
                    const completed = completedCriterionIds.has(criterion.id);
                    return (
                      <li
                        className={completed ? 'completed' : ''}
                        key={criterion.id}
                      >
                        <span className="goal-status" aria-hidden="true">
                          {completed ? '✓' : criterion.position}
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
                    );
                  })}
                </ol>
                {session ? (
                  <p className="practice-goal-progress">
                    {t('practice.outcome', {
                      outcome: session.taskOutcome ?? t('practice.inProgress'),
                      completed: session.completedCriterionIds.length,
                      total: session.task.criteria.length,
                    })}
                  </p>
                ) : null}
              </aside>
              {displayedTask && (
                <TaskKeywords
                  key={displayedTask.id}
                  taskId={displayedTask.id}
                  initialItems={displayedTask.keywords ?? []}
                  primaryLanguage={displayedTask.primaryLanguage}
                  targetLanguage={displayedTask.targetLanguage}
                />
              )}
            </div>
          ) : null}
        </div>
        {session && conversationStarted && status === 'ended' ? (
          <section className="card review-status" aria-live="polite">
            <p className="eyebrow">{t('practice.yourReview')}</p>
            {evaluation?.evaluation?.status === 'completed' ? (
              <>
                <h2>{t('practice.reviewReady')}</h2>
                <p>{t('practice.reviewReadyDescription')}</p>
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
                <p>
                  {evaluation.evaluation.failureMessage ??
                    t('practice.tryLater')}
                </p>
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
        ) : null}
      </main>
    </DictionaryProvider>
  );
}

function displayRole(role: string): string {
  return role.replaceAll('_', ' ');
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

function stopRecording(recording: Recording): Promise<Blob> {
  return new Promise((resolve) => {
    const finish = () =>
      resolve(
        new Blob(recording.chunks, {
          type: recording.recorder.mimeType || 'audio/webm',
        }),
      );
    if (recording.recorder.state === 'inactive') {
      finish();
      return;
    }
    recording.recorder.addEventListener('stop', finish, { once: true });
    recording.recorder.stop();
  });
}

async function sha256(blob: Blob): Promise<string> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    await blob.arrayBuffer(),
  );
  return [...new Uint8Array(digest)]
    .map((value) => value.toString(16).padStart(2, '0'))
    .join('');
}
