import type { Device } from './domain'

export const broadcast = 'ff:ff:ff:ff:ff:ff'
export interface MACEntry { port: string; expires: number }

export function forwardEthernet(device: Device, ingress: string, destination: string, learned: MACEntry | undefined,
    now: number, connected: (port: string) => boolean) {
  const known = destination !== broadcast && learned && learned.expires > now
  const ports = device.ports.filter(port => port.id !== ingress && port.enabled &&
    (known ? port.id === learned.port : connected(port.id)))
  return {
    ports, filtered: !!known && learned.port === ingress,
    reason: known ? 'Unicast conhecido' : destination === broadcast ? 'Flooding de broadcast' : 'Flooding de unicast desconhecido',
  }
}
