import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { analyzeClip, fetchAnalysis, fetchUpload } from '../api/client';
import type { Clip, ClipAnalysis, FindingType, Step, Upload } from '../api/types';
import { FINDING_ORDER, FINDINGS, toSteps } from '../lib/findings';
import { CLIPS_KEY, inProgress } from '../lib/uploads';
import { BoxVersion } from './BoxVersion';
import { EffectPlayer, type PlayerControls } from './EffectPlayer';
import { FindingList } from './FindingList';
import { KeyframePanel } from './KeyframePanel';
import { Panel } from './Panel';
import { ProcessingSteps } from './ProcessingSteps';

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
    refetchInterval: ({ state: { data } }) =>
      data && (inProgress(data) || data.analysis === 'WAITING') ? 1500 : false,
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
    <Panel
      className="clip-result"
      path={[{ label: 'my-clips', to: '/my-clips' }, { label: upload.data?.fileName ?? 'clip' }]}
    >
      <header>
        <h2>{upload.data ? `What is in ${upload.data.fileName}` : 'What is in your clip'}</h2>
        {onClose && (
          <button type="button" onClick={onClose}>
            Close
          </button>
        )}
      </header>
      {upload.isPending && <p role="status">Loading your clip</p>}
      {upload.isError && !upload.data && <p role="alert">This clip did not load. It may have been deleted.</p>}
      {upload.data && <ProcessingSteps upload={upload.data} />}
      {upload.data?.clip && (upload.data.analysis === 'NONE' || upload.data.analysis === 'FAILED') && (
        <button type="button" className="primary" disabled={analyze.isPending} onClick={() => analyze.mutate()}>
          Find effects
        </button>
      )}
      {(analysis.isError || analyze.isError) && <p role="alert">That did not work. Reload the page and try again.</p>}
      {upload.data?.clip && analysis.data && (
        <Result upload={upload.data} clip={upload.data.clip} analysis={analysis.data} />
      )}
    </Panel>
  );
}

function Result({ upload, clip, analysis }: { upload: Upload; clip: Clip; analysis: ClipAnalysis }) {
  const { findings } = analysis;
  const [only, setOnly] = useState<FindingType | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [active, setActive] = useState<number | null>(null);
  const [frame, setFrame] = useState(0);
  const player = useRef<PlayerControls>(null);

  const shown = useMemo(() => (only ? findings.filter(({ type }) => type === only) : findings), [findings, only]);
  const steps = useMemo(() => toSteps(shown), [shown]);
  const tags = useMemo(() => shown.map(({ type }) => type), [shown]);
  const boxes = useCallback(
    (at: number) => <BoxVersion clip={clip} analysis={analysis} frame={at} />,
    [clip, analysis],
  );

  const open = useCallback((step: Step) => {
    setSelected(step.position);
    player.current?.show(step.startMs);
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
        controls={player}
        beside={boxes}
      />

      {findings.length > 0 && (
        <div className="type-filter" role="group" aria-label="Show">
          <button type="button" aria-pressed={only === null} onClick={() => choose(null)}>
            Everything <span className="count">({findings.length})</span>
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
                  {FINDINGS[type].plural} <span className="count">({count})</span>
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
        not the overlays, text or color effects in it.{' '}
        <Link to="/questions/new">Ask about something that is missing</Link>
      </p>
    </>
  );
}
