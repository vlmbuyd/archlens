import { useEffect } from 'react';
import { NoteList } from '@/components/NoteList';
import { CommentList } from '@/components/CommentList';
import { getMeetings } from '@/api/meetings';

export default function MeetingPage() {
  useEffect(() => {
    getMeetings();
  }, []);
  return <NoteList />;
}
