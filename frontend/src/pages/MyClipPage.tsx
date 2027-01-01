import { Navigate, useParams } from 'react-router';
import { ClipResult } from '../components/ClipResult';
import { loginPath } from '../lib/navigation';
import { useUser } from '../lib/user';

/** One of the person's own clips, with what is in it. */
export function MyClipPage() {
  const { id = '' } = useParams();
  const user = useUser();
  if (user === null) return <Navigate to={loginPath(`/my-clips/${id}`)} replace />;
  return (
    <>
      <title>My clips | EditorAnalyzer</title>
      <ClipResult key={id} id={id} />
    </>
  );
}
