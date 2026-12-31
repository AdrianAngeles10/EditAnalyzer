import type { ReactNode } from 'react';
import { Link } from 'react-router';

export interface Crumb {
  label: string;
  /** Leave out for the page itself. */
  to?: string;
}

interface Props {
  /** Where this is, as in a folder: the last one is the panel itself. */
  path: Crumb[];
  /** A short fact at the right of the bar, such as how many there are. */
  note?: ReactNode;
  id?: string;
  className?: string;
  children: ReactNode;
}

/** A window with its place in the site on top. Every section of the site sits in one. */
export function Panel({ path, note, id, className, children }: Props) {
  const links = path.some(({ to }) => to);
  const crumbs = (
    <ol>
      {path.map(({ label, to }) => (
        <li key={label}>{to ? <Link to={to}>{label}</Link> : <span>{label}</span>}</li>
      ))}
    </ol>
  );
  return (
    <section id={id} className={className ? `panel ${className}` : 'panel'}>
      <div className="panel-bar">
        {links ? (
          <nav className="crumbs" aria-label="Breadcrumb">
            {crumbs}
          </nav>
        ) : (
          <div className="crumbs">{crumbs}</div>
        )}
        {note && <p className="panel-note">{note}</p>}
      </div>
      <div className="panel-body">{children}</div>
    </section>
  );
}
