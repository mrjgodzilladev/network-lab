import type { NetworkTopology } from '../src/core/domain'
import { makeDevice, makeLink } from '../src/core/labs'

export function scaleScenario(nodes: number, wires: number): NetworkTopology {
  // The active star-shaped tree exercises a broadcast across all nodes.
  // Additional inactive links exercise the editor and validator at their wire limit.
  const nodesList = Array.from({ length: nodes }, (_, index) => {
    const device = makeDevice('d' + index, index === 0 ? 'client' : index === nodes - 1 ? 'server' : 'switch',
      75 + index % 10 * 80, 65 + Math.floor(index / 10) * 40,
      index === 0 ? ['192.0.2.10'] : index === nodes - 1 ? ['192.0.2.20'] : [])
    device.name = 'Nó fictício ' + index
    const free = index === 0 || index === nodes - 1 ? 1 : 16
    device.ports = Array.from({ length: free }, (_, port) => ({
      id: device.id + 'p' + port, name: 'eth' + port, enabled: true,
      ip: port === 0 ? device.ports[0].ip : '', prefix: 24,
    }))
    return device
  })
  const counters = Array<number>(nodes).fill(0)
  const links: NetworkTopology['links'] = []
  const add = (a: number, b: number, enabled: boolean) => links.push({
    ...makeLink('l' + links.length, nodesList[a].ports[counters[a]++].id, nodesList[b].ports[counters[b]++].id), enabled,
  })
  add(0, 1, true)
  for (let i = 2; i < nodes; i++) add(1 + Math.floor((i - 2) / 3), i, true)
  for (let i = 1; links.length < wires; i = i % (nodes - 2) + 1) {
    const neighbor = i % (nodes - 2) + 1
    if (counters[i] < 16 && counters[neighbor] < 16) add(i, neighbor, false)
  }
  return { version: 1, id: 'cenario-escala', name: 'Cenário fictício ' + nodes + ' nós', devices: nodesList, links }
}
