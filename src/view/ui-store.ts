import { create } from 'zustand'
import { initialTheme, keepTheme, onSystemTheme, showTheme, type Theme } from './theme.ts'

/** UI state a person changes; Quotes live in the Flow's stores, not here. */
interface UiState {
  theme: Theme
  /** The person picked a theme, so the system's no longer applies. */
  themeChosen: boolean
  chooseTheme(theme: Theme): void
  /** The connect dialog, opened from the header or the swap card. */
  connectOpen: boolean
  /** The connect dialog has opened once, so it stays mounted to animate out. */
  connectUsed: boolean
  setConnectOpen(open: boolean): void
}

const first =
  typeof document === 'undefined' ? { theme: 'dark' as const, chosen: false } : initialTheme()

export const useUi = create<UiState>()((set) => ({
  theme: first.theme,
  themeChosen: first.chosen,
  chooseTheme(theme) {
    keepTheme(theme)
    showTheme(theme)
    set({ theme, themeChosen: true })
  },
  connectOpen: false,
  connectUsed: false,
  setConnectOpen(open) {
    set(open ? { connectOpen: true, connectUsed: true } : { connectOpen: false })
  },
}))

/** Follows the system theme until the person picks one. */
export function followSystemTheme(): () => void {
  return onSystemTheme((theme) => {
    if (useUi.getState().themeChosen) return
    showTheme(theme)
    useUi.setState({ theme })
  })
}
