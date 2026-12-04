import { diagnose, limits, readTopology } from './domain'
import type { Device, Link, NetworkTopology } from './domain'
import { unicast } from './ip'
import { routesFor, selectRoute } from './routing'
import { Scheduler } from './scheduler'
import { broadcast, forwardEthernet, type MACEntry } from './ethernet'

export type { MACEntry } from './ethernet'
const arpAge = 60_000_000
const macAge = 300_000_000
const arpWait = 1_000_000
const processing = 10

export interface ARPMessage { type: 'request' | 'reply'; sender: string; target: string }
export interface ICMPMessage {
  type: 'echo-request' | 'echo-reply' | 'time-exceeded' | 'unreachable'
  probe: number
}
export interface IPv4Packet { id: number; source: string; destination: string; ttl: number; message: ICMPMessage }
export interface EthernetFrame { id: number; src: string; dst: string; bytes: number; body: ARPMessage | IPv4Packet }
export interface ARPEntry { mac: string; expires: number }
export interface SimulationEvent {
  seq: number; time: number; protocol: 'ARP' | 'ICMP' | 'Ethernet' | 'IPv4'; action: string; reason: string
  device?: string; input?: string; output?: string; link?: string; frame?: number; packet?: number
  srcMAC?: string; dstMAC?: string; source?: string; destination?: string; ttl?: number; bytes?: number
  transmissionUs?: number; propagationUs?: number; waitUs?: number; probe?: number
}
export interface TestRequest { source: string; destination: string; mode: 'ping' | 'trace'; count: number; ttl: number; seed: number; intervalMs: number; timeoutMs: number }
export interface Probe {
  number: number; ttl: number; sent: number; state: 'pending' | 'reply' | 'timeout' | 'time-exceeded' | 'unreachable'; rtt?: number; responder?: string
}
export interface SimulationSnapshot {
  time: number; processed: number; status: 'ready' | 'running' | 'finished' | 'cancelled' | 'error'
  probes: Probe[]; mac: { device: string; mac: string; port: string; expires: number }[]
  arp: { device: string; port: string; ip: string; mac: string; expires: number }[]; error?: string
}

export function readRequest(input: unknown): TestRequest {
  if (!input || typeof input !== 'object') throw new Error('Teste inválido')
  const { source, destination, mode, count, ttl, seed, intervalMs, timeoutMs } = input as TestRequest
  const integer = (v: number, min: number, max: number) => Number.isInteger(v) && v >= min && v <= max
  if (typeof source !== 'string' || source.length > 100 || typeof destination !== 'string' || destination.length > 15 ||
      !unicast(destination) || (mode !== 'ping' && mode !== 'trace') || !integer(count, 1, mode === 'ping' ? 20 : 30) ||
      !integer(ttl, 1, 255) || !integer(seed, 0, 4294967295) ||
      !integer(intervalMs, 0, 60000) || !integer(timeoutMs, 1, 120000)) throw new Error('Parâmetros de teste inválidos')
  return { source, destination, mode, count, ttl, seed, intervalMs, timeoutMs }
}
type Port = Device['ports'][number] & { device: Device; mac: string }
type EventContext = Omit<Partial<SimulationEvent>, 'protocol' | 'seq' | 'time' | 'action' | 'reason'>
interface Pending { packets: { packet: IPv4Packet; transit: boolean; input?: string }[] }

function remember<T extends { expires: number }>(table: Map<string, T>, key: string, value: T, now: number) {
  for (const [entry, item] of table) if (item.expires <= now) table.delete(entry)
  table.delete(key)
  if (table.size >= limits.table) table.delete(table.keys().next().value!)
  table.set(key, value)
}

export class Simulation {
  readonly topology: NetworkTopology
  readonly request: TestRequest
  readonly scheduler = new Scheduler()
  private readonly ports = new Map<string, Port>()
  private readonly peers = new Map<string, { link: Link; target: Port }>()
  private readonly directions = new Map<string, number[]>()
  private readonly mac = new Map<string, Map<string, MACEntry>>()
  private readonly arp = new Map<string, Map<string, ARPEntry>>()
  private readonly pending = new Map<string, Pending>()
  private readonly routes = new Map<string, ReturnType<typeof routesFor>>()
  private readonly probes = new Map<number, Probe>()
  private logs: SimulationEvent[] = []
  private logHead = 0
  private eventSeq = 0
  private frameSeq = 0
  private packetSeq = 0
  private rng: number
  private status: SimulationSnapshot['status'] = 'ready'
  private error?: string
  private readonly origin: Device

