'use client';

import {
  getMediaPlayback,
  type MediaPlayback,
} from '@language-learner/api-client';
import { useEffect, useState, type RefObject } from 'react';

type Props = {
  sessionId: string;
  windowTranscription: boolean;
  track: MediaPlayback | undefined;
  playerRef: RefObject<HTMLAudioElement | null>;
  onPlay(): void;
  client: NonNullable<
    NonNullable<Parameters<typeof getMediaPlayback>[0]>['client']
  >;
};

export function TranscriptionAudio({
  sessionId,
  windowTranscription,
  track,
  playerRef,
  onPlay,
  client,
}: Props) {
  const [original, setOriginal] = useState<MediaPlayback | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    setOriginal(null);
    setError(null);
  }, [sessionId, track?.media.id]);

  async function load() {
    if (!track) return;
    setLoading(true);
    setError(null);
    try {
      const result = await getMediaPlayback({
        client,
        path: { sessionId, mediaId: track.media.id },
        query: { variant: 'original' },
      });
      if (result.error) throw new Error(result.error.error.message);
      setOriginal(result.data);
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : 'Could not load original recording.',
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="card">
      <h2>
        {windowTranscription
          ? 'Transcription source recording'
          : 'Transcription input audio'}
      </h2>
      <p>
        {windowTranscription
          ? 'This run transcribed separate learner windows from this microphone recording. This player plays the full source recording; the transcription trace records the excerpts sent in each request.'
          : 'The complete microphone recording used for post-session transcription, including pauses. Tutor playback is recorded separately; sound picked up by the microphone remains in this file.'}
      </p>
      {!track ? (
        <p>
          The transcription source could not be identified among the available
          recordings.
        </p>
      ) : (
        <>
          <button disabled={loading} onClick={() => void load()}>
            {loading
              ? 'Loading…'
              : original
                ? 'Refresh audio link'
                : 'Load original recording'}
          </button>
          {original ? (
            <div>
              <audio
                key={original.playback.url}
                ref={playerRef}
                controls
                preload="metadata"
                src={original.playback.url}
                onPlay={onPlay}
                onError={() =>
                  setError(
                    'The original recording could not be played. Try refreshing the link, or open it directly in a browser that supports this audio format.',
                  )
                }
                style={{ width: '100%', marginTop: '1rem' }}
                aria-label="Original audio sent for transcription"
              />
              <p>
                Original file · {original.playback.mediaType} · the player clock
                starts at the beginning of the recording.
              </p>
              <a href={original.playback.url} target="_blank" rel="noreferrer">
                Open original audio file
              </a>
            </div>
          ) : null}
        </>
      )}
      {error ? <p className="error-banner">{error}</p> : null}
    </section>
  );
}
