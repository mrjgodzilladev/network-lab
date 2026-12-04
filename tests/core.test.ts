import { describe, expect, it } from 'vitest'
import { cidr, formatIP, overlaps, parseIP, subnet } from '../src/core/ip'
import { diagnose, importTopology, limits, readTopology } from '../src/core/domain'
import { labs, makeDevice, makeLink } from '../src/core/labs'
import { routesFor, selectRoute } from '../src/core/routing'
import { forwardEthernet } from '../src/core/ethernet'
import { Scheduler } from '../src/core/scheduler'
import { Simulation, type TestRequest } from '../src/core/simulation'

const lab = (n: number) => structuredClone(labs[n - 1].topology)
function run(n: number, patch: Partial<TestRequest> = {}, topology = lab(n)) {
  const engine = new Simulation(topology, { ...labs[n - 1].request, ...patch })
  while (engine.step()) { /* process until terminal */ }
  return { state: engine.snapshot(), events: engine.drain() }
}

describe('endereçamento', () => {
  it.each(['192.00.2.1', '256.0.0.1', '1.2.3', '1.2.3.4\n', '1.2.3.4 ', '+1.2.3.4', '0x1.2.3.4'])('rejeita %j', ip => {
    expect(() => parseIP(ip)).toThrow()
  })
  it('mantém roundtrip e partição coerente em todos os prefixos', () => {
    let sample = 0
    for (let i = 0; i < 300; i++) {
      sample = (Math.imul(sample, 1664525) + 1013904223) >>> 0
      expect(parseIP(formatIP(sample))).toBe(sample)
      for (let prefix = 0; prefix <= 32; prefix++) {
        const net = subnet(formatIP(sample), prefix)
        expect(net.network % net.size).toBe(0)
        expect(net.end - net.network + 1).toBe(net.size)
        expect(net.contains(formatIP(sample))).toBe(true)
        expect(net.usable).toBe(prefix >= 31 ? net.size : net.size - 2)
        if (prefix > 0) {
          const neighbor = (net.network + net.size) % 2 ** 32
          expect(overlaps(net, subnet(formatIP(neighbor), prefix))).toBe(false)
        }
      }
    }
  })
  it('formata máscaras e broadcast nos extremos', () => {
    expect(cidr('255.255.255.255/0')).toMatchObject({ mask: '0.0.0.0', broadcast: '255.255.255.255', size: 2 ** 32 })
    expect(cidr('192.0.2.10/31')).toMatchObject({ first: '192.0.2.10', last: '192.0.2.11', broadcast: undefined })
    expect(cidr('192.0.2.10/32')).toMatchObject({ mask: '255.255.255.255', size: 1, broadcast: undefined })
    expect(overlaps(cidr('198.51.100.0/24'), cidr('198.51.100.80/28'))).toBe(true)
  })
})

describe('fronteiras', () => {
  it('reconstrói objetos, limita profundidade e rejeita chaves perigosas', () => {
    const data = lab(1)
    expect(importTopology(JSON.stringify({ ...data, extra: { html: '<script>' } }))).toEqual(data)
    expect(() => importTopology('{"__proto__":{"polluted":true}}')).toThrow(/proibida/)
    expect(() => importTopology('['.repeat(13) + ']'.repeat(13))).toThrow(/profundo/)
    expect(() => importTopology(' '.repeat(limits.bytes + 1))).toThrow(/1 MiB/)
    expect(() => importTopology('{"version":2}')).toThrow(/Versão/)
    expect(() => importTopology('{')).toThrow()
    expect(() => readTopology({ ...data, links: [...data.links, { ...data.links[0], id: 'duplicate' }] })).toThrow(/ocupada/)
    expect(() => readTopology({ ...data, devices: Array(101).fill(data.devices[0]) })).toThrow(/limite/)
  })
  it('ordena pelo relógio virtual e pela inserção', () => {
    const scheduler = new Scheduler()
    const order: number[] = []
    scheduler.schedule(8, () => order.push(1))
    scheduler.schedule(3, () => { order.push(2); scheduler.schedule(5, () => order.push(3)) })
    scheduler.schedule(8, () => order.push(4))
    while (scheduler.step()) { /* drain */ }
    expect(order).toEqual([2, 1, 4, 3])
    expect(scheduler.now).toBe(8)
  })
  it('limita fila e número de eventos', () => {
    const scheduler = new Scheduler()
    const again = () => scheduler.schedule(1, again)
    for (let i = 0; i < limits.events; i++) scheduler.schedule(0, again)
    expect(() => again()).toThrow(/fila/)
    for (let i = 0; i < limits.events; i++) scheduler.step()
    expect(() => scheduler.step()).toThrow(/10.000/)
  })
})

