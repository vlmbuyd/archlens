import { client } from './client';

export const getComments = (meetingId: number) => client.get(`/meetings/${meetingId}/comments`);
export const createComment = (meetingId: number, body: string) => client.post(`/meetings/${meetingId}/comments`, { body });
export const reactComment = (id: number) => client.post(`/comments/${id}/reactions`);
