import { cidr, subnet, unicast } from './ip'
import { isNeighbor } from './routing'

export const kinds = ['client', 'server', 'switch', 'router', 'external'] as const
export type Kind = typeof kinds[number]
export interface NetworkInterface { id: string; name: string; enabled: boolean; ip: string; prefix: number }
export interface RouteEntry { destination: string; via: string; port: string; metric: number }
export interface Device {
  id: string; kind: Kind; name: string; note: string; x: number; y: number
  ports: NetworkInterface[]; gateway: string; routes: RouteEntry[]; destinations: string[]
}
export interface Link {
  id: string; a: string; b: string; enabled: boolean; latency: number
  mbps: number; loss: number; queue: number
}
export interface NetworkTopology { version: 1; id: string; name: string; devices: Device[]; links: Link[]; laboratory?: string }
export interface Diagnostic { severity: 'error' | 'warning'; subject: string; message: string; fix: string }

export const limits = { devices: 100, links: 200, ports: 16, routes: 128, table: 256, events: 10000, logs: 5000, bytes: 1048576, projects: 64, revisions: 5 }

function record(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      ![Object.prototype, null].includes(Object.getPrototypeOf(input))) throw new Error('Objeto inválido')
  return input as Record<string, unknown>
}
function list<T>(input: unknown, max: number, read: (value: unknown) => T): T[] {
  if (!Array.isArray(input) || input.length > max) throw new Error('Lista inválida ou acima do limite')
  return input.map(read)
}
function str(input: unknown, max = 100): string {
  if (typeof input !== 'string' || input.length > max) throw new Error('Texto inválido')
  return input
}
function id(input: unknown): string {
  const value = str(input)
  if (!/^[a-zA-Z0-9_-]+$/.test(value) || ['__proto__', 'constructor', 'prototype'].includes(value)) throw new Error('Identificador inválido')
  return value
}
function bool(input: unknown): boolean {
  if (typeof input !== 'boolean') throw new Error('Estado inválido')
  return input
}
function num(input: unknown, min: number, max: number, integer = true): number {
  if (typeof input !== 'number' || !Number.isFinite(input) || input < min || input > max ||
      (integer && !Number.isInteger(input))) throw new Error('Número fora do intervalo')
  return input
}
function ipText(input: unknown, optional = false) {
  const value = str(input, 15)
  if (optional && value === '') return value
  if (!unicast(value)) throw new Error('Informe um IPv4 unicast utilizável')
  return value
}

export function readTopology(input: unknown): NetworkTopology {
  const root = record(input)
  if (root.version !== 1) throw new Error('Versão de topologia incompatível')
  const identifiers = new Set<string>()
  const portOwners = new Map<string, string>()
  const occupied = new Set<string>()
  const unique = (input: unknown) => {
    const key = id(input)
    if (identifiers.has(key)) throw new Error('ID duplicado: ' + key)
    identifiers.add(key)
    return key
  }
  const topology: NetworkTopology = {
    version: 1, id: id(root.id), name: str(root.name),
    devices: list(root.devices, limits.devices, item => {
      const d = record(item)
      const key = unique(d.id)
      const kind = d.kind as Kind
      if (!kinds.includes(kind)) throw new Error('Tipo de dispositivo desconhecido')
      const ports = list(d.ports, limits.ports, item => {
        const p = record(item)
        const port = unique(p.id)
        portOwners.set(port, key)
        const ip = ipText(p.ip, true)
        if (kind === 'switch' && ip) throw new Error('Uma porta de switch não possui IPv4 neste modelo')
        return { id: port, name: str(p.name), enabled: bool(p.enabled), ip, prefix: num(p.prefix, 0, 32) }
      })
      const routes = list(d.routes, limits.routes, item => {
        const r = record(item)
        const destination = str(r.destination, 18)
        cidr(destination)
        const port = id(r.port)
        if (kind !== 'router' || !ports.some(p => p.id === port)) throw new Error('Interface de rota inválida')
        return { destination, via: ipText(r.via), port, metric: num(r.metric, 0, 65535) }
      })
      const destinations = list(d.destinations, 64, item => ipText(item))
      if (destinations.length && kind !== 'external') throw new Error('Destinos virtuais exigem rede externa')
      if (new Set(destinations).size !== destinations.length) throw new Error('Destino virtual duplicado')
      const gateway = ipText(d.gateway, true)
      if ((kind === 'switch' || kind === 'router') && gateway) throw new Error('Gateway incompatível com o tipo')
      return {
        id: key, kind, name: str(d.name), note: str(d.note, 500),
        x: num(d.x, -20000, 20000, false), y: num(d.y, -20000, 20000, false),
        ports, routes, gateway, destinations,
      }
    }),
    links: list(root.links, limits.links, item => {
      const l = record(item)
      const a = id(l.a), b = id(l.b)
      if (!portOwners.has(a) || !portOwners.has(b) || portOwners.get(a) === portOwners.get(b) ||
          occupied.has(a) || occupied.has(b)) throw new Error('Conexão inválida ou porta ocupada')
      occupied.add(a)
      occupied.add(b)
      return {
        id: unique(l.id), a, b, enabled: bool(l.enabled), latency: num(l.latency, 0, 10000, false),
        mbps: num(l.mbps, 0.001, 100000, false), loss: num(l.loss, 0, 100, false), queue: num(l.queue, 0, 256),
      }
    }),
  }
  if (root.laboratory !== undefined) topology.laboratory = id(root.laboratory)
  return topology
}

