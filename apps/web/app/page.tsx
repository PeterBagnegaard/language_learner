'use client';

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
import { useCallback, useRef, useState } from 'react';

const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';
const platformClient = createClient({ baseUrl: apiUrl });

type ConnectionStatus =
  | 'idle'
  | 'connecting'
  | 'connected'
  | 'ending'
  | 'ended'
  | 'failed';

export default function Home() {
  const [status, setStatus] = useState<ConnectionStatus>('idle');
  const [events, setEvents] = useState<string[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [taskStatus, setTaskStatus] = useState('not loaded');
  const peerRef = useRef<RTCPeerConnection | null>(null);
  const channelRef = useRef<RTCDataChannel | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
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

      const peer = new RTCPeerConnection();
      peerRef.current = peer;
      const remoteAudio = document.createElement('audio');
      remoteAudio.autoplay = true;
      remoteAudio.onplaying = () => append('Remote audio playback started');
      audioRef.current = remoteAudio;
      peer.ontrack = (event) => {
        remoteAudio.srcObject = event.streams[0] ?? null;
        append('Remote audio track received');
      };
      peer.onconnectionstatechange = () => {
        append(`Peer connection: ${peer.connectionState}`);
        if (peer.connectionState === 'connected') setStatus('connected');
        if (peer.connectionState === 'failed') setStatus('failed');
      };

      append('Requesting microphone stream');
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      append('Microphone stream acquired');
      streamRef.current = stream;
      for (const track of stream.getTracks()) peer.addTrack(track, stream);

      const channel = peer.createDataChannel('oai-events');
      channelRef.current = channel;
      channel.onopen = () => append('Realtime data channel opened');
      channel.onclose = () => append('Realtime data channel closed');
      channel.onmessage = async (message) => {
        const event = parseOpenAIRealtimeEvent(message.data);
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
          `${apiUrl}/v1/realtime/sessions/${session.applicationSessionId}/events`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              eventId: crypto.randomUUID(),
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
      };

      const offer = await peer.createOffer();
      await peer.setLocalDescription(offer);
      if (!offer.sdp) throw new Error('Browser did not create an SDP offer');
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
      await peer.setRemoteDescription({
        type: 'answer',
        sdp: await answerResponse.text(),
      });
    } catch (error) {
      append(
        error instanceof Error ? error.message : 'Unknown connection error',
      );
      channelRef.current?.close();
      peerRef.current?.close();
      streamRef.current?.getTracks().forEach((track) => track.stop());
      if (audioRef.current) audioRef.current.srcObject = null;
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
      audioRef.current = null;
      sessionIdRef.current = null;
      setStatus('failed');
    }
  }, [append]);

  const end = useCallback(async () => {
    setStatus('ending');
    channelRef.current?.close();
    peerRef.current?.close();
    streamRef.current?.getTracks().forEach((track) => track.stop());
    if (audioRef.current) audioRef.current.srcObject = null;
    channelRef.current = null;
    peerRef.current = null;
    streamRef.current = null;
    audioRef.current = null;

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
    <main>
      <section className="card">
        <p className="eyebrow">Phase 1</p>
        <h1>Shared platform contract</h1>
        <p>
          This calls the backend task API through the generated OpenAPI client.
        </p>
        <div className="controls">
          <button onClick={() => void loadTasks()}>Load speaking tasks</button>
          <output>{taskStatus}</output>
        </div>
        {tasks.length > 0 ? (
          <ul>
            {tasks.map((task) => (
              <li key={task.id}>
                {task.title} ({task.primaryLanguage} → {task.targetLanguage})
              </li>
            ))}
          </ul>
        ) : null}
      </section>
      <section className="card">
        <p className="eyebrow">Phase 0</p>
        <h1>Realtime transport spike</h1>
        <p>
          This validates duplex speech, turn interruption, one function call,
          and clean termination. It is intentionally not a language lesson.
        </p>
        <div className="controls">
          <button
            onClick={start}
            disabled={!['idle', 'ended', 'failed'].includes(status)}
          >
            Start spike
          </button>
          <button
            className="secondary"
            onClick={end}
            disabled={status !== 'connected'}
          >
            End cleanly
          </button>
          <output>{status}</output>
        </div>
        <p className="instruction">
          Say something, interrupt the reply, then say “record the spike event.”
        </p>
      </section>
      <section className="card log" aria-live="polite">
        <h2>Evidence log</h2>
        {events.length === 0 ? <p>No events yet.</p> : null}
        <ol>
          {events.map((event, index) => (
            <li key={`${event}-${index}`}>{event}</li>
          ))}
        </ol>
      </section>
    </main>
  );
}
