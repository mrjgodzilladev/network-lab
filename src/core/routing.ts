import type { Device, NetworkInterface } from './domain'
import { cidr, formatIP, subnet } from './ip'

export interface Route { network: ReturnType<typeof subnet>; port: NetworkInterface; via?: string; metric: number; direct: boolean }
export function isNeighbor(port: NetworkInterface, address: string) {
  if (!port.ip || port.ip === address) return false
  const net = subnet(port.ip, port.prefix)
  return net.contains(address) && (port.prefix >= 31 || (address !== net.broadcast && address !== formatIP(net.network)))
}
export function routesFor(device: Device): Route[] {
  const direct = device.ports.filter(p => p.ip).map(port => ({
    network: subnet(port.ip, port.prefix), port, metric: 0, direct: true,
  }))
  const routes: Route[] = [...direct]
  for (const r of device.routes) {
    const port = device.ports.find(p => p.id === r.port)!
    if (isNeighbor(port, r.via)) routes.push({ network: cidr(r.destination), port, via: r.via, metric: r.metric, direct: false })
  }
  for (const { port } of direct) {
    if (device.gateway && isNeighbor(port, device.gateway)) {
      routes.push({ network: cidr('0.0.0.0/0'), port, via: device.gateway, metric: 0, direct: false })
    }
  }
  return routes.sort((a, b) => b.network.prefix - a.network.prefix || Number(b.direct) - Number(a.direct) ||
    a.metric - b.metric || (a.port.id < b.port.id ? -1 : a.port.id > b.port.id ? 1 : 0))
}

export function selectRoute(routes: Route[], destination: string) {
  return routes.find(route => route.port.enabled && route.network.contains(destination)) ??
    routes.find(route => route.network.contains(destination))
}
