import '@fontsource/schibsted-grotesk/latin-400.css'
import '@fontsource/schibsted-grotesk/latin-500.css'
import '@fontsource/schibsted-grotesk/latin-600.css'
import '@fontsource/familjen-grotesk/latin-600.css'
import '@fontsource/jetbrains-mono/latin-400.css'
import '@fontsource/jetbrains-mono/latin-500.css'
import './view/styles.css'
import { getWallets } from '@wallet-standard/app'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { systemClock } from './clock.ts'
import { bootMode, demoHref, leaveDemo } from './demo-url.ts'
import type { Eip1193Provider } from './adapters/base/base-reader.ts'
import { App } from './view/App.tsx'
import { ClockProvider } from './view/clock-context.tsx'
import { followSystemTheme } from './view/ui-store.ts'
import { wire } from './wire.ts'

// Jupiter is called straight from the browser, keyless (ADR 0007); `fetch` is bound so the
// budget can call it detached from `window`.
// The RPC proxy is always called at its absolute URL (ADR 0011).
// `?demo` is read once here; entering or leaving demo reloads into the other mode (ADR 0009).
const boot = bootMode(location.href, sessionStorage)
const { quotes, tokens, wallet, priorityFee, review, recentSwaps, base, demoOutcome, openReview } =
  wire({
    fetch: window.fetch.bind(window),
    clock: systemClock,
    rpcUrl: new URL('/api/rpc', location.origin).href,
    wallets: getWallets(),
    storage: localStorage,
    demo: boot.demo,
    // Phantom's EVM provider for the Base panel: EIP-6963 announcements, else the legacy injection.
    ethereum: {
      events: window,
      phantom: () => (window as { phantom?: { ethereum?: Eip1193Provider } }).phantom?.ethereum,
    },
  })
// The Quote loop pauses while the tab is hidden or the browser is offline (ADR 0007).
quotes.setVisible(document.visibilityState === 'visible')
quotes.setOnline(navigator.onLine)
// The Review stops rebuilding while hidden too (ADR 0010).
review.setVisible(document.visibilityState === 'visible')
document.addEventListener('visibilitychange', () => {
  quotes.setVisible(document.visibilityState === 'visible')
  review.setVisible(document.visibilityState === 'visible')
})
window.addEventListener('online', () => quotes.setOnline(true))
window.addEventListener('offline', () => quotes.setOnline(false))
quotes.start()
wallet.start({ reconnect: boot.reconnect })
followSystemTheme()
const choice = { tokens, choose: quotes.chooseToken, wallet: wallet.store }
const demo = {
  active: boot.demo,
  enter: () => location.assign(demoHref(location.href, true)),
  leave: () => location.assign(leaveDemo(location.href, sessionStorage)),
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ClockProvider clock={systemClock}>
      <App
        quotes={quotes.store}
        wallet={wallet.store}
        choice={choice}
        setPayAmount={quotes.setPayAmount}
        demo={demo}
        review={review.store}
        recentSwaps={recentSwaps.store}
        priorityFee={priorityFee.store}
        refreshPriorityFee={priorityFee.refresh}
        openReview={openReview}
        base={base.store}
        demoOutcome={demoOutcome}
      />
    </ClockProvider>
  </StrictMode>,
)
