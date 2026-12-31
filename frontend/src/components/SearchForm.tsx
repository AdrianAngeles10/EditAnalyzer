import { useRef, type FormEvent } from 'react';
import { useShortcut } from '../lib/use-shortcut';

interface Props {
  query: string;
  onSearch: (query: string) => void;
}

export function SearchForm({ query, onSearch }: Props) {
  const box = useRef<HTMLInputElement>(null);
  useShortcut('/', () => box.current?.focus());
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    onSearch(String(new FormData(event.currentTarget).get('q')).trim());
  };

  return (
    <form className="search" role="search" onSubmit={submit}>
      <label className="visually-hidden" htmlFor="search">
        Describe what you see
      </label>
      {/* A new key refills the box when the search changes through a link or the back button. */}
      <input
        key={query}
        ref={box}
        id="search"
        name="q"
        type="search"
        defaultValue={query}
        maxLength={300}
        placeholder="Picture turns into blocks, then becomes the next clip"
      />
      <button type="submit">Search</button>
    </form>
  );
}
