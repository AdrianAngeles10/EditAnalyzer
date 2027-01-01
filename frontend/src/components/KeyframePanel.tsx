import { useMemo, useState } from 'react';
import type { Clip, ClipAnalysis, Finding } from '../api/types';
import { FINDINGS } from '../lib/findings';
import { stepFrames } from '../lib/frames';
import {
  cardShape,
  cardsIn,
  copyRange,
  fixed,
  isMovement,
  toAfterEffects,
  toCardKeyframes,
  toKeyframes,
  type Keyframe,
} from '../lib/movement';

const MAX_WIDTH = 8192;
const PAGE = 60;
const MAX_ROWS = PAGE * 3;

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
  const [copied, setCopied] = useState<{ keyframes: Keyframe[]; worked: boolean } | null>(null);
  const range = useMemo(() => copyRange(clip, analysis, finding), [clip, analysis, finding]);
  const validWidth = Number.isInteger(width) && width >= 16 && width <= MAX_WIDTH;
  const [numbers, setNumbers] = useState(false);
  const [picked, setPicked] = useState(0);
  const count = useMemo(() => cardsIn(analysis.cards, range), [analysis.cards, range]);
  const which = Math.min(picked, Math.max(0, count - 1));
  const keyframes = useMemo(() => {
    const size = validWidth ? width : clip.width;
    return count > 0 ? toCardKeyframes(analysis.cards, range, which, size) : toKeyframes(analysis.track, range, size);
  }, [analysis, range, count, which, width, validWidth, clip.width]);

  if (finding && !isMovement(finding)) {
    const { first, last } = stepFrames(clip, finding);
    return (
      <section className="keyframes" aria-label="Keyframes">
        <h3>{FINDINGS[finding.type].label}</h3>
        <p>{first === last ? `Frame ${first}` : `Frames ${first} to ${last}`}. Nothing moves here.</p>
        <button type="button" onClick={onWholeClip}>
          Whole clip
        </button>
      </section>
    );
  }

  const copy = () => {
    const text = toAfterEffects(keyframes, clip, width);
    // Not there at all on a page without HTTPS, which counts as blocked too.
    void Promise.resolve()
      .then(() => navigator.clipboard.writeText(text))
      .then(
        () => setCopied({ keyframes, worked: true }),
        () => setCopied({ keyframes, worked: false }),
      );
  };
  // The part around the frame on screen. A minute has thousands of rows.
  const at = keyframes.findIndex((keyframe) => keyframe.frame >= frame);
  const from =
    keyframes.length <= MAX_ROWS ? 0 : Math.max(0, Math.floor((at < 0 ? keyframes.length : at) / PAGE) * PAGE - PAGE);
  const rows = keyframes.slice(from, from + MAX_ROWS);

  return (
    <section className="keyframes" aria-label="Keyframes">
      <h3>{finding ? `${FINDINGS[finding.type].label}, frames ${range.first} to ${range.last}` : 'The whole clip'}</h3>
      {finding && (
        <button type="button" className="text-button" onClick={onWholeClip}>
          Whole clip
        </button>
      )}
      {count > 1 && (
        <div className="type-filter" role="group" aria-label="Picture">
          {[0, 1].map((i) => (
            <button key={i} type="button" aria-pressed={which === i} onClick={() => setPicked(i)}>
              Picture {i + 1}
            </button>
          ))}
        </div>
      )}
      <label>
        Composition width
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
        Copy for After Effects
      </button>
      <p role="status">
        {copied?.keyframes === keyframes &&
          (copied.worked
            ? 'Copied. Paste it on your layer in After Effects.'
            : 'Your browser blocked copying. Allow it and try again.')}
      </p>
      {count > 0 && (
        <p className="meta">
          Layer {width} × {Math.round(width * cardShape(analysis.cards, range, which))}, 3D switch on
        </p>
      )}
      <button type="button" className="text-button" aria-expanded={numbers} onClick={() => setNumbers(!numbers)}>
        {numbers ? 'Hide the numbers' : 'Show the numbers'}
      </button>
      {numbers && (
        <>
          {rows.length < keyframes.length && (
            <p className="meta">
              Frames {rows[0]?.frame} to {rows.at(-1)?.frame} of {keyframes.length}
            </p>
          )}
          <div className="keyframe-table" tabIndex={0} role="group" aria-label="Keyframe numbers">
            <table>
              <thead>
                <tr>
                  <th scope="col">Frame</th>
                  <th scope="col">Right</th>
                  <th scope="col">Down</th>
                  <th scope="col">Scale</th>
                  {count > 0 && <th scope="col">X turn</th>}
                  {count > 0 && <th scope="col">Y turn</th>}
                  <th scope="col">{count > 0 ? 'Z turn' : 'Rotation'}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((keyframe) => (
                  <tr key={keyframe.frame} aria-current={keyframe.frame === frame ? 'step' : undefined}>
                    <th scope="row">
                      {keyframe.frame}
                      {!keyframe.measured && <span title="Hidden in the clip, so this is a guess"> (guess)</span>}
                    </th>
                    <td>{fixed(keyframe.x, 0)} px</td>
                    <td>{fixed(keyframe.y, 0)} px</td>
                    <td>{fixed(keyframe.scale, 1)}%</td>
                    {keyframe.turn && <td>{fixed(keyframe.turn.x, 1)}°</td>}
                    {keyframe.turn && <td>{fixed(keyframe.turn.y, 1)}°</td>}
                    <td>{fixed(keyframe.rotation, 1)}°</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
