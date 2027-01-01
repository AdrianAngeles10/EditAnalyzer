/** How much fine detail there is along a direction, compared to coarse detail. Low means blurred. */
export interface Sharpness {
  /** Along eight directions, from 0 to 157.5 degrees. */
  along: number[];
  /** Away from the middle, and around it. */
  outward: number;
  around: number;
  /** All directions together. */
  all: number;
  /** How much there is to see at all. */
  detail: number;
}

const DIRECTIONS = Array.from({ length: 8 }, (_, i) => {
  const angle = (i * Math.PI) / 8;
  return [Math.cos(angle), Math.sin(angle)] as const;
});
const NEAR = 1;
const FAR = 6;
/** For directions in between, where the value has to be mixed from four dots. */
const CLOSE = 1.5;
const EDGE = FAR + 1;

/**
 * Compares neighboring dots with dots that are further apart. In a sharp picture close dots already
 * differ a lot. Blur makes them alike, but only along the direction it goes.
 */
export function sharpnessOf(image: Uint8Array, width: number, height: number): Sharpness {
  const near = new Float64Array(8);
  const far = new Float64Array(8);
  const round = [0, 0, 0, 0];
  const offsets = DIRECTIONS.map(([x, y]) => [
    Math.round(y * NEAR * 1.3) * width + Math.round(x * NEAR * 1.3),
    Math.round(y * FAR) * width + Math.round(x * FAR),
    Math.hypot(Math.round(y * NEAR * 1.3), Math.round(x * NEAR * 1.3)),
    Math.hypot(Math.round(y * FAR), Math.round(x * FAR)),
  ] as const);
  const between = (x: number, y: number) => {
    const left = Math.floor(x);
    const top = Math.floor(y);
    const at = top * width + left;
    const [fx, fy] = [x - left, y - top];
    return (
      (image[at]! * (1 - fx) + image[at + 1]! * fx) * (1 - fy) +
      (image[at + width]! * (1 - fx) + image[at + width + 1]! * fx) * fy
    );
  };
  let count = 0;
  for (let y = EDGE; y < height - EDGE; y += 2) {
    for (let x = EDGE; x < width - EDGE; x += 2) {
      const at = y * width + x;
      const angle = Math.atan2(y - height / 2, x - width / 2);
      const outside = Math.hypot(y - height / 2, x - width / 2) > Math.min(width, height) * 0.25;
      for (let d = 0; d < 8; d++) {
        const [close, wide, closeLength, wideLength] = offsets[d]!;
        const a = (image[at + close]! - image[at - close]!) ** 2 / closeLength;
        const b = (image[at + wide]! - image[at - wide]!) ** 2 / wideLength;
        near[d]! += a;
        far[d]! += b;
      }
      if (outside) {
        const [ux, uy] = [Math.cos(angle), Math.sin(angle)];
        for (const [k, dx, dy] of [[0, ux, uy], [2, -uy, ux]] as const) {
          round[k]! += (between(x + dx * CLOSE, y + dy * CLOSE) - between(x - dx * CLOSE, y - dy * CLOSE)) ** 2 / CLOSE;
          round[k + 1]! += (between(x + dx * FAR, y + dy * FAR) - between(x - dx * FAR, y - dy * FAR)) ** 2 / FAR;
        }
      }
      count++;
    }
  }
  const sum = (values: Float64Array) => values.reduce((total, value) => total + value, 0);
  const floor = count * 0.5;
  return {
    along: Array.from(near, (value, d) => value / (far[d]! + floor)),
    outward: round[0]! / (round[1]! + floor / 4),
    around: round[2]! / (round[3]! + floor / 4),
    all: sum(near) / (sum(far) + floor * 8),
    detail: sum(far) / (8 * count),
  };
}
