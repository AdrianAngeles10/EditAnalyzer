import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router';
import { analyzeClip, fetchFindings, fetchUpload } from '../api/client';
import type { Clip, Finding, FindingType, Upload } from '../api/types';
import { EffectPlayer } from '../components/EffectPlayer';
import { Message } from '../components/Message';
import { RequireUser } from '../components/RequireUser';
import { FINDING_ORDER, FINDINGS, toSteps } from '../lib/findings';
import { formatTime } from '../lib/frames';
import { CLIPS_KEY, inProgress, STATUS_LABELS } from '../lib/uploads';

/** Shows what was recognized in one of the person's own clips. */
export function ClipPage() {
  return (
    <RequireUser>
      <Loader />
    </RequireUser>
  );
}

function Loader() {
  const { id = '' } = useParams();
  const upload = useQuery({
    queryKey: ['saved', 'upload', id],
    queryFn: ({ signal }) => fetchUpload(id, signal),
    refetchInterval: ({ state: { data } }) => (data && (inProgress(data) || data.analysis === 'WAITING') ? 1500 : false),
  });
  const done = upload.data?.analysis === 'DONE';
  const findings = useQuery({
    queryKey: ['saved', 'findings', id],
    queryFn: ({ signal }) => fetchFindings(id, signal),
    enabled: done,
  });

  if (upload.isPending) return <p role="status">Loading clip</p>;
  if (upload.isError) {
    return (
      <Message title="This clip does not exist">
        <Link to="/my-clips">Back to my clips</Link>
      </Message>
    );
  }
  if (!upload.data.clip) {
    return (
      <Message title={upload.data.fileName}>
        <p role="status">{STATUS_LABELS[upload.data.status]}</p>
        <Link to="/my-clips">Back to my clips</Link>
      </Message>
    );
  }
  return <ClipView upload={upload.data} clip={upload.data.clip} findings={findings.data} failed={findings.isError} />;
}

interface Props {
  upload: Upload;
  clip: Clip;
  findings: Finding[] | undefined;
  failed: boolean;
}

function ClipView({ upload, clip, findings = [], failed }: Props) {
  const client = useQueryClient();
  const analyze = useMutation({
    mutationFn: () => analyzeClip(upload.id),
    onSuccess: (changed) => {
      client.setQueryData(['saved', 'upload', upload.id], changed);
      return client.invalidateQueries({ queryKey: CLIPS_KEY });
    },
  });
  const [only, setOnly] = useState<FindingType | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [active, setActive] = useState<number | null>(null);
  const [jump, setJump] = useState<{ ms: number } | null>(null);

  const shown = useMemo(() => (only ? findings.filter(({ type }) => type === only) : findings), [findings, only]);
  const steps = useMemo(() => toSteps(shown), [shown]);
  const counts = FINDING_ORDER.map((type) => ({ type, count: findings.filter((item) => item.type === type).length }));
  const loaded = upload.analysis === 'DONE' && !failed;

  const choose = (type: FindingType | null) => {
    setOnly(type);
    setSelected(null);
  };

  return (
    <article className="effect clip-page">
      <title>{`${upload.fileName} | EditorAnalyzer`}</title>
      <header className="effect-header">
        <h1>What is in this clip</h1>
        <p className="clip-name">{upload.fileName}</p>
        {upload.analysis === 'WAITING' && <p role="status">Looking for effects. This takes a few seconds.</p>}
        {(upload.analysis === 'NONE' || upload.analysis === 'FAILED') && (
          <>
            <p>{upload.analysis === 'FAILED' ? 'Looking for effects did not work.' : 'Nobody has looked at this clip yet.'}</p>
            <div className="row-actions">
              <button type="button" className="primary" disabled={analyze.isPending} onClick={() => analyze.mutate()}>
                Find effects
              </button>
            </div>
          </>
        )}
        {(failed || analyze.isError) && <p role="alert">That did not work. Reload the page and try again.</p>}
        {loaded && findings.length > 0 && (
          <div className="type-filter" role="group" aria-label="Show">
            <button type="button" aria-pressed={only === null} onClick={() => choose(null)}>
              Everything ({findings.length})
            </button>
            {counts.map(
              ({ type, count }) =>
                count > 0 && (
                  <button
                    key={type}
                    type="button"
                    data-finding={type}
                    aria-pressed={only === type}
                    onClick={() => choose(type)}
                  >
                    {FINDINGS[type].plural} ({count})
                  </button>
                ),
            )}
          </div>
        )}
      </header>

      <EffectPlayer
        title={upload.fileName}
        clip={clip}
        steps={steps}
        tags={shown.map(({ type }) => type)}
        selected={selected}
        onSelect={setSelected}
        onActiveStepChange={setActive}
        jump={jump}
      />

      {loaded && (
        <section className="breakdown" aria-label="Effects">
          {findings.length === 0 ? (
            <p>No cuts, shakes, zooms, slides, spins, flashes or one-framers were recognized.</p>
          ) : (
            <ol className="steps findings">
              {steps.map((step, index) => {
                const { type } = shown[index]!;
                const { text, search } = FINDINGS[type];
                return (
                  <li
                    key={`${type} ${step.startMs}`}
                    data-finding={type}
                    aria-current={step.position === active ? 'step' : undefined}
                  >
                    <h2>
                      <button
                        type="button"
                        className="text-button"
                        onClick={() => {
                          setSelected(step.position);
                          setJump({ ms: step.startMs });
                        }}
                      >
                        {step.title} at {formatTime(step.startMs)}
                      </button>
                    </h2>
                    <p>{text}</p>
                    {search && <Link to={`/?q=${encodeURIComponent(search)}`}>See how it is done</Link>}
                  </li>
                );
              })}
            </ol>
          )}
          <p className="byline">
            This is measured from the picture, so it can miss something or be wrong. It does not recognize overlays,
            text or color effects yet.
          </p>
          <Link to="/questions/new">Ask about something that is not listed</Link>
        </section>
      )}
    </article>
  );
}
