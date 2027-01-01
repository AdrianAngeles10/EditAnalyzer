import { Outlet, ScrollRestoration, useLocation } from 'react-router';
import { Link, NavLink } from './Links';
import { loginPath } from '../lib/navigation';
import { usePageFlow } from '../lib/use-page-flow';
import { ShortcutsHelp } from './ShortcutsHelp';
import { Stage } from './Stage';
import { useLogOut, useUser } from '../lib/user';

export function Layout() {
  usePageFlow();
  const user = useUser();
  const logOut = useLogOut();
  const { pathname, search } = useLocation();
  const onAccountPage = pathname === '/login' || pathname === '/signup';

  return (
    <>
      <a className="skip-link" href="#content">
        Skip to content
      </a>
      <Stage />
      <header className="site-header">
        <div className="site-bar">
          <Link className="site-name" to="/">
            EditorAnalyzer
          </Link>
          <nav className="main-nav" aria-label="Main">
            <Tab to="/" end>
              Effects
            </Tab>
            <Tab to="/questions">Questions</Tab>
            {user && (
              <>
                <Tab to="/my-list">My list</Tab>
                <Tab to="/my-effects">My effects</Tab>
                <Tab to="/my-clips">My clips</Tab>
                {user.role === 'ADMIN' && <Tab to="/admin">Admin</Tab>}
              </>
            )}
          </nav>
          <div className="account-nav">
            {user && (
              <>
                <span className="username">{user.username}</span>
                <button
                  type="button"
                  className="text-button"
                  disabled={logOut.isPending}
                  onClick={() => logOut.mutate()}
                >
                  Log out
                </button>
              </>
            )}
            {user === null && !onAccountPage && <Link to={loginPath(pathname + search)}>Log in</Link>}
          </div>
        </div>
      </header>
      <div className="page">
        <main id="content">
          <Outlet />
        </main>
        <footer className="site-footer">
          <Link to="/questions/new">Ask other editors</Link>
          <ShortcutsHelp />
        </footer>
      </div>
      <ScrollRestoration />
    </>
  );
}

/** The mark below the open tab is its own element, so it can travel from tab to tab. */
function Tab({ children, ...link }: { to: string; end?: boolean; children: string }) {
  return (
    <NavLink {...link}>
      {({ isActive }) => (
        <>
          {children}
          {isActive && <span className="tab-mark" />}
        </>
      )}
    </NavLink>
  );
}
