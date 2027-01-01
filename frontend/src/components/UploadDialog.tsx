import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import type { Upload } from '../api/types';
import { checkClip } from '../lib/clip-rules';
import { formatTime } from '../lib/frames';
import { firstRange, isWhole, type Range } from '../lib/trim';
import { useClipUpload } from '../lib/use-clip-upload';
import { TrimBar } from './TrimBar';

interface Props {
  file: File;
  /** What was clicked. The window grows out of it and shrinks back into it. */
  from: DOMRect | null;
  /** The person already confirmed that they may share this clip. */
  rightsKnown?: boolean;
  onUploaded: (upload: Upload) => void;
  /** Called once the window has faded out. */
  onClose: () => void;
}

/** From the middle of the screen to the middle of what was clicked. */
const pathFrom = (rect: DOMRect | null) =>
  rect &&
  ({
    '--from-x': `${rect.left + rect.width / 2 - window.innerWidth / 2}px`,
    '--from-y': `${rect.top + rect.height / 2 - window.innerHeight / 2}px`,
  } as CSSProperties);

/** Shows a clip before it is uploaded, to keep only a part of it. */
export function UploadDialog({ file, from, rightsKnown = false, onUploaded, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const playhead = useRef<HTMLDivElement>(null);
  /** Undefined until the clip is open, null when the browser cannot show it. */
  const [seconds, setSeconds] = useState<number | null>();
  const [range, setRange] = useState<Range>({ start: 0, end: 0 });
  const [allowed, setAllowed] = useState(rightsKnown);
  const { phase, problem, send, cancel } = useClipUpload((upload) => {
    onUploaded(upload);
    dialog.current?.close();
  });

  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
  }, []);

  useEffect(() => {
    const element = video.current;
    // Missing in browsers without a screen, such as the one the tests use.
    if (!element || typeof URL.createObjectURL !== 'function') return;
    const address = URL.createObjectURL(file);
    element.src = address;
    return () => URL.revokeObjectURL(address);
  }, [file]);

  const play = useCallback(() => {
    // Refused when the browser wants a click first. The clip can still be started by hand.
    video.current?.play()?.catch(() => undefined);
  }, []);

  // Repeats the chosen part. Checked on every frame, because timeupdate comes only a few times a second.
  useEffect(() => {
    if (!seconds) return;
    let next = requestAnimationFrame(function check() {
      const element = video.current;
      if (element) {
        const outside = element.currentTime >= range.end - 0.01 || element.currentTime < range.start - 0.05;
        if (!element.paused && outside && !element.seeking) element.currentTime = range.start;
        if (element.ended) play();
        if (playhead.current) playhead.current.style.left = `${(element.currentTime / seconds) * 100}%`;
      }
      next = requestAnimationFrame(check);
    });
    return () => cancelAnimationFrame(next);
  }, [seconds, range, play]);

  const opened = () => {
    const { duration, videoWidth } = video.current!;
    if (!Number.isFinite(duration) || duration <= 0 || !videoWidth) return setSeconds(null);
    setSeconds(duration);
    setRange(firstRange(duration));
    play();
  };
  const change = (next: Range, look: number) => {
    setRange(next);
    const element = video.current;
    if (!element) return;
    element.pause();
    // The end belongs to the next frame, so this shows the last one that stays.
    element.currentTime = look === next.end ? Math.max(next.start, look - 0.005) : look;
  };
  const settle = () => {
    if (video.current) video.current.currentTime = range.start;
    play();
  };
  const closed = async () => {
    cancel();
    video.current?.pause();
    const fading = dialog.current?.getAnimations?.({ subtree: true }) ?? [];
    await Promise.allSettled(fading.map(({ finished }) => finished));
    onClose();
  };

  const whole = !seconds || isWhole(range, seconds);
  const blocked = whole ? checkClip({ name: file.name, bytes: file.size, type: file.type, seconds: seconds ?? null }) : null;
  const shown = problem ?? (seconds === undefined ? null : blocked);

  return createPortal(
    <dialog
      ref={dialog}
      className="upload-dialog"
      aria-label="Choose the part to upload"
      style={pathFrom(from) ?? undefined}
      onClose={() => void closed()}
      onClick={(event) => event.target === event.currentTarget && !phase && dialog.current?.close()}
    >
      <div className="upload-box">
        <video
          ref={video}
          muted
          playsInline
          hidden={seconds === null}
          onLoadedMetadata={opened}
          onError={() => setSeconds(null)}
          onClick={(event) => (event.currentTarget.paused ? play() : event.currentTarget.pause())}
        />
        {seconds === null && <p>Your browser cannot show this clip, so it can only be uploaded whole.</p>}
        {seconds && (
          <>
            <TrimBar
              file={file}
              seconds={seconds}
              range={range}
              disabled={phase !== null}
              playhead={playhead}
              onChange={change}
              onSettle={settle}
            />
            <p className="trim-times">
              <span>
                {formatTime(range.start * 1000)} to {formatTime(range.end * 1000)}
              </span>
              <strong>{formatTime((range.end - range.start) * 1000)}</strong>
            </p>
          </>
        )}
        {shown && (
          <p className="form-error" role="alert">
            {shown}
          </p>
        )}
        {phase ? (
          <div className="sending">
            <progress value={phase.share} aria-label={phase.name} />
            <span className="meta">{phase.name}</span>
            <button type="button" onClick={cancel}>
              Stop
            </button>
          </div>
        ) : (
          <div className="upload-actions">
            {!rightsKnown && (
              <label className="check-label">
                <input type="checkbox" checked={allowed} onChange={(event) => setAllowed(event.target.checked)} />
                <span>I made this clip or may share it</span>
              </label>
            )}
            <button type="button" onClick={() => dialog.current?.close()}>
              Cancel
            </button>
            <button
              type="button"
              className="primary"
              disabled={!allowed || seconds === undefined || blocked !== null}
              onClick={() => send({ file, part: whole ? null : range })}
            >
              {whole ? 'Upload' : 'Cut and upload'}
            </button>
          </div>
        )}
      </div>
    </dialog>,
    document.body,
  );
}
