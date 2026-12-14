import { twMerge } from 'tailwind-merge'
import { describe, expect, it } from 'vitest'
import { cn } from './cn.ts'

// Every view source, to find the classes this app writes.
const sources = import.meta.glob(['./*.ts', './*.tsx', '!./*.test.ts', '!./cn.ts'], {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>

/** Every class-shaped word in a string literal of the view's sources. */
function classesInSources(): string[] {
  const found = new Set<string>()
  const literal = /(['"`])((?:(?!\1)[^\\\n]|\\.)*)\1/g
  const shaped = /^[a-z!\-[][\w\-[\]/:.%()#,=*&>_'"+]*$/
  for (const source of Object.values(sources)) {
    for (const match of source.matchAll(literal)) {
      for (const word of match[2]!.split(/\s+/)) if (shaped.test(word)) found.add(word)
    }
  }
  return [...found]
}

describe('cn, tailwind-merge sized to this app (ADR 0013)', () => {
  it('finds the classes the view writes', () => {
    const classes = classesInSources()
    expect(classes).toContain('text-muted')
    expect(classes).toContain('data-pressed:bg-chip')
    expect(classes.length).toBeGreaterThan(50)
  })

  it('joins every pair of the classes this app writes as tailwind-merge’s full config does', () => {
    const classes = classesInSources()
    const differ: string[] = []
    for (const a of classes) {
      for (const b of classes) {
        if (a === b) continue
        const pair = `${a} ${b}`
        if (cn(pair) !== twMerge(pair)) differ.push(`${pair} → ${cn(pair)}, not ${twMerge(pair)}`)
      }
    }
    expect(differ.slice(0, 60)).toEqual([])
  })

  it('lets a caller’s class win over a component’s default', () => {
    expect(cn('px-3 text-muted', 'px-0 text-text')).toBe('px-0 text-text')
    expect(cn('p-3', 'pe-12')).toBe('p-3 pe-12')
    expect(cn('text-[12px] text-text', 'text-muted')).toBe('text-[12px] text-muted')
  })
})
