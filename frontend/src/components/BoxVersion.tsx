import type { Card, Clip, ClipAnalysis } from '../api/types';
import { onCard, placeAt, sceneAt } from '../lib/movement';

const WIDTH = 1000;
const CELL = 125;
/** How far the drawing goes past the picture, so a shake or a small scale shows no empty edge. */
const EXTRA = 24;

const COLORS = [
  { back: '#7fa9bd', box: '#f3f6f7', other: '#2c4350' },
  { back: '#dda15e', box: '#fff6e8', other: '#5b3517' },
  { back: '#8fb58a', box: '#f1f7ef', other: '#2d472b' },
  { back: '#a899d6', box: '#f5f2fd', other: '#392f5e' },
];

const ONE_FRAMER = { back: '#e88fa8', box: '#fdf0f4', other: '#5e1f33' };

interface Props {
  clip: Clip;
  analysis: ClipAnalysis;
  frame: number;
}

/** The movement of a clip in one frame, drawn with plain boxes. */
export function BoxVersion({ clip, analysis, frame }: Props) {
  const height = Math.round((WIDTH * clip.height) / clip.width);
  const { shot, oneFramer, flash, black } = sceneAt(clip, analysis.findings, frame);
  const [x, y, scale, angle] = placeAt(analysis.track, frame);
  const cards = analysis.cards[frame] ?? [];
  const { back, box, other } = COLORS[shot % COLORS.length]!;
  // Each shot has its boxes on the other side, so a cut is clear without its color too.
  const side = shot % 2 === 0 ? 1 : -1;
  const lines = Array.from({ length: EXTRA * 2 + 1 }, (_, i) => (i - EXTRA) * CELL);
  const far = EXTRA * CELL;

  return (
    <svg
      className="box-version"
      viewBox={`${-WIDTH / 2} ${-height / 2} ${WIDTH} ${height}`}
      role="img"
      aria-label="The same movement with plain boxes"
    >
      {black ? (
        <rect data-scene="black" x={-WIDTH / 2} y={-height / 2} width={WIDTH} height={height} fill="#000" />
      ) : cards.length > 0 ? (
        <g data-scene="cards">
          <rect x={-WIDTH / 2} y={-height / 2} width={WIDTH} height={height} fill="#000" />
          {cards.map((card, i) => (
            <CardBox key={i} card={card} colors={oneFramer ? ONE_FRAMER : COLORS[(shot + i * 2) % COLORS.length]!} />
          ))}
        </g>
      ) : oneFramer ? (
        <g data-scene="one-framer">
          <rect x={-WIDTH / 2} y={-height / 2} width={WIDTH} height={height} fill="#1b1d1f" />
          <circle r={Math.min(WIDTH, height) * 0.32} fill="#e88fa8" />
        </g>
      ) : (
        <g
          data-scene={`shot-${shot}`}
          transform={`translate(${x * WIDTH} ${y * WIDTH}) rotate(${(angle * 180) / Math.PI}) scale(${scale})`}
        >
          <rect x={-far} y={-far} width={far * 2} height={far * 2} fill={back} />
          <path
            d={lines.map((at) => `M${at} ${-far}V${far}M${-far} ${at}H${far}`).join('')}
            stroke={box}
            strokeOpacity="0.45"
            strokeWidth="3"
          />
          <rect x={-150} y={-150} width="300" height="300" fill={box} />
          <rect x={side * 280 - 90} y={height * -0.32 - 60} width="180" height="120" fill={other} />
          <rect x={side * -280 - 75} y={height * 0.32 - 75} width="150" height="150" fill={other} />
          <rect
            x={-WIDTH / 2 + 6}
            y={-height / 2 + 6}
            width={WIDTH - 12}
            height={height - 12}
            fill="none"
            stroke={other}
            strokeWidth="12"
          />
        </g>
      )}
      {flash > 0 && (
        <rect x={-WIDTH / 2} y={-height / 2} width={WIDTH} height={height} fill="#fff" fillOpacity={flash * 0.9} />
      )}
    </svg>
  );
}

const LINES = [1, 2, 3, 4, 5].map((i) => i / 6);

function CardBox({ card, colors: { back, box, other } }: { card: Card; colors: (typeof COLORS)[number] }) {
  const place = onCard(card);
  const at = (u: number, v: number) => place(u, v).map((value) => (value * WIDTH).toFixed(1)).join(' ');
  const patch = (left: number, top: number, right: number, bottom: number) =>
    `M${at(left, top)}L${at(right, top)}L${at(right, bottom)}L${at(left, bottom)}Z`;
  return (
    <g>
      <path d={patch(0, 0, 1, 1)} fill={back} stroke={box} strokeWidth="5" strokeLinejoin="round" />
      <path
        d={LINES.map((i) => `M${at(i, 0)}L${at(i, 1)}M${at(0, i)}L${at(1, i)}`).join('')}
        stroke={box}
        strokeOpacity="0.45"
        strokeWidth="2.5"
      />
      <path d={patch(1 / 3, 1 / 3, 2 / 3, 2 / 3)} fill={box} />
      {/* Only at the top left, to show which way up the card is. */}
      <path d={patch(1 / 12, 1 / 12, 1 / 4, 1 / 4)} fill={other} />
    </g>
  );
}