  constructor(topology: unknown, request: unknown) {
    this.topology = readTopology(topology)
    const errors = diagnose(this.topology).filter(d => d.severity === 'error')
    if (errors.length) throw new Error(errors[0].message + '. ' + errors[0].fix)
    this.request = readRequest(request)
    this.rng = this.request.seed
    let index = 0
    for (const device of this.topology.devices) {
      this.routes.set(device.id, routesFor(device))
      this.mac.set(device.id, new Map())
      this.arp.set(device.id, new Map())
      for (const port of device.ports) {
        const suffix = (++index).toString(16).padStart(4, '0')
        this.ports.set(port.id, { ...port, device, mac: '02:00:00:00:' + suffix.slice(0, 2) + ':' + suffix.slice(2) })
      }
    }
    for (const link of this.topology.links) {
      this.peers.set(link.a, { link, target: this.ports.get(link.b)! })
      this.peers.set(link.b, { link, target: this.ports.get(link.a)! })
    }
    const origin = this.topology.devices.find(d => d.id === this.request.source && d.kind !== 'switch')
    if (!origin?.ports.some(p => p.ip && p.enabled)) throw new Error('Selecione uma origem com IPv4 habilitado')
    this.origin = origin
    if (this.request.mode === 'trace') this.scheduler.schedule(0, () => this.sendProbe(1))
    else for (let n = 1; n <= this.request.count; n++) {
      this.scheduler.schedule((n - 1) * this.request.intervalMs * 1000, () => this.sendProbe(n))
    }
  }

  private random() {
    // Full-period 32-bit LCG with every seed, including zero, representable.
    this.rng = (Math.imul(this.rng, 1664525) + 1013904223) >>> 0
    return this.rng / 2 ** 32
  }

  get state() { return this.status }

  private log(protocol: SimulationEvent['protocol'], action: string, reason: string, context: EventContext = {}) {
    this.logs[this.logHead % limits.logs] = { seq: ++this.eventSeq, time: this.scheduler.now, protocol, action, reason, ...context }
    this.logHead++
  }

  private frameContext(frame: EthernetFrame): EventContext {
    const body = frame.body
    return {
      frame: frame.id, bytes: frame.bytes, srcMAC: frame.src, dstMAC: frame.dst,
      ...('ttl' in body
        ? { packet: body.id, source: body.source, destination: body.destination, ttl: body.ttl, probe: body.message.probe }
        : { source: body.sender, destination: body.target }),
    }
  }

  private send(port: Port, frame: EthernetFrame) {
    const peer = this.peers.get(port.id)
    const context = { ...this.frameContext(frame), device: port.device.id, output: port.id, link: peer?.link.id }
    if (!port.enabled || !peer?.target.enabled || !peer.link.enabled) {
      this.log('Ethernet', 'descarte', 'Enlace ou interface indisponível', context)
      return
    }
    const { link, target } = peer
    const now = this.scheduler.now
    const queue = (this.directions.get(port.id) ?? []).filter(end => end > now)
    this.directions.set(port.id, queue)
    if (queue.length > link.queue) {
      this.log('Ethernet', 'descarte', 'Limite da fila FIFO atingido', context)
      return
    }
    const transmissionUs = Math.ceil(frame.bytes * 8 / link.mbps)
    const propagationUs = Math.round(link.latency * 1000)
    const waitUs = Math.max(0, (queue.at(-1) ?? now) - now)
    queue.push(now + waitUs + transmissionUs)
    const timing = { ...context, transmissionUs, propagationUs, waitUs }
    const lost = this.random() * 100 < link.loss
    this.scheduler.schedule(waitUs, () => this.log('Ethernet', 'transmissão', 'Quadro entrou no enlace', timing))
    this.scheduler.schedule(waitUs + transmissionUs + propagationUs, () => {
      if (lost) this.log('Ethernet', 'descarte', 'Perda configurada no enlace', timing)
      else this.receive(target, frame, link.id)
    })
  }

  private receive(port: Port, frame: EthernetFrame, link: string) {
    const d = port.device
    const context = { ...this.frameContext(frame), device: d.id, input: port.id, link }
    this.log('Ethernet', 'recepção', 'Quadro chegou à porta', context)
    this.scheduler.schedule(processing, () => {
      if (d.kind === 'switch') {
        const table = this.mac.get(d.id)!
        remember(table, frame.src, { port: port.id, expires: this.scheduler.now + macAge }, this.scheduler.now)
        this.log('Ethernet', 'aprendizado', 'MAC de origem associado à porta de entrada', context)
        const decision = forwardEthernet(d, port.id, frame.dst, table.get(frame.dst), this.scheduler.now, id => this.peers.has(id))
        if (decision.filtered) this.log('Ethernet', 'filtragem', 'Destino aprendido na porta de entrada', context)
        for (const p of decision.ports) {
          this.log('Ethernet', 'encaminhamento', decision.reason, { ...context, output: p.id })
          this.send(this.ports.get(p.id)!, frame)
        }
        return
      }
      if (frame.dst !== port.mac && frame.dst !== broadcast) return
      if ('ttl' in frame.body) this.receiveIP(port, frame.body, context)
      else this.receiveARP(port, frame.body, context, frame.src)
    })
  }

