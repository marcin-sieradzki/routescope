// The capture page (`npm run capture`): runs the plan step by step and saves each Capture into
// fixtures/ through the dev server's `/capture/save`. A local tool, never part of the app build.
import { systemClock } from '../src/clock.ts'
import { capturePlan, isAddress, type Recorded, type Step } from './plan.ts'

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const walletInput = $<HTMLInputElement>('wallet')
const signaturesInput = $<HTMLTextAreaElement>('signatures')
const recordButton = $<HTMLButtonElement>('record')
const limitButton = $<HTMLButtonElement>('limit')
const status = $<HTMLParagraphElement>('status')
const list = $<HTMLOListElement>('steps')

function plan() {
  const wallet = walletInput.value.trim()
  return capturePlan({
    jupiterFetch: (input, init) => fetch(input, init),
    rpcFetch: (input, init) => fetch(input, init),
    rpcUrl: new URL('/api/rpc', location.origin).href,
    clock: systemClock,
    wallet: wallet === '' ? null : wallet,
    signatures: signaturesInput.value
      .split(/\s+/)
      .map((s) => s.trim())
      .filter(Boolean),
  })
}

function line(parent: HTMLElement, text: string, className?: string) {
  const div = document.createElement('div')
  div.textContent = text
  if (className) div.className = className
  parent.append(div)
}

function render(steps: Step[]): Map<string, HTMLLIElement> {
  list.replaceChildren()
  const items = new Map<string, HTMLLIElement>()
  for (const step of steps) {
    const li = document.createElement('li')
    const title = document.createElement('strong')
    title.textContent = step.title
    li.append(title)
    line(li, step.files.map((f) => `fixtures/${f}`).join(', '))
    list.append(li)
    items.set(step.id, li)
  }
  return items
}

async function save({ file, capture }: Recorded): Promise<string> {
  const response = await fetch('/capture/save', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ file, capture }),
  })
  const answer = (await response.json()) as { saved?: string; error?: string }
  if (!response.ok) throw new Error(answer.error ?? `save failed (${response.status})`)
  return answer.saved!
}

async function runSteps(steps: Step[]) {
  const items = render(steps)
  const wallet = walletInput.value.trim()
  const hasWallet = wallet !== '' && isAddress(wallet)
  const hasSignatures = signaturesInput.value.trim() !== ''
  if (wallet !== '' && !hasWallet) {
    status.textContent = 'That wallet address is not a valid Solana address.'
    return
  }
  recordButton.disabled = limitButton.disabled = true
  let saved = 0
  let problems = 0
  try {
    for (const step of steps) {
      const li = items.get(step.id)!
      if (
        (step.needs === 'wallet' && !hasWallet) ||
        (step.needs === 'signatures' && !hasSignatures)
      ) {
        line(li, `Skipped: needs ${step.needs === 'wallet' ? 'a wallet address' : 'signatures'}.`)
        continue
      }
      status.textContent = `Recording: ${step.title}…`
      try {
        for (const recorded of await step.run()) {
          if (recorded.problem) {
            problems++
            line(li, `Not saved, fixtures/${recorded.file}: ${recorded.problem}`, 'bad')
            continue
          }
          line(li, `Saved ${await save(recorded)}`, 'ok')
          saved++
        }
      } catch (error) {
        problems++
        line(li, `Failed: ${error instanceof Error ? error.message : String(error)}`, 'bad')
      }
    }
  } finally {
    recordButton.disabled = limitButton.disabled = false
  }
  status.textContent = `Done: ${saved} saved, ${problems} not. Review the diff in fixtures/ before committing.`
}

render(plan().steps)
recordButton.addEventListener('click', () => void runSteps(plan().steps))
limitButton.addEventListener('click', () => void runSteps([plan().limit]))
