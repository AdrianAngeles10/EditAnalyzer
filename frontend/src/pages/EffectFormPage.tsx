import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useBlocker, useLocation, useNavigate, useParams, useSearchParams } from 'react-router';
import {
  ApiError,
  fetchOwnEffect,
  fetchQuestion,
  fetchSoftware,
  saveEffect,
  submitEffect,
  type FieldError,
} from '../api/client';
import { EFFECT_TYPES, type EffectDraft, type EffectType, type OwnEffect, type Software } from '../api/types';
import { BreakdownFields } from '../components/effect-form/BreakdownFields';
import { ClipField, useReadyClips } from '../components/ClipField';
import { FormField } from '../components/FormField';
import { EffectPlayer } from '../components/EffectPlayer';
import { Message } from '../components/Message';
import { RequireUser } from '../components/RequireUser';
import { Panel } from '../components/Panel';
import {
  changedSince,
  emptyForm,
  formFromAnswer,
  newBreakdown,
  timelineSteps,
  toDraft,
  toForm,
  toSeconds,
  type BreakdownForm,
  type EffectForm,
} from '../lib/effect-form';
import { frameStartMs } from '../lib/frames';
import { EFFECT_STATUS_LABELS, TYPE_LABELS } from '../lib/labels';
import { useUser } from '../lib/user';
import { errorText } from '../lib/errors';

interface SaveResult {
  notice?: string;
  problem?: string;
  fields?: FieldError[];
  /** What was sent, to tell which messages are outdated by now. */
  sent?: EffectDraft;
}

const ownEffectKey = (id: string) => ['saved', 'own-effect', id];

export function EffectFormPage() {
  return (
    <RequireUser>
      <Loader />
    </RequireUser>
  );
}

function Loader() {
  const { id } = useParams();
  const software = useQuery({ queryKey: ['software'], queryFn: ({ signal }) => fetchSoftware(signal) });
  const effect = useQuery({
    queryKey: ownEffectKey(id ?? ''),
    queryFn: ({ signal }) => fetchOwnEffect(id!, signal),
    enabled: id !== undefined,
    // Loading it again in the background must not replace what is being typed.
    staleTime: Infinity,
  });

  // A new effect can start from the author's best answer: /my-effects/new?question=1&answer=2
  const [params] = useSearchParams();
  const questionId = id ? null : params.get('question');
  const question = useQuery({
    queryKey: ['question', questionId],
    queryFn: ({ signal }) => fetchQuestion(questionId!, signal),
    enabled: questionId !== null,
  });

  if (software.isError || effect.isError || question.isError) {
    const missing = effect.error instanceof ApiError && effect.error.status === 404;
    return (
      <Message title={missing ? 'This effect does not exist' : 'The form did not load'}>
        <Link to="/my-effects">Back to my effects</Link>
      </Message>
    );
  }
  if (!software.data || (id && !effect.data) || (questionId && !question.data)) return <p role="status">Loading</p>;
  if (effect.data?.status === 'REMOVED') {
    return (
      <Message title="An admin removed this effect">
        <Link to="/my-effects">Back to my effects</Link>
      </Message>
    );
  }
  const answer = question.data?.answers.find((item) => item.id === params.get('answer') && item.canPromote);
  const source = question.data && answer && { id: answer.id, title: question.data.title, body: answer.body };
  if (questionId && !source) {
    return (
      <Message title="This answer cannot become an effect page">
        <p>Only your own best answer can, and only once.</p>
        <Link to={`/questions/${questionId}`}>Back to the question</Link>
      </Message>
    );
  }
  return <EffectEditor key={id ?? 'new'} effect={effect.data ?? null} software={software.data} source={source} />;
}

