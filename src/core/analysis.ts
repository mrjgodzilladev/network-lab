import type { NetworkTopology } from './domain'

/** Physical layout at device level. Switch forwarding, IP and return routes are separate. */
export function analyzeTopology(topology: NetworkTopology) {
  const ports = new Map(topology.devices.flatMap(device => device.ports.map(port => [port.id, { port, device: device.id }] as const)))
  const neighbors = new Map(topology.devices.map(device => [device.id, new Set<string>()]))
  const occupied = new Set<string>()
  let activeLinks = 0
  for (const link of topology.links) {
    const a = ports.get(link.a)!
    const b = ports.get(link.b)!
    occupied.add(link.a)
    occupied.add(link.b)
    if (!link.enabled || !a.port.enabled || !b.port.enabled) continue
    activeLinks++
    neighbors.get(a.device)!.add(b.device)
    neighbors.get(b.device)!.add(a.device)
  }
  const components: string[][] = []
  const visited = new Set<string>()
  for (const device of neighbors.keys()) {
    if (visited.has(device)) continue
    const component = [device]
    visited.add(device)
    for (const member of component) {
      for (const neighbor of neighbors.get(member)!) {
        if (visited.has(neighbor)) continue
        visited.add(neighbor)
        component.push(neighbor)
      }
    }
    components.push(component)
  }
  return {
    activeLinks, inactiveLinks: topology.links.length - activeLinks, components,
    totalPorts: ports.size, freeEnabledPorts: [...ports.values()].filter(({ port }) => port.enabled && !occupied.has(port.id)).length,
  }
}
