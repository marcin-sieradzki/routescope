// The ethers half of the Base reader, in its own chunk (ADR 0014): ETH and USDC on Base from the
// public RPC. The network is static, so ethers never asks `eth_chainId` (ADR 0016).
import { Contract, FetchRequest, JsonRpcProvider, Network } from 'ethers'
import type { BaseBalances } from './base-reader.ts'

export const BASE_RPC = 'https://mainnet.base.org'
export const BASE_CHAIN_ID = 8453
/** Circle's USDC on Base, 6 decimals. */
export const BASE_USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913'

const ERC20 = ['function balanceOf(address owner) view returns (uint256)']

function rpcRequest(fetch: typeof globalThis.fetch): FetchRequest {
  const request = new FetchRequest(BASE_RPC)
  // No retries on throttling: the panel says the RPC is unavailable and offers Retry.
  request.retryFunc = async () => false
  request.getUrlFunc = async (req) => {
    const response = await fetch(req.url, {
      method: req.method,
      headers: req.headers,
      // JSON-RPC is text; sent as such.
      body: req.body ? new TextDecoder().decode(req.body) : undefined,
    })
    return {
      statusCode: response.status,
      statusMessage: response.statusText,
      headers: Object.fromEntries(response.headers),
      body: new Uint8Array(await response.arrayBuffer()),
    }
  }
  return request
}

export async function readBaseBalances(
  address: string,
  fetch: typeof globalThis.fetch,
): Promise<BaseBalances> {
  const network = Network.from(BASE_CHAIN_ID)
  const provider = new JsonRpcProvider(rpcRequest(fetch), network, { staticNetwork: network })
  try {
    const usdc = new Contract(BASE_USDC, ERC20, provider)
    const [eth, units] = await Promise.all([
      provider.getBalance(address),
      usdc.getFunction('balanceOf').staticCall(address) as Promise<bigint>,
    ])
    return { eth, usdc: units }
  } finally {
    provider.destroy()
  }
}
