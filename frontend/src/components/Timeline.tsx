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

export function Timeline({ clip, steps, frame, activeStep, onSeek, onSelectStep, markMs, tags }: Props) {
  const total = frameCount(clip);
  const percent = (ms: number) => (Math.min(ms, clip.durationMs) / clip.durationMs) * 100;

  return (
    <div className="timeline">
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
        {toTracks(steps).map((track) => (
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
                  left: `${percent(step.startMs)}%`,
                  width: `${percent(step.endMs) - percent(step.startMs)}%`,
                }}
                onClick={() => onSelectStep(step)}
              >
                {/* A number does not fit on a very short step. Its label still has it. */}
                {step.endMs - step.startMs > clip.durationMs * 0.025 && step.position}
              </button>
            ))}
          </div>
        ))}
        {markMs !== undefined && (
          <button
            type="button"
            className="mark"
            // Late in the clip the label goes to the left of its moment, so it stays on the timeline.
            data-side={percent(markMs) > 60 ? 'left' : 'right'}
            style={{ left: `${percent(markMs)}%` }}
            onClick={() => onSeek(frameOfMs(clip, markMs))}
          >
            Marked moment
          </button>
        )}
        <div className="playhead" style={{ left: `${((frame + 0.5) / total) * 100}%` }} />
      </div>
    </div>
  );
}
