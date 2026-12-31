import type { Clip, ClipAnalysis } from '../api/types';
import { BLOCKS, MARK, ONE_FRAMER_TONE, outline, TONES, WHOLE, type Place, type Tone } from '../lib/blocks';
import { onCard, placeAt, sceneAt } from '../lib/movement';

const WIDTH = 1000;
/** Copies of the picture on every side, so that a shake or a small scale shows no empty edge. */
const AROUND = [-2, -1, 0, 1, 2];

interface Props {
  clip: Clip;
  analysis: ClipAnalysis;
  frame: number;
}

/** The movement of a clip in one frame, drawn with plain blocks. */
export function BoxVersion({ clip, analysis, frame }: Props) {
  const height = Math.round((WIDTH * clip.height) / clip.width);
  const { shot, oneFramer, flash, black } = sceneAt(clip, analysis.findings, frame);
  const [x, y, scale, angle] = placeAt(analysis.track, frame);
  const cards = analysis.cards[frame] ?? [];
  const toneOf = (index: number) => (oneFramer ? ONE_FRAMER_TONE : TONES[index % TONES.length]!);
  const screen = { x: -WIDTH / 2, y: -height / 2, width: WIDTH, height };

  return (
    <svg
      className="box-version"
      viewBox={`${screen.x} ${screen.y} ${WIDTH} ${height}`}
      role="img"
      aria-label="The same movement with plain boxes"
    >
      {black ? (
        <rect data-scene="black" {...screen} fill="#000" />
      ) : cards.length > 0 ? (
        <g data-scene="cards">
          <rect {...screen} fill="#000" />
          {cards.map((card, i) => {
            const place = onCard(card);
            const scaled: Place = (u, v) => place(u, v).map((value) => value * WIDTH) as [number, number];
            return <Picture key={i} place={scaled} tone={toneOf(shot + i * 2)} mirrored={false} />;
          })}
        </g>
      ) : oneFramer ? (
        <g data-scene="one-framer">
          <Picture place={(u, v) => [(u - 0.5) * WIDTH, (v - 0.5) * height]} tone={ONE_FRAMER_TONE} mirrored />
        </g>
      ) : (
        <g
          data-scene={`shot-${shot}`}
          transform={`translate(${x * WIDTH} ${y * WIDTH}) rotate(${(angle * 180) / Math.PI}) scale(${scale})`}
        >
          {AROUND.flatMap((row) =>
            AROUND.map((column) => (
              <Picture
                key={`${row} ${column}`}
                place={(u, v) => [(u - 0.5 + column) * WIDTH, (v - 0.5 + row) * height]}
                tone={toneOf(shot)}
                // Each shot has its blocks on the other side, so a cut is clear without its color too.
                mirrored={shot % 2 === 1}
                extra={row !== 0 || column !== 0}
              />
            )),
          )}
        </g>
      )}
      {flash > 0 && <rect {...screen} fill="#e6e4ec" fillOpacity={flash * 0.85} />}
    </svg>
  );
}

interface PictureProps {
  place: Place;
  tone: Tone;
  mirrored: boolean;
  /** Only there to fill what a movement uncovers. */
  extra?: boolean;
}

function Picture({ place, tone, mirrored, extra = false }: PictureProps) {
  const at: Place = mirrored ? (u, v) => place(1 - u, v) : place;
  return (
    <g strokeLinejoin="round">
      <path d={outline(at, WHOLE)} fill={tone.back} stroke={extra ? tone.back : tone.line} strokeWidth="4" />
      <path
        d={BLOCKS.map((block) => outline(at, block)).join('')}
        fill={tone.block}
        stroke={tone.line}
        strokeOpacity={extra ? 0.25 : 0.7}
        strokeWidth="2.5"
      />
      {!extra && <path d={outline(at, MARK)} fill={tone.line} />}
    </g>
  );
}
