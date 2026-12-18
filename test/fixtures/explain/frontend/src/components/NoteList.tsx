import { addNote } from '@/api/meetings';

export function NoteList() {
  return <button onClick={() => addNote(1, 'hi')}>add</button>;
}