describe('roteamento', () => {
  it('usa especificidade, menor métrica e ordem determinística da interface', () => {
    const r = lab(4).devices.find(d => d.kind === 'router')!
    r.routes.push(
      { destination: '0.0.0.0/0', via: '198.51.100.2', port: 'rp1', metric: 1 },
      { destination: '203.0.113.20/32', via: '198.51.100.3', port: 'rp1', metric: 200 },
      { destination: '203.0.113.0/24', via: '198.51.100.3', port: 'rp1', metric: 5 },
      { destination: '203.0.113.0/24', via: '192.0.2.10', port: 'rp0', metric: 5 },
      { destination: '198.51.100.0/24', via: '192.0.2.10', port: 'rp0', metric: 0 },
      { destination: '198.18.0.0/15', via: '198.51.100.255', port: 'rp1', metric: 0 },
    )
    const routes = routesFor(r)
    expect(selectRoute(routes, '203.0.113.20')?.via).toBe('198.51.100.3')
    expect(selectRoute(routes, '203.0.113.99')?.port.id).toBe('rp0')
    expect(selectRoute(routes, '192.0.2.10')?.direct).toBe(true)
    expect(selectRoute(routes, '198.51.100.20')?.direct).toBe(true)
    expect(selectRoute(routes, '198.18.0.1')?.network.prefix).toBe(0)
  })
  it('executa as seis atividades com verificação no estado e nos eventos', () => {
    for (const n of [1, 2, 3, 4, 6]) {
      const { state, events } = run(n)
      expect(labs[n - 1].verify(state, events), 'Laboratório ' + n).toBe(true)
    }
    const before = run(5)
    expect(labs[4].verify(before.state, before.events)).toBe(false)
    const topology = lab(5)
    topology.devices.find(d => d.id === 'a')!.gateway = '192.0.2.1'
    const withoutRoute = run(5, {}, topology)
    expect(withoutRoute.state.probes[0].state).toBe('unreachable')
    topology.devices.find(d => d.id === 'r')!.routes.push({ destination: '203.0.113.0/24', via: '198.51.100.2', port: 'rp1', metric: 10 })
    const fixed = run(5, {}, topology)
    expect(labs[4].verify(fixed.state, fixed.events)).toBe(true)
  })
  it('traça saltos por respostas ICMP e aguarda caminho de volta', () => {
    const trace = run(4, { mode: 'trace', count: 10 })
    expect(trace.state.probes.map(p => [p.ttl, p.state, p.responder])).toEqual([
      [1, 'time-exceeded', '192.0.2.1'], [2, 'time-exceeded', '198.51.100.2'], [3, 'reply', '203.0.113.20'],
    ])
    const topology = lab(4)
    topology.devices.find(d => d.id === 't')!.routes = []
    expect(run(4, { count: 1 }, topology).state.probes[0].state).toBe('timeout')
  })
  it('descarta em loop L3 ao expirar TTL', () => {
    const topology = lab(4)
    topology.devices.find(d => d.id === 't')!.routes.push({ destination: '198.18.0.0/15', via: '198.51.100.1', port: 'tp0', metric: 1 })
    topology.devices.find(d => d.id === 'r')!.routes.push({ destination: '198.18.0.0/15', via: '198.51.100.2', port: 'rp1', metric: 1 })
    const result = run(4, { ttl: 4, count: 1, destination: '198.18.0.1' }, topology)
    expect(result.state.probes[0].state).toBe('time-exceeded')
    expect(result.events.some(e => e.reason === 'TTL expirado' && e.ttl === 1)).toBe(true)
  })
  it('responde somente por destinos externos virtuais configurados', () => {
    const topology = lab(1)
    topology.devices[1].kind = 'external'
    topology.devices[1].destinations = ['192.0.2.90']
    expect(run(1, { destination: '192.0.2.90', count: 1 }, topology).state.probes[0].state).toBe('reply')
    expect(run(1, { destination: '192.0.2.91', count: 1 }, topology).state.probes[0].state).toBe('timeout')
  })
})

