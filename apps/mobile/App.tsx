import {
  addSessionTurn,
  createClient,
  createMediaUpload,
  createRealtimeConnection,
  createSession as createSessionRequest,
  endSession,
  finalizeMediaUpload,
  listTasks,
  submitRealtimeToolCall,
  type Session,
  updateLearnerProfile,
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
  RecordingPresets,
  setAudioModeAsync,
  useAudioRecorder,
} from 'expo-audio';
import * as Crypto from 'expo-crypto';
import { useCallback, useRef, useState } from 'react';
import {
  Button,
  NativeModules,
  Platform,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {
  mediaDevices,
  RTCPeerConnection,
  RTCSessionDescription,
  type MediaStream,
} from 'react-native-webrtc';
import {
  assessAudioInputHealth,
  type AudioInputHealthSnapshot,
} from './audio-input-health';
import {
  nativeSampleAlignment,
  stopDurationAlignment,
  type MobileRecordingTimelineAlignment,
} from './recording-alignment';

const apiUrl = process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3001';
const learnerAudioRecordingEnabled =
  process.env.EXPO_PUBLIC_ENABLE_LEARNER_AUDIO_RECORDING !== 'false';
const platformClient = createClient({ baseUrl: apiUrl });
type Status =
  | 'idle'
  | 'connecting'
  | 'connected'
  | 'ending'
  | 'ended'
  | 'failed';
type MobileDataChannel = ReturnType<RTCPeerConnection['createDataChannel']>;
type NativeWebRtcRecording = {
  uri: string;
  byteLength: number;
  durationMs: number;
  mediaType: 'audio/wav';
  sampleRate: number;
  channelCount: number;
  captureStartedAtEpochMs: number;
  captureStartUncertaintyMs: number;
};
type NativeWebRtcPcmRecorder = {
  arm(): Promise<string>;
  inspectInputHealth(): Promise<AudioInputHealthSnapshot>;
  stop(): Promise<NativeWebRtcRecording>;
  remove(uri: string): Promise<void>;
};

const webRtcPcmRecorder =
  Platform.OS === 'android'
    ? (NativeModules.WebRtcPcmRecorder as NativeWebRtcPcmRecorder | undefined)
    : undefined;

export default function App() {
  const audioRecorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const [status, setStatus] = useState<Status>('idle');
  const [events, setEvents] = useState<string[]>([]);
  const [session, setSession] = useState<Session | null>(null);
  const [transcript, setTranscript] = useState<
    Array<{ id: string; speaker: 'learner' | 'tutor'; text: string }>
  >([]);
  const peerRef = useRef<RTCPeerConnection | null>(null);
  const channelRef = useRef<MobileDataChannel | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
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
  const recordingActiveRef = useRef(false);
  const recordingStartedAtRef = useRef(0);
  const audioHealthTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );

  const append = useCallback((message: string) => {
    setEvents((current) => [
      `${new Date().toLocaleTimeString()} — ${message}`,
      ...current,
    ]);
  }, []);

  const recordRealtimeDiagnostic = useCallback(
    (diagnostic: RealtimeDiagnostic) => {
      const message = describeRealtimeDiagnostic(diagnostic);
      console.info(`[realtime] ${message}`);
      append(message);
    },
    [append],
  );

  const persistTurn = useCallback(
    async (
      action: Extract<RealtimeEvidenceAction, { type: 'turn_completed' }>,
    ) => {
      const sessionId = sessionIdRef.current;
      if (!sessionId) return;
      const turnId = Crypto.randomUUID();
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
          clientEventId: Crypto.randomUUID(),
          providerCallId: action.call.callId,
          name: action.call.name as
            | 'record_hint'
            | 'mark_task_criterion_complete'
            | 'save_user_vocabulary'
            | 'complete_task'
            | 'record_language_switch',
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

  const closeRealtime = useCallback(() => {
    if (audioHealthTimerRef.current) {
      clearTimeout(audioHealthTimerRef.current);
      audioHealthTimerRef.current = null;
    }
    channelRef.current?.close();
    peerRef.current?.close();
    streamRef.current?.getTracks().forEach((track) => track.stop());
    channelRef.current = null;
    peerRef.current = null;
    streamRef.current = null;
  }, []);

  const scheduleAudioInputHealthCheck = useCallback(() => {
    if (Platform.OS !== 'android' || !webRtcPcmRecorder) return;
    if (audioHealthTimerRef.current) {
      clearTimeout(audioHealthTimerRef.current);
    }
    const expectedSessionId = sessionIdRef.current;
    audioHealthTimerRef.current = setTimeout(() => {
      audioHealthTimerRef.current = null;
      if (
        !recordingActiveRef.current ||
        sessionIdRef.current !== expectedSessionId
      ) {
        return;
      }
      void webRtcPcmRecorder
        .inspectInputHealth()
        .then((snapshot) => {
          const health = assessAudioInputHealth(snapshot);
          if (health.status === 'healthy') {
            console.info(`[realtime] ${health.message}`);
          } else {
            console.warn(`[realtime] ${health.message}`, snapshot);
          }
          append(health.message);
        })
        .catch((error: unknown) => {
          const message = `Input audio diagnostic failed: ${error instanceof Error ? error.message : 'unknown error'}`;
          console.warn(`[realtime] ${message}`);
          append(message);
        });
    }, 2_500);
  }, [append]);

  const stopAndUploadLearnerRecording = useCallback(async () => {
    const sessionId = sessionIdRef.current;
    if (!recordingActiveRef.current || !sessionId) return;
    recordingActiveRef.current = false;
    let localUri: string | null = null;
    try {
      let mediaType: string;
      let durationMs: number;
      let timelineAlignment: MobileRecordingTimelineAlignment;
      let expectedByteLength: number | null = null;
      if (Platform.OS === 'android') {
        if (!webRtcPcmRecorder) {
          throw new Error('E_RECORDER_MODULE: Android recorder unavailable');
        }
        const recording = await webRtcPcmRecorder.stop();
        localUri = recording.uri;
        mediaType = recording.mediaType;
        durationMs = recording.durationMs;
        timelineAlignment = nativeSampleAlignment(
          startedAtRef.current,
          recording.captureStartedAtEpochMs,
          recording.captureStartUncertaintyMs,
        );
        expectedByteLength = recording.byteLength;
        append(
          `Recording captured: ${recording.durationMs} ms, ${recording.sampleRate} Hz, ${recording.channelCount} channel(s)`,
        );
      } else {
        const statusBeforeStop = audioRecorder.getStatus();
        const stopRequestedAt = Date.now();
        await audioRecorder.stop();
        const stopConfirmedAt = Date.now();
        localUri = audioRecorder.uri;
        if (!localUri) {
          throw new Error('E_RECORDER_NO_FILE: Recorder produced no file');
        }
        mediaType = 'audio/mp4';
        const recorderDurationMs = Math.max(
          statusBeforeStop.durationMillis,
          audioRecorder.getStatus().durationMillis,
          0,
        );
        durationMs =
          recorderDurationMs > 0
            ? recorderDurationMs
            : Math.max(0, stopRequestedAt - recordingStartedAtRef.current);
        timelineAlignment = stopDurationAlignment(
          startedAtRef.current,
          recordingStartedAtRef.current,
          stopRequestedAt,
          stopConfirmedAt,
          recorderDurationMs,
        );
      }
      const mediaResponse = await fetch(localUri);
      if (!mediaResponse.ok) {
        throw new Error(
          `E_RECORDER_READ: Could not read recording (${mediaResponse.status})`,
        );
      }
      const blob = await mediaResponse.blob();
      if (blob.size === 0)
        throw new Error('E_RECORDER_EMPTY: Recording was empty');
      if (expectedByteLength !== null && blob.size !== expectedByteLength) {
        throw new Error(
          `E_RECORDER_SIZE: Expected ${expectedByteLength} bytes, read ${blob.size}`,
        );
      }
      mediaType = blob.type.split(';')[0] || mediaType;
      const uploadBlob =
        blob.type === mediaType ? blob : blob.slice(0, blob.size, mediaType);
      const created = await createMediaUpload({
        client: platformClient,
        path: { sessionId },
        body: { trackKind: 'learner_audio', mediaType },
      });
      if (created.error) {
        throw new Error(
          `E_RECORDING_MEDIA_CREATE: ${created.error.error.message}`,
        );
      }
      const upload = await fetch(created.data.upload.url, {
        method: 'PUT',
        headers: created.data.upload.headers,
        body: uploadBlob,
      });
      if (!upload.ok) {
        throw new Error(
          `E_RECORDING_UPLOAD: Media upload failed (${upload.status})`,
        );
      }
      const finalized = await finalizeMediaUpload({
        client: platformClient,
        path: { sessionId, mediaId: created.data.media.id },
        body: {
          byteLength: blob.size,
          durationMs,
          checksumSha256: null,
          ...timelineAlignment,
        },
      });
      if (finalized.error) {
        throw new Error(
          `E_RECORDING_MEDIA_FINALIZE: ${finalized.error.error.message}`,
        );
      }
      append('learner_audio recording finalized');
    } catch (error) {
      append(
        `Recording unavailable: ${error instanceof Error ? error.message : 'unknown error'}`,
      );
    } finally {
      if (Platform.OS === 'android' && localUri && webRtcPcmRecorder) {
        try {
          await webRtcPcmRecorder.remove(localUri);
        } catch (error) {
          append(
            `Recording cleanup failed: ${error instanceof Error ? error.message : 'unknown error'}`,
          );
        }
      }
    }
  }, [append, audioRecorder]);

  const finish = useCallback(
    async (reason: 'natural' | 'learner_exit' | 'failure') => {
      if (finishingRef.current) return;
      finishingRef.current = true;
      setStatus('ending');
      closeRealtime();
      await stopAndUploadLearnerRecording();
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
    [append, closeRealtime, stopAndUploadLearnerRecording],
  );

  const start = useCallback(async () => {
    setStatus('connecting');
    setEvents([]);
    setTranscript([]);
    setSession(null);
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
    recordingActiveRef.current = false;
    startedAtRef.current = 0;
    recordingStartedAtRef.current = 0;
    try {
      const profile = await updateLearnerProfile({
        client: platformClient,
        body: {
          primaryLanguage: 'en',
          targetLanguage: 'de',
          approximateLevel: 'beginner',
          tutorSpeechSpeed: 'slow',
          correctionPreference: 'balanced',
        },
      });
      if (profile.error) throw new Error(profile.error.error.message);
      const availableTasks = await listTasks({ client: platformClient });
      if (availableTasks.error) {
        throw new Error(availableTasks.error.error.message);
      }
      const task = availableTasks.data.items[0];
      if (!task) throw new Error('No speaking task is available');
      collectorRef.current = new OpenAIRealtimeEvidenceCollector({
        transcriptionPrompt: buildOpenAIRealtimeTranscriptionPrompt({
          primaryLanguage: task.primaryLanguage,
          targetLanguage: task.targetLanguage,
        }),
        onDiagnostic: recordRealtimeDiagnostic,
      });
      const created = await createSessionRequest({
        client: platformClient,
        headers: { 'Idempotency-Key': Crypto.randomUUID() },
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

      if (learnerAudioRecordingEnabled && Platform.OS === 'android') {
        if (!webRtcPcmRecorder) {
          throw new Error('E_RECORDER_MODULE: Android recorder unavailable');
        }
        await webRtcPcmRecorder.arm();
        recordingActiveRef.current = true;
        append('WebRTC learner audio recording armed');
      }

      const peer = new RTCPeerConnection({});
      peerRef.current = peer;
      peer.onconnectionstatechange = () => {
        append(`Connection: ${peer.connectionState}`);
        if (peer.connectionState === 'connected') {
          startedAtRef.current ||= Date.now();
          setStatus('connected');
          if (learnerAudioRecordingEnabled) {
            scheduleAudioInputHealthCheck();
          }
          if (
            learnerAudioRecordingEnabled &&
            Platform.OS !== 'android' &&
            !recordingActiveRef.current
          ) {
            recordingStartedAtRef.current = Date.now();
            audioRecorder.record();
            recordingActiveRef.current = true;
            append('Learner audio recording started');
          }
        }
        if (peer.connectionState === 'failed') setStatus('failed');
      };
      peer.ontrack = () => append('Tutor audio connected');

      await setAudioModeAsync({
        allowsRecording: true,
        playsInSilentMode: true,
      });
      if (learnerAudioRecordingEnabled && Platform.OS !== 'android') {
        await audioRecorder.prepareToRecordAsync();
      }
      if (learnerAudioRecordingEnabled && Platform.OS === 'android') {
        recordingStartedAtRef.current = Date.now();
      }
      const localStream = await mediaDevices.getUserMedia({
        audio: true,
        video: false,
      });
      streamRef.current = localStream;
      for (const track of localStream.getTracks())
        peer.addTrack(track, localStream);
      if (!learnerAudioRecordingEnabled) {
        append('Learner audio recording disabled (diagnostic)');
      }

      const channel = peer.createDataChannel('oai-events');
      channelRef.current = channel;
      channel.onopen = () => append('Realtime event channel opened');
      channel.onmessage = (message: { data: unknown }) => {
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
          Math.max(0, Date.now() - startedAtRef.current),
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
      if (!offer.sdp)
        throw new Error('Mobile WebRTC did not create an SDP offer');
      const answer = await fetch('https://api.openai.com/v1/realtime/calls', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${connection.data.clientSecret}`,
          'Content-Type': 'application/sdp',
        },
        body: offer.sdp,
      });
      if (!answer.ok) throw new Error(await answer.text());
      await peer.setRemoteDescription(
        new RTCSessionDescription({
          type: 'answer',
          sdp: await answer.text(),
        }),
      );
    } catch (error) {
      append(error instanceof Error ? error.message : 'Connection failed');
      closeRealtime();
      if (sessionIdRef.current) await finish('failure');
      else setStatus('failed');
    }
  }, [
    append,
    audioRecorder,
    closeRealtime,
    finish,
    processEvidence,
    recordRealtimeDiagnostic,
    scheduleAudioInputHealthCheck,
  ]);

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScrollView contentContainerStyle={styles.container}>
        <Text style={styles.eyebrow}>PHASE 2</Text>
        <Text style={styles.title}>German ice-cream roleplay</Text>
        <Text style={styles.body}>
          Order an ice cream in German. Choose a flavour and size, respond to
          the price, and complete the purchase. You may ask briefly for English
          help.
        </Text>
        <View style={styles.controls}>
          <Button
            title="Start roleplay"
            onPress={() => void start()}
            disabled={!['idle', 'ended', 'failed'].includes(status)}
          />
          <Button
            title="Leave task"
            onPress={() => void finish('learner_exit')}
            disabled={status !== 'connected'}
          />
        </View>
        <Text style={styles.status}>Status: {status}</Text>
        {session ? (
          <Text style={styles.status}>
            Outcome: {session.taskOutcome ?? 'in progress'} · criteria:{' '}
            {session.completedCriterionIds.length}/
            {session.task.criteria.length}
          </Text>
        ) : null}

        <Text style={styles.heading}>Live transcript</Text>
        {transcript.length === 0 ? (
          <Text style={styles.body}>No turns yet.</Text>
        ) : null}
        {transcript.map((turn) => (
          <Text key={turn.id} style={styles.event}>
            {turn.speaker}: {turn.text}
          </Text>
        ))}

        <Text style={styles.heading}>Session evidence</Text>
        {events.length === 0 ? (
          <Text style={styles.body}>No events yet.</Text>
        ) : null}
        {events.map((event, index) => (
          <Text key={`${event}-${index}`} style={styles.event}>
            {event}
          </Text>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#f3f0e8' },
  container: { padding: 24, gap: 14 },
  eyebrow: {
    color: '#326747',
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 1.4,
  },
  title: { color: '#17231c', fontSize: 30, fontWeight: '700' },
  heading: {
    color: '#17231c',
    fontSize: 20,
    fontWeight: '700',
    marginTop: 16,
  },
  body: { color: '#34453b', fontSize: 16, lineHeight: 23 },
  controls: { gap: 10 },
  status: { color: '#245f3c', fontFamily: 'monospace' },
  event: {
    backgroundColor: '#fffdf7',
    borderColor: '#cfcbbe',
    borderRadius: 10,
    borderWidth: 1,
    color: '#17231c',
    padding: 10,
  },
});
