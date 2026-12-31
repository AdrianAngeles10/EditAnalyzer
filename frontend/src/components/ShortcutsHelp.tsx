import { useRef } from 'react';
import { useShortcut } from '../lib/use-shortcut';

const SHORTCUTS = [
  { keys: ['/'], does: 'Search for an effect' },
  { keys: ['Space'], does: 'Play or pause the clip' },
  { keys: ['←', '→'], does: 'Go back or forward one frame' },
  { keys: ['?'], does: 'Open this list' },
  { keys: ['Esc'], does: 'Close this list' },
];

export function ShortcutsHelp() {
  const dialog = useRef<HTMLDialogElement>(null);
  const open = () => {
    if (!dialog.current?.open) dialog.current?.showModal();
  };
  useShortcut('?', open);

  return (
    <>
      <button type="button" className="text-button" onClick={open}>
        Keyboard shortcuts
      </button>
      <dialog
        ref={dialog}
        className="shortcuts"
        aria-labelledby="shortcuts-title"
        // A click outside lands on the dialog itself, because everything inside it is in the box.
        onClick={(event) => event.target === event.currentTarget && dialog.current?.close()}
      >
        <div className="dialog-box">
          <h2 id="shortcuts-title">Keyboard shortcuts</h2>
          <dl>
            {SHORTCUTS.map(({ keys, does }) => (
              <div key={does}>
                <dt>
                  {keys.map((key) => (
                    <kbd key={key}>{key}</kbd>
                  ))}
                </dt>
                <dd>{does}</dd>
              </div>
            ))}
          </dl>
          <p className="meta">Click the clip first to use the ones for playing.</p>
          <button type="button" onClick={() => dialog.current?.close()}>
            Close
          </button>
        </div>
      </dialog>
    </>
  );
}
