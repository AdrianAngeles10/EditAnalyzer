import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router';
import { loginPath } from '../lib/navigation';
import { useUser } from '../lib/user';

/** Sends visitors to log in and brings them back afterwards. */
export function RequireUser({ children }: { children: ReactNode }) {
  const user = useUser();
  const { pathname } = useLocation();
  if (user === undefined) return <p role="status">Loading</p>;
  if (user === null) return <Navigate to={loginPath(pathname)} replace />;
  return children;
}
