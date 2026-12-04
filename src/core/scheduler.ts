import { limits } from './domain'

interface Scheduled { time: number; order: number; execute: () => void }
const before = (a: Scheduled, b: Scheduled) => a.time < b.time || (a.time === b.time && a.order < b.order)

export class Scheduler {
  private heap: Scheduled[] = []
  private order = 0
  now = 0
  count = 0
  get pending() { return this.heap.length }

  schedule(delayUs: number, execute: () => void) {
    if (!Number.isSafeInteger(delayUs) || delayUs < 0 || this.heap.length >= limits.events) throw new Error('Limite da fila de eventos')
    const item = { time: this.now + delayUs, order: this.order++, execute }
    let index = this.heap.length
    while (index > 0) {
      const parent = Math.floor((index - 1) / 2)
      if (!before(item, this.heap[parent])) break
      this.heap[index] = this.heap[parent]
      index = parent
    }
    this.heap[index] = item
  }

  step() {
    if (!this.heap.length) return false
    if (this.count >= limits.events) throw new Error('Limite de 10.000 eventos')
    const item = this.heap[0]
    const tail = this.heap.pop()!
    if (this.heap.length) {
      let index = 0
      while (index * 2 + 1 < this.heap.length) {
        let child = index * 2 + 1
        if (child + 1 < this.heap.length && before(this.heap[child + 1], this.heap[child])) child++
        if (!before(this.heap[child], tail)) break
        this.heap[index] = this.heap[child]
        index = child
      }
      this.heap[index] = tail
    }
    this.now = item.time
    this.count++
    item.execute()
    return true
  }

  clear() { this.heap.length = 0 }
}
