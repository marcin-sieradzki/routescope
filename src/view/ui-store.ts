import { create } from 'zustand'
import { initialTheme, keepTheme, onSystemTheme, showTheme, type Theme } from './theme.ts'

/** UI state a person changes; Quotes live in the Flow's stores, not here. */
interface UiState {
  theme: Theme
  /** The person picked a theme, so the system's no longer applies. */
  themeChosen: boolean
  chooseTheme(theme: Theme): void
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
}))

/** Follows the system theme until the person picks one. */
export function followSystemTheme(): () => void {
  return onSystemTheme((theme) => {
    if (useUi.getState().themeChosen) return
    showTheme(theme)
    useUi.setState({ theme })
  })
}
