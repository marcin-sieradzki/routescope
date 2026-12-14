import { describe, expect, it } from 'vitest'
import recent from '../../fixtures/rpc/get-recent-prioritization-fees.json'
import type { PrioritizationFee, RpcAnswer } from '../model/chain.ts'
import { priorityLevels } from '../model/priority-fee.ts'
import { fakeClock } from '../test-clock.ts'
import { chosenPrice, createPriorityFeeFlow } from './priority-fee.ts'

const saved: PrioritizationFee[] = recent.response.body.result.map((f) => ({
  slot: f.slot,
  microLamportsPerCu: f.prioritizationFee,
}))

function setup(answers: RpcAnswer<PrioritizationFee[]>[]) {
  const clock = fakeClock()
  const asked: string[][] = []
  const flow = createPriorityFeeFlow({
    clock,
    source: {
      async priorityFees(accounts) {
        asked.push(accounts)
        return answers.shift() ?? { kind: 'ok', value: saved }
      },
    },
  })
  return { clock, asked, flow }
}

describe('Settings Priority fee levels', () => {
  it('come from getRecentPrioritizationFees for Jupiter’s program', async () => {
    const { clock, asked, flow } = setup([])
    flow.refresh()
    await clock.advance(0)
    expect(asked).toEqual([['JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4']])
    expect(flow.store.getState()).toMatchObject({ status: 'ready', levels: priorityLevels(saved) })
  })

  it('are read again only after a minute', async () => {
    const { clock, asked, flow } = setup([])
    flow.refresh()
    await clock.advance(30_000)
    flow.refresh()
    expect(asked).toHaveLength(1)
    await clock.advance(30_000)
    flow.refresh()
    expect(asked).toHaveLength(2)
  })

  it('leave Jupiter’s price in place until they load, and say when the RPC failed', async () => {
    const { clock, flow } = setup([{ kind: 'unavailable', reason: 'network' }])
    flow.store.getState().choose('high')
    expect(chosenPrice(flow.store.getState())).toBeNull()
    flow.refresh()
    await clock.advance(0)
    expect(flow.store.getState().status).toBe('unavailable')
    flow.refresh()
    await clock.advance(0)
    expect(chosenPrice(flow.store.getState())).toBe(priorityLevels(saved)!.high)
  })

  it('start on Jupiter’s own price', () => {
    expect(setup([]).flow.store.getState().level).toBe('jupiter')
  })
})
