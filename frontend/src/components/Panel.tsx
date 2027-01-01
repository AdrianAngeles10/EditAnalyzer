import type { ReactNode } from 'react';
import { Link } from './Links';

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

/** A section of a page. Inside another page it says where that is, as a way back. */
export function Panel({ path, note, id, className, children }: Props) {
  const back = path.filter(({ to }) => to);
  return (
    <section id={id} className={className ? `panel ${className}` : 'panel'}>
      {(back.length > 0 || note) && (
        <div className="panel-bar">
          {back.length > 0 && (
            <nav className="crumbs" aria-label="Breadcrumb">
              <ol>
                {back.map(({ label, to = '/' }) => (
                  <li key={label}>
                    <Link to={to}>{label}</Link>
                  </li>
                ))}
              </ol>
            </nav>
          )}
          {note && <p className="panel-note">{note}</p>}
        </div>
      )}
      <div className="panel-body">{children}</div>
    </section>
  );
}
