import { ENDPOINT } from '@/constants/endpoints';

export async function getMe() {
  const res = await fetch(ENDPOINT.ME);
  return res.json();
}
export const getUser = (id: number) => fetch(ENDPOINT.USER(id));
export const getGithub = (name: string) => fetch(`https://api.github.com/users/${name}`);
