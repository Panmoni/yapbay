// Run: node --test scripts/auth-token.test.mjs
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import axios from 'axios';
import {
  clearToken,
  isCurrentAuthorization,
  readStoredToken,
  storeToken,
} from '../src/api/authToken.ts';

let api;
let store;

beforeEach(() => {
  store = new Map();
  globalThis.localStorage = {
    getItem: key => store.get(key) ?? null,
    setItem: (key, value) => void store.set(key, String(value)),
    removeItem: key => void store.delete(key),
  };
  api = axios.create({ headers: { 'Content-Type': 'application/json' } });
});

// The Authorization header that axios would really send.
async function sentAuthorization() {
  const adapter = async config => ({ data: null, status: 200, headers: {}, config });
  const response = await api.get('http://example.invalid/', { adapter });
  return response.config.headers.get('Authorization');
}

test('storing a token puts it in localStorage and on requests', async () => {
  storeToken(api.defaults.headers.common, 'abc');
  assert.equal(store.get('jwt_token'), 'abc');
  assert.equal(readStoredToken(), 'abc');
  assert.equal(await sentAuthorization(), 'Bearer abc');
});

test('clearing removes the token from localStorage and from requests', async () => {
  store.set('unrelated', 'kept');
  storeToken(api.defaults.headers.common, 'abc');
  clearToken(api.defaults.headers.common);
  assert.equal(store.has('jwt_token'), false);
  assert.equal(readStoredToken(), null);
  assert.equal('Authorization' in api.defaults.headers.common, false);
  assert.ok(!(await sentAuthorization()));
  assert.equal(store.get('unrelated'), 'kept');
});

test('clearing twice, or with nothing stored, is harmless', () => {
  clearToken(api.defaults.headers.common);
  clearToken(api.defaults.headers.common);
  assert.equal(store.has('jwt_token'), false);
});

test('a request sent before a logout or a new login no longer matches the stored token', () => {
  assert.equal(isCurrentAuthorization(undefined), true);
  storeToken(api.defaults.headers.common, 'abc');
  assert.equal(isCurrentAuthorization('Bearer abc'), true);
  clearToken(api.defaults.headers.common);
  assert.equal(isCurrentAuthorization('Bearer abc'), false);
  storeToken(api.defaults.headers.common, 'other-user');
  assert.equal(isCurrentAuthorization('Bearer abc'), false);
});
