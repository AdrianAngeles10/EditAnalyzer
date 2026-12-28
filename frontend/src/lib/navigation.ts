/** Where to go after logging in. Only addresses on this site are allowed. */
export function safeNext(next: string | null): string {
  return next && /^\/(?![/\\])/.test(next) ? next : '/';
}

export const loginPath = (next: string) => `/login?next=${encodeURIComponent(next)}`;
