import { useState, type FormEvent } from 'react';
import type { PostType } from '../api/types';
import { FormField } from './FormField';

interface Props {
  type: PostType;
  busy: boolean;
  onRemove: (reason: string, deleteFiles: boolean) => void;
  onCancel: () => void;
}

export function RemoveForm({ type, busy, onRemove, onCancel }: Props) {
  const [reason, setReason] = useState('');
  const [deleteFiles, setDeleteFiles] = useState(false);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const question = 'Delete the clip for good? Every other post that shows it goes too. This cannot be undone.';
    if (!deleteFiles || window.confirm(question)) onRemove(reason, deleteFiles);
  };
  return (
    <form className="remove-form" onSubmit={submit}>
      <FormField label="Why are you removing it?" hint="Only admins see this.">
        {(control) => (
          <input
            {...control}
            value={reason}
            maxLength={1000}
            required
            onChange={(event) => setReason(event.target.value)}
          />
        )}
      </FormField>
      {type !== 'ANSWER' && (
        <label className="check-label">
          <input type="checkbox" checked={deleteFiles} onChange={(event) => setDeleteFiles(event.target.checked)} />
          <span>
            Also delete the clip for good. Use this for stolen clips, because a hidden clip can still be opened by
            anyone who kept its direct link.
          </span>
        </label>
      )}
      <div className="row-actions">
        <button type="submit" className="danger" disabled={busy}>
          {deleteFiles ? 'Remove and delete clip' : 'Remove'}
        </button>
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}
