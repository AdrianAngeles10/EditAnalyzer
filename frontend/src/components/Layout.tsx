import { Link, Outlet, ScrollRestoration } from 'react-router';

export function Layout() {
  return (
    <>
      <a className="skip-link" href="#content">
        Skip to content
      </a>
      <header className="site-header">
        <Link to="/">EditorAnalyzer</Link>
      </header>
      <main id="content">
        <Outlet />
      </main>
      <ScrollRestoration />
    </>
  );
}
