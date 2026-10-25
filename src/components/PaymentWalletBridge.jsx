import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  useActiveAccount,
  useActiveWallet,
  useActiveWalletConnectionStatus,
  useAutoConnect,
  useConnect,
  useConnectionManager,
  useIsAutoConnecting,
} from 'thirdweb/react';
import { shortenAddress } from 'thirdweb/utils';
import { createWallet } from 'thirdweb/wallets';
import { setPaymentWallet } from '../library/paidApiClient.js';
import {
  getConnectWallets,
  getStudioWalletChains,
  getThirdwebClient,
  getThirdwebClientId,
} from '../library/thirdwebClient.js';

const STORED_WALLET_ID = 'thirdweb:active-wallet-id';
const STORED_CHAIN = 'thirdweb:active-chain';

function storedWalletId() {
  try {
    return window.localStorage.getItem(STORED_WALLET_ID) || '';
  } catch {
    return '';
  }
}

function chainForStoredSession(chains) {
  try {
    const raw = window.localStorage.getItem(STORED_CHAIN);
    const parsed = raw ? JSON.parse(raw) : null;
    return chains.find((chain) => chain.id === parsed?.id) || chains[0];
  } catch {
    return chains[0];
  }
}

function walletForStoredId(wallets, id) {
  return wallets.find((wallet) => wallet.id === id) || createWallet(id);
}

/**
 * Clothing Studio unmounts the OpenNexus header Connect button.
 * A hard refresh also throws away the in-memory wallet. Thirdweb's auto-connect
 * can report success against that discarded manager, so this restores the stored
 * wallet onto the live manager and keeps it for paid generate.
 */
function PaymentWalletBridgeInner() {
  const manager = useConnectionManager();
  const client = useMemo(() => getThirdwebClient(), []);
  const wallets = useMemo(() => getConnectWallets(), []);
  const chains = useMemo(() => getStudioWalletChains(), []);
  const connectOptions = useMemo(() => ({ client }), [client]);
  const wallet = useActiveWallet();
  const account = useActiveAccount();
  const status = useActiveWalletConnectionStatus();
  const autoConnecting = useIsAutoConnecting();
  const { connect } = useConnect(connectOptions);
  const restored = useRef(false);
  const [host, setHost] = useState(null);

  useLayoutEffect(() => {
    if (chains.length) manager.defineChains(chains);
  }, [manager, chains]);

  const { isLoading } = useAutoConnect({
    client,
    wallets,
    chain: chains[0],
    timeout: 20000,
    onConnect: (connected) => setPaymentWallet(connected),
  });

  useEffect(() => {
    if (wallet) {
      setPaymentWallet(wallet);
      return;
    }
    if (autoConnecting || isLoading || status === 'connecting' || status === 'unknown') return;
    if (!storedWalletId()) setPaymentWallet(null);
  }, [wallet, autoConnecting, isLoading, status]);

  useEffect(() => {
    if (wallet || restored.current) return undefined;
    if (autoConnecting || isLoading || status === 'connecting') return undefined;
    const id = storedWalletId();
    if (!id) return undefined;
    restored.current = true;
    let cancelled = false;
    let finished = false;
    const next = walletForStoredId(wallets, id);
    const chain = chainForStoredSession(chains);
    next
      .autoConnect({ client, chain })
      .then(() => {
        if (cancelled) return null;
        if (!next.getAccount?.()) {
          throw new Error('Stored wallet has no account');
        }
        return connect(next);
      })
      .then((connected) => {
        if (cancelled) return;
        finished = true;
        setPaymentWallet(connected || next);
      })
      .catch((error) => {
        if (cancelled) return;
        finished = true;
        console.warn('Clothing Studio wallet restore failed', error?.message || error);
        setPaymentWallet(null);
      });
    return () => {
      cancelled = true;
      if (!finished) restored.current = false;
    };
  }, [wallet, autoConnecting, isLoading, status, wallets, chains, client, connect]);

  useEffect(() => {
    const look = () => {
      const next = document.querySelector('.studio-header-wallet-slot');
      setHost((prev) => (prev === next ? prev : next));
    };
    look();
    const timer = window.setInterval(look, 1000);
    return () => window.clearInterval(timer);
  }, []);

  if (!host) return null;
  const label = account?.address
    ? `Wallet ${shortenAddress(account.address)}`
    : autoConnecting || isLoading || status === 'connecting'
      ? 'Reconnecting wallet…'
      : 'Wallet not restored';
  return createPortal(
    <span
      className={`studio-wallet-pill ${account?.address ? 'ok' : 'down'}`}
      data-testid="studio-restored-wallet"
    >
      {label}
    </span>,
    host,
  );
}

export default function PaymentWalletBridge() {
  if (!getThirdwebClientId()) return null;
  return <PaymentWalletBridgeInner />;
}
