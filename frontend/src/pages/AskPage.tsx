import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { ApiError, fetchQuestion, saveQuestion } from '../api/client';
import type { QuestionDetail } from '../api/types';
import { ClipField, useReadyClips } from '../components/ClipField';
import { EffectPlayer } from '../components/EffectPlayer';
import { FormField } from '../components/FormField';
import { Message } from '../components/Message';
import { RequireUser } from '../components/RequireUser';
import { Panel } from '../components/Panel';
import { formatTime, frameStartMs } from '../lib/frames';
import { errorText } from '../lib/errors';

/** Asks a new question, or edits one. */
export function AskPage() {
  return (
    <RequireUser>
      <Loader />
    </RequireUser>
  );
}

function Loader() {
  const { id } = useParams();
  const question = useQuery({
    queryKey: ['question', id],
    queryFn: ({ signal }) => fetchQuestion(id!, signal),
    enabled: id !== undefined,
  });
  if (id === undefined) return <AskForm question={null} />;
  if (question.isPending) return <p role="status">Loading</p>;
  if (question.isError || !question.data.mine) {
    return (
      <Message title="You cannot edit this question">
        <Link to="/questions">See all questions</Link>
      </Message>
    );
  }
  return <AskForm question={question.data} />;
}

function AskForm({ question }: { question: QuestionDetail | null }) {
  const client = useQueryClient();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const clips = useReadyClips();
  const [title, setTitle] = useState(question?.title ?? params.get('title') ?? '');
  const [body, setBody] = useState(question?.body ?? '');
  const [clipId, setClipId] = useState(question?.clipId ?? '');
  const [momentMs, setMomentMs] = useState<number | null>(question?.momentMs ?? null);
  const [momentMissing, setMomentMissing] = useState(false);
  const frame = useRef(0);
  const onFrameChange = useCallback((next: number) => {
    frame.current = next;
  }, []);

  const save = useMutation({
    mutationFn: (moment: number) => saveQuestion(question?.id ?? null, { title, body, clipId, momentMs: moment }),
    onSuccess: (saved) => {
      client.setQueryData(['question', saved.id], saved);
      void client.invalidateQueries({ queryKey: ['questions'] });
      return navigate(`/questions/${saved.id}`);
    },
  });
  const error = save.error;
  const fields = error instanceof ApiError ? error.fields : [];
  const errorFor = (name: string) => fields.find(({ field }) => field === name)?.message;

  const clip = clips.find(({ id }) => id === clipId)?.clip;
  const chooseClip = (id: string) => {
    setClipId(id);
    setMomentMs(null);
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    setMomentMissing(momentMs === null);
    if (momentMs !== null) save.mutate(momentMs);
  };

  return (
    <Panel path={[{ label: 'questions', to: '/questions' }, { label: question ? 'edit' : 'new' }]}>
      <div className="effect-editor">
        <title>{`${question ? 'Edit question' : 'Ask about a clip'} | EditorAnalyzer`}</title>
        <div className="editor-player">
          {clip ? (
            <>
              <EffectPlayer
                key={clipId}
                title="Your clip"
                clip={clip}
                markMs={momentMs ?? undefined}
                onFrameChange={onFrameChange}
              />
              <div className="moment">
                <button
                  type="button"
                  onClick={() => {
                    setMomentMs(frameStartMs(clip, frame.current));
                    setMomentMissing(false);
                  }}
                >
                  Mark this frame
                </button>
                <p role="status">
                  {momentMs === null
                    ? 'Stop on the exact moment you are asking about.'
                    : `Marked at ${formatTime(momentMs)}.`}
                </p>
              </div>
            </>
          ) : (
            <div className="no-clip">
              <p>Choose a clip to see it here and mark the moment.</p>
            </div>
          )}
        </div>

        <form className="editor-form" onSubmit={onSubmit}>
          <h1>{question ? 'Edit question' : 'Ask about a clip'}</h1>
          <ClipField clips={clips} value={clipId} error={errorFor('clipId')} required onChange={chooseClip} />
          <FormField label="Your question" hint="Say what happens on screen." error={errorFor('title')}>
            {(control) => (
              <input
                {...control}
                value={title}
                maxLength={150}
                required
                placeholder="How does the picture turn into blocks here?"
                onChange={(event) => setTitle(event.target.value)}
              />
            )}
          </FormField>
          <FormField
            label="Details (optional)"
            hint="Which software do you use? What have you tried?"
            error={errorFor('body')}
          >
            {(control) => (
              <textarea
                {...control}
                value={body}
                rows={5}
                maxLength={2000}
                onChange={(event) => setBody(event.target.value)}
              />
            )}
          </FormField>
          {(momentMissing || errorFor('momentMs')) && (
            <p className="form-error" role="alert">
              {errorFor('momentMs') ?? 'Mark the moment in the clip first.'}
            </p>
          )}
          {error && fields.length === 0 && (
            <p className="form-error" role="alert">
              {errorText(error)}
            </p>
          )}
          <div className="row-actions">
            <button type="submit" className="primary" disabled={save.isPending}>
              {question ? 'Save changes' : 'Post question'}
            </button>
            {question && <Link to={`/questions/${question.id}`}>Cancel</Link>}
          </div>
        </form>
      </div>
    </Panel>
  );
}
