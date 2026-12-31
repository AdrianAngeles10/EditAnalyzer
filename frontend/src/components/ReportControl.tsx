import { useMutation } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { ApiError, sendReport } from '../api/client';
import type { PostType, ReportReason } from '../api/types';
import { REASON_LABELS } from '../lib/labels';
import { errorText } from '../lib/errors';
import { FormField } from './FormField';

interface Props {
  type: PostType;
  /** The address name of an effect, or the ID of a question or answer. */
  post: string;
  /** Completes "Report ...". */
  name: string;
}

/** Works without an account, because the owner of a stolen clip may not have one. */
export function ReportControl({ type, post, name }: Props) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<ReportReason | ''>('');
  const [details, setDetails] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const report = useMutation({
    mutationFn: () => sendReport({ type, post, reason: reason as ReportReason, details, contactEmail }),
  });

  if (report.isSuccess) return <p role="status">Thank you. An admin will look at your report.</p>;
  if (!open) {
    return (
      <div className="report">
        <button type="button" className="text-button" aria-label={`Report ${name}`} onClick={() => setOpen(true)}>
          Report
        </button>
      </div>
    );
  }

  const { error } = report;
  const fields = error instanceof ApiError ? error.fields : [];
  const errorFor = (field: string) => fields.find((item) => item.field === field)?.message;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    report.mutate();
  };
  return (
    <div className="report">
      <form onSubmit={submit} aria-label={`Report ${name}`}>
        <FormField label="What is wrong?" error={errorFor('reason')}>
          {(control) => (
            <select
              {...control}
              value={reason}
              required
              onChange={(event) => setReason(event.target.value as ReportReason | '')}
            >
              <option value="">Choose a reason</option>
              {Object.entries(REASON_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          )}
        </FormField>
        <FormField
          label="Details (optional)"
          hint={reason === 'STOLEN' ? 'A link to your original helps us check.' : undefined}
          error={errorFor('details')}
        >
          {(control) => (
            <textarea
              {...control}
              value={details}
              rows={3}
              maxLength={1000}
              onChange={(event) => setDetails(event.target.value)}
            />
          )}
        </FormField>
        <FormField
          label="Your email (optional)"
          hint="Only admins see it, to ask you back."
          error={errorFor('contactEmail')}
        >
          {(control) => (
            <input
              {...control}
              type="email"
              autoComplete="email"
              value={contactEmail}
              maxLength={254}
              onChange={(event) => setContactEmail(event.target.value)}
            />
          )}
        </FormField>
        {error && fields.length === 0 && (
          <p className="form-error" role="alert">
            {errorText(error)}
          </p>
        )}
        <div className="row-actions">
          <button type="submit" className="primary" disabled={report.isPending}>
            Send report
          </button>
          <button type="button" onClick={() => setOpen(false)}>
            Cancel
          </button>
        </div>
      </form>
    </div>
  );
}
