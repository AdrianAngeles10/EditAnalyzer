import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import { Link } from '../components/Links';
import {
  blockUser,
  dismissReports,
  fetchPending,
  fetchRemoved,
  fetchReported,
  removePost,
  restorePost,
} from '../api/client';
import type { PendingEffect, RemovedPost, ReportedPost } from '../api/types';
import { LoadFailed } from '../components/LoadFailed';
import { RemoveForm } from '../components/RemoveForm';
import { RequireUser } from '../components/RequireUser';
import { Panel } from '../components/Panel';
import { errorText } from '../lib/errors';
import { POST_LABELS, REASON_LABELS } from '../lib/labels';

// Under "saved", so that logging out forgets these too.
const ADMIN_KEY = ['saved', 'admin'];

const VIEWS = { reports: 'Reports', review: 'Waiting for review', removed: 'Removed' } as const;
type View = keyof typeof VIEWS;

const date = (value: string) => new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export function AdminPage() {
  const [params, setParams] = useSearchParams();
  const chosen = params.get('view');
  const view: View = chosen !== null && Object.hasOwn(VIEWS, chosen) ? (chosen as View) : 'reports';

  return (
    <RequireUser admin>
      <Panel path={[{ label: 'admin' }]}>
        <title>Admin | EditorAnalyzer</title>
        <h1>Admin</h1>
        <div className="question-filter admin-views" role="group" aria-label="Show">
          {Object.entries(VIEWS).map(([name, label]) => (
            <button key={name} type="button" aria-pressed={name === view} onClick={() => setParams({ view: name })}>
              {label}
            </button>
          ))}
        </div>
        {view === 'reports' && (
          <List name="reports" load={fetchReported} empty="No open reports.">
            {(post) => <ReportedItem key={`${post.type} ${post.id}`} post={post} />}
          </List>
        )}
        {view === 'review' && (
          <List name="review" load={fetchPending} empty="No effects are waiting for review.">
            {(effect) => <PendingItem key={effect.id} effect={effect} />}
          </List>
        )}
        {view === 'removed' && (
          <List name="removed" load={fetchRemoved} empty="Nothing has been removed.">
            {(post) => <RemovedItem key={`${post.type} ${post.id}`} post={post} />}
          </List>
        )}
      </Panel>
    </RequireUser>
  );
}

interface ListProps<T> {
  name: View;
  load: (signal: AbortSignal) => Promise<T[]>;
  empty: string;
  children: (item: T) => ReactNode;
}

function List<T>({ name, load, empty, children }: ListProps<T>) {
  const items = useQuery({ queryKey: [...ADMIN_KEY, name], queryFn: ({ signal }) => load(signal), staleTime: 0 });
  if (items.isPending) return <p role="status">Loading</p>;
  if (items.isError) {
    return <LoadFailed what="The list" onRetry={() => void items.refetch()} />;
  }
  if (items.data.length === 0) return <p>{empty}</p>;
  return <ul className="admin-list">{items.data.map(children)}</ul>;
}

/** Runs an admin's decision and loads the lists again. Public pages may have changed too. */
function useDecision<T>(decide: (input: T) => Promise<void>) {
  const client = useQueryClient();
  return useMutation({ mutationFn: decide, onSettled: () => client.invalidateQueries() });
}

const Picture = ({ url }: { url: string | null }) =>
  url ? <img className="clip-picture" src={url} alt="" /> : <div className="clip-picture" />;

function ReportedItem({ post }: { post: ReportedPost }) {
  const [removing, setRemoving] = useState(false);
  const remove = useDecision(({ reason, deleteFiles }: { reason: string; deleteFiles: boolean }) =>
    removePost(post.type, post.id, reason, deleteFiles),
  );
  const dismiss = useDecision(() => dismissReports(post.type, post.id));
  const block = useDecision((username: string) => blockUser(username));
  const error = remove.error ?? dismiss.error ?? block.error;
  const { author } = post;

  return (
    <li>
      <Picture url={post.posterUrl} />
      <div>
        <Link className="clip-name" to={post.path}>
          {post.text}
        </Link>
        <p>
          {POST_LABELS[post.type]} by {author ?? 'nobody'}
        </p>
        <ul className="report-list">
          {post.reports.map((report) => (
            <li key={report.id}>
              <strong>{REASON_LABELS[report.reason]}</strong>
              {report.details && <p className="post-text">{report.details}</p>}
              <p className="byline">
                {report.reporter ?? 'A visitor'}
                {report.contactEmail && ` (${report.contactEmail})`}, {date(report.createdAt)}
              </p>
            </li>
          ))}
        </ul>
        {removing ? (
          <RemoveForm
            type={post.type}
            busy={remove.isPending}
            onRemove={(reason, deleteFiles) => remove.mutate({ reason, deleteFiles })}
            onCancel={() => setRemoving(false)}
          />
        ) : (
          <div className="row-actions">
            <button type="button" className="danger" onClick={() => setRemoving(true)}>
              Remove post
            </button>
            <button type="button" disabled={dismiss.isPending} onClick={() => dismiss.mutate(undefined)}>
              Keep post
            </button>
            {post.canBlockAuthor && author && (
              <button
                type="button"
                className="text-button"
                disabled={block.isPending}
                onClick={() => {
                  if (window.confirm(`Block ${author}? They are logged out and cannot log in again.`))
                    block.mutate(author);
                }}
              >
                Block {author}
              </button>
            )}
          </div>
        )}
        {error && (
          <p className="field-error" role="alert">
            {errorText(error)}
          </p>
        )}
      </div>
    </li>
  );
}

function PendingItem({ effect }: { effect: PendingEffect }) {
  return (
    <li>
      <Picture url={effect.posterUrl} />
      <div>
        <Link className="clip-name" to={`/admin/effects/${effect.id}`}>
          {effect.title}
        </Link>
        <p className="byline">
          {effect.author}, {date(effect.updatedAt)}
        </p>
        {effect.wasPublic && <p>This page was public before. Its author changed it.</p>}
      </div>
    </li>
  );
}

function RemovedItem({ post }: { post: RemovedPost }) {
  const restore = useDecision(() => restorePost(post.type, post.id));
  return (
    <li>
      <span>{POST_LABELS[post.type]}</span>
      <div>
        <p className="clip-name">{post.text}</p>
        <p className="byline">
          By {post.author ?? 'nobody'}.
          {post.admin && post.removedAt && ` Removed by ${post.admin}, ${date(post.removedAt)}.`}
        </p>
        {post.reason && <p>{post.reason}</p>}
        {post.canRestore ? (
          <div className="row-actions">
            <button
              type="button"
              aria-label={`Restore ${post.text}`}
              disabled={restore.isPending}
              onClick={() => restore.mutate(undefined)}
            >
              Restore
            </button>
          </div>
        ) : (
          <p>Its clip was deleted, so it cannot be restored.</p>
        )}
        {restore.error && (
          <p className="field-error" role="alert">
            {errorText(restore.error)}
          </p>
        )}
      </div>
    </li>
  );
}
