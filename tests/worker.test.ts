import { afterEach, expect, it, vi } from 'vitest'
import { labs } from '../src/core/labs'
import type { Update } from '../src/workers/protocol'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.resetModules()
})

async function worker() {
  vi.resetModules()
  vi.useFakeTimers()
  const updates: Update[] = []
  let receive!: (event: { data: unknown }) => void
  vi.stubGlobal('self', {
    postMessage: (update: Update) => updates.push(update),
    addEventListener: (_: string, listener: typeof receive) => { receive = listener },
  })
  await import('../src/workers/simulation.worker')
  return { updates, send: (data: unknown) => receive({ data }) }
}

const start = { type: 'start', topology: labs[0].topology, request: { ...labs[0].request, count: 20 }, speed: 1 }
const batches = (updates: Update[], id: number) => updates.filter(update => update.id === id && update.type === 'batch')

it('preserva velocidade, cursor, fila e resultado de B diante de controles atrasados de A', async () => {
  const isolated = await worker()
  isolated.send({ ...start, id: 1 })
  isolated.send({ ...start, id: 2 })
  isolated.send({ type: 'pause', id: 2 })
  const cursor = isolated.updates.length
  for (const type of ['speed', 'step', 'resume', 'cancel', 'reset']) isolated.send({ type, id: 1, value: 8 })
  isolated.send({ ...start, id: 1 })
  vi.advanceTimersByTime(160)
  expect(isolated.updates).toHaveLength(cursor)
  isolated.send({ type: 'resume', id: 2 })
  const resumed = isolated.updates.length
  isolated.send({ type: 'step', id: 2 })
  isolated.send({ type: 'resume', id: 2 })
  vi.advanceTimersByTime(159)
  expect(isolated.updates).toHaveLength(resumed)
  vi.advanceTimersByTime(1)
  expect(isolated.updates).toHaveLength(resumed + 1)
  vi.runAllTimers()
  expect(isolated.updates.slice(cursor).every(update => update.id === 2)).toBe(true)

  const control = await worker()
  control.send({ ...start, id: 2 })
  control.send({ type: 'pause', id: 2 })
  control.send({ type: 'resume', id: 2 })
  vi.runAllTimers()
  expect(batches(isolated.updates, 2)).toEqual(batches(control.updates, 2))
  expect(isolated.updates.at(-1)).toMatchObject({ status: 'finished' })
})

it('preserva eventos e resultado entre velocidades, e cancela timers e fila', async () => {
  const fast = await worker()
  fast.send({ ...start, id: 1, speed: 8 })
  vi.runAllTimers()
  fast.send({ ...start, id: 2, speed: Infinity })
  expect(vi.getTimerCount()).toBe(0)

  const slow = await worker()
  slow.send({ ...start, id: 1 })
  vi.runAllTimers()
  const logical = (updates: Update[]) => {
    const all = updates.flatMap(update => update.type === 'batch' ? update.events : [])
    const tail = updates.at(-1)
    return { all, snapshot: tail?.type === 'batch' ? tail.snapshot : undefined }
  }
  expect(logical(slow.updates)).toEqual(logical(fast.updates))
  slow.send({ ...start, id: 2 })
  slow.send({ type: 'pause', id: 2 })
  const before = slow.updates.at(-1)
  slow.send({ type: 'step', id: 2 })
  expect(slow.updates.at(-1)).toMatchObject({ processed: before?.type === 'batch' ? before.processed + 1 : NaN })
  slow.send({ type: 'cancel', id: 2 })
  expect(slow.updates.at(-1)).toMatchObject({ status: 'cancelled' })
  expect(vi.getTimerCount()).toBe(0)
  const cursor = slow.updates.length
  slow.send({ type: 'resume', id: 2 })
  vi.runAllTimers()
  expect(slow.updates).toHaveLength(cursor)
})
