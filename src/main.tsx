import '@fontsource/schibsted-grotesk/latin-400.css'
import '@fontsource/schibsted-grotesk/latin-500.css'
import '@fontsource/schibsted-grotesk/latin-600.css'
import '@fontsource/familjen-grotesk/latin-600.css'
import '@fontsource/jetbrains-mono/latin-400.css'
import '@fontsource/jetbrains-mono/latin-500.css'
import './view/styles.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { systemClock } from './clock.ts'
import { App } from './view/App.tsx'
import { followSystemTheme } from './view/ui-store.ts'
import { wire } from './wire.ts'

// Jupiter is called straight from the browser, keyless (ADR 0007); `fetch` is bound so the
// budget can call it detached from `window`.
const { quotes, tokens } = wire({ fetch: window.fetch.bind(window), clock: systemClock })
// The Quote loop pauses while the tab is hidden or the browser is offline (ADR 0007).
quotes.setVisible(document.visibilityState === 'visible')
quotes.setOnline(navigator.onLine)
document.addEventListener('visibilitychange', () =>
  quotes.setVisible(document.visibilityState === 'visible'),
)
window.addEventListener('online', () => quotes.setOnline(true))
window.addEventListener('offline', () => quotes.setOnline(false))
quotes.start()
followSystemTheme()
const choice = { tokens, choose: quotes.chooseToken }

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App quotes={quotes.store} choice={choice} setPayAmount={quotes.setPayAmount} />
  </StrictMode>,
)
