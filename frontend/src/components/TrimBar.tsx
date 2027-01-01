import { useEffect, useRef, type PointerEvent, type RefObject } from 'react';
import { drawFilmstrip } from '../lib/cut-clip';
import { formatTime } from '../lib/frames';
import { moveEnd, moveStart, shift, type Range } from '../lib/trim';

interface Props {
  file: File;
  seconds: number;
  range: Range;
  disabled: boolean;
  /** Moved by the player while the clip runs. */
  playhead: RefObject<HTMLDivElement | null>;
  /** @param look the moment to show meanwhile */
  onChange: (range: Range, look: number) => void;
  /** The person let go. */
  onSettle: () => void;
}

const percent = (value: number, of: number) => `${(value / of) * 100}%`;

/** The whole clip as a strip of pictures, with a handle on each end of the part to keep. */
export function TrimBar({ file, seconds, range, disabled, playhead, onChange, onSettle }: Props) {
  const strip = useRef<HTMLCanvasElement>(null);
  const grabbed = useRef<{ x: number; range: Range } | null>(null);

  useEffect(() => {
    const canvas = strip.current;
    if (!canvas) return;
    const control = new AbortController();
    const sharp = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, canvas.clientWidth * sharp);
    canvas.height = Math.max(1, canvas.clientHeight * sharp);
    // The handles work without pictures too.
    drawFilmstrip(file, seconds, canvas, control.signal).catch(() => undefined);
    return () => control.abort();
  }, [file, seconds]);

  const drag = (event: PointerEvent<HTMLDivElement>) => {
    if (!grabbed.current) return;
    const width = event.currentTarget.parentElement!.clientWidth;
    const next = shift(grabbed.current.range, ((event.clientX - grabbed.current.x) / width) * seconds, seconds);
    onChange(next, next.start);
  };
  const drop = () => {
    if (!grabbed.current) return;
    grabbed.current = null;
    onSettle();
  };

  const handle = (end: 'start' | 'end') => (
    <input
      type="range"
      className={`trim-${end}`}
      aria-label={end === 'start' ? 'Start' : 'End'}
      aria-valuetext={formatTime(range[end] * 1000)}
      min={0}
      max={seconds}
      step="any"
      value={range[end]}
      disabled={disabled}
      onChange={(event) => {
        const to = Number(event.target.value);
        const next = end === 'start' ? moveStart(range, to, seconds) : moveEnd(range, to, seconds);
        onChange(next, next[end]);
      }}
      onKeyDown={(event) => {
        const by = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[event.key];
        if (!by) return;
        // About one frame at a time, or half a second with Shift.
        event.preventDefault();
        const to = range[end] + by * (event.shiftKey ? 0.5 : 0.03);
        const next = end === 'start' ? moveStart(range, to, seconds) : moveEnd(range, to, seconds);
        onChange(next, next[end]);
      }}
      // Also counts when the mouse is let go somewhere else on the page.
      onPointerDown={(event) => event.currentTarget.setPointerCapture(event.pointerId)}
      onLostPointerCapture={onSettle}
      onKeyUp={onSettle}
    />
  );

  return (
    <div className="trim">
      <canvas ref={strip} aria-hidden />
      <div className="trim-off" style={{ left: 0, width: percent(range.start, seconds) }} />
      <div className="trim-off" style={{ right: 0, width: percent(seconds - range.end, seconds) }} />
      <div
        className="trim-part"
        style={{ left: percent(range.start, seconds), width: percent(range.end - range.start, seconds) }}
        onPointerDown={(event) => {
          if (disabled) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          grabbed.current = { x: event.clientX, range };
        }}
        onPointerMove={drag}
        onPointerUp={drop}
        onPointerCancel={drop}
      />
      <div className="trim-playhead" ref={playhead} aria-hidden />
      {handle('start')}
      {handle('end')}
    </div>
  );
}
