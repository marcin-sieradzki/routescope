import { Toggle, ToggleIcon } from '@ui-sdk/react/toggle'
import { cn } from './cn.ts'
import { useUi } from './ui-store.ts'

const SUN =
  'M12 3v2M12 19v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M3 12h2M19 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4M12 8a4 4 0 100 8 4 4 0 000-8z'
const MOON = 'M21 12.8A9 9 0 1111.2 3a7 7 0 009.8 9.8z'

export function ThemeToggle({ className }: { className?: string }) {
  const theme = useUi((s) => s.theme)
  const chooseTheme = useUi((s) => s.chooseTheme)
  return (
    <Toggle
      aria-label="Dark theme"
      pressed={theme === 'dark'}
      onPressedChange={(pressed) => chooseTheme(pressed ? 'dark' : 'light')}
      className={cn(
        'grid size-11 place-items-center rounded-[14px] border border-line bg-chip text-text data-pressed:border-line data-pressed:bg-chip',
        className,
      )}
    >
      <ToggleIcon>
        <svg
          viewBox="0 0 24 24"
          aria-hidden="true"
          className="size-[18px] fill-none stroke-current stroke-2"
        >
          <path d={theme === 'dark' ? SUN : MOON} />
        </svg>
      </ToggleIcon>
    </Toggle>
  )
}
