// The axe check (ticket #15): the built app, Jupiter answered from fixtures/ (it is blocked from
// the cloud), in both themes, at 1280 px and at 390 px. It audits the main states: no wallet,
// each dialog open (Connect, token picker, Swap settings), the demo with its account menu, the
// Review and a confirmed demo Swap. On the phone it also checks nothing scrolls sideways, and in
// the dark theme it walks the keyboard path through every dialog and menu. Exits 1
// on any violation. Needs a browser, so it is not part of `npm run check`; `npm run a11y` builds
// first. Screenshots go to the folder named by A11Y_SHOTS, when set.
// The functions passed to page.evaluate run in the page.
/* global window, document */
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { preview } from 'vite'
import { answerJupiter } from './jupiter-fixtures.mjs'

const axeSource = createRequire(import.meta.url).resolve('axe-core/axe.min.js')
const shots = process.env.A11Y_SHOTS

const server = await preview({
  preview: { host: '127.0.0.1', port: 4173, strictPort: false },
  logLevel: 'silent',
})
const base = server.resolvedUrls.local[0]
const origin = new URL(base).origin
const browser = await chromium.launch()
const failures = []

/** Runs axe on the page as it stands; adds one line per violation. */
async function audit(page, where, shot) {
  // Let entering dialogs and sheets finish their animation first.
  await page.waitForTimeout(600)
  await page.addScriptTag({ path: axeSource })
  const violations = await page.evaluate(async () => {
    const result = await window.axe.run(document, {
      runOnly: {
        type: 'tag',
        values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'],
      },
    })
    return result.violations.map((v) => ({
      id: v.id,
      impact: v.impact,
      help: v.help,
      targets: v.nodes.slice(0, 5).map((n) => n.target.join(' ')),
    }))
  })
  const sideways = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth,
  )
  if (sideways) failures.push(`${where}: the page scrolls sideways`)
  console.log(`${violations.length === 0 && !sideways ? 'ok  ' : 'FAIL'} ${where}`)
  for (const v of violations)
    failures.push(`${where}: ${v.id} (${v.impact}) ${v.help}\n    ${v.targets.join('\n    ')}`)
  if (shots && shot) await page.screenshot({ path: join(shots, `${shot}.png`) })
}

/**
 * The keyboard path through one dialog or menu: Enter on its trigger opens it with focus inside,
 * Tab and Shift+Tab (a menu's arrows) stay inside, Escape closes it and focus goes back to the trigger.
 */
async function keyboard(page, where, trigger, role = 'dialog') {
  await trigger.focus()
  await page.keyboard.press('Enter')
  const layer = page.getByRole(role)
  await layer.waitFor()
  await page.waitForTimeout(400)
  const inside = async () =>
    (await layer.isVisible()) && layer.evaluate((el) => el.contains(document.activeElement))
  const problems = []
  if (!(await inside())) problems.push('focus did not move into it')
  // A menu moves focus with the arrows (Tab leaves and closes it); a dialog traps Tab.
  const keys =
    role === 'menu'
      ? ['ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowUp', 'Home', 'End']
      : [...Array(12).fill('Tab'), ...Array(4).fill('Shift+Tab')]
  for (const key of keys) {
    await page.keyboard.press(key)
    if (!(await inside())) {
      problems.push(`${key} left it`)
      break
    }
  }
  await page.keyboard.press('Escape')
  await layer.waitFor({ state: 'hidden' })
  await page.waitForTimeout(300)
  if (!(await trigger.evaluate((el) => el === document.activeElement)))
    problems.push('focus did not return to its trigger')
  console.log(`${problems.length === 0 ? 'ok  ' : 'FAIL'} ${where}, keyboard`)
  for (const problem of problems) failures.push(`${where}, keyboard: ${problem}`)
}

async function open(theme, width, height, query = '') {
  const page = await browser.newPage({
    viewport: { width, height },
    deviceScaleFactor: 2,
    colorScheme: theme,
  })
  await answerJupiter(page, origin)
  await page.goto(`${base}${query}`)
  await page.getByText(/^1 \w+ = /).waitFor()
  return page
}

const dialog = (page) => page.getByRole('dialog')

for (const theme of ['dark', 'light']) {
  for (const [layout, width, height] of [
    ['desk', 1280, 860],
    ['phone', 390, 844],
  ]) {
    const at = `${theme}, ${layout}`
    // No wallet: quotes only, then each dialog the page opens without one.
    const page = await open(theme, width, height)
    await audit(page, `${at}, no wallet`, `t15-${theme}-${layout}-no-wallet`)
    await page.getByRole('button', { name: /^Change token you pay/ }).click()
    await dialog(page).waitFor()
    await audit(page, `${at}, token picker`)
    await page.keyboard.press('Escape')
    await dialog(page).waitFor({ state: 'hidden' })
    await page.getByRole('button', { name: 'Swap settings' }).click()
    await dialog(page).waitFor()
    await audit(page, `${at}, Swap settings`)
    await page.keyboard.press('Escape')
    await dialog(page).waitFor({ state: 'hidden' })
    await page.getByRole('button', { name: 'Connect wallet to swap' }).click()
    await dialog(page).waitFor()
    await audit(page, `${at}, Connect`)
    await page.keyboard.press('Escape')
    await dialog(page).waitFor({ state: 'hidden' })
    if (theme === 'dark') {
      const button = (name) => page.getByRole('button', { name }).first()
      await keyboard(page, `${layout}, token picker`, button(/^Change token you pay/))
      await keyboard(page, `${layout}, Swap settings`, button('Swap settings'))
      await keyboard(page, `${layout}, Connect`, button('Connect wallet to swap'))
    }
    await page.close()

    // The demo: the Demo wallet connected, its account menu, the Review, a confirmed Swap.
    const demo = await open(theme, width, height, '?demo')
    await demo.getByRole('button', { name: 'Review swap' }).waitFor()
    await audit(demo, `${at}, demo`, `t15-${theme}-${layout}-demo`)
    await demo.getByRole('button', { name: /^Wallet / }).click()
    await demo.getByRole('menu').waitFor()
    await audit(demo, `${at}, demo, account menu`)
    await demo.keyboard.press('Escape')
    if (theme === 'dark') {
      await keyboard(
        demo,
        `${layout}, account menu`,
        demo.getByRole('button', { name: /^Wallet / }),
        'menu',
      )
      await keyboard(demo, `${layout}, Review`, demo.getByRole('button', { name: 'Review swap' }))
    }
    await demo.getByRole('button', { name: 'Review swap' }).click()
    await demo.getByRole('button', { name: 'Sign in wallet' }).waitFor({ timeout: 15_000 })
    await audit(demo, `${at}, demo, Review`, `t15-${theme}-${layout}-review`)
    await demo.getByRole('button', { name: 'Sign in wallet' }).click()
    await demo.getByRole('button', { name: 'Done' }).waitFor({ timeout: 30_000 })
    await audit(demo, `${at}, demo, Swap done`, `t15-${theme}-${layout}-done`)
    await demo.close()
  }
}

await browser.close()
await server.close()
if (failures.length > 0) {
  console.error(`\n${failures.length} problem(s):\n${failures.join('\n')}`)
  process.exit(1)
}
console.log('\nNo axe violations in either theme, and nothing scrolls sideways at 390 px.')
