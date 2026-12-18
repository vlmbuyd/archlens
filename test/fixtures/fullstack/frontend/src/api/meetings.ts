import { client } from './client';

export const getMeetings = () => client.get('/meetings');
export const addNote = (id: number, body: string) => client.post(`/meetings/${id}/notes`, { body });
export const archiveMeetings = () => client.delete('/meetings/archive');
