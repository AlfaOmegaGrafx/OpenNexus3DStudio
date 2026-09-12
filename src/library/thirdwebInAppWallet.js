/**
 * Thirdweb In-App Wallet Manager
 * Email / social / passkey — uses inAppWallet() (never strategy:'inApp').
 * Prefer Load panel / header Connect modal (useConnectModal / ConnectButton) for UI.
 */

import { createThirdwebClient } from 'thirdweb';
import { CONNECT_INAPP_AUTH_OPTIONS, createRecipeInAppWallet } from './thirdwebClient.js';
import { defineChain } from 'thirdweb/chains';

export class ThirdwebInAppWalletManager {
  constructor(config = {}) {
    this.config = {
      clientId: config.clientId || import.meta.env.VITE_THIRDWEB_CLIENT_ID,
      chain: config.chain || 'base',
      authOptions: config.authOptions || [...CONNECT_INAPP_AUTH_OPTIONS],
      ...config,
    };
    this.client = null;
    this.wallet = null;
    this.account = null;
    this.chain = null;
  }

  async initialize() {
    try {
      this.client = createThirdwebClient({
        clientId: this.config.clientId,
      });

      this.chain = defineChain({
        id: 8453,
        name: 'Base',
        nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
        rpc: 'https://mainnet.base.org',
      });
      return true;
    } catch (error) {
      console.error('Failed to initialize Thirdweb client:', error);
      return false;
    }
  }

  _ensureWallet() {
    this.wallet = createRecipeInAppWallet({
      smart: false,
      chain: this.chain,
    });
  }

  /**
   * @param {string} email
   * @returns {Promise<string>}
   */
  async createWalletWithEmail(email) {
    if (!this.client) await this.initialize();
    try {
      this._ensureWallet();
      const account = await this.wallet.connect({
        client: this.client,
        strategy: 'email',
        email,
      });
      this.account = account;
      return account.address;
    } catch (error) {
      console.error('Failed to create wallet with email:', error);
      throw error;
    }
  }

  /**
   * @param {string} provider - google | discord | …
   * @returns {Promise<string>}
   */
  async createWalletWithSocial(provider) {
    if (!this.client) await this.initialize();
    try {
      this._ensureWallet();
      const account = await this.wallet.connect({
        client: this.client,
        strategy: provider,
      });
      this.account = account;
      return account.address;
    } catch (error) {
      console.error('Failed to create wallet with social:', error);
      throw error;
    }
  }

  /**
   * Headless connect — requires a real auth strategy (not "inApp").
   * UI callers should use useConnectModal instead.
   * @param {{ strategy?: string, email?: string, authOptions?: string[] }} [options]
   * @returns {Promise<string>}
   */
  async showConnectionModal(options = {}) {
    if (!this.client) await this.initialize();

    const strategy = options.strategy;
    if (!strategy || strategy === 'inApp') {
      throw new Error(
        'In-app wallet needs a Connect modal (useConnectModal) or a real strategy (google, email, …). strategy "inApp" is invalid.',
      );
    }

    try {
      this._ensureWallet();
      const account = await this.wallet.connect({
        client: this.client,
        strategy,
        ...(strategy === 'email' && options.email ? { email: options.email } : {}),
      });
      this.account = account;
      return account.address;
    } catch (error) {
      console.error('Failed to show connection modal:', error);
      throw error;
    }
  }

  getAddress() {
    return this.account?.address || null;
  }

  isConnected() {
    return this.account !== null;
  }

  async disconnect() {
    if (this.wallet) {
      await this.wallet.disconnect();
      this.wallet = null;
      this.account = null;
    }
  }

  async getBalance() {
    if (!this.account) {
      throw new Error('Wallet not connected');
    }
    try {
      const balance = await this.client.getBalance({
        address: this.account.address,
        chain: this.chain,
      });
      return balance.toString();
    } catch (error) {
      console.error('Failed to get balance:', error);
      throw error;
    }
  }
}

export default ThirdwebInAppWalletManager;
