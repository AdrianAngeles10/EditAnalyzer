interface Props {
  author: string;
  createdAt: string;
  edited?: boolean;
}

export function Byline({ author, createdAt, edited = false }: Props) {
  return (
    <p className="byline">
      <strong>{author}</strong> on{' '}
      <time dateTime={createdAt}>{new Date(createdAt).toLocaleDateString(undefined, { dateStyle: 'medium' })}</time>
      {edited && ' (edited)'}
    </p>
  );
}
