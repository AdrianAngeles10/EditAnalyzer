import { useCallback, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import type { Clip, Step } from '../api/types';
import { clampFrame, formatTime, frameAt, frameCount, frameOfMs, seekTime, stepFrames } from '../lib/frames';
import { Timeline } from './Timeline';

const SPEEDS = [0.1, 0.25, 0.5, 1];

type LoopMode = 'off' | 'clip' | 'step';

interface Props {
  title: string;
  clip: Clip;
  steps?: Step[];
  /** The step chosen by the visitor, or null when none is. */
  selected?: number | null;
  onSelect?: (position: number) => void;
  onActiveStepChange?: (position: number | null) => void;
  /** Reports the frame on screen, for example to set the time of a step. */
  onFrameChange?: (frame: number) => void;
  /** A moment to point out, in milliseconds. The player opens there. */
  markMs?: number;
  /** What kind of effect each step is, in the same order, to color it. */
  tags?: string[];
  /** Shows this moment. A new object jumps there again. */
  jump?: { ms: number } | null;
  /** Something to show next to the video that follows its frames. */
  beside?: (frame: number) => ReactNode;
}

const NO_STEPS: Step[] = [];

export function EffectPlayer({
  title,
  clip,
  steps = NO_STEPS,
  selected = null,
  onSelect,
  onActiveStepChange,
  onFrameChange,
  markMs,
  tags,
  jump,
  beside,
}: Props) {
  const video = useRef<HTMLVideoElement>(null);
  // The frame we last asked for. Seeking takes a moment, so fast key presses count from here.
  const [firstFrame] = useState(() => (markMs === undefined ? 0 : frameOfMs(clip, markMs)));
  const target = useRef(firstFrame);
  const [frame, setFrame] = useState(firstFrame);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [loop, setLoop] = useState<LoopMode>('clip');
  const [failed, setFailed] = useState(false);

  const selectedStep = steps.find((step) => step.position === selected);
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

  const [lastJump, setLastJump] = useState(jump);
  if (jump && jump !== lastJump) {
    setLastJump(jump);
    setFrame(frameOfMs(clip, jump.ms));
  }
  useEffect(() => {
    if (!jump || !video.current) return;
    target.current = frameOfMs(clip, jump.ms);
    video.current.currentTime = seekTime(clip, target.current);
  }, [jump, clip]);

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

  const activeStep =
    steps.find((step) => {
      const range = stepFrames(clip, step);
      return frame >= range.first && frame <= range.last;
    })?.position ?? null;

  useEffect(() => onActiveStepChange?.(activeStep), [activeStep, onActiveStepChange]);
  useEffect(() => onFrameChange?.(frame), [frame, onFrameChange]);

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

  const selectStep = useCallback(
    (step: Step) => {
      onSelect?.(step.position);
      showFrame(stepFrames(clip, step).first);
    },
    [clip, onSelect, showFrame],
  );

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const tag = (event.target as HTMLElement).tagName;
    if (event.key === 'ArrowLeft') goTo(target.current - 1);
    else if (event.key === 'ArrowRight') goTo(target.current + 1);
    else if (event.key === ' ' && tag !== 'BUTTON') togglePlay();
    else return;
    event.preventDefault();
  };

  return (
    <section className="player" aria-label={`${title} player`} onKeyDown={onKeyDown}>
      <div
        className={beside ? 'screens' : undefined}
        data-wide={clip.width > clip.height || undefined}
        style={{ '--shape': clip.width / clip.height } as CSSProperties}
      >
        <div className="player-screen" tabIndex={0} aria-label="Video. Space plays, arrow keys step.">
          <video
            ref={video}
            src={clip.playbackUrl}
            poster={clip.posterUrl}
            width={clip.width}
            height={clip.height}
            muted
            playsInline
            preload="auto"
            loop={loop === 'clip'}
            onClick={togglePlay}
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onLoadedMetadata={(event) => {
              event.currentTarget.playbackRate = speed;
              // Replaces the poster with the real frame, so the picture matches the frame number.
              showFrame(target.current);
            }}
            onError={() => setFailed(true)}
          />
          {failed && (
            <p className="player-error" role="alert">
              This clip did not load. Check your connection and reload the page.
            </p>
          )}
        </div>
        {beside?.(frame)}
      </div>

      <Timeline
        clip={clip}
        steps={steps}
        frame={frame}
        activeStep={activeStep}
        onSeek={goTo}
        onSelectStep={selectStep}
        markMs={markMs}
        tags={tags}
      />

      <div className="transport">
        <div className="transport-group">
          <button type="button" onClick={() => goTo(target.current - 1)} disabled={frame === 0}>
            Back 1 frame
          </button>
          <button type="button" className="play" onClick={togglePlay}>
            {playing ? 'Pause' : 'Play'}
          </button>
          <button type="button" onClick={() => goTo(target.current + 1)} disabled={frame === lastFrame}>
            Forward 1 frame
          </button>
        </div>

        <label>
          Speed
          <select value={speed} onChange={(event) => changeSpeed(Number(event.target.value))}>
            {SPEEDS.map((value) => (
              <option key={value} value={value}>
                {value * 100}%
              </option>
            ))}
          </select>
        </label>

        <label>
          Loop
          <select value={loop} onChange={(event) => setLoop(event.target.value as LoopMode)}>
            <option value="clip">Whole clip</option>
            {steps.length > 0 && (
              <option value="step" disabled={!selectedStep}>
                {selectedStep ? `Step ${selectedStep.position}` : 'Step (choose one first)'}
              </option>
            )}
            <option value="off">Off</option>
          </select>
        </label>

        <output className="readout">
          Frame {frame} of {lastFrame}, {formatTime((frame * 1000 * clip.fpsDen) / clip.fpsNum)}
        </output>
      </div>
    </section>
  );
}
