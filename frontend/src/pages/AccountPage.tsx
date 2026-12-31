import { useMutation } from '@tanstack/react-query';
import type { FormEvent } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router';
import { ApiError, logIn, register } from '../api/client';
import { FormField } from '../components/FormField';
import { Panel } from '../components/Panel';
import { safeNext } from '../lib/navigation';
import { useSetUser, useUser } from '../lib/user';
import { errorText } from '../lib/errors';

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
    <Panel className="account" path={[{ label: signingUp ? 'signup' : 'login' }]}>
      <title>{`${title} | EditorAnalyzer`}</title>
      <h1>{title}</h1>
      <form onSubmit={onSubmit}>
        {error && fields.length === 0 && (
          <p className="form-error" role="alert">
            {errorText(error)}
          </p>
        )}
        <FormField label="Email" error={errorFor('email')}>
          {(control) => <input {...control} name="email" type="email" autoComplete="email" required />}
        </FormField>
        {signingUp && (
          <FormField
            label="Username"
            hint="Other people see this. 3 to 30 letters, numbers, dashes or underscores."
            error={errorFor('username')}
          >
            {(control) => <input {...control} name="username" autoComplete="username" required />}
          </FormField>
        )}
        <FormField
          label="Password"
          hint={signingUp ? 'At least 10 characters.' : undefined}
          error={errorFor('password')}
        >
          {(control) => (
            <input
              {...control}
              name="password"
              type="password"
              autoComplete={signingUp ? 'new-password' : 'current-password'}
              required
            />
          )}
        </FormField>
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
    </Panel>
  );
}
