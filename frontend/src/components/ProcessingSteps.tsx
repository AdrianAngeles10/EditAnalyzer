import type { Upload } from '../api/types';
import { problemText } from '../lib/uploads';

const STAGES = ['Uploaded', 'Making it playable', 'Looking for effects'];

/** How many stages are behind it. */
function stageOf({ clip, analysis }: Upload) {
  if (!clip) return 1;
  return analysis === 'WAITING' ? 2 : STAGES.length;
}

/** Tells where a clip is on its way, and what went wrong if it did. */
export function ProcessingSteps({ upload }: { upload: Upload }) {
  if (upload.problem) return <p role="alert">{problemText(upload.problem)}</p>;
  if (upload.clip && upload.analysis === 'FAILED') return <p>Looking for effects did not work.</p>;
  if (upload.clip && upload.analysis === 'NONE') return <p>Nobody has looked at this clip yet.</p>;
  const stage = stageOf(upload);
  if (stage === STAGES.length) return null;
  return (
    <div className="processing">
      <ol className="stages">
        {STAGES.map((name, i) => (
          <li
            key={name}
            data-state={i < stage ? 'done' : i === stage ? 'now' : 'later'}
            aria-current={i === stage ? 'step' : undefined}
          >
            {name}
          </li>
        ))}
      </ol>
      <p role="status">
        {STAGES[stage]}. A short clip takes a few seconds, a full minute can take a few minutes. You can leave this page
        and find it in My clips later.
      </p>
    </div>
  );
}