export function importTopology(text: string): NetworkTopology {
  if (text.length > limits.bytes || new TextEncoder().encode(text).length > limits.bytes) throw new Error('Arquivo acima de 1 MiB')
  let depth = 0, quoted = false, escaped = false
  for (const char of text) {
    if (quoted) {
      if (escaped) escaped = false
      else if (char === '\\') escaped = true
      else if (char === '"') quoted = false
    } else if (char === '"') quoted = true
    else if (char === '{' || char === '[') {
      if (++depth > 12) throw new Error('JSON profundo demais')
    } else if (char === '}' || char === ']') depth--
  }
  return readTopology(JSON.parse(text, (key, value: unknown) => {
    if (['__proto__', 'constructor', 'prototype'].includes(key)) throw new Error('Propriedade proibida')
    return value
  }))
}

export function diagnose(topology: NetworkTopology): Diagnostic[] {
  const results: Diagnostic[] = []
  const add = (subject: string, message: string, fix: string, severity: Diagnostic['severity'] = 'warning') =>
    results.push({ subject, message, fix, severity })
  const ports = new Map(topology.devices.flatMap(d => d.ports.map(p => [p.id, p] as const)))
  const active = topology.links.filter(l => l.enabled && ports.get(l.a)?.enabled && ports.get(l.b)?.enabled)
  const parents = new Map<string, string>()
  function root(key: string): string {
    while (parents.has(key)) key = parents.get(key)!
    return key
  }
  for (const device of topology.devices.filter(d => d.kind === 'switch')) {
    const [first, ...rest] = device.ports.filter(p => p.enabled)
    if (first) for (const port of rest) parents.set(port.id, first.id)
  }
  for (const link of active) {
    const a = root(link.a), b = root(link.b)
    if (a === b) add(link.id, 'Ciclo ativo de camada 2', 'Desative um enlace do ciclo. STP está fora do escopo.', 'error')
    else parents.set(a, b)
  }
  const addresses = new Set<string>()
  const domains = new Map<string, { device: Device; port: NetworkInterface }[]>()
  for (const device of topology.devices.filter(d => d.kind !== 'switch')) {
    for (const port of device.ports.filter(p => p.enabled)) {
      const key = root(port.id)
      const members = domains.get(key) ?? []
      members.push({ device, port })
      domains.set(key, members)
    }
  }
  for (const d of topology.devices) {
    for (const p of d.ports) {
      const subject = d.name + ' / ' + p.name
      if (!p.enabled) add(subject, 'Porta desabilitada', 'Habilite a porta se ela participar da comunicação.')
      else if (!active.some(l => l.a === p.id || l.b === p.id)) add(subject, 'Interface desconectada', 'Verifique o enlace e a porta remota.')
      if (d.kind === 'switch') continue
      if (!p.ip) {
        add(subject, 'Interface sem IPv4', 'Defina um endereço e prefixo para comunicar em IPv4.')
        continue
      }
      const net = subnet(p.ip, p.prefix)
      if (p.prefix < 31 && (net.address === net.network || net.address === net.end)) {
        add(subject, 'IPv4 de rede ou broadcast', 'Escolha um endereço utilizável da sub-rede.', 'error')
      }
      if (p.enabled) {
        const domain = root(p.id)
        const members = domains.get(domain) ?? []
        if (p.prefix === 31 && members.length > 2) {
          add(subject, 'Prefixo /31 em segmento com mais de dois nós IPv4', 'Use /31 em enlaces ponto a ponto.')
        }
        for (const ip of new Set([p.ip, ...d.destinations])) {
          const key = domain + '/' + ip
          if (addresses.has(key)) add(subject, 'IP duplicado no domínio Ethernet: ' + ip, 'Atribua endereços distintos.', 'error')
          addresses.add(key)
        }
      }
    }
    if (d.gateway && !d.ports.some(p => p.enabled && isNeighbor(p, d.gateway))) {
      add(d.name, 'Gateway fora da sub-rede', 'Use o IPv4 de um roteador diretamente alcançável.')
    }
    if (['client', 'server'].includes(d.kind) && !d.gateway) add(d.name, 'Sem gateway padrão', 'Configure um gateway para alcançar outras sub-redes.')
    for (const route of d.routes) {
      const port = d.ports.find(p => p.id === route.port)
      if (!port?.enabled || !isNeighbor(port, route.via)) {
        add(d.name, 'Próximo salto inalcançável: ' + route.via, 'Use um vizinho na sub-rede da interface de saída habilitada.')
      }
    }
    const connected = new Set<string>()
    for (const port of d.ports.filter(p => p.enabled && p.ip)) {
      const network = subnet(port.ip, port.prefix)
      const key = network.network + '/' + network.prefix
      if (connected.has(key)) add(d.name, 'Prefixo conectado em mais de uma interface', 'Revise a ambiguidade das rotas diretamente conectadas.')
      connected.add(key)
    }
  }
  return results
}
