// The login token's whole life in the browser: the localStorage key and the axios default header.
// No React or Vite imports, so `node --test scripts/auth-token.test.mjs` can load this file.

export const AUTH_TOKEN_KEY = 'jwt_token';

/** The axios instance's `defaults.headers.common`, or anything shaped like it. */
type DefaultHeaders = Record<string, unknown>;

export function readStoredToken(): string | null {
  return localStorage.getItem(AUTH_TOKEN_KEY);
}

/** Whether a request's Authorization header still matches the stored token: false after a logout. */
export function isCurrentAuthorization(authorization: unknown): boolean {
  const token = readStoredToken();
  return (authorization || undefined) === (token ? `Bearer ${token}` : undefined);
}

export function storeToken(headers: DefaultHeaders, token: string): void {
  headers['Authorization'] = `Bearer ${token}`;
  localStorage.setItem(AUTH_TOKEN_KEY, token);
}

export function clearToken(headers: DefaultHeaders): void {
  delete headers['Authorization'];
  localStorage.removeItem(AUTH_TOKEN_KEY);
}
