import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { Link } from '../components/Links';
import { ApiError, fetchReview, publishEffect, removePost, sendBackEffect } from '../api/client';
import type { ReviewedEffect } from '../api/types';
import { EffectView } from '../components/EffectView';
import { FormField } from '../components/FormField';
import { Message } from '../components/Message';
import { RemoveForm } from '../components/RemoveForm';
import { RequireUser } from '../components/RequireUser';
import { errorText } from '../lib/errors';

const BACK = '/admin?view=review';

export function AdminReviewPage() {
  return (
    <RequireUser admin>
      <Loader />
    </RequireUser>
  );
}

function Loader() {
  const { id = '' } = useParams();
  const review = useQuery({
    queryKey: ['saved', 'admin', 'review', id],
    queryFn: ({ signal }) => fetchReview(id, signal),
    // What is on screen is what gets published, so it must not change while the admin reads it.
    staleTime: Infinity,
    gcTime: 0,
  });
  if (review.isPending) return <p role="status">Loading effect</p>;
  if (review.isError) {
    return (
      <Message title="This effect is not waiting for review">
        <Link to={BACK}>Back to the list</Link>
      </Message>
    );
  }
  return <Review id={id} review={review.data} onReload={() => void review.refetch()} />;
}

function Review({ id, review, onReload }: { id: string; review: ReviewedEffect; onReload: () => void }) {
  const client = useQueryClient();
  const navigate = useNavigate();
  const [choice, setChoice] = useState<'send-back' | 'remove' | null>(null);
  const [note, setNote] = useState('');
  const decide = useMutation({
    mutationFn: (decision: () => Promise<void>) => decision(),
    onSuccess: async () => {
      await navigate(BACK, { viewTransition: true });
      await client.invalidateQueries();
    },
  });
  const outdated = decide.error instanceof ApiError && decide.error.status === 409;

  return (
    <>
      <p className="preview-note">
        <Link to={BACK}>Back to the list</Link>
      </p>
      <EffectView key={review.version} effect={review.effect} preview />

      <section className="review-bar" aria-label="Decision">
        {decide.error && (
          <p className="form-error" role="alert">
            {errorText(decide.error)}{' '}
            {outdated && (
              <button
                type="button"
                className="text-button"
                onClick={() => {
                  decide.reset();
                  onReload();
                }}
              >
                Load the new version
              </button>
            )}
          </p>
        )}
        {choice === 'send-back' && (
          <form
            className="remove-form"
            onSubmit={(event) => {
              event.preventDefault();
              decide.mutate(() => sendBackEffect(id, note));
            }}
          >
            <FormField label="What should the author change?" hint="The author sees this above the form.">
              {(control) => (
                <textarea
                  {...control}
                  value={note}
                  rows={3}
                  maxLength={1000}
                  required
                  onChange={(event) => setNote(event.target.value)}
                />
              )}
            </FormField>
            <div className="row-actions">
              <button type="submit" className="primary" disabled={decide.isPending}>
                Send back
              </button>
              <button type="button" onClick={() => setChoice(null)}>
                Cancel
              </button>
            </div>
          </form>
        )}
        {choice === 'remove' && (
          <RemoveForm
            type="EFFECT"
            busy={decide.isPending}
            onRemove={(reason, deleteFiles) => decide.mutate(() => removePost('EFFECT', id, reason, deleteFiles))}
            onCancel={() => setChoice(null)}
          />
        )}
        {choice === null && (
          <div className="row-actions">
            <button
              type="button"
              className="primary"
              disabled={decide.isPending}
              onClick={() => decide.mutate(() => publishEffect(id, review.version))}
            >
              Publish
            </button>
            <button type="button" onClick={() => setChoice('send-back')}>
              Ask for changes
            </button>
            <button type="button" className="text-button" onClick={() => setChoice('remove')}>
              Remove effect
            </button>
          </div>
        )}
      </section>
    </>
  );
}
