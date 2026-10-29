import { BridgeKit } from '@circle-fin/bridge-kit'
import {
  Arbitrum,
  ArbitrumSepolia,
  Arc,
  ArcTestnet,
  Avalanche,
  AvalancheFuji,
  Base,
  BaseSepolia,
  Codex,
  CodexTestnet,
  Cronos,
  CronosTestnet,
  Edge,
  EdgeTestnet,
  Ethereum,
  EthereumSepolia,
  HyperEVM,
  HyperEVMTestnet,
  Injective,
  InjectiveTestnet,
  Ink,
  InkTestnet,
  Linea,
  LineaSepolia,
  Monad,
  MonadTestnet,
  Morph,
  MorphTestnet,
  Optimism,
  OptimismSepolia,
  Pharos,
  PharosTestnet,
  Plasma,
  PlasmaTestnet,
  Plume,
  PlumeTestnet,
  Polygon,
  PolygonAmoy,
  Sei,
  SeiTestnet,
  Sonic,
  SonicTestnet,
  Unichain,
  UnichainSepolia,
  WorldChain,
  WorldChainSepolia,
  XDC,
  XDCApothem,
  XLayer,
  XLayerTestnet,
} from '@circle-fin/bridge-kit/chains'
import { createViemAdapterFromProvider } from '@circle-fin/adapter-viem-v2'
import { defineChain } from 'thirdweb/chains'
import { EIP1193 } from 'thirdweb/wallets'

const CIRCLE_CHAIN_DEFS = [
  Arbitrum, ArbitrumSepolia, Arc, ArcTestnet, Avalanche, AvalancheFuji,
  Base, BaseSepolia, Codex, CodexTestnet, Cronos, CronosTestnet,
  Edge, EdgeTestnet, Ethereum, EthereumSepolia, HyperEVM, HyperEVMTestnet,
  Injective, InjectiveTestnet, Ink, InkTestnet, Linea, LineaSepolia,
  Monad, MonadTestnet, Morph, MorphTestnet, Optimism, OptimismSepolia,
  Pharos, PharosTestnet, Plasma, PlasmaTestnet, Plume, PlumeTestnet,
  Polygon, PolygonAmoy, Sei, SeiTestnet, Sonic, SonicTestnet,
  Unichain, UnichainSepolia, WorldChain, WorldChainSepolia,
  XDC, XDCApothem, XLayer, XLayerTestnet,
]

/** EVM chains where Circle can move USDC. Solana is omitted because this wallet signs EVM transactions. */
export const CIRCLE_USDC_CHAINS = CIRCLE_CHAIN_DEFS
  .filter((chain) => chain?.type === 'evm' && Number.isFinite(chain.chainId))
  .map((chain) => ({
    id: chain.chainId,
    chain: chain.chain,
    label: chain.name || chain.chain,
    testnet: Boolean(chain.isTestnet),
  }))
  .sort((a, b) => Number(a.testnet) - Number(b.testnet) || a.label.localeCompare(b.label))

export function circleChainById(chainId) {
  return CIRCLE_USDC_CHAINS.find((chain) => chain.id === Number(chainId)) || null
}

/** The request sent to Circle. No custom fee is attached. */
export function circleBridgeRequest(fromChain, toChain, amount) {
  const value = String(amount ?? '').trim()
  if (!fromChain || !toChain) throw new Error('Choose the two chains.')
  if (fromChain === toChain) throw new Error('Choose two different chains.')
  if (!/^\d+(\.\d+)?$/.test(value) || Number(value) <= 0) throw new Error('Enter a USDC amount.')
  return {
    from: { chain: fromChain },
    to: { chain: toChain },
    amount: value,
  }
}

/**
 * Bridge USDC with Circle CCTP from the connected wallet.
 * The fee recipient is not set.
 */
export async function bridgeCircleUsdc({ wallet, client, fromChainId, toChainId, amount }) {
  const from = circleChainById(fromChainId)
  const to = circleChainById(toChainId)
  if (!from || !to) throw new Error('That chain is not on the Circle USDC list.')
  if (!wallet?.getAccount()) throw new Error('Connect a wallet first.')
  const request = circleBridgeRequest(from.chain, to.chain, amount)
  await wallet.switchChain(defineChain(from.id))
  const provider = EIP1193.toProvider({
    wallet,
    client,
    chain: defineChain(from.id),
  })
  const adapter = await createViemAdapterFromProvider({ provider })
  const kit = new BridgeKit()
  return kit.bridge({
    from: { ...request.from, adapter },
    to: { ...request.to, adapter },
    amount: request.amount,
  })
}