  private receiveARP(port: Port, body: ARPMessage, context: EventContext, senderMAC: string) {
    const { device } = port
    const local = port.ip === body.target || (device.kind === 'external' && !!port.ip && device.destinations.includes(body.target))
    const key = port.id + '/' + body.sender
    const cache = this.arp.get(device.id)!
    this.log('ARP', body.type === 'request' ? 'ARP Request' : 'ARP Reply', local ? 'IPv4 de destino é local' : 'IPv4 de destino pertence a outro nó', context)
    if (!local && (cache.get(key)?.expires ?? 0) <= this.scheduler.now) return
    remember(cache, key, { mac: senderMAC, expires: this.scheduler.now + arpAge }, this.scheduler.now)
    if (local && body.type === 'request') this.arpFrame(port, senderMAC, 'reply', body.target, body.sender)
    const pending = this.pending.get(key)
    if (pending) {
      this.pending.delete(key)
      for (const { packet } of pending.packets) this.ipFrame(port, senderMAC, packet)
    }
  }

  private arpFrame(port: Port, dst: string, type: ARPMessage['type'], sender: string, target: string) {
    const frame = { id: ++this.frameSeq, src: port.mac, dst, bytes: 64, body: { type, sender, target } }
    this.log('ARP', type === 'request' ? 'ARP Request' : 'ARP Reply', type === 'request' ? 'Resolução do próximo salto em broadcast' : 'Resposta unicast com o MAC local',
      { ...this.frameContext(frame), device: port.device.id, output: port.id })
    this.send(port, frame)
  }

  private ipFrame(port: Port, dst: string, packet: IPv4Packet) {
    this.send(port, { id: ++this.frameSeq, src: port.mac, dst, bytes: 102, body: packet })
  }

  private output(device: Device, packet: IPv4Packet, transit = false, input?: string) {
    const route = selectRoute(this.routes.get(device.id)!, packet.destination)
    const context = this.packetContext(device, packet, input)
    if (!route || !route.port.enabled) {
      this.log('IPv4', 'descarte', route ? 'Interface de saída indisponível' : 'Sem rota para o destino', context)
      if (transit) this.icmpError(device, packet, 'unreachable')
      return
    }
    const port = this.ports.get(route.port.id)!
    const target = route.via ?? packet.destination
    this.log('IPv4', transit ? 'encaminhamento' : 'saída local',
      'Prefixo /' + route.network.prefix + ' · próximo salto ' + target + ' · métrica ' + route.metric,
      { ...context, output: port.id })
    const key = port.id + '/' + target
    const entry = this.arp.get(device.id)!.get(key)
    if (entry && entry.expires > this.scheduler.now) {
      this.ipFrame(port, entry.mac, packet)
      return
    }
    const existing = this.pending.get(key)
    if (existing) {
      if (existing.packets.length >= 64) this.log('ARP', 'descarte', 'Fila de resolução ARP cheia', context)
      else existing.packets.push({ packet, transit, input })
      return
    }
    if (this.pending.size >= 256) {
      this.log('ARP', 'descarte', 'Limite de resoluções ARP simultâneas', context)
      return
    }
    const wait: Pending = { packets: [{ packet, transit, input }] }
    this.pending.set(key, wait)
    this.arpFrame(port, broadcast, 'request', port.ip, target)
    this.scheduler.schedule(arpWait, () => {
      if (this.pending.get(key) !== wait) return
      this.pending.delete(key)
      for (const item of wait.packets) {
        this.log('ARP', 'descarte', 'Sem resposta ARP para ' + target, this.packetContext(device, item.packet, item.input))
        if (item.transit) this.icmpError(device, item.packet, 'unreachable')
      }
    })
  }

  private packetContext(device: Device, packet: IPv4Packet, input?: string): EventContext {
    return { device: device.id, input, packet: packet.id, source: packet.source, destination: packet.destination,
      ttl: packet.ttl, probe: packet.message.probe, bytes: 84 }
  }

