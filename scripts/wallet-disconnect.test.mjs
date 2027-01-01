// Run: node --test scripts/wallet-disconnect.test.mjs
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { test } from 'node:test';
import { createDisconnectDetector, watchWalletDisconnect } from '../src/utils/walletDisconnect.ts';

const ADDRESS = 'Addr1';

// A wallet-standard wallet whose account list the test controls.
function standardWallet(name, accounts = []) {
  const events = new EventEmitter();
  const wallet = {
    name,
    accounts,
    features: {
      'standard:events': {
        on: (event, listener) => {
          events.on(event, listener);
          return () => events.off(event, listener);
        },
      },
    },
  };
  return { wallet, events, change: properties => events.emit('change', properties) };
}

function watch(connector, wallets = []) {
  const calls = { count: 0 };
  const stop = watchWalletDisconnect(connector, ADDRESS, wallets, () => calls.count++);
  return { calls, stop };
}

const connectorFor = name => ({ name, isWalletConnect: false });

// A WalletConnect connector, with the client on its class as Dynamic has it.
function walletConnect({ sessions = [], session } = {}) {
  const client = new EventEmitter();
  client.session = { getAll: () => sessions };
  class Connector {
    static signClientPromise = Promise.resolve(client);
    name = 'Some Mobile Wallet';
    isWalletConnect = true;
    session = session;
  }
  return { client, connector: new Connector() };
}
const wcSession = (topic, address = ADDRESS) => ({
  topic,
  namespaces: { solana: { accounts: [`solana:genesis:${address}`] } },
});
const settle = () => new Promise(resolve => setImmediate(resolve));

test('detector: only going from an account to none is a disconnect', () => {
  const connected = createDisconnectDetector(1);
  assert.equal(connected(2), false);
  assert.equal(connected(0), true);
  assert.equal(connected(0), false);

  const pageLoad = createDisconnectDetector(0);
  assert.equal(pageLoad(0), false);
  assert.equal(pageLoad(1), false);
  assert.equal(pageLoad(0), true);
});

test('a wallet-standard wallet that drops its last account is a disconnect', () => {
  const { wallet, change } = standardWallet('Generic', [{}]);
  const { calls } = watch(connectorFor('Generic'), [wallet]);
  change({ chains: ['solana:mainnet'] });
  change({ accounts: [{}] });
  assert.equal(calls.count, 0);
  change({ accounts: [] });
  assert.equal(calls.count, 1);
});

test('a page load with an empty wallet is not a disconnect', () => {
  const { wallet, change } = standardWallet('Generic');
  const { calls } = watch(connectorFor('Generic'), [wallet]);
  change({ accounts: [] });
  assert.equal(calls.count, 0);
});

test('only the connected wallet is watched, and not after unsubscribing', () => {
  const mine = standardWallet('Generic', [{}]);
  const other = standardWallet('Other', [{}]);
  const { calls, stop } = watch(connectorFor('Generic'), [other.wallet, mine.wallet]);
  other.change({ accounts: [] });
  stop();
  mine.change({ accounts: [] });
  assert.equal(calls.count, 0);
  assert.equal(mine.events.listenerCount('change'), 0);
});

test('wallets that Dynamic reports itself, or that are not registered, are left alone', () => {
  for (const name of ['Phantom', 'Solflare', 'Backpack']) {
    const { wallet, change } = standardWallet(name, [{}]);
    const { calls } = watch(connectorFor(name), [wallet]);
    change({ accounts: [] });
    assert.equal(calls.count, 0, name);
  }
  watch(connectorFor('Missing'), []).stop();
});

// A connector that handles its listener as Dynamic's MetaMask connector does. `wallet` is private to
// it, and there is none until `init` has run.
function metaMask() {
  const { wallet, events, change } = standardWallet('MetaMask', [{}]);
  const calls = { count: 0 };
  let loaded = false;
  let didSetup = false;
  const connector = {
    ...connectorFor('MetaMask'),
    init: async () => {
      loaded = true;
    },
    initEventListener() {
      if (didSetup) return;
      didSetup = true;
      connector.setupEventListeners();
    },
    setupEventListeners() {
      if (!loaded) return;
      const off = wallet.features['standard:events'].on('change', ({ accounts }) => {
        if (accounts?.length === 0) calls.count++;
      });
      connector.teardownEventListeners = off;
    },
    teardownEventListeners() {},
  };
  return { connector, events, change, calls };
}

test('MetaMask: a disconnect is reported when Dynamic set up before MetaMask loaded', async () => {
  const { connector, events, change, calls } = metaMask();
  connector.initEventListener();
  assert.equal(events.listenerCount('change'), 0);
  watch(connector, [standardWallet('MetaMask').wallet]);
  await settle();
  assert.equal(calls.count, 0);
  change({ accounts: [] });
  assert.equal(calls.count, 1);
});

test('MetaMask: a disconnect is reported once, also after a logout and a new login', async () => {
  const { connector, events, change, calls } = metaMask();
  watch(connector);
  await settle();
  connector.initEventListener();
  assert.equal(events.listenerCount('change'), 1);

  connector.teardownEventListeners(); // What Dynamic does on logout.
  connector.initEventListener();
  assert.equal(events.listenerCount('change'), 0);
  watch(connector);
  await settle();
  change({ accounts: [] });
  assert.equal(calls.count, 1);
});

test('MetaMask: nothing is attached if it loads after unsubscribing', async () => {
  const { connector, events } = metaMask();
  watch(connector).stop();
  await settle();
  assert.equal(events.listenerCount('change'), 0);
});

test('WalletConnect: deleting the current session is a disconnect, another one is not', async () => {
  const { client, connector } = walletConnect({
    sessions: [wcSession('old'), wcSession('now')],
    session: { topic: 'now' },
  });
  const { calls } = watch(connector);
  await settle();
  client.emit('session_delete', { topic: 'old' });
  assert.equal(calls.count, 0);
  assert.equal(connector.session.topic, 'now');
  client.emit('session_delete', { topic: 'now' });
  assert.equal(calls.count, 1);
  // Otherwise Dynamic tries to end it again, fails, and blocks the next login.
  assert.equal(connector.session, undefined);
});

test('WalletConnect: after a reload the session is found by address', async () => {
  const { client, connector } = walletConnect({
    sessions: [wcSession('mine'), wcSession('theirs', 'Addr2')],
  });
  const { calls } = watch(connector);
  await settle();
  client.emit('session_delete', { topic: 'theirs' });
  assert.equal(calls.count, 0);
  client.emit('session_delete', { topic: 'mine' });
  assert.equal(calls.count, 1);
});

test('WalletConnect: unsubscribing works before and after the client is ready', async () => {
  const { client, connector } = walletConnect({ session: { topic: 'now' } });
  const early = watch(connector);
  early.stop();
  const late = watch(connector);
  await settle();
  assert.equal(client.listenerCount('session_delete'), 1);
  late.stop();
  assert.equal(client.listenerCount('session_delete'), 0);
});
