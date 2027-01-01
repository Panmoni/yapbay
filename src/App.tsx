import { useState, useEffect, useRef, lazy, Suspense } from 'react';
import {
  useDynamicContext,
  useWalletConnectorEvent,
  getAuthToken,
} from '@dynamic-labs/sdk-react-core';
import { getWalletStandardWallets } from '@dynamic-labs/solana';
import { BrowserRouter as Router, Routes, Route } from 'react-router-dom';
import Header from './Header';
import Footer from './Footer';
import { clearAuthToken, getAccount, setAuthToken } from './api';
import { Account } from './api';
import Container from '@/components/Shared/Container';
import { Toaster } from 'sonner';
import { dispatchAuthStateChange } from './utils/events';
import { runStorageMigrations } from './utils/storageMigrations';
import { watchWalletDisconnect } from './utils/walletDisconnect';

// Boot-time: drop legacy localStorage queues with shapes incompatible
// with the post-M3 wire contract. Idempotent (sentinel-gated).
runStorageMigrations();

// Lazy load route components for code splitting
const HomePage = lazy(() => import('./Home'));
const CreateOfferPage = lazy(() => import('@/offer/CreateOfferPage'));
const AccountPage = lazy(() => import('@/my/MyAccountPage'));
const MyOffersPage = lazy(() => import('./my/MyOffersPage'));
const MyTradesPage = lazy(() => import('./my/MyTradesPage'));
const MyEscrowsPage = lazy(() => import('./my/MyEscrowsPage'));
const OfferDetailPage = lazy(() => import('@/offer/OfferDetailPage'));
const MyTransactionsPage = lazy(() => import('./my/MyTransactionsPage'));
const EditOfferPage = lazy(() => import('@/offer/EditOfferPage'));
const TradePage = lazy(() => import('./TradePage'));
const NotFoundPage = lazy(() => import('@/pages/NotFoundPage'));
const Status = lazy(() => import('./pages/Status'));
// NetworkTestPage is a named export, so we need to map it to default
const NetworkTestPage = lazy(() => 
  import('./pages/NetworkTestPage').then(module => ({ default: module.NetworkTestPage }))
);

// Loading fallback component
const PageLoader = () => (
  <div className="flex items-center justify-center min-h-[400px]">
    <div className="text-center">
      <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-gray-900 dark:border-gray-100 mx-auto"></div>
      <p className="mt-4 text-gray-600 dark:text-gray-400">Loading...</p>
    </div>
  </div>
);

function App() {
  const { primaryWallet, handleLogOut } = useDynamicContext();
  const [account, setAccount] = useState<Account | null>(null);
  const endedToken = useRef<string | undefined>(undefined);

  const logOut = async () => {
    endedToken.current = getAuthToken();
    // Dynamic fires `onLogout` only after a network call, so don't wait for it to drop the token.
    clearAuthToken();
    try {
      await handleLogOut();
    } catch (err) {
      endedToken.current = undefined;
      console.error('Failed to log out:', err);
    }
  };

  // A disconnect made in the wallet itself. Dynamic keeps its session alive in that case, and would
  // hand the same token back on the next page load, so end the session too.
  // Limits:
  // - Phantom's mobile redirect never reports a disconnect.
  // - One made while yapbay is closed can be missed. So can one after a reload, if the wallet lists no
  //   account until it is used.
  // - One the SDK makes itself (a rejected wallet link) looks the same here.
  // - Ending the session can make the wallet ask to reconnect.
  const onWalletDisconnect = () => {
    clearAuthToken();
    // Logging out can disconnect the wallet, which reports it again for the same session.
    const token = getAuthToken();
    if (token && token !== endedToken.current) void logOut();
  };
  const connector = primaryWallet?.connector;
  const address = primaryWallet?.address;
  useWalletConnectorEvent(connector, 'disconnect', onWalletDisconnect);

  // Dynamic drops the disconnects of wallet-standard and WalletConnect wallets, and some of MetaMask's,
  // so listen for those too.
  const onWalletDisconnectRef = useRef(onWalletDisconnect);
  useEffect(() => {
    onWalletDisconnectRef.current = onWalletDisconnect;
  });
  useEffect(() => {
    if (!connector || !address) return;
    return watchWalletDisconnect(connector, address, getWalletStandardWallets().wallets, () =>
      onWalletDisconnectRef.current()
    );
  }, [connector, address]);

  useEffect(() => {
    if (primaryWallet) {
      const token = getAuthToken();
      if (token) {
        setAuthToken(token);
      } else {
        console.error('No JWT token found after wallet connect!');
      }
      const getUserData = async () => {
        try {
          const response = await getAccount();
          setAccount(response.data);

          // Dispatch global auth state change event after successful login
          dispatchAuthStateChange(primaryWallet.address);
        } catch (err) {
          // Check if this is a 404 error for account not found
          const axiosError = err as { response?: { status?: number } };
          if (axiosError.response?.status === 404) {
            // Account doesn't exist yet - this is expected for new users
            // The API interceptor already logged a user-friendly warning
            setAccount(null);
          } else {
            // Log other errors normally
            console.error('Failed to fetch account:', err);
          }
        }
      };
      getUserData();
    } else {
      // No wallet: disconnected, or the page is still loading. Don't clear the login token here.
      setAccount(null);

      // Dispatch event for logout as well
      dispatchAuthStateChange(undefined);
    }
  }, [primaryWallet, primaryWallet?.address]);

  return (
    <Router>
      <div className="app">
        <Header isLoggedIn={!!primaryWallet} account={account} onLogOut={logOut} />
        <main className="main-content">
          <Container>
            <Suspense fallback={<PageLoader />}>
              <Routes>
                <Route
                  path="/account"
                  element={<AccountPage account={account} setAccount={setAccount} />}
                />
                <Route path="/" element={<HomePage />} />
                <Route path="/create-offer" element={<CreateOfferPage account={account} />} />
                <Route path="/offers" element={<MyOffersPage account={account} />} />
                <Route path="/trades" element={<MyTradesPage account={account} />} />
                <Route path="/escrows" element={<MyEscrowsPage account={account} />} />
                <Route path="/transactions" element={<MyTransactionsPage account={account} />} />
                <Route path="/offer/:id" element={<OfferDetailPage />} />
                <Route path="/edit-offer/:id" element={<EditOfferPage />} />
                <Route path="/trade/:id" element={<TradePage />} />
                <Route path="/status" element={<Status />} />
                <Route path="/network-test" element={<NetworkTestPage />} />
                <Route path="*" element={<NotFoundPage />} />
              </Routes>
            </Suspense>
          </Container>
        </main>
        <Footer />
        <Toaster position="bottom-right" closeButton={true} duration={10000} richColors />
      </div>
    </Router>
  );
}

export default App;
