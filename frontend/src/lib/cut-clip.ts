import type { Range } from './trim';

/** A problem with cutting, in words for the person. */
export class CutError extends Error {}

const aborted = () => new DOMException('Canceled', 'AbortError');

// Only loaded once someone picks a clip, so that the other pages stay small.
async function openVideo(file: File) {
  const video = await import('mediabunny');
  const input = new video.Input({
    source: new video.BlobSource(file),
    formats: [video.MP4, video.QTFF, video.WEBM, video.MATROSKA],
  });
  return { video, input };
}

/**
 * Makes a new file with only the chosen part. Everything happens in the browser. The part is encoded
 * again, because a plain copy could only start at a keyframe. Sound is left out, as the server drops it.
 */
export async function cutClip(
  file: File,
  { start, end }: Range,
  signal: AbortSignal,
  onProgress: (share: number) => void,
): Promise<File> {
  const { video, input } = await openVideo(file);
  try {
    const track = await input.getPrimaryVideoTrack();
    const size = track && { width: await track.getDisplayWidth(), height: await track.getDisplayHeight() };
    const codec = size && (await video.getFirstEncodableVideoCodec(['avc', 'vp9', 'av1'], size));
    if (!codec) throw new CutError('This browser cannot cut this clip. Try Chrome or Edge.');

    // Cutting through the middle of a frame would leave a sliver of it, which spoils the frame rate.
    const frames = new video.EncodedPacketSink(track);
    const first = await frames.getPacket(start + 0.001, { metadataOnly: true });
    const last = await frames.getPacket(end - 0.001, { metadataOnly: true });
    const trim = {
      start: first ? Math.max(0, first.timestamp) : start,
      end: last?.duration ? last.timestamp + last.duration : end,
    };

    const target = new video.BufferTarget();
    const conversion = await video.Conversion.init({
      input,
      output: new video.Output({ format: new video.Mp4OutputFormat({ fastStart: 'in-memory' }), target }),
      trim,
      video: { codec, quality: video.QUALITY_VERY_HIGH, forceTranscode: true },
      audio: { discard: true },
      showWarnings: false,
    });
    if (!conversion.isValid) throw new CutError('This browser cannot read this clip. Try Chrome or Edge.');

    conversion.onProgress = onProgress;
    const cancel = () => void conversion.cancel();
    if (signal.aborted) throw aborted();
    signal.addEventListener('abort', cancel, { once: true });
    await conversion.execute();
    signal.removeEventListener('abort', cancel);
    return new File([target.buffer!], `${file.name.replace(/\.[^.]*$/, '')}.mp4`, { type: 'video/mp4' });
  } catch (error) {
    if (signal.aborted) throw aborted();
    if (error instanceof CutError) throw error;
    throw new CutError('Cutting did not work. Export the part from your editing program instead.');
  } finally {
    input.dispose();
  }
}

/** Fills a canvas with small pictures from the clip, side by side. */
export async function drawFilmstrip(file: File, seconds: number, canvas: HTMLCanvasElement, signal: AbortSignal) {
  const context = canvas.getContext('2d');
  if (!context) return;
  const { video, input } = await openVideo(file);
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track || signal.aborted || !(await track.canDecode())) return;
    const ratio = (await track.getDisplayWidth()) / (await track.getDisplayHeight());
    const count = Math.max(1, Math.min(24, Math.round(canvas.width / (canvas.height * ratio))));
    const width = canvas.width / count;
    const sink = new video.CanvasSink(track, {
      width: Math.ceil(width),
      height: canvas.height,
      fit: 'cover',
      poolSize: 1,
    });
    const times = Array.from({ length: count }, (_, index) => ((index + 0.5) / count) * seconds);
    let index = 0;
    for await (const picture of sink.canvasesAtTimestamps(times)) {
      if (signal.aborted) return;
      if (picture) context.drawImage(picture.canvas, index * width, 0);
      index++;
    }
  } finally {
    input.dispose();
  }
}
