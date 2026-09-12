/**
 * Thirdweb Smart Wallet Manager
 * ERC-4337 via inAppWallet executionMode (never createWallet('inApp') + strategy:'inApp').
 * Prefer Load panel / header Connect modal for UI.
 */

import { createThirdwebClient, prepareContractCall, sendTransaction } from 'thirdweb';
import { createRecipeInAppWallet } from './thirdwebClient.js';
import { defineChain } from 'thirdweb/chains';

export class ThirdwebSmartWalletManager {
  constructor(config = {}) {
    this.config = {
      clientId: config.clientId || import.meta.env.VITE_THIRDWEB_CLIENT_ID,
      chain: config.chain || 'base',
      sponsorGas: config.sponsorGas !== false,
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

  /**
   * @param {{ sponsorGas?: boolean, strategy?: string, email?: string }} [options]
   * @returns {Promise<string>}
   */
  async connectSmartWallet(options = {}) {
    if (!this.client) {
      await this.initialize();
    }

    const strategy = options.strategy;
    if (!strategy || strategy === 'inApp') {
      throw new Error(
        'Smart wallet needs a Connect modal (useConnectModal) or a real strategy (google, email, …). strategy "inApp" is invalid.',
      );
    }

    try {
      const sponsorGas =
        options.sponsorGas !== undefined ? options.sponsorGas : this.config.sponsorGas;

      this.wallet = createRecipeInAppWallet({
        smart: true,
        chain: this.chain,
        sponsorGas,
      });

      const account = await this.wallet.connect({
        client: this.client,
        strategy,
        ...(strategy === 'email' && options.email ? { email: options.email } : {}),
      });

      this.account = account;
      return account.address;
    } catch (error) {
      console.error('Failed to connect smart wallet:', error);
      throw error;
    }
  }

  async executeTransaction({ to, value, data }) {
    if (!this.account) {
      throw new Error('Wallet not connected');
    }

    try {
      const transaction = prepareContractCall({
        client: this.client,
        chain: this.chain,
        contract: {
          address: to,
          abi: [],
        },
        method: 'function execute()',
        params: [],
        value: value ? BigInt(value) : undefined,
        data,
      });

      const result = await sendTransaction({
        transaction,
        account: this.account,
      });

      return {
        success: true,
        transactionHash: result.transactionHash,
        ...result,
      };
    } catch (error) {
      console.error('Failed to execute transaction:', error);
      throw error;
    }
  }

  async executeBatchTransactions(transactions) {
    if (!this.account) {
      throw new Error('Wallet not connected');
    }

    try {
      const preparedTransactions = transactions.map((tx) =>
        prepareContractCall({
          client: this.client,
          chain: this.chain,
          contract: {
            address: tx.to,
            abi: [],
          },
          method: 'function execute()',
          params: [],
          value: tx.value ? BigInt(tx.value) : undefined,
          data: tx.data,
        }),
      );

      const results = await Promise.all(
        preparedTransactions.map((tx) =>
          sendTransaction({
            transaction: tx,
            account: this.account,
          }),
        ),
      );

      return {
        success: true,
        transactions: results,
        count: results.length,
      };
    } catch (error) {
      console.error('Failed to execute batch transactions:', error);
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

export default ThirdwebSmartWalletManager;
