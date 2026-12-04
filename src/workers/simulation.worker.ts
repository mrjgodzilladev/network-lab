import { Simulation } from '../core/simulation'
import type { Command, Update } from './protocol'

let simulation: Simulation | undefined
let id = 0
let sequence = 0
let timer: ReturnType<typeof setTimeout> | undefined
let speed = 1
let cpuMs = 0

function send(update: Update) { self.postMessage(update) }
function stop() { clearTimeout(timer); timer = undefined }
function advance(single = false) {
  if (!simulation) return
  const started = performance.now()
  const events = simulation.drain()
  for (let i = 0; i < (single ? 1 : 64); i++) {
    if (!simulation.step() || events.push(...simulation.drain()) >= 128 ||
      performance.now() - started >= 8 || (speed < 8 && events.some(e => e.action === 'transmissão'))) break
  }
  events.push(...simulation.drain())
  cpuMs += performance.now() - started
  if (cpuMs > 3000) {
    simulation.cancel()
    send({ id, sequence: ++sequence, type: 'failure', message: 'Limite de tempo de CPU atingido' })
    return
  }
  const status = simulation.state
  const terminal = ['finished', 'cancelled', 'error'].includes(status)
  send({ id, sequence: ++sequence, type: 'batch', events, status, time: simulation.scheduler.now,
    processed: simulation.scheduler.count, snapshot: terminal || single ? simulation.snapshot() : undefined })
  if (!single && !terminal) timer = setTimeout(() => advance(), speed === 8 ? 0 : 160 / speed)
}

self.addEventListener('message', (event: MessageEvent<unknown>) => {
  if (!event.data || typeof event.data !== 'object') return
  const command = event.data as Command
  if (!Number.isSafeInteger(command.id) || command.id <= 0) return
  if (command.type === 'start') {
    if (command.id <= id) return
    stop()
    simulation?.cancel()
    id = command.id
    sequence = 0
    cpuMs = 0
    try {
      simulation = new Simulation(command.topology, command.request)
      advance()
    } catch (error) {
      simulation = undefined
      send({ id, sequence: ++sequence, type: 'failure', message: (error as Error).message })
    }
    return
  }
  if (command.type === 'speed' && [1, 2, 4, 8].includes(command.value)) speed = command.value
  if (command.id !== id || !simulation) return
  switch (command.type) {
    case 'pause': stop(); break
    case 'resume': stop(); advance(); break
    case 'step': stop(); advance(true); break
    case 'cancel': stop(); simulation.cancel(); advance(true); break
    case 'reset': stop(); simulation.cancel(); simulation = undefined; break
  }
})
