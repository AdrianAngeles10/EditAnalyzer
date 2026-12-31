import { Message } from './Message';

interface Props {
  /** Completes "... did not load". */
  what: string;
  onRetry: () => void;
}

/** The same way out everywhere something could not be loaded. */
export function LoadFailed({ what, onRetry }: Props) {
  return (
    <Message title={`${what} did not load`}>
      <p>The server could not be reached or had a problem.</p>
      <button type="button" onClick={onRetry}>
        Try again
      </button>
    </Message>
  );
}
