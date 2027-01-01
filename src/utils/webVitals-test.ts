// Run with Node 22.18 or later: node --test src/utils/webVitals-test.ts
// Not named *.test.ts: tools that see that name run it with Jest, which this repo does not have.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Metric } from 'web-vitals';
import { createReporter } from './webVitals.ts';

const metric: Metric = {
  name: 'LCP',
  value: 1200,
  delta: 200,
  rating: 'good',
  id: 'v6-1',
  navigationType: 'navigate',
  navigationId: 1,
  navigationURL: 'https://yapbay.example/trade/42',
  entries: [],
};

test('production with a URL sends the metric by sendBeacon, without the page URL', t => {
  const sendBeacon = t.mock.fn<(url: string, body: string) => boolean>(() => true);
  t.mock.getter(globalThis, 'navigator', () => ({ sendBeacon }));

  createReporter({ dev: false, url: 'https://vitals.example/collect' })?.(metric);

  assert.equal(sendBeacon.mock.callCount(), 1);
  const [url, body] = sendBeacon.mock.calls[0].arguments;
  assert.equal(url, 'https://vitals.example/collect');
  assert.deepEqual(JSON.parse(body), {
    name: 'LCP',
    value: 1200,
    delta: 200,
    rating: 'good',
    id: 'v6-1',
    navigationType: 'navigate',
  });
});

test('production without a URL reports nothing', () => {
  assert.equal(createReporter({ dev: false, url: undefined }), null);
  assert.equal(createReporter({ dev: false, url: '' }), null);
});

test('dev logs the metric and never sends it, even with a URL', t => {
  const sendBeacon = t.mock.fn();
  t.mock.getter(globalThis, 'navigator', () => ({ sendBeacon }));
  const log = t.mock.method(console, 'log', () => {});

  createReporter({ dev: true, url: 'https://vitals.example/collect' })?.(metric);

  assert.equal(log.mock.callCount(), 1);
  assert.deepEqual(log.mock.calls[0].arguments, ['[web-vitals] LCP', 1200, 'good']);
  assert.equal(sendBeacon.mock.callCount(), 0);
});
