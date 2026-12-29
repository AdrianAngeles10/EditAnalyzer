import { Link, NavLink, Outlet, ScrollRestoration, useLocation } from 'react-router';
import { loginPath } from '../lib/navigation';
import { useLogOut, useUser } from '../lib/user';

export function Layout() {
  const user = useUser();
  const logOut = useLogOut();
  const { pathname, search } = useLocation();
  const onAccountPage = pathname === '/login' || pathname === '/signup';

  return (
    <>
      <a className="skip-link" href="#content">
        Skip to content
      </a>
      <header className="site-header">
        <Link className="site-name" to="/">
          EditorAnalyzer
        </Link>
        <nav className="main-nav" aria-label="Main">
          <NavLink to="/" end>
            Effects
          </NavLink>
          <NavLink to="/questions">Questions</NavLink>
        </nav>
        <nav aria-label="Account">
          {user && (
            <>
              <NavLink to="/my-list">My list</NavLink>
              <NavLink to="/my-effects">My effects</NavLink>
              <NavLink to="/my-clips">My clips</NavLink>
              {user.role === 'ADMIN' && <NavLink to="/admin">Admin</NavLink>}
              <span className="username">{user.username}</span>
              <button type="button" className="text-button" disabled={logOut.isPending} onClick={() => logOut.mutate()}>
                Log out
              </button>
            </>
          )}
          {user === null && !onAccountPage && <Link to={loginPath(pathname + search)}>Log in</Link>}
        </nav>
      </header>
      <main id="content">
        <Outlet />
      </main>
      <ScrollRestoration />
    </>
  );
}
