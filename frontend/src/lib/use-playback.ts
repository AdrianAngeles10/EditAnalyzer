import { useCallback, useEffect, useRef, useState } from 'react';
import type { Clip, Step } from '../api/types';
import { clampFrame, frameAt, frameCount, frameOfMs, seekTime, stepFrames } from './frames';

export type LoopMode = 'off' | 'clip' | 'step';

interface Options {
  clip: Clip;
  /** The step to repeat when looping one. */
  selectedStep: Step | undefined;
  /** Where to open, in milliseconds. */
  startMs?: number;
  /** Starts by itself, unless the person asked their device for less movement. */
  autoPlay?: boolean;
}

/** Plays a video frame by frame. Knows nothing about buttons or how the player looks. */
export function usePlayback({ clip, selectedStep, startMs, autoPlay = false }: Options) {
  const video = useRef<HTMLVideoElement>(null);
  // The frame we last asked for. Seeking takes a moment, so fast key presses count from here.
  const [firstFrame] = useState(() => (startMs === undefined ? 0 : frameOfMs(clip, startMs)));
  const target = useRef(firstFrame);
  const [frame, setFrame] = useState(firstFrame);
  const [playing, setPlaying] = useState(false);
  /** Whether it ever ran. Until then the picture carries a sign that it can be played. */
  const [started, setStarted] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [loop, setLoop] = useState<LoopMode>('clip');

  const lastFrame = frameCount(clip) - 1;

  const showFrame = useCallback(
    (next: number) => {
      const wanted = clampFrame(clip, next);
      target.current = wanted;
      setFrame(wanted);
      if (video.current) video.current.currentTime = seekTime(clip, wanted);
    },
    [clip],
  );

  const goTo = useCallback(
    (next: number) => {
      video.current?.pause();
      showFrame(next);
    },
    [showFrame],
  );

  // Follow the video while it plays, and jump back when a looped step ends.
  useEffect(() => {
    if (!playing) return;
    let request = 0;
    const follow = () => {
      const element = video.current;
      if (element && !element.seeking) {
        const current = frameAt(clip, element.currentTime);
        const range = loop === 'step' && selectedStep ? stepFrames(clip, selectedStep) : null;
        if (range && (current > range.last || current < range.first)) {
          showFrame(range.first);
        } else {
          target.current = current;
          setFrame(current);
        }
      }
      request = requestAnimationFrame(follow);
    };
    request = requestAnimationFrame(follow);
    return () => cancelAnimationFrame(request);
  }, [playing, loop, selectedStep, clip, showFrame]);

  const togglePlay = () => {
    const element = video.current;
    if (!element) return;
    if (!element.paused) {
      goTo(frameAt(clip, element.currentTime));
      return;
    }
    if (target.current >= lastFrame) showFrame(0);
    // Browsers reject play() when it is interrupted by a pause. That is not an error for us.
    element.play().catch(() => undefined);
  };

  const changeSpeed = (next: number) => {
    setSpeed(next);
    if (video.current) video.current.playbackRate = next;
  };

  return {
    video,
    frame,
    lastFrame,
    playing,
    started,
    speed,
    loop,
    setLoop,
    changeSpeed,
    togglePlay,
    /** Shows a frame and keeps playing if it was. */
    showFrame,
    /** Stops at a frame. */
    goTo,
    /** Moves from the frame that was asked for last, so fast key presses all count. */
    move: (by: number) => goTo(target.current + by),
    /** To put on the video element. */
    videoEvents: {
      onClick: togglePlay,
      onPlay: () => {
        setPlaying(true);
        setStarted(true);
      },
      onPause: () => setPlaying(false),
      onLoadedMetadata: () => {
        if (video.current) video.current.playbackRate = speed;
        // Replaces the poster with the real frame, so the picture matches the frame number.
        showFrame(target.current);
        const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        if (autoPlay && !started && !calm) video.current?.play().catch(() => undefined);
      },
    },
  };
}
