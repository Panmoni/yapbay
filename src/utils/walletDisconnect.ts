// Disconnects made inside the wallet that the Dynamic SDK (4.106) receives but never passes on.
// No React, Vite or SDK imports, so `node --test scripts/wallet-disconnect.test.mjs` can load this.

type Unsubscribe = () => void;

/** The parts of a wallet-standard `Wallet` used here. */
export interface StandardWallet {
  readonly name: string;
  readonly accounts: readonly unknown[];
  readonly features: Readonly<Record<string, unknown>>;
}

interface StandardEvents {
  on(
    event: 'change',
    listener: (properties: { accounts?: readonly unknown[] }) => void
  ): Unsubscribe;
}

/** The parts of WalletConnect's `SignClient` used here. */
interface WalletConnectClient {
  session: {
    getAll(): { topic: string; namespaces: Record<string, { accounts: string[] }> }[];
  };
  on(event: 'session_delete', listener: (event: { topic: string }) => void): unknown;
  off(event: 'session_delete', listener: (event: { topic: string }) => void): unknown;
}

/** The parts of a Dynamic wallet connector used here. */
export interface WalletConnector {
  readonly name: string;
  readonly isWalletConnect: boolean;
}

/**
 * Wallets whose own `disconnect` event Dynamic forwards. They are left out because their
 * wallet-standard account list can also empty on an account switch, and Dynamic answers that by
 * reconnecting. MetaMask is not here: Dynamic stops listening to it after the first logout.
 */
const REPORTED_BY_DYNAMIC = ['Phantom', 'Solflare', 'Backpack'];

/**
 * Tells a disconnect from a wallet that was never connected: true only when the account list goes
 * from holding an account to empty. On a page load the list starts empty, which is not a disconnect.
 */
export function createDisconnectDetector(initialCount: number) {
  let hadAccount = initialCount > 0;
  return (count: number): boolean => {
    const disconnected = hadAccount && count === 0;
    hadAccount = count > 0;
    return disconnected;
  };
}

function watchStandardWallet(wallet: StandardWallet, onDisconnect: () => void): Unsubscribe {
  const events = wallet.features['standard:events'] as StandardEvents | undefined;
  if (!events) return () => {};
  const isDisconnect = createDisconnectDetector(wallet.accounts.length);
  return events.on('change', ({ accounts }) => {
    // A change of chains or features carries no account list.
    if (accounts && isDisconnect(accounts.length)) onDisconnect();
  });
}

/**
 * WalletConnect reports a disconnect as `session_delete`. Dynamic listens only to `session_event`.
 */
function watchWalletConnect(
  connector: WalletConnector,
  address: string,
  onDisconnect: () => void
): Unsubscribe {
  // Dynamic keeps the shared client on the connector's class, and creates it asynchronously.
  const { signClientPromise } = connector.constructor as {
    signClientPromise?: Promise<WalletConnectClient>;
  };
  let stop: Unsubscribe | undefined;
  let stopped = false;

  signClientPromise
    ?.then(client => {
      if (stopped) return;
      // Dynamic forgets its session on a page reload, but the client still has it.
      const topics = client.session
        .getAll()
        .filter(({ namespaces }) =>
          namespaces.solana?.accounts.some(account => account.split(':')[2] === address)
        )
        .map(({ topic }) => topic);
      const listener = ({ topic }: { topic: string }) => {
        const dynamic = connector as { session?: { topic: string } };
        if (dynamic.session ? topic !== dynamic.session.topic : !topics.includes(topic)) return;
        // The session is already gone. Dynamic would fail to end it again on logout, keep it, and
        // then refuse a new login with this wallet until the page reloads.
        dynamic.session = undefined;
        onDisconnect();
      };
      client.on('session_delete', listener);
      stop = () => client.off('session_delete', listener);
    })
    .catch(err => console.error('Failed to watch WalletConnect for a disconnect:', err));

  return () => {
    stopped = true;
    stop?.();
  };
}

/**
 * Call `onDisconnect` when the connected wallet drops yapbay and Dynamic doesn't say so.
 * `standardWallets` are the wallets registered in the page. Returns the unsubscribe function.
 */
export function watchWalletDisconnect(
  connector: WalletConnector,
  address: string,
  standardWallets: readonly StandardWallet[],
  onDisconnect: () => void
): Unsubscribe {
  if (connector.isWalletConnect) return watchWalletConnect(connector, address, onDisconnect);
  if (REPORTED_BY_DYNAMIC.includes(connector.name)) return () => {};
  // Dynamic names a wallet-standard connector after its wallet.
  const wallet = standardWallets.find(({ name }) => name === connector.name);
  return wallet ? watchStandardWallet(wallet, onDisconnect) : () => {};
}
