import { expect, it } from 'vitest'
import { importTopology } from '../src/core/domain'
import { labs, twoLanScenario } from '../src/core/labs'
import { Simulation } from '../src/core/simulation'

it('distingue comunicação local, ida, retorno e falha de uplink em duas LANs', () => {
  const topology = twoLanScenario()
  const run = (destination: string, input = topology) => {
    const sim = new Simulation(input, { ...labs[0].request, destination })
    while (sim.step()) { /* drain virtual queue */ }
    return { snapshot: sim.snapshot(), events: sim.drain() }
  }
  const local = run('192.168.10.11')
  expect(local.snapshot.probes.map(probe => probe.state)).toEqual(['reply', 'reply', 'reply'])
  expect(local.events.some(event => event.device === 'router' && event.action === 'encaminhamento')).toBe(false)
  const routed = run('192.168.20.20')
  expect(routed.snapshot.probes.map(probe => probe.state)).toEqual(['reply', 'reply', 'reply'])
  expect(routed.snapshot.arp).toEqual(expect.arrayContaining([
    expect.objectContaining({ device: 'a', ip: '192.168.10.1' }),
    expect.objectContaining({ device: 'c', ip: '192.168.20.1' }),
  ]))
  for (const source of ['192.168.10.10', '192.168.20.20']) {
    expect(routed.events).toContainEqual(expect.objectContaining({
      device: 'router', protocol: 'IPv4', action: 'encaminhamento', source, ttl: 63,
    }))
  }
  const fault = structuredClone(topology)
  fault.links.find(link => link.id === 'uplink20')!.enabled = false
  const failed = run('192.168.20.20', fault)
  expect(failed.snapshot.probes.every(probe => probe.state === 'unreachable')).toBe(true)
  expect(failed.events).toContainEqual(expect.objectContaining({ action: 'descarte', reason: 'Enlace ou interface indisponível' }))
  expect(run('192.168.20.20', importTopology(JSON.stringify(topology)))).toEqual(routed)
})
