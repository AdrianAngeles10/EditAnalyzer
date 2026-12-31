import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import {
  acceptAnswer,
  addAnswer,
  ApiError,
  changeAnswer,
  deleteAnswer,
  deleteQuestion,
  fetchQuestion,
  voteForAnswer,
} from '../api/client';
import type { Answer, QuestionDetail } from '../api/types';
import { Byline } from '../components/Byline';
import { EffectPlayer } from '../components/EffectPlayer';
import { FormField } from '../components/FormField';
import { Message } from '../components/Message';
import { ReportControl } from '../components/ReportControl';
import { Panel } from '../components/Panel';
import { errorText } from '../lib/errors';
import { loginPath } from '../lib/navigation';
import { useUser } from '../lib/user';

export function QuestionPage() {
  const { id = '' } = useParams();
  const question = useQuery({ queryKey: ['question', id], queryFn: ({ signal }) => fetchQuestion(id, signal) });

  if (question.isPending) return <p role="status">Loading question</p>;
  if (question.isError) {
    const missing = question.error instanceof ApiError && question.error.status === 404;
    return (
      <Message title={missing ? 'This question does not exist' : 'The question did not load'}>
        {missing ? (
          <Link to="/questions">See all questions</Link>
        ) : (
          <button type="button" onClick={() => question.refetch()}>
            Try again
          </button>
        )}
      </Message>
    );
  }
  return <QuestionView key={question.data.id} question={question.data} />;
}

function QuestionView({ question }: { question: QuestionDetail }) {
  const client = useQueryClient();
  const navigate = useNavigate();
  const remove = useMutation({
    mutationFn: () => deleteQuestion(question.id),
    onSuccess: async () => {
      await navigate('/questions');
      client.removeQueries({ queryKey: ['question', question.id] });
      await client.invalidateQueries({ queryKey: ['questions'] });
    },
  });
  const count = question.answers.length;

  return (
    <Panel path={[{ label: 'questions', to: '/questions' }, { label: question.title }]}>
      <article className="effect question">
        <title>{`${question.title} | EditorAnalyzer`}</title>
        <header className="effect-header">
          <h1>{question.title}</h1>
          <Byline author={question.author} createdAt={question.createdAt} edited={question.edited} />
          {question.body && <p className="post-text">{question.body}</p>}
          {question.mine && (
            <div className="row-actions">
              <Link to={`/questions/${question.id}/edit`}>Edit question</Link>
              <button
                type="button"
                className="text-button"
                disabled={remove.isPending}
                onClick={() => {
                  if (window.confirm('Delete this question and all its answers? This cannot be undone.'))
                    remove.mutate();
                }}
              >
                Delete question
              </button>
            </div>
          )}
          {!question.mine && <ReportControl type="QUESTION" post={question.id} name="this question" />}
          {remove.error && (
            <p className="field-error" role="alert">
              {errorText(remove.error)}
            </p>
          )}
        </header>

        <EffectPlayer key={question.momentMs} title={question.title} clip={question.clip} markMs={question.momentMs} />

        <section className="breakdown" aria-label="Answers">
          <h2>{count === 0 ? 'No answers yet' : count === 1 ? '1 answer' : `${count} answers`}</h2>
          {count > 0 && (
            <ul className="answers">
              {question.answers.map((answer) => (
                <AnswerItem key={answer.id} answer={answer} question={question} />
              ))}
            </ul>
          )}
          <AnswerForm questionId={question.id} />
        </section>
      </article>
    </Panel>
  );
}

/** Runs a change and then shows the question as the server sees it. */
function useQuestionChange<T>(questionId: string, change: (input: T) => Promise<unknown>) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: change,
    onSettled: () => {
      void client.invalidateQueries({ queryKey: ['questions'] });
      return client.invalidateQueries({ queryKey: ['question', questionId] });
    },
  });
}

