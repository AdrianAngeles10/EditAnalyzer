import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router';
import { loginPath } from '../lib/navigation';
import { useUser } from '../lib/user';
import { Message } from './Message';

interface Props {
  children: ReactNode;
  /** The server checks this too. Here it only decides what to show. */
  admin?: boolean;
}

/** Sends visitors to log in and brings them back afterwards. */
export function RequireUser({ children, admin = false }: Props) {
  const user = useUser();
  const { pathname } = useLocation();
  if (user === undefined) return <p role="status">Loading</p>;
  if (user === null) return <Navigate to={loginPath(pathname)} replace />;
  if (admin && user.role !== 'ADMIN') return <Message title="Only admins can see this page" />;
  return children;
}