describe('Ethernet e relógio virtual', () => {
  it('aprende e faz flooding somente nas portas apropriadas', () => {
    const { events, state } = run(2, { count: 1 })
    expect(state.mac).toHaveLength(2)
    expect(events.some(e => e.reason === 'Flooding de broadcast')).toBe(true)
    expect(events.some(e => e.reason === 'Unicast conhecido')).toBe(true)
    expect(events.filter(e => e.device === 's' && e.action === 'encaminhamento').every(e => e.input !== e.output)).toBe(true)
  })
  it('reaprende MAC e refaz ARP após expiração', () => {
    const result = run(2, { count: 7, intervalMs: 60000 })
    const initiations = result.events.filter(e => e.action === 'ARP Request' && e.device === 'a' && e.output)
    expect(initiations).toHaveLength(3)
    expect(result.state.mac.every(m => m.expires > result.state.time)).toBe(true)
    expect(result.state.probes.every(p => p.state === 'reply')).toBe(true)
  })
  it('faz flooding de unicast após expirar uma entrada MAC', () => {
    const sw = makeDevice('s', 'switch', 0, 0)
    sw.ports[3].enabled = false
    const target = '02:00:00:00:00:02'
    const entry = { port: 'sp1', expires: 300_000_000 }
    const connected = () => true
    expect(forwardEthernet(sw, 'sp0', target, entry, 1, connected).ports.map(p => p.id)).toEqual(['sp1'])
    const expired = forwardEthernet(sw, 'sp0', target, entry, 300_000_000, connected)
    expect(expired.reason).toBe('Flooding de unicast desconhecido')
    expect(expired.ports.map(p => p.id)).toEqual(['sp1', 'sp2'])
  })
  it('registra enlace indisponível e falha de resolução ARP', () => {
    const topology = lab(2)
    topology.links[1].enabled = false
    const result = run(2, { count: 1 }, topology)
    expect(result.events.some(e => e.reason.includes('indisponível'))).toBe(true)
    expect(result.events.some(e => e.reason.includes('Sem resposta ARP'))).toBe(true)
    expect(result.state.probes[0].state).toBe('timeout')
  })
  it('bloqueia um ciclo ativo de camada 2', () => {
    const topology = lab(2)
    const first = topology.devices.find(d => d.kind === 'switch')!
    const second = makeDevice('s2', 'switch', 30, 30)
    topology.devices.push(second)
    topology.links.push(makeLink('cycle1', first.ports[2].id, second.ports[0].id), makeLink('cycle2', first.ports[3].id, second.ports[1].id))
    expect(diagnose(topology).some(d => d.message.includes('Ciclo'))).toBe(true)
    expect(() => run(2, {}, topology)).toThrow(/Ciclo/)
    topology.links.at(-1)!.enabled = false
    expect(run(2, { count: 1 }, topology).state.probes[0].state).toBe('reply')
  })
  it('repete o mesmo resultado com perda seedada e mede serialização e propagação', () => {
    expect(run(6)).toEqual(run(6))
    const normal = run(1, { count: 1 })
    const topology = lab(1)
    topology.links[0].mbps = 1
    topology.links[0].latency += 5
    const slow = run(1, { count: 1 }, topology)
    expect(slow.state.probes[0].rtt!).toBeGreaterThan(normal.state.probes[0].rtt! + 20000)
    expect(slow.events.some(e => e.transmissionUs === 816 && e.propagationUs === 7000)).toBe(true)
  })
  it('cancela sem executar eventos adicionais e reinicia limpo', () => {
    const engine = new Simulation(lab(1), labs[0].request)
    expect(engine.step()).toBe(true)
    engine.cancel()
    expect(engine.step()).toBe(false)
    expect(engine.snapshot()).toMatchObject({ status: 'cancelled', processed: 1 })
    expect(run(1).state.probes.every(p => p.state === 'reply')).toBe(true)
  })
})
