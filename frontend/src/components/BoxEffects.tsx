import { useId, type ReactNode } from 'react';
import type { BoxLook } from '../lib/box-look';

interface Props {
  look: BoxLook;
  width: number;
  height: number;
  children: ReactNode;
}

const COPIES = Array.from({ length: 12 }, (_, k) => k + 1);

/** Puts the effects of one frame on top of the boxes, in the order an editor would stack them. */
export function BoxEffects({ look, width, height, children }: Props) {
  const id = useId();
  // Wide enough for what a turned or blurred picture needs around it.
  const reach = Math.hypot(width, height) * 0.75;
  const area = { x: -reach, y: -reach, width: reach * 2, height: reach * 2, filterUnits: 'userSpaceOnUse' as const };
  const { blur, key, hue, gray, inverted, split, mosaic, border } = look;
  const screen = { x: -width / 2, y: -height / 2, width, height };

  let content = children;
  const filter = (name: string, steps: ReactNode) => {
    content = (
      <g data-look={name} filter={`url(#${id}${name})`}>
        <filter id={`${id}${name}`} {...area} colorInterpolationFilters="sRGB">
          {steps}
        </filter>
        {content}
      </g>
    );
  };

  if (key?.kind === 'pieces') {
    const strength = 420 * Math.sin(Math.PI * Math.max(0.15, Math.min(0.85, key.left)));
    filter('pieces', (
      <>
        <feTurbulence baseFrequency="0.004 0.009" numOctaves="2" seed="4" />
        {/* A few flat steps instead of smooth waves, so that it breaks into pieces. */}
        <feComponentTransfer>
          <feFuncR type="discrete" tableValues="0 0.2 0.45 0.3 0.75 0.6 1" />
          <feFuncG type="discrete" tableValues="0.3 0.6 0.4 0.55 0.35 0.7 0.5" />
        </feComponentTransfer>
        <feDisplacementMap in="SourceGraphic" scale={strength} xChannelSelector="R" yChannelSelector="G" />
      </>
    ));
  }
  if (blur?.kind === 'even') filter('blur', <feGaussianBlur stdDeviation={6 + 34 * blur.strength} />);
  if (blur?.kind === 'line') {
    // SVG blurs along its own axes, so the picture is turned for it and then turned back.
    const before = content;
    content = <g transform={`rotate(${-blur.angle})`}>{before}</g>;
    filter('line', <feGaussianBlur stdDeviation={`${20 + 90 * blur.strength} 0`} />);
    content = <g transform={`rotate(${blur.angle})`}>{content}</g>;
  }
  if (blur?.kind === 'zoom' || blur?.kind === 'spin') {
    const spread = (blur.kind === 'zoom' ? 0.5 : 34) * blur.strength;
    content = (
      <g data-look={blur.kind}>
        <g id={`${id}one`}>{content}</g>
        {COPIES.map((k) => (
          <use
            key={k}
            href={`#${id}one`}
            // Each copy counts for as much as all the ones below it, so the mix is even.
            opacity={1 / (k + 1)}
            transform={blur.kind === 'zoom' ? `scale(${1 + (spread * k) / 12})` : `rotate(${spread * (k / 12 - 0.5)})`}
          />
        ))}
      </g>
    );
  }
  if (mosaic) {
    filter('mosaic', (
      <>
        <feFlood x={-reach} y={-reach} width="4" height="4" />
        <feComposite x={-reach} y={-reach} width="48" height="48" />
        <feTile result="dots" />
        <feComposite in="SourceGraphic" in2="dots" operator="in" />
        <feMorphology operator="dilate" radius="23" />
      </>
    ));
  }
  if (mosaic) {
    // Straight boxes stay straight in squares, so every second square is a little lighter.
    content = (
      <g>
        {content}
        <pattern id={`${id}cells`} width="96" height="96" patternUnits="userSpaceOnUse">
          <path d="M0 0h48v48h48v48h-48v-48h-48Z" fill="#fff" fillOpacity="0.06" />
        </pattern>
        <rect {...screen} fill={`url(#${id}cells)`} />
      </g>
    );
  }
  if (split) {
    const only = (channel: number) =>
      [0, 1, 2].map((row) => [0, 1, 2, 3, 4].map((column) => (row === column && row === channel ? 1 : 0)).join(' ')).join(' ') +
      ' 0 0 0 1 0';
    filter('split', (
      <>
        <feColorMatrix in="SourceGraphic" values={only(0)} />
        <feOffset dx="-22" result="red" />
        <feColorMatrix in="SourceGraphic" values={only(1)} result="green" />
        <feColorMatrix in="SourceGraphic" values={only(2)} />
        <feOffset dx="22" result="blue" />
        <feBlend in="red" in2="green" mode="screen" />
        <feBlend in2="blue" mode="screen" />
        {/* The pale boxes have little color of their own. */}
        <feColorMatrix type="saturate" values="1.3" />
        <feColorMatrix values="1.5 0 0 0 0 0 1.5 0 0 0 0 0 1.5 0 0 0 0 0 1 0" />
      </>
    ));
  }
  if (hue) {
    filter('hue', (
      <>
        <feColorMatrix type="saturate" values="2.4" />
        <feColorMatrix type="hueRotate" values={String(hue)} />
      </>
    ));
  }
  if (gray) filter('gray', <feColorMatrix type="saturate" values="0" />);
  if (inverted) filter('invert', <feColorMatrix values="-1 0 0 0 1 0 -1 0 0 1 0 0 -1 0 1 0 0 0 1 0" />);

  return (
    <>
      {content}
      {border && (
        <path
          data-look="border"
          fill={border.color}
          fillRule="evenodd"
          d={
            `M${screen.x} ${screen.y}h${width}v${height}h${-width}Z` +
            `M${screen.x + border.left * width} ${screen.y + border.top * height}` +
            `h${width * (1 - border.left - border.right)}v${height * (1 - border.top - border.bottom)}` +
            `h${-width * (1 - border.left - border.right)}Z`
          }
        />
      )}
    </>
  );
}
