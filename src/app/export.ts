import { analyzeTopology } from '../core/analysis'
import { diagnose, type NetworkTopology } from '../core/domain'
import { formatIP, subnet } from '../core/ip'
import type { SimulationSnapshot } from '../core/simulation'
import { kindNames } from './Canvas'

export function download(data: BlobPart, name: string, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }))
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = name
  anchor.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function buildSVG(topology: NetworkTopology) {
  const ns = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(ns, 'svg')
  const minX = Math.min(0, ...topology.devices.map(d => d.x - 100))
  const minY = Math.min(0, ...topology.devices.map(d => d.y - 100))
  const width = Math.max(900, ...topology.devices.map(d => d.x + 100)) - minX
  const height = Math.max(450, ...topology.devices.map(d => d.y + 100)) - minY
  svg.setAttribute('viewBox', [minX, minY, width, height].join(' '))
  svg.setAttribute('width', String(Math.min(width, 1920)))
  svg.setAttribute('height', String(Math.min(height, 1080)))
  const add = (type: string, attributes: Record<string, string | number>, text?: string) => {
    const node = document.createElementNS(ns, type)
    for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, String(value))
    if (text !== undefined) node.textContent = text
    svg.append(node)
  }
  add('rect', { x: minX, y: minY, width, height, fill: '#f1f5fa' })
  const get = (id: string) => topology.devices.find(d => d.ports.some(p => p.id === id))
  for (const link of topology.links) {
    const a = get(link.a), b = get(link.b)
    if (a && b) add('line', { x1: a.x, y1: a.y, x2: b.x, y2: b.y, stroke: '#6c82a1', 'stroke-width': 2, 'stroke-dasharray': link.enabled && a.ports.find(p => p.id === link.a)?.enabled && b.ports.find(p => p.id === link.b)?.enabled ? 'none' : '5 5' })
  }
  for (const d of topology.devices) {
    add('rect', { x: d.x - 36, y: d.y - 26, width: 72, height: 52, fill: '#204c7a', rx: 8 })
    add('text', { x: d.x, y: d.y + 4, fill: '#fff', 'text-anchor': 'middle', 'font-size': 10, 'font-family': 'sans-serif' }, kindNames[d.kind])
    add('text', { x: d.x, y: d.y + 46, fill: '#204c7a', 'text-anchor': 'middle', 'font-size': 14, 'font-family': 'sans-serif' }, d.name)
  }
  return new XMLSerializer().serializeToString(svg)
}

export async function exportPNG(svg: string) {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }))
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = image.naturalWidth
    canvas.height = image.naturalHeight
    canvas.getContext('2d')!.drawImage(image, 0, 0)
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve))
    if (!blob) throw new Error('Não foi possível exportar PNG')
    download(blob, 'topologia.png', 'image/png')
  } finally { URL.revokeObjectURL(url) }
}

export function report(topology: NetworkTopology, state?: SimulationSnapshot) {
  const escape = (s: string) => s.replace(/[&<>"`]/g, c => '&#' + c.charCodeAt(0) + ';').replace(/[\r\n]/g, ' ').replace(/[\\[\]*_|]/g, '\\$&')
  const structure = analyzeTopology(topology)
  const diagnostics = diagnose(topology)
  const ports = new Map(topology.devices.flatMap(d => d.ports.map(p => [p.id, p] as const)))
  const networks = new Set(topology.devices.flatMap(d => d.ports.flatMap(p => p.ip
    ? [formatIP(subnet(p.ip, p.prefix).network) + '/' + p.prefix] : [])))
  return '# ' + escape(topology.name) + '\n\nDados de simulação educacional.\n\n## Configuração\n\n' +
    topology.devices.map(d => '- ' + escape(d.name) + ' (' + kindNames[d.kind] + ') — ' +
      d.ports.map(p => escape(p.name) + ' ' + (p.ip || 'sem IPv4') + '/' + p.prefix + (p.enabled ? '' : ' inativa')).join(', ') +
      (d.gateway ? ' · gateway ' + d.gateway : '') +
      d.routes.map(r => '\n  - ' + r.destination + ' via ' + r.via + ' em ' + r.port + ', métrica ' + r.metric).join('')).join('\n') +
    '\n\n## Sub-redes configuradas\n\n' + ([...networks].sort().map(network => '- ' + network).join('\n') || 'Nenhuma.') +
    '\n\n## Enlaces\n\n' + structure.activeLinks + ' ativos, ' + structure.inactiveLinks + ' inativos.\n\n' + topology.links.map(l => '- ' + l.a + ' ↔ ' + l.b + ' · ' + l.latency + ' ms · ' + l.mbps + ' Mb/s · ' + l.loss + '% · fila ' + l.queue + (l.enabled && ports.get(l.a)?.enabled && ports.get(l.b)?.enabled ? ' · ativo' : ' · inativo')).join('\n') +
    '\n\n## Diagnósticos de configuração\n\n' +
    (diagnostics.map(item => '- ' + escape(item.subject) + ' · ' + escape(item.message) + '. ' + escape(item.fix)).join('\n') || 'Nenhum aviso ou erro de configuração.') +
    '\n\n## Limites do modelo\n\nEthernet, ARP, IPv4, roteamento estático e ICMP em tempo virtual. Tráfego abstrato, sem captura, IPv6 ou roteamento dinâmico.' +
    '\n\n## Resultados\n\n' + (state ? state.probes.map(p => '- TTL ' + p.ttl + ' · ' + p.state + ' · ' + (p.rtt === undefined ? '—' : p.rtt / 1000 + ' ms')).join('\n') : 'Nenhuma execução concluída.') + '\n'
}
