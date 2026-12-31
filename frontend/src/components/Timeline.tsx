import { memo, useEffect, useRef } from 'react';
import type { Clip, Step } from '../api/types';
import { formatTime, frameCount, frameOfMs } from '../lib/frames';

interface Props {
  clip: Clip;
  steps: Step[];
  frame: number;
  activeStep: number | null;
  onSeek: (frame: number) => void;
  onSelectStep: (step: Step) => void;
  /** A moment to point out, in milliseconds. */
  markMs?: number;
  /** What kind of effect each step is, in the same order, to color it. */
  tags?: string[];
}

/** Places overlapping steps on separate rows, the way tracks work in an editing program. */
function toTracks(steps: Step[]): Step[][] {
  const tracks: Step[][] = [];
  for (const step of [...steps].sort((a, b) => a.startMs - b.startMs)) {
    const free = tracks.find((track) => track[track.length - 1]!.endMs <= step.startMs);
    if (free) free.push(step);
    else tracks.push([step]);
  }
  return tracks;
}

/** Seconds that fill the width of the page. A longer clip gets a wider timeline that scrolls. */
const SECONDS_IN_VIEW = 15;

export function Timeline({ clip, steps, frame, activeStep, onSeek, onSelectStep, markMs, tags }: Props) {
  const total = frameCount(clip);
  const place = ((frame + 0.5) / total) * 100;
  const markAt = markMs === undefined ? 0 : percentOf(clip, markMs);
  const wide = Math.max(1, clip.durationMs / 1000 / SECONDS_IN_VIEW);
  const view = useRef<HTMLDivElement>(null);

  // Turns the page, so to speak, when the playhead leaves the part that can be seen.
  useEffect(() => {
    const element = view.current;
    if (!element || wide === 1) return;
    const at = (place / 100) * element.scrollWidth;
    if (at < element.scrollLeft || at > element.scrollLeft + element.clientWidth) {
      element.scrollLeft = at - element.clientWidth * 0.1;
    }
  }, [place, wide]);

  return (
    <div className="timeline" ref={view}>
      <div className="timeline-length" style={{ width: `${wide * 100}%` }}>
        <input
          className="scrubber"
          type="range"
          min={0}
          max={total - 1}
          step={1}
          value={frame}
          aria-label="Position in the clip"
          aria-valuetext={`Frame ${frame} of ${total - 1}`}
          onChange={(event) => onSeek(Number(event.target.value))}
        />
        <div className="tracks">
          <Tracks clip={clip} steps={steps} activeStep={activeStep} onSelectStep={onSelectStep} tags={tags} wide={wide} />
          {markMs !== undefined && (
            <button
              type="button"
              className="mark"
              // Late in the clip the label goes to the left of its moment, so it stays on the timeline.
              data-side={markAt > 60 ? 'left' : 'right'}
              style={{ left: `${markAt}%` }}
              onClick={() => onSeek(frameOfMs(clip, markMs))}
            >
              Marked moment
            </button>
          )}
          <div className="playhead" style={{ left: `${place}%` }} />
        </div>
      </div>
    </div>
  );
}

const percentOf = (clip: Clip, ms: number) => (Math.min(ms, clip.durationMs) / clip.durationMs) * 100;

interface TracksProps extends Pick<Props, 'clip' | 'steps' | 'activeStep' | 'onSelectStep' | 'tags'> {
  wide: number;
}

/** Apart from the playhead, so that hundreds of blocks are not drawn again for every frame. */
const Tracks = memo(function Tracks({ clip, steps, activeStep, onSelectStep, tags, wide }: TracksProps) {
  return toTracks(steps).map((track) => (
    <div className="track" key={track[0]!.position}>
      {track.map((step) => (
        <button
          type="button"
          key={step.position}
          className="block"
          data-finding={tags?.[step.position - 1]}
          aria-current={step.position === activeStep ? 'step' : undefined}
          aria-label={`Step ${step.position}: ${step.title}, ${formatTime(step.startMs)} to ${formatTime(step.endMs)}`}
          style={{
            left: `${percentOf(clip, step.startMs)}%`,
            width: `${percentOf(clip, step.endMs) - percentOf(clip, step.startMs)}%`,
          }}
          onClick={() => onSelectStep(step)}
        >
          {/* A number does not fit on a very short step. Its label still has it. */}
          {step.endMs - step.startMs > (clip.durationMs * 0.025) / wide && step.position}
        </button>
      ))}
    </div>
  ));
});