  private receiveIP(port: Port, packet: IPv4Packet, context: EventContext) {
    const d = port.device
    if (d.ports.some(p => p.enabled && p.ip === packet.destination) || d.destinations.includes(packet.destination)) {
      this.deliver(d, packet, context)
      return
    }
    if (d.kind !== 'router') return
    if (packet.ttl <= 1) {
      this.log('IPv4', 'descarte', 'TTL expirado', context)
      this.icmpError(d, packet, 'time-exceeded')
      return
    }
    this.output(d, { ...packet, ttl: packet.ttl - 1 }, true, port.id)
  }

  private deliver(device: Device, packet: IPv4Packet, context: EventContext) {
    const { type, probe } = packet.message
    this.log('ICMP', type, 'Entrega ao IPv4 de destino', context)
    if (type === 'echo-request') {
      this.originate(device, packet.destination, packet.source, 64, { type: 'echo-reply', probe })
    } else if (device.id === this.origin.id) {
      const item = this.probes.get(probe)
      if (!item || item.state !== 'pending') return
      item.state = type === 'echo-reply' ? 'reply' : type
      item.rtt = this.scheduler.now - item.sent
      item.responder = packet.source
      this.advanceTrace(item)
    }
  }

  private originate(device: Device, source: string, destination: string, ttl: number, message: ICMPMessage) {
    const packet = { id: ++this.packetSeq, source, destination, ttl, message }
    const context = this.packetContext(device, packet)
    this.log('ICMP', message.type, 'Mensagem criada', context)
    if (device.ports.some(p => p.enabled && p.ip === destination) || device.destinations.includes(destination)) {
      this.scheduler.schedule(processing, () => this.deliver(device, packet, context))
    } else this.output(device, packet)
  }

  private icmpError(device: Device, packet: IPv4Packet, type: 'time-exceeded' | 'unreachable') {
    if (packet.message.type === 'time-exceeded' || packet.message.type === 'unreachable') return
    const source = selectRoute(this.routes.get(device.id)!, packet.source)?.port
    if (source?.enabled) this.originate(device, source.ip, packet.source, 64, { type, probe: packet.message.probe })
  }

  private sendProbe(number: number) {
    const { mode, ttl, destination, timeoutMs } = this.request
    const hop = mode === 'trace' ? number : ttl
    const item: Probe = { number, ttl: hop, sent: this.scheduler.now, state: 'pending' }
    this.probes.set(number, item)
    const source = this.origin.ports.find(p => p.enabled && p.ip === destination) ??
      selectRoute(this.routes.get(this.origin.id)!, destination)?.port ??
      this.origin.ports.find(p => p.enabled && p.ip)!
    this.originate(this.origin, source.ip, destination, hop, { type: 'echo-request', probe: number })
    this.scheduler.schedule(timeoutMs * 1000, () => {
      if (item.state !== 'pending') return
      item.state = 'timeout'
      this.log('ICMP', 'timeout', 'Sem resposta dentro do prazo virtual', { device: this.origin.id, probe: number, destination })
      this.advanceTrace(item)
    })
  }

  private advanceTrace(item: Probe) {
    if (this.request.mode === 'trace' && item.number < this.request.count &&
        (item.state === 'time-exceeded' || item.state === 'timeout')) {
      this.scheduler.schedule(this.request.intervalMs * 1000, () => this.sendProbe(item.number + 1))
    }
  }

  step() {
    if (['cancelled', 'finished', 'error'].includes(this.status)) return false
    try {
      this.status = 'running'
      const worked = this.scheduler.step()
      if (!this.scheduler.pending) this.status = 'finished'
      return worked
    } catch (error) {
      this.error = (error as Error).message
      this.status = 'error'
      this.scheduler.clear()
      this.pending.clear()
      return false
    }
  }

  cancel() {
    if (this.status !== 'ready' && this.status !== 'running') return
    this.status = 'cancelled'
    this.scheduler.clear()
    this.pending.clear()
  }

  drain() {
    const offset = this.logHead > limits.logs ? this.logHead % limits.logs : 0
    const records = offset ? [...this.logs.slice(offset), ...this.logs.slice(0, offset)] : this.logs
    this.logs = []
    this.logHead = 0
    return records
  }

  snapshot(): SimulationSnapshot {
    const time = this.scheduler.now
    return {
      status: this.status, time, processed: this.scheduler.count, error: this.error,
      probes: [...this.probes.values()].map(p => ({ ...p })),
      mac: [...this.mac].flatMap(([device, table]) => [...table].filter(([, e]) => e.expires > time).map(([mac, entry]) => ({ device, mac, ...entry }))),
      arp: [...this.arp].flatMap(([device, table]) => [...table].filter(([, e]) => e.expires > time).map(([key, entry]) => {
        const [port, ip] = key.split('/')
        return { device, port, ip, ...entry }
      })),
    }
  }
}
