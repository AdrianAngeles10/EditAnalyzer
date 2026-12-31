import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router';
import { fetchQuestions } from '../api/client';
import { Byline } from '../components/Byline';
import { Message } from '../components/Message';
import { Pager } from '../components/Pager';
import { LoadFailed } from '../components/LoadFailed';
import { Panel } from '../components/Panel';
import { readPage } from '../lib/page';

export function QuestionsPage() {
  const [params, setParams] = useSearchParams();
  const page = readPage(params);
  const onlyOpen = params.get('show') === 'open';
  const questions = useQuery({
    queryKey: ['questions', page, onlyOpen],
    queryFn: ({ signal }) => fetchQuestions(page, onlyOpen, signal),
    placeholderData: keepPreviousData,
  });

  const go = (next: { page?: number; open?: boolean }) => {
    const search = new URLSearchParams();
    if (next.open ?? onlyOpen) search.set('show', 'open');
    if (next.page && next.page > 1) search.set('page', String(next.page));
    setParams(search);
  };

  return (
    <Panel
      path={[{ label: 'questions' }]}
      note={questions.data && `${questions.data.totalItems} ${onlyOpen ? 'open' : 'asked'}`}
    >
      <title>Questions | EditorAnalyzer</title>
      <div className="page-heading">
        <h1>How is this done?</h1>
        <Link className="button-link" to="/questions/new">
          Ask about a clip
        </Link>
      </div>

      <div className="question-filter" role="group" aria-label="Show">
        <button type="button" aria-pressed={!onlyOpen} onClick={() => go({ open: false })}>
          All questions
        </button>
        <button type="button" aria-pressed={onlyOpen} onClick={() => go({ open: true })}>
          Still open
        </button>
      </div>

      {questions.isPending && <p role="status">Loading questions</p>}
      {questions.isError && !questions.data && (
        <LoadFailed what="The questions" onRetry={() => void questions.refetch()} />
      )}
      {questions.data?.items.length === 0 && (
        <Message title={onlyOpen ? 'No open questions' : 'No questions yet'}>
          <p>Saw an effect you cannot name? Post the clip and mark the moment.</p>
        </Message>
      )}
      {questions.data && questions.data.items.length > 0 && (
        <>
          <ul className="clip-list">
            {questions.data.items.map((question) => (
              <li key={question.id}>
                <img className="clip-picture" src={question.posterUrl} alt="" loading="lazy" />
                <div>
                  <Link className="clip-name" to={`/questions/${question.id}`}>
                    {question.title}
                  </Link>
                  <Byline author={question.author} createdAt={question.createdAt} />
                </div>
                <p className="clip-actions">
                  {question.solved && <span className="solved-tag">Solved</span>}
                  {question.answerCount === 1 ? '1 answer' : `${question.answerCount} answers`}
                </p>
              </li>
            ))}
          </ul>
          <Pager page={page} totalPages={questions.data.totalPages} onChange={(next) => go({ page: next })} />
        </>
      )}
    </Panel>
  );
}
