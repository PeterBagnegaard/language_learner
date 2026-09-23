'use client';

import type { MediaPlayback } from '@language-learner/api-client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

export function useConversationPlayback(
  tracks: readonly MediaPlayback[],
  timelineEndMs: number,
) {
  const [offsets, setOffsets] = useState<Record<string, number>>({});
  const [currentMs, setCurrentMs] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [playbackError, setPlaybackError] = useState<string | null>(null);
  const audioRefs = useRef(new Map<string, HTMLAudioElement>());
  const animationRef = useRef<number | null>(null);
  const playOriginRef = useRef({ timelineMs: 0, wallMs: 0 });

  useEffect(() => {
    setOffsets(
      Object.fromEntries(
        tracks.map(({ media }) => [media.id, media.timelineStartMs ?? 0]),
      ),
    );
    setCurrentMs(0);
    setPlaying(false);
  }, [tracks]);

  const durationMs = useMemo(
    () =>
      Math.max(
        1,
        timelineEndMs,
        ...tracks.map(
          ({ media }) =>
            (offsets[media.id] ?? media.timelineStartMs ?? 0) +
            (media.durationMs ?? 0),
        ),
      ),
    [offsets, timelineEndMs, tracks],
  );

  const stopAnimation = useCallback(() => {
    if (animationRef.current !== null) {
      cancelAnimationFrame(animationRef.current);
      animationRef.current = null;
    }
  }, []);

  const reportPlaybackError = useCallback(
    (message: string) => {
      setPlaybackError(message);
      setPlaying(false);
      stopAnimation();
      for (const audio of audioRefs.current.values()) audio.pause();
    },
    [stopAnimation],
  );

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
        if (forceSeek || startingAfterOffset) audio.currentTime = localSeconds;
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
    stopAnimation();
    syncTracks(currentMs, false);
  }, [currentMs, stopAnimation, syncTracks]);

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

  const startPlayback = useCallback(
    (requestedStartMs: number) => {
      stopAnimation();
      setPlaybackError(null);
      const start = Math.max(0, Math.min(durationMs, requestedStartMs));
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
    },
    [durationMs, playbackClockMs, stopAnimation, syncTracks],
  );

  const play = useCallback(
    () => startPlayback(currentMs >= durationMs ? 0 : currentMs),
    [currentMs, durationMs, startPlayback],
  );

  const playFrom = useCallback(
    (startMs: number) => startPlayback(startMs),
    [startPlayback],
  );

  const registerAudio = useCallback(
    (mediaId: string, element: HTMLAudioElement | null) => {
      if (element) audioRefs.current.set(mediaId, element);
      else audioRefs.current.delete(mediaId);
    },
    [],
  );

  const updateOffset = useCallback(
    (mediaId: string, timelineStartMs: number) => {
      pause();
      setOffsets((current) => ({
        ...current,
        [mediaId]: timelineStartMs,
      }));
    },
    [pause],
  );

  useEffect(
    () => () => {
      stopAnimation();
      for (const audio of audioRefs.current.values()) audio.pause();
    },
    [stopAnimation],
  );

  return {
    currentMs,
    durationMs,
    offsets,
    pause,
    play,
    playFrom,
    playbackError,
    playing,
    registerAudio,
    seek,
    updateOffset,
  };
}
