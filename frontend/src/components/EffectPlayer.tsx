import {
  useCallback,
  useEffect,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
  useImperativeHandle,
  type Ref,
} from 'react';
import type { Clip, Step } from '../api/types';
import { formatTime, frameOfMs, stepFrames } from '../lib/frames';
import { usePlayback, type LoopMode } from '../lib/use-playback';
import { Timeline } from './Timeline';

const SPEEDS = [0.1, 0.25, 0.5, 1];

/** All that others may do with the player. */
export interface PlayerControls {
  show: (ms: number) => void;
}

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
  /** Lets another part of the page move the player, for example a list of effects. */
  controls?: Ref<PlayerControls>;
  /** Something to show next to the video that follows its frames. */
  beside?: (frame: number) => ReactNode;
  /** Starts by itself. Not for places where people look for one frame. */
  autoPlay?: boolean;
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
  controls,
  beside,
  autoPlay,
}: Props) {
  const selectedStep = steps.find((step) => step.position === selected);
  const [failed, setFailed] = useState(false);
  const {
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
    goTo,
    move,
    videoEvents,
  } = usePlayback({ clip, selectedStep, startMs: markMs, autoPlay });
  useImperativeHandle(controls, () => ({ show: (ms) => goTo(frameOfMs(clip, ms)) }), [clip, goTo]);

  const activeStep =
    steps.find((step) => {
      const range = stepFrames(clip, step);
      return frame >= range.first && frame <= range.last;
    })?.position ?? null;

  useEffect(() => onActiveStepChange?.(activeStep), [activeStep, onActiveStepChange]);
  useEffect(() => onFrameChange?.(frame), [frame, onFrameChange]);

  const selectStep = useCallback(
    (step: Step) => {
      onSelect?.(step.position);
      // Stops there, because many of these are over within a frame or two.
      goTo(stepFrames(clip, step).first);
    },
    [clip, onSelect, goTo],
  );

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const tag = (event.target as HTMLElement).tagName;
    if (event.key === 'ArrowLeft') move(-1);
    else if (event.key === 'ArrowRight') move(1);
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
            {...videoEvents}
            onError={() => setFailed(true)}
          />
          {!started && !failed && <span className="play-sign" aria-hidden />}
          {failed && (
            <p className="player-error" role="alert">
              This clip did not load. Check your connection and reload the page.
            </p>
          )}
        </div>
        {beside?.(frame)}
      </div>

      <div className="transport">
        <div className="transport-group">
          <button type="button" onClick={() => move(-1)} disabled={frame === 0}>
            Back 1 frame
          </button>
          <button type="button" className="play" onClick={togglePlay}>
            {playing ? 'Pause' : 'Play'}
          </button>
          <button type="button" onClick={() => move(1)} disabled={frame === lastFrame}>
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
    </section>
  );
}
