import { useMemo, useState } from 'react';
import type { Clip, ClipAnalysis, Finding } from '../api/types';
import { FINDINGS } from '../lib/findings';
import { stepFrames } from '../lib/frames';
import { copyRange, fixed, isMovement, toAfterEffects, toKeyframes } from '../lib/movement';

const MAX_WIDTH = 8192;

interface Props {
  clip: Clip;
  analysis: ClipAnalysis;
  /** The chosen effect, or null for the whole clip. */
  finding: Finding | null;
  onWholeClip: () => void;
  frame: number;
}

/** The movement as numbers, ready to paste into After Effects. */
export function KeyframePanel({ clip, analysis, finding, onWholeClip, frame }: Props) {
  const [width, setWidth] = useState(clip.width > clip.height ? 1920 : 1080);
  const [copied, setCopied] = useState<{ text: string; worked: boolean } | null>(null);
  const range = useMemo(() => copyRange(clip, analysis, finding), [clip, analysis, finding]);
  const validWidth = Number.isInteger(width) && width >= 16 && width <= MAX_WIDTH;
  const keyframes = useMemo(
    () => toKeyframes(analysis.track, range, validWidth ? width : clip.width),
    [analysis.track, range, width, validWidth, clip.width],
  );

  if (finding && !isMovement(finding)) {
    const { first, last } = stepFrames(clip, finding);
    return (
      <section className="keyframes" aria-label="Keyframes">
        <h3>{FINDINGS[finding.type].label}</h3>
        <p>
          {first === last ? `Frame ${first}` : `Frames ${first} to ${last}`}. The picture does not move here, so there
          are no keyframes to copy.
        </p>
        <button type="button" onClick={onWholeClip}>
          Show the whole clip
        </button>
      </section>
    );
  }

  const text = toAfterEffects(keyframes, clip, width);
  const copy = () =>
    // Not there at all on a page without HTTPS, which counts as blocked too.
    Promise.resolve()
      .then(() => navigator.clipboard.writeText(text))
      .then(
        () => setCopied({ text, worked: true }),
        () => setCopied({ text, worked: false }),
      );

  return (
    <section className="keyframes" aria-label="Keyframes">
      <h3>{finding ? `${FINDINGS[finding.type].label}, frames ${range.first} to ${range.last}` : 'The whole clip'}</h3>
      {finding && (
        <button type="button" className="text-button" onClick={onWholeClip}>
          Show the whole clip
        </button>
      )}
      <label>
        Width of your composition
        <input
          type="number"
          min={16}
          max={MAX_WIDTH}
          value={Number.isNaN(width) ? '' : width}
          aria-invalid={!validWidth}
          onChange={(event) => setWidth(event.target.valueAsNumber)}
        />
      </label>
      {!validWidth && <p className="field-error">Enter a width from 16 to {MAX_WIDTH} pixels.</p>}
      <button type="button" className="primary" disabled={!validWidth} onClick={copy}>
        Copy keyframes for After Effects
      </button>
      <p role="status">
        {copied?.text === text &&
          (copied.worked
            ? 'Copied. In After Effects, click your layer, go to the frame where it should start and paste.'
            : 'Your browser blocked copying. Allow it for this site and try again.')}
      </p>
      <p className="byline">Your layer should have the same shape as the clip and fill the composition.</p>
      <div className="keyframe-table" tabIndex={0} role="group" aria-label="Keyframe numbers">
        <table>
          <thead>
            <tr>
              <th scope="col">Frame</th>
              <th scope="col">Right</th>
              <th scope="col">Down</th>
              <th scope="col">Scale</th>
              <th scope="col">Rotation</th>
            </tr>
          </thead>
          <tbody>
            {keyframes.map((keyframe) => (
              <tr key={keyframe.frame} aria-current={keyframe.frame === frame ? 'step' : undefined}>
                <th scope="row">
                  {keyframe.frame}
                  {!keyframe.measured && <span title="Hidden in the clip, so this is a guess"> (guess)</span>}
                </th>
                <td>{fixed(keyframe.x, 0)} px</td>
                <td>{fixed(keyframe.y, 0)} px</td>
                <td>{fixed(keyframe.scale, 1)}%</td>
                <td>{fixed(keyframe.rotation, 1)}°</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