/** Asks before leaving with unsaved changes, both inside the site and when closing the tab. */
function useLeaveWarning(unsaved: boolean, saved: { current: boolean }) {
  const blocker = useBlocker(() => unsaved && !saved.current);
  useEffect(() => {
    if (blocker.state !== 'blocked') return;
    if (window.confirm('Leave without saving your changes?')) blocker.proceed();
    else blocker.reset();
  }, [blocker]);

  useEffect(() => {
    if (!unsaved) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [unsaved]);
}

interface EditorProps {
  effect: OwnEffect | null;
  software: Software[];
  /** The author's best answer that a new effect starts from. */
  source?: { id: string; title: string; body: string };
}

function EffectEditor({ effect, software, source }: EditorProps) {
  const client = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const isAdmin = useUser()?.role === 'ADMIN';
  const clips = useReadyClips();

  const [form, setForm] = useState<EffectForm>(() =>
    effect ? toForm(effect) : source ? formFromAnswer(source, software[0]!.slug) : emptyForm(),
  );
  const [savedVersion, setSavedVersion] = useState(() => JSON.stringify(toDraft(form)));
  const [activeKey, setActiveKey] = useState<number | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const frame = useRef(0);
  const justSaved = useRef(false);

  const draftNow = toDraft(form);
  const unsaved = JSON.stringify(draftNow) !== savedVersion;
  useLeaveWarning(unsaved, justSaved);

  const change = (next: Partial<EffectForm>) => setForm((current) => ({ ...current, ...next }));
  const changeBreakdown = (key: number, next: Partial<BreakdownForm>) =>
    setForm((current) => ({
      ...current,
      breakdowns: current.breakdowns.map((item) => (item.key === key ? { ...item, ...next } : item)),
    }));

  const save = useMutation({
    mutationFn: async ({ draft, review }: { draft: EffectDraft; review: boolean }) => {
      const stored = await saveEffect(effect?.id ?? null, draft, source?.id);
      // From here on the text is safe, even if sending it for review fails.
      client.setQueryData(ownEffectKey(stored.id), stored);
      setSavedVersion(JSON.stringify(draft));
      void client.invalidateQueries({ queryKey: ['saved', 'own-effects'] });
      void client.invalidateQueries({ queryKey: ['effect', stored.slug] });
      if (source) void client.invalidateQueries({ queryKey: ['question'] });
      const result = review ? await sendForReview(stored.id, draft) : { notice: 'Saved.' };
      if (!effect) {
        // The new effect gets its own address, and the page there shows the result.
        justSaved.current = true;
        await navigate(`/my-effects/${stored.id}`, { replace: true, state: result });
      }
      return result;
    },
  });

  const sendForReview = async (id: string, sent: EffectDraft): Promise<SaveResult> => {
    try {
      client.setQueryData(ownEffectKey(id), await submitEffect(id));
      return { notice: 'Sent for review.' };
    } catch (error) {
      const fields = error instanceof ApiError ? error.fields : [];
      return { problem: `Saved, but not sent for review. ${errorText(error)}`, fields, sent };
    }
  };

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const { submitter } = event.nativeEvent as SubmitEvent;
    save.mutate({ draft: draftNow, review: (submitter as HTMLButtonElement | null)?.value === 'review' });
  };

  const result: SaveResult = save.error
    ? {
        problem: errorText(save.error),
        fields: save.error instanceof ApiError ? save.error.fields : [],
        sent: save.variables?.draft,
      }
    : (save.data ?? (save.isIdle ? (location.state as SaveResult | null) : null) ?? {});
  const { sent } = result;
  const fields = (result.fields ?? []).filter(({ field }) => !sent || !changedSince(sent, draftNow, field));
  const errorFor = (name: string) => fields.find(({ field }) => field === name)?.message;

  const clip = clips.find(({ id }) => id === form.clipId)?.clip;
  const active = form.breakdowns.find(({ key }) => key === activeKey) ?? form.breakdowns[0];
  const nameOf = (slug: string) => software.find((item) => item.slug === slug)?.name ?? slug;
  const unused = software.filter(({ slug }) => !form.breakdowns.some((item) => item.software === slug));

  const currentTime = useCallback(
    () =>
      clip
        ? { start: toSeconds(frameStartMs(clip, frame.current)), end: toSeconds(frameStartMs(clip, frame.current + 1)) }
        : null,
    [clip],
  );
  const onFrameChange = useCallback((next: number) => {
    frame.current = next;
  }, []);

  const status = effect?.status ?? 'DRAFT';
  return (
    <Panel
      path={[{ label: 'my-effects', to: '/my-effects' }, { label: effect?.slug ?? 'new' }]}
      note={EFFECT_STATUS_LABELS[status]}
    >
      <div className="effect-editor" data-type={form.type}>
        <title>{`${form.title || 'New effect'} | EditorAnalyzer`}</title>
        <div className="editor-player">
          {clip ? (
            <EffectPlayer
              key={form.clipId}
              title="Your clip"
              clip={clip}
              steps={active ? timelineSteps(active.steps, clip.durationMs) : []}
              selected={selected}
              onSelect={setSelected}
              onFrameChange={onFrameChange}
            />
          ) : (
            <div className="no-clip">
              <p>Choose a clip to see it here and mark the steps on it.</p>
            </div>
          )}
        </div>

        <form className="editor-form" onSubmit={onSubmit}>
          <div>
            <h1>{effect ? 'Edit effect' : 'Write an effect'}</h1>
            {effect?.reviewNote && (
              <div className="review-note">
                <strong>An admin asks for a change</strong>
                <p className="post-text">{effect.reviewNote}</p>
              </div>
            )}
            {source && (
              <p>Your answer is in the first step. Split it up, and add a clip of your own that shows the effect.</p>
            )}
          </div>

          <FormField label="Name" error={errorFor('title')}>
            {(control) => (
              <input
                {...control}
                value={form.title}
                maxLength={120}
                required
                onChange={(event) => change({ title: event.target.value })}
              />
            )}
          </FormField>
          <FormField
            label="What you see on screen"
            hint="Describe it the way someone would who does not know the name. This is what search looks at."
            error={errorFor('summary')}
          >
            {(control) => (
              <textarea
                {...control}
                value={form.summary}
                rows={3}
                maxLength={500}
                required
                onChange={(event) => change({ summary: event.target.value })}
              />
            )}
          </FormField>
          <FormField
            label="Other names (optional)"
            hint="Separate them with commas."
            error={fields.find(({ field }) => field.startsWith('otherNames'))?.message}
          >
            {(control) => (
              <input
                {...control}
                value={form.otherNames}
                onChange={(event) => change({ otherNames: event.target.value })}
              />
            )}
          </FormField>
          <FormField label="Type" error={errorFor('type')}>
            {(control) => (
              <select
                {...control}
                value={form.type}
                onChange={(event) => change({ type: event.target.value as EffectType })}
              >
                {EFFECT_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {TYPE_LABELS[type]}
                  </option>
                ))}
              </select>
            )}
          </FormField>
          <ClipField
            clips={clips}
            value={form.clipId}
            error={errorFor('clipId')}
            onChange={(clipId) => change({ clipId })}
          />

          {form.breakdowns.map((breakdown, index) => (
            <BreakdownFields
              key={breakdown.key}
              breakdown={breakdown}
              name={nameOf(breakdown.software)}
              choices={software.filter((item) => item.slug === breakdown.software || unused.includes(item))}
              errorFor={(field) => errorFor(`breakdowns.${index}.${field}`)}
              currentTime={currentTime}
              onChange={(next) => changeBreakdown(breakdown.key, next)}
              onRemove={() => change({ breakdowns: form.breakdowns.filter(({ key }) => key !== breakdown.key) })}
              onFocus={() => setActiveKey(breakdown.key)}
            />
          ))}
          {errorFor('breakdowns') && <p className="field-error">{errorFor('breakdowns')}</p>}
          {unused.length > 0 && (
            <button
              type="button"
              onClick={() => change({ breakdowns: [...form.breakdowns, newBreakdown(unused[0]!.slug)] })}
            >
              {form.breakdowns.length === 0 ? 'Add steps' : 'Add steps for another software'}
            </button>
          )}

          <div className="save-bar">
            {result.problem && (
              <p className="form-error" role="alert">
                {result.problem}
                {fields.length > 0 && ' See the messages next to the fields.'}
              </p>
            )}
            {result.notice && !unsaved && !save.isPending && <p role="status">{result.notice}</p>}
            {status === 'PUBLISHED' && !isAdmin && (
              <p>Saving a change takes the page offline until it is approved again.</p>
            )}
            <div className="row-actions">
              <button
                type="submit"
                value="save"
                className={status === 'DRAFT' ? undefined : 'primary'}
                disabled={save.isPending}
              >
                {status === 'DRAFT' ? 'Save draft' : 'Save changes'}
              </button>
              {status === 'DRAFT' && (
                <button type="submit" value="review" className="primary" disabled={save.isPending}>
                  Send for review
                </button>
              )}
              {effect?.clipId && !unsaved && <Link to={`/my-effects/${effect.id}/preview`}>See how it will look</Link>}
            </div>
          </div>
        </form>
      </div>
    </Panel>
  );
}
