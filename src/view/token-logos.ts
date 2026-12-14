// The Listed tokens' logos, saved in the repo so the first screen loads no third-party image.
// Sources: solana-labs/token-list (SOL, USDC, USDT, mSOL, RAY) and trustwallet/assets (JUP, BONK,
// JitoSOL, WIF, PYTH, JTO), resized to 80 px, and never inlined into the first-load JS.
// TODO(ORCA): no logo found on an allowed host yet; ORCA shows its fallback mark until one is saved.
import bonk from './logos/bonk.png?no-inline'
import jitosol from './logos/jitosol.png?no-inline'
import jto from './logos/jto.png?no-inline'
import jup from './logos/jup.png?no-inline'
import msol from './logos/msol.png?no-inline'
import pyth from './logos/pyth.png?no-inline'
import ray from './logos/ray.png?no-inline'
import sol from './logos/sol.png?no-inline'
import usdc from './logos/usdc.png?no-inline'
import usdt from './logos/usdt.svg?no-inline'
import wif from './logos/wif.png?no-inline'

export const LISTED_LOGOS: Readonly<Record<string, string>> = {
  So11111111111111111111111111111111111111112: sol,
  EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: usdc,
  Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB: usdt,
  JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN: jup,
  DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263: bonk,
  J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn: jitosol,
  mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So: msol,
  EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm: wif,
  HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3: pyth,
  '4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R': ray,
  jtojtomepa8beP8AuQc6eXt5FriJwfFMwQx2v2f9mCL: jto,
}
