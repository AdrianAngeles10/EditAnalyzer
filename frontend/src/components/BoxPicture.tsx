import { BLOCKS, MARK, outline, WHOLE, type Place, type Tone } from '../lib/blocks';

interface Props {
  place: Place;
  tone: Tone;
  mirrored: boolean;
  /** Only there to fill what a movement uncovers. */
  extra?: boolean;
  /** Whether straight lines can be bent. */
  curved?: boolean;
  /** What a key has left. A luma key takes the dark back first, a color key the blocks. */
  keyed?: { by: 'light' | 'color'; left: number } | null;
}

/** When each part goes, the back first and then the blocks. */
const BY_LIGHT = { back: 0.8, blocks: [0.62, 0.48, 0.34, 0.2], mark: 0.06 };
const BY_COLOR = { back: 0.22, blocks: [0.86, 0.7, 0.54, 0.38], mark: 0.06 };

/** One picture, drawn as plain blocks. */
export function BoxPicture({ place, tone, mirrored, extra = false, curved = false, keyed = null }: Props) {
  const at: Place = mirrored ? (u, v) => place(1 - u, v) : place;
  const steps = curved ? 10 : 1;
  const order = keyed?.by === 'color' ? BY_COLOR : BY_LIGHT;
  const shown = (until: number) => (keyed ? Math.max(0, Math.min(1, (keyed.left - until) / 0.08 + 0.5)) : 1);
  const back = shown(order.back);
  return (
    <g strokeLinejoin="round">
      {back > 0 && (
        <path
          d={outline(at, WHOLE, steps)}
          fill={tone.back}
          stroke={extra ? tone.back : tone.line}
          strokeWidth="4"
          opacity={back < 1 ? back : undefined}
        />
      )}
      {BLOCKS.map((block, i) => {
        const opacity = shown(order.blocks[i]!);
        return (
          opacity > 0 && (
            <path
              key={i}
              d={outline(at, block, steps)}
              fill={tone.block}
              stroke={tone.line}
              strokeOpacity={extra ? 0.25 : 0.7}
              strokeWidth="2.5"
              opacity={opacity < 1 ? opacity : undefined}
            />
          )
        );
      })}
      {!extra && shown(order.mark) > 0 && <path d={outline(at, MARK, steps)} fill={tone.line} />}
    </g>
  );
}
