import { useMutation } from '@tanstack/react-query';
import type { FormEvent } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router';
import { ApiError, logIn, register } from '../api/client';
import { safeNext } from '../lib/navigation';
import { useSetUser, useUser } from '../lib/user';

interface FieldProps {
  name: string;
  label: string;
  type?: string;
  autoComplete: string;
  hint?: string;
  error?: string;
}

function Field({ name, label, type = 'text', autoComplete, hint, error }: FieldProps) {
  const note = error ?? hint;
  return (
    <div className="field">
      <label htmlFor={name}>{label}</label>
      <input
        id={name}
        name={name}
        type={type}
        autoComplete={autoComplete}
        required
        aria-invalid={Boolean(error)}
        aria-describedby={note && `${name}-note`}
      />
      {note && (
        <p id={`${name}-note`} className={error ? 'field-error' : 'field-hint'}>
          {note}
        </p>
      )}
    </div>
  );
}

export function AccountPage({ mode }: { mode: 'login' | 'signup' }) {
  const signingUp = mode === 'signup';
  const [params] = useSearchParams();
  const next = safeNext(params.get('next'));
  const navigate = useNavigate();
  const user = useUser();
  const setUser = useSetUser();

  const submit = useMutation({
    mutationFn: (form: FormData) => {
      const text = (name: string) => String(form.get(name) ?? '');
      const details = { email: text('email'), password: text('password') };
      return signingUp ? register({ ...details, username: text('username') }) : logIn(details);
    },
    onSuccess: async (account) => {
      await navigate(next, { replace: true });
      setUser(account);
    },
  });

  if (user && submit.isIdle) return <Navigate to={next} replace />;

  const error = submit.error;
  const fields = error instanceof ApiError ? error.fields : [];
  const errorFor = (name: string) => fields.find(({ field }) => field === name)?.message;

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    submit.mutate(new FormData(event.currentTarget));
  };

  const title = signingUp ? 'Create an account' : 'Log in';
  return (
    <div className="account">
      <title>{`${title} | EditorAnalyzer`}</title>
      <h1>{title}</h1>
      <form onSubmit={onSubmit}>
        {error && fields.length === 0 && (
          <p className="form-error" role="alert">
            {error instanceof ApiError ? error.message : 'The server could not be reached. Try again.'}
          </p>
        )}
        <Field name="email" label="Email" type="email" autoComplete="email" error={errorFor('email')} />
        {signingUp && (
          <Field
            name="username"
            label="Username"
            autoComplete="username"
            hint="Other people see this. 3 to 30 letters, numbers, dashes or underscores."
            error={errorFor('username')}
          />
        )}
        <Field
          name="password"
          label="Password"
          type="password"
          autoComplete={signingUp ? 'new-password' : 'current-password'}
          hint={signingUp ? 'At least 10 characters.' : undefined}
          error={errorFor('password')}
        />
        <button type="submit" className="primary" disabled={submit.isPending}>
          {signingUp ? 'Create account' : 'Log in'}
        </button>
      </form>
      <p>
        {signingUp ? 'Already have an account? ' : 'New here? '}
        <Link to={`${signingUp ? '/login' : '/signup'}?next=${encodeURIComponent(next)}`}>
          {signingUp ? 'Log in' : 'Create an account'}
        </Link>
      </p>
    </div>
  );
}
