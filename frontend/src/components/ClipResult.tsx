import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { memo, useCallback, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { analyzeClip, fetchAnalysis, fetchUpload } from '../api/client';
import type { Clip, ClipAnalysis, FindingType, Step, Upload } from '../api/types';
import { FINDING_ORDER, FINDINGS, toSteps } from '../lib/findings';
import { formatTime } from '../lib/frames';
import { CLIPS_KEY, inProgress, problemText, STATUS_LABELS } from '../lib/uploads';
import { BoxVersion } from './BoxVersion';
import { EffectPlayer } from './EffectPlayer';
import { KeyframePanel } from './KeyframePanel';

interface Props {
  id: string;
  onClose?: () => void;
}

/** Shows what is in one of the person's own clips, with its movement drawn in boxes. */
export function ClipResult({ id, onClose }: Props) {
  const client = useQueryClient();
  const key = ['saved', 'upload', id];
  const upload = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => fetchUpload(id, signal),
    refetchInterval: ({ state: { data } }) => (data && (inProgress(data) || data.analysis === 'WAITING') ? 1500 : false),
  });
  const analysis = useQuery({
    queryKey: ['saved', 'analysis', id],
    queryFn: ({ signal }) => fetchAnalysis(id, signal),
    enabled: upload.data?.analysis === 'DONE',
  });
  const analyze = useMutation({
    mutationFn: () => analyzeClip(id),
    onSuccess: (changed) => {
      client.setQueryData(key, changed);
      return client.invalidateQueries({ queryKey: CLIPS_KEY });
    },
  });

  return (
    <section className="clip-result" aria-labelledby="result-title">
      <header>
        <h2 id="result-title">{upload.data ? `What is in ${upload.data.fileName}` : 'What is in your clip'}</h2>
        {onClose && (
          <button type="button" onClick={onClose}>
            Close
          </button>
        )}
      </header>
      {upload.isPending && <p role="status">Loading your clip</p>}
      {upload.isError && !upload.data && <p role="alert">This clip did not load. It may have been deleted.</p>}
      {upload.data && <Progress upload={upload.data} />}
      {upload.data?.clip && (upload.data.analysis === 'NONE' || upload.data.analysis === 'FAILED') && (
        <button type="button" className="primary" disabled={analyze.isPending} onClick={() => analyze.mutate()}>
          Find effects
        </button>
      )}
      {(analysis.isError || analyze.isError) && <p role="alert">That did not work. Reload the page and try again.</p>}
      {upload.data?.clip && analysis.data && <Result upload={upload.data} clip={upload.data.clip} analysis={analysis.data} />}
    </section>
  );
}

function Progress({ upload: { status, problem, clip, analysis } }: { upload: Upload }) {
  if (problem) return <p role="alert">{problemText(problem)}</p>;
  if (!clip) return <p role="status">{STATUS_LABELS[status]}</p>;
  if (analysis === 'WAITING') return <p role="status">Looking for effects. A short clip takes a few seconds, a full minute can take a few minutes.</p>;
  if (analysis === 'FAILED') return <p>Looking for effects did not work.</p>;
  if (analysis === 'NONE') return <p>Nobody has looked at this clip yet.</p>;
  return null;
}

function Result({ upload, clip, analysis }: { upload: Upload; clip: Clip; analysis: ClipAnalysis }) {
  const { findings } = analysis;
  const [only, setOnly] = useState<FindingType | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [active, setActive] = useState<number | null>(null);
  const [frame, setFrame] = useState(0);
  const [jump, setJump] = useState<{ ms: number } | null>(null);

  const shown = useMemo(() => (only ? findings.filter(({ type }) => type === only) : findings), [findings, only]);
  const steps = useMemo(() => toSteps(shown), [shown]);
  const tags = useMemo(() => shown.map(({ type }) => type), [shown]);
  const boxes = useCallback(
    (at: number) => <BoxVersion clip={clip} analysis={analysis} frame={at} />,
    [clip, analysis],
  );

  const open = useCallback((step: Step) => {
    setSelected(step.position);
    setJump({ ms: step.startMs });
  }, []);
  const choose = (type: FindingType | null) => {
    setOnly(type);
    setSelected(null);
  };

  return (
    <>
      <EffectPlayer
        title={upload.fileName}
        clip={clip}
        steps={steps}
        tags={tags}
        selected={selected}
        onSelect={setSelected}
        onActiveStepChange={setActive}
        onFrameChange={setFrame}
        jump={jump}
        beside={boxes}
      />

      {findings.length > 0 && (
        <div className="type-filter" role="group" aria-label="Show">
          <button type="button" aria-pressed={only === null} onClick={() => choose(null)}>
            Everything ({findings.length})
          </button>
          {FINDING_ORDER.map((type) => {
            const count = findings.filter((item) => item.type === type).length;
            return (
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
              )
            );
          })}
        </div>
      )}

      <div className="result-details">
        <section aria-label="Effects">
          {findings.length === 0 ? (
            <p>No cuts, shakes, zooms, slides, spins, flashes or one-framers were recognized.</p>
          ) : (
            <FindingList steps={steps} types={tags} active={active} selected={selected} onChoose={open} />
          )}
        </section>
        <KeyframePanel
          clip={clip}
          analysis={analysis}
          finding={selected === null ? null : (shown[selected - 1] ?? null)}
          onWholeClip={() => setSelected(null)}
          frame={frame}
        />
      </div>

      <p className="byline">
        This is measured from the picture, so it can miss something or be wrong. The boxes show how the picture moves,
        not the overlays, text or color effects in it. <Link to="/questions/new">Ask about something that is missing</Link>
      </p>
    </>
  );
}

interface ListProps {
  steps: Step[];
  types: FindingType[];
  active: number | null;
  selected: number | null;
  onChoose: (step: Step) => void;
}

/** A long clip can have hundreds of these, so they are not drawn again for every frame. */
const FindingList = memo(function FindingList({ steps, types, active, selected, onChoose }: ListProps) {
  return (
    <ol className="steps findings">
      {steps.map((step, index) => {
        const type = types[index]!;
        const { text, search } = FINDINGS[type];
        return (
          <li
            key={`${type} ${step.startMs}`}
            data-finding={type}
            aria-current={step.position === active ? 'step' : undefined}
          >
            <h3>
              <button
                type="button"
                className="text-button"
                aria-pressed={step.position === selected}
                onClick={() => onChoose(step)}
              >
                {step.title} at {formatTime(step.startMs)}
              </button>
            </h3>
            <p>{text}</p>
            {search && <Link to={`/?q=${encodeURIComponent(search)}`}>See how it is done</Link>}
          </li>
        );
      })}
    </ol>
  );
});
