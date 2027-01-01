/** Turns a place on a picture, from 0 to 1 in both directions, into a place in the drawing. */
export type Place = (u: number, v: number) => readonly [number, number];

/** Dark fills with thin pale edges, all equally muted. One tone stands for one shot or picture. */
export interface Tone {
  back: string;
  block: string;
  line: string;
}

export const TONES: Tone[] = [
  { back: '#100e17', block: '#2c2936', line: '#a6a0be' },
  { back: '#091017', block: '#212d37', line: '#8ea8bf' },
  { back: '#061212', block: '#1d2f2f', line: '#84aead' },
  { back: '#08120d', block: '#212f27', line: '#8dae9b' },
];

/** Warm and brighter, because it stands out in the clip too. */
export const ONE_FRAMER_TONE: Tone = { back: '#351f23', block: '#654248', line: '#d9b0b7' };

type Block = readonly [left: number, top: number, right: number, bottom: number];

/** Uneven on purpose, so that any move, turn or flip can be seen. */
export const BLOCKS: Block[] = [
  [0.3, 0.26, 0.64, 0.68],
  [0.72, 0.14, 0.91, 0.42],
  [0.1, 0.79, 0.5, 0.89],
  [0.76, 0.6, 0.86, 0.7],
];
/** Filled with the line color, to show which corner is the top left one. */
export const MARK: Block = [0.08, 0.1, 0.17, 0.16];

/** @param steps how many pieces each side has. One is enough until something bends it. */
export function outline(place: Place, [left, top, right, bottom]: Block, steps = 1): string {
  const corner = (u: number, v: number) =>
    place(u, v)
      .map((value) => value.toFixed(1))
      .join(' ');
  const corners = [[left, top], [right, top], [right, bottom], [left, bottom]] as const;
  const points = corners.flatMap(([u, v], i) => {
    const [nextU, nextV] = corners[(i + 1) % 4]!;
    return Array.from({ length: steps }, (_, k) => corner(u + ((nextU - u) * k) / steps, v + ((nextV - v) * k) / steps));
  });
  return `M${points.join('L')}Z`;
}

export const WHOLE: Block = [0, 0, 1, 1];
