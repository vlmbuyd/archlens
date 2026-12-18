import { getComments, createComment } from '@/api/comments';

export function CommentList({ id }: { id: number }) {
  return <button onClick={() => { getComments(id); createComment(id, 'x'); }}>comments</button>;
}
