import { useEffect } from 'react';
import { getMeetings } from '@/api/meetings';
import { getMe } from '../api/users';
import { NoteList } from '@/components/NoteList';

export default function MeetingPage() {
  useEffect(() => {
    getMeetings();
    getMe();
  }, []);
  return <NoteList />;
}
