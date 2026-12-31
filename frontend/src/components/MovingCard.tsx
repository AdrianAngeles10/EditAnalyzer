import { useEffect, useRef } from 'react';
import { BLOCKS, MARK, outline, TONES, WHOLE, type Place } from '../lib/blocks';
import { cornersOf, poseAt, type Pose } from '../lib/card-pose';
import { onCard } from '../lib/movement';

const SIZE = { width: 1, height: 0.68 };
/** Moves on in steps, like the frames of a clip. */
const FRAME_MS = 1000 / 30;
/** Earlier frames stay behind as thin outlines, the way an animator checks a move. */
const TRAIL = [0.42, 0.34, 0.26, 0.18, 0.1];
const TONE = TONES[0]!;

function placeIn(pose: Pose): Place {
  const place = onCard({ corners: cornersOf(pose, SIZE.width, SIZE.height), turn: null });
  return (u, v) => {
    const [x, y] = place(u, v);
    return [x * 1000, y * 1000];
  };
}

const degrees = (value: number) => `${value < 0 ? '-' : '+'}${Math.abs(value).toFixed(0).padStart(2, '0')}°`;
const describe = ({ rx, ry, rz, scale }: Pose) =>
  `X ${degrees(rx)}  Y ${degrees(ry)}  Z ${degrees(rz)}  scale ${(scale * 100).toFixed(0)}%`;

/** A card that makes the moves the site recognizes, with the numbers it would measure. */
export function MovingCard() {
  const drawing = useRef<SVGSVGElement>(null);
  const numbers = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    const element = drawing.current;
    if (!element) return;
    // Straight to the page, because drawing the whole component again 30 times a second is not needed.
    const show = (seconds: number) => {
      const pose = poseAt(seconds);
      const place = placeIn(pose);
      const shapes = [
        ...TRAIL.map((ago) => outline(placeIn(poseAt(seconds - ago)), WHOLE)),
        outline(place, WHOLE),
        BLOCKS.map((block) => outline(place, block)).join(''),
        outline(place, MARK),
      ];
      shapes.forEach((shape, i) => element.children[i]?.setAttribute('d', shape));
      if (numbers.current) numbers.current.textContent = describe(pose);
    };
    show(0);
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    let request = 0;
    let last = -1;
    const tick = (now: number) => {
      const frame = Math.floor(now / FRAME_MS);
      if (frame !== last) show((frame * FRAME_MS) / 1000);
      last = frame;
      request = requestAnimationFrame(tick);
    };
    const observer = new IntersectionObserver(([entry]) => {
      cancelAnimationFrame(request);
      if (entry?.isIntersecting) request = requestAnimationFrame(tick);
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(request);
    };
  }, []);

  return (
    <div className="moving-card" aria-hidden>
      <svg ref={drawing} viewBox="-720 -560 1440 1120">
        {TRAIL.map((ago, i) => (
          <path key={ago} fill="none" stroke={TONE.line} strokeWidth="2" strokeOpacity={0.12 + i * 0.09} />
        ))}
        <path fill={TONE.back} stroke={TONE.line} strokeWidth="3.5" />
        <path fill={TONE.block} stroke={TONE.line} strokeOpacity="0.55" strokeWidth="2" />
        <path fill={TONE.line} />
      </svg>
      <p ref={numbers} className="meta" />
    </div>
  );
}
