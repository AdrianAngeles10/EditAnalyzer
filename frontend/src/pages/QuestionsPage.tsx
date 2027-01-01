import { useSearchParams } from 'react-router';
import { Link } from '../components/Links';
import { fetchQuestions } from '../api/client';
import { Byline } from '../components/Byline';
import { Message } from '../components/Message';
import { ShowMore } from '../components/ShowMore';
import { LoadFailed } from '../components/LoadFailed';
import { Panel } from '../components/Panel';
import { useList } from '../lib/use-list';

export function QuestionsPage() {
  const [params, setParams] = useSearchParams();
  const onlyOpen = params.get('show') === 'open';
  const questions = useList({
    queryKey: ['questions', onlyOpen],
    load: (page, signal) => fetchQuestions(page, onlyOpen, signal),
    keyOf: (question) => question.id,
  });

  const show = (open: boolean) => setParams(open ? { show: 'open' } : {}, { preventScrollReset: true });

  return (
    <Panel
      path={[{ label: 'questions' }]}
      note={questions.items && `${questions.total} ${onlyOpen ? 'open' : 'asked'}`}
    >
      <title>Questions | EditorAnalyzer</title>
      <div className="page-heading">
        <h1>How is this done?</h1>
        <Link className="button-link" to="/questions/new">
          Ask about a clip
        </Link>
      </div>

      <div className="question-filter" role="group" aria-label="Show">
        <button type="button" aria-pressed={!onlyOpen} onClick={() => show(false)}>
          All questions
        </button>
        <button type="button" aria-pressed={onlyOpen} onClick={() => show(true)}>
          Still open
        </button>
      </div>

      {questions.isPending && <p role="status">Loading questions</p>}
      {questions.isError && !questions.items && (
        <LoadFailed what="The questions" onRetry={() => void questions.refetch()} />
      )}
      {questions.items?.length === 0 && <Message title={onlyOpen ? 'No open questions' : 'No questions yet'} />}
      {questions.items && questions.items.length > 0 && (
        <>
          <ul className="clip-list">
            {questions.items.map((question) => (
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
          <ShowMore list={questions} shown={questions.items.length} />
        </>
      )}
    </Panel>
  );
}
