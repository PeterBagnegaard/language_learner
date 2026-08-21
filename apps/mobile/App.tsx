import {
  createClient,
  listTasks as listTasksRequest,
  type Task,
} from '@language-learner/api-client';
import {
  describeRealtimeEvent,
  getCompletedFunctionCall,
  parseOpenAIRealtimeEvent,
  sendFunctionCallOutput,
} from '@language-learner/openai-realtime';
import * as Crypto from 'expo-crypto';
import { useCallback, useRef, useState } from 'react';
import {
  Button,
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

const apiUrl = process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3001';
const platformClient = createClient({ baseUrl: apiUrl });
type Status =
  | 'idle'
  | 'connecting'
  | 'connected'
  | 'ending'
  | 'ended'
  | 'failed';
type MobileDataChannel = ReturnType<RTCPeerConnection['createDataChannel']>;

export default function App() {
  const [status, setStatus] = useState<Status>('idle');
  const [events, setEvents] = useState<string[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [taskStatus, setTaskStatus] = useState('not loaded');
  const peerRef = useRef<RTCPeerConnection | null>(null);
  const channelRef = useRef<MobileDataChannel | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const sessionIdRef = useRef<string | null>(null);
  const responseActiveRef = useRef(false);

  const append = useCallback((message: string) => {
    setEvents((current) => [
      `${new Date().toLocaleTimeString()} — ${message}`,
      ...current,
    ]);
  }, []);

  const loadTasks = useCallback(async () => {
    setTaskStatus('loading');
    const { data, error } = await listTasksRequest({ client: platformClient });
    if (error) {
      setTaskStatus(`failed: ${error.error.message}`);
      return;
    }
    setTasks(data.items);
    setTaskStatus(`loaded ${data.items.length}`);
  }, []);

  const start = useCallback(async () => {
    setStatus('connecting');
    setEvents([]);

    try {
      const sessionResponse = await fetch(`${apiUrl}/v1/realtime/sessions`, {
        method: 'POST',
      });
      if (!sessionResponse.ok) throw new Error(await sessionResponse.text());
      const session = (await sessionResponse.json()) as {
        applicationSessionId: string;
        clientSecret: string;
      };
      sessionIdRef.current = session.applicationSessionId;
      append('Application session and client secret created');

      const peer = new RTCPeerConnection({});
      peerRef.current = peer;
      peer.onconnectionstatechange = () => {
        append(`Peer connection: ${peer.connectionState}`);
        if (peer.connectionState === 'connected') setStatus('connected');
        if (peer.connectionState === 'failed') setStatus('failed');
      };
      peer.ontrack = () => {
        // react-native-webrtc routes remote audio through the native audio session.
        append('Remote audio track received');
      };

      append('Requesting microphone stream');
      const stream = await mediaDevices.getUserMedia({
        audio: true,
        video: false,
      });
      append('Microphone stream acquired');
      streamRef.current = stream;
      for (const track of stream.getTracks()) peer.addTrack(track, stream);

      const channel = peer.createDataChannel('oai-events');
      channelRef.current = channel;
      channel.onopen = () => append('Realtime data channel opened');
      channel.onclose = () => append('Realtime data channel closed');
      channel.onmessage = (message: { data: unknown }) => {
        void handleProviderMessage(
          message.data,
          channel,
          session.applicationSessionId,
        );
      };

      const offer = await peer.createOffer();
      await peer.setLocalDescription(offer);
      if (!offer.sdp)
        throw new Error('Mobile WebRTC did not create an SDP offer');
      append('SDP offer created; connecting directly to OpenAI');
      const answerResponse = await fetch(
        'https://api.openai.com/v1/realtime/calls',
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${session.clientSecret}`,
            'Content-Type': 'application/sdp',
          },
          body: offer.sdp,
        },
      );
      if (!answerResponse.ok) throw new Error(await answerResponse.text());
      append('OpenAI returned an SDP answer');
      await peer.setRemoteDescription(
        new RTCSessionDescription({
          type: 'answer',
          sdp: await answerResponse.text(),
        }),
      );
    } catch (error) {
      append(
        error instanceof Error ? error.message : 'Unknown connection error',
      );
      channelRef.current?.close();
      peerRef.current?.close();
      streamRef.current?.getTracks().forEach((track) => track.stop());
      const sessionId = sessionIdRef.current;
      if (sessionId) {
        try {
          const response = await fetch(
            `${apiUrl}/v1/realtime/sessions/${sessionId}/end`,
            { method: 'POST' },
          );
          append(
            response.ok
              ? 'Application session ended after connection failure'
              : `Failed-session cleanup failed: ${await response.text()}`,
          );
        } catch {
          append('Failed-session cleanup could not reach the backend');
        }
      }
      channelRef.current = null;
      peerRef.current = null;
      streamRef.current = null;
      sessionIdRef.current = null;
      setStatus('failed');
    }
  }, [append]);

  const handleProviderMessage = useCallback(
    async (data: unknown, channel: MobileDataChannel, sessionId: string) => {
      const event = parseOpenAIRealtimeEvent(data);
      if (!event) return;
      const label = describeRealtimeEvent(event);
      if (label) append(label);
      if (event.type === 'response.created') responseActiveRef.current = true;
      if (event.type === 'response.done') responseActiveRef.current = false;
      if (
        event.type === 'input_audio_buffer.speech_started' &&
        responseActiveRef.current
      ) {
        append('Interruption detected while tutor was responding');
      }

      const call = getCompletedFunctionCall(event);
      if (!call || call.name !== 'record_spike_event') return;
      const args = JSON.parse(call.argumentsJson) as { proof?: unknown };
      const proof = typeof args.proof === 'string' ? args.proof : 'tool call';
      const result = await fetch(
        `${apiUrl}/v1/realtime/sessions/${sessionId}/events`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            eventId: Crypto.randomUUID(),
            functionName: call.name,
            arguments: { proof },
          }),
        },
      );
      if (!result.ok) throw new Error(await result.text());
      sendFunctionCallOutput(channel, call.callId, {
        accepted: true,
        persistedByApplicationBackend: true,
      });
      append('Function call validated by application backend');
    },
    [append],
  );

  const end = useCallback(async () => {
    setStatus('ending');
    channelRef.current?.close();
    peerRef.current?.close();
    streamRef.current?.getTracks().forEach((track) => track.stop());
    channelRef.current = null;
    peerRef.current = null;
    streamRef.current = null;

    const sessionId = sessionIdRef.current;
    if (sessionId) {
      const response = await fetch(
        `${apiUrl}/v1/realtime/sessions/${sessionId}/end`,
        { method: 'POST' },
      );
      append(
        response.ok
          ? 'Application session ended cleanly'
          : `Session termination failed: ${await response.text()}`,
      );
    }
    sessionIdRef.current = null;
    setStatus('ended');
  }, [append]);

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.card}>
          <Text style={styles.eyebrow}>PHASE 1</Text>
          <Text style={styles.title}>Shared platform contract</Text>
          <Text style={styles.body}>
            This calls the backend task API through the generated OpenAPI
            client.
          </Text>
          <View style={styles.controls}>
            <Button
              title="Load speaking tasks"
              onPress={() => void loadTasks()}
            />
          </View>
          <Text style={styles.status}>Tasks: {taskStatus}</Text>
          {tasks.map((task) => (
            <Text style={styles.event} key={task.id}>
              {task.title} ({task.primaryLanguage} → {task.targetLanguage})
            </Text>
          ))}
        </View>
        <View style={styles.card}>
          <Text style={styles.eyebrow}>PHASE 0</Text>
          <Text style={styles.title}>Realtime transport spike</Text>
          <Text style={styles.body}>
            Validate duplex speech, interruption, one function call, and clean
            termination. This is not a language lesson.
          </Text>
          <View style={styles.controls}>
            <Button
              title="Start spike"
              onPress={() => void start()}
              disabled={!['idle', 'ended', 'failed'].includes(status)}
            />
            <Button
              title="End cleanly"
              onPress={() => void end()}
              disabled={status !== 'connected'}
            />
          </View>
          <Text style={styles.status}>Status: {status}</Text>
          <Text style={styles.instruction}>
            Say something, interrupt the reply, then say “record the spike
            event.”
          </Text>
        </View>
        <View style={styles.card}>
          <Text style={styles.heading}>Evidence log</Text>
          {events.length === 0 ? <Text>No events yet.</Text> : null}
          {events.map((event, index) => (
            <Text style={styles.event} key={`${event}-${index}`}>
              {event}
            </Text>
          ))}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#f3f0e8' },
  content: { padding: 20, gap: 16 },
  card: {
    backgroundColor: '#fffdf7',
    borderColor: '#cfcbbe',
    borderRadius: 18,
    borderWidth: 1,
    padding: 24,
  },
  eyebrow: {
    color: '#326747',
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 1.4,
  },
  title: {
    color: '#17231c',
    fontSize: 30,
    fontWeight: '700',
    marginVertical: 12,
  },
  heading: {
    color: '#17231c',
    fontSize: 20,
    fontWeight: '700',
    marginBottom: 12,
  },
  body: { color: '#334139', fontSize: 16, lineHeight: 23 },
  controls: { gap: 10, marginTop: 22 },
  status: { fontFamily: 'Courier', marginTop: 18 },
  instruction: {
    borderLeftColor: '#d49b37',
    borderLeftWidth: 3,
    marginTop: 20,
    paddingLeft: 10,
  },
  event: { color: '#334139', fontSize: 14, paddingVertical: 4 },
});