function AnswerItem({ answer, question }: { answer: Answer; question: QuestionDetail }) {
  const user = useUser();
  const [editing, setEditing] = useState(false);
  const vote = useQuestionChange(question.id, (up: boolean) => voteForAnswer(answer.id, up));
  const accept = useQuestionChange(question.id, (id: string | null) => acceptAnswer(question.id, id));
  const remove = useQuestionChange(question.id, () => deleteAnswer(answer.id));
  const edit = useQuestionChange(question.id, (body: string) => changeAnswer(answer.id, body));
  const error = vote.error ?? accept.error ?? remove.error;
  const votes = answer.votes === 1 ? '1 vote' : `${answer.votes} votes`;

  return (
    <li className={answer.accepted ? 'answer best-answer' : 'answer'}>
      {answer.accepted && <p className="solved-tag">Best answer</p>}
      {editing ? (
        <TextForm
          label="Your answer"
          initial={answer.body}
          submitLabel="Save answer"
          error={edit.error && errorText(edit.error)}
          busy={edit.isPending}
          onCancel={() => setEditing(false)}
          onSubmit={(body) => edit.mutate(body, { onSuccess: () => setEditing(false) })}
        />
      ) : (
        <p className="post-text">{answer.body}</p>
      )}
      <Byline author={answer.author} createdAt={answer.createdAt} edited={answer.edited} />
      {answer.effectSlug && <Link to={`/effects/${answer.effectSlug}`}>See the full effect page</Link>}

      <div className="row-actions">
        {user && !answer.mine ? (
          <button
            type="button"
            aria-pressed={answer.voted}
            aria-label={`Helpful, ${votes}, answer by ${answer.author}`}
            disabled={vote.isPending}
            onClick={() => vote.mutate(!answer.voted)}
          >
            Helpful ({answer.votes})
          </button>
        ) : (
          <span>{votes}</span>
        )}
        {question.mine && (
          <button
            type="button"
            disabled={accept.isPending}
            onClick={() => accept.mutate(answer.accepted ? null : answer.id)}
          >
            {answer.accepted ? 'Undo best answer' : 'Choose as best answer'}
          </button>
        )}
        {answer.canPromote && (
          <Link to={`/my-effects/new?question=${question.id}&answer=${answer.id}`}>Turn into an effect page</Link>
        )}
        {answer.mine && !editing && (
          <>
            <button type="button" className="text-button" onClick={() => setEditing(true)}>
              Edit answer
            </button>
            <button
              type="button"
              className="text-button"
              disabled={remove.isPending}
              onClick={() => {
                if (window.confirm('Delete your answer? This cannot be undone.')) remove.mutate(undefined);
              }}
            >
              Delete answer
            </button>
          </>
        )}
      </div>
      {!answer.mine && <ReportControl type="ANSWER" post={answer.id} name={`the answer by ${answer.author}`} />}
      {error && (
        <p className="field-error" role="alert">
          {errorText(error)}
        </p>
      )}
    </li>
  );
}

function AnswerForm({ questionId }: { questionId: string }) {
  const user = useUser();
  const [sent, setSent] = useState(0);
  const add = useQuestionChange(questionId, (body: string) => addAnswer(questionId, body));

  if (user === undefined) return null;
  if (user === null) return <Link to={loginPath(`/questions/${questionId}`)}>Log in to answer or vote</Link>;
  return (
    <TextForm
      // A new key empties the box after the answer was posted.
      key={sent}
      label="Your answer"
      hint="Name the effect if you know it, then say how to build it."
      submitLabel="Post answer"
      error={add.error && errorText(add.error)}
      busy={add.isPending}
      onSubmit={(body) => add.mutate(body, { onSuccess: () => setSent((count) => count + 1) })}
    />
  );
}

interface TextFormProps {
  label: string;
  hint?: string;
  initial?: string;
  submitLabel: string;
  error: string | null;
  busy: boolean;
  onSubmit: (body: string) => void;
  onCancel?: () => void;
}

function TextForm({ label, hint, initial = '', submitLabel, error, busy, onSubmit, onCancel }: TextFormProps) {
  const [body, setBody] = useState(initial);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    onSubmit(body);
  };
  return (
    <form className="answer-form" onSubmit={submit}>
      <FormField label={label} hint={hint} error={error ?? undefined}>
        {(control) => (
          <textarea
            {...control}
            value={body}
            rows={5}
            maxLength={2000}
            required
            onChange={(event) => setBody(event.target.value)}
          />
        )}
      </FormField>
      <div className="row-actions">
        <button type="submit" className="primary" disabled={busy}>
          {submitLabel}
        </button>
        {onCancel && (
          <button type="button" onClick={onCancel}>
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}
