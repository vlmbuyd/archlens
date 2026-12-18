export const ENDPOINT = {
  ME: '/api/users/me',
  USER: (id: number) => `/api/users/${id}`,
} as const;
