import { useId } from 'react';
import type { Clip, ClipAnalysis } from '../api/types';
import { ONE_FRAMER_TONE, TONES, type Place } from '../lib/blocks';
import { bent, boxLookAt, moved } from '../lib/box-look';
import { onCard, placeAt, sceneAt } from '../lib/movement';
import { BoxEffects } from './BoxEffects';
import { BoxPicture } from './BoxPicture';

const WIDTH = 1000;
/** Copies of the picture on every side, so that a shake or a small scale shows no empty edge. */
const AROUND = [-2, -1, 0, 1, 2];

interface Props {
  clip: Clip;
  analysis: ClipAnalysis;
  frame: number;
}

/** A clip in one frame, drawn with plain blocks: how it moves and which effects are on it. */
export function BoxVersion({ clip, analysis, frame }: Props) {
  const frameId = useId();
  const height = Math.round((WIDTH * clip.height) / clip.width);
  const { shot, oneFramer, flash, black } = sceneAt(clip, analysis.findings, frame);
  const cards = analysis.cards[frame] ?? [];
  const look = boxLookAt(clip, analysis, frame, (at) => sceneAt(clip, analysis.findings, at).shot);
  const { key, bend } = look;
  const toneOf = (index: number) => (oneFramer ? ONE_FRAMER_TONE : TONES[index % TONES.length]!);
  const screen = { x: -WIDTH / 2, y: -height / 2, width: WIDTH, height };
  const warp = (place: Place) => bent(place, bend, WIDTH);

  const drawShot = (index: number, keyed: { by: 'light' | 'color'; left: number } | null = null) => {
    const track = placeAt(analysis.track, frame);
    const [x, y, scale, angle] = track;
    return (
      <g
        data-scene={`shot-${index}`}
        transform={bend ? undefined : `translate(${x * WIDTH} ${y * WIDTH}) rotate(${(angle * 180) / Math.PI}) scale(${scale})`}
      >
        {AROUND.flatMap((row) =>
          AROUND.map((column) => {
            const place: Place = (u, v) => [(u - 0.5 + column) * WIDTH, (v - 0.5 + row) * height];
            return (
              <BoxPicture
                key={`${row} ${column}`}
                // What is bent has to be where it belongs first.
                place={bend ? warp(moved(place, track, WIDTH)) : place}
                curved={bend !== 0}
                tone={toneOf(index)}
                // Each shot has its blocks on the other side, so a cut is clear without its color too.
                mirrored={index % 2 === 1}
                extra={row !== 0 || column !== 0}
                keyed={keyed}
              />
            );
          }),
        )}
      </g>
    );
  };

  /** A picture that goes away, over what is below it. */
  const drawKey = ({ kind, left, onto, shot: top }: NonNullable<typeof key>) => (
    <g data-scene="key">
      {onto === 'next' ? drawShot(top + 1) : <rect {...screen} x={-WIDTH} y={-WIDTH} width={WIDTH * 2} height={WIDTH * 2} fill="#000" />}
      {kind === 'light' || kind === 'color' ? (
        drawShot(onto === 'next' ? top : shot, { by: kind, left })
      ) : (
        <g opacity={left}>{drawShot(top)}</g>
      )}
    </g>
  );

  return (
    <svg
      className="box-version"
      viewBox={`${screen.x} ${screen.y} ${WIDTH} ${height}`}
      role="img"
      aria-label="The same clip with plain boxes"
    >
      {/* A tall clip leaves room at the sides, where nothing belongs. */}
      <clipPath id={frameId}>
        <rect {...screen} />
      </clipPath>
      <g clipPath={`url(#${frameId})`}>
        {black ? (
          <rect data-scene="black" {...screen} fill="#000" />
        ) : (
          <BoxEffects look={look} width={WIDTH} height={height}>
            {cards.length > 0 ? (
              <g data-scene="cards">
                <rect {...screen} fill="#000" />
                {cards.map((card, i) => {
                  const place = onCard(card);
                  const scaled: Place = (u, v) => place(u, v).map((value) => value * WIDTH) as [number, number];
                  return (
                    <BoxPicture key={i} place={warp(scaled)} curved={bend !== 0} tone={toneOf(shot + i * 2)} mirrored={false} />
                  );
                })}
              </g>
            ) : oneFramer ? (
              <g data-scene="one-framer">
                <BoxPicture
                  place={warp((u, v) => [(u - 0.5) * WIDTH, (v - 0.5) * height])}
                  curved={bend !== 0}
                  tone={ONE_FRAMER_TONE}
                  mirrored
                />
              </g>
            ) : key ? (
              drawKey(key)
            ) : (
              drawShot(shot)
            )}
          </BoxEffects>
        )}
        {flash > 0 && <rect {...screen} fill="#e6e4ec" fillOpacity={flash * 0.85} />}
      </g>
    </svg>
  );
}
