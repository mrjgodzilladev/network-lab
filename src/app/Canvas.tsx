import { createMemo, createSignal, For, Show } from 'solid-js'
import type { Device, Kind, NetworkTopology } from '../core/domain'
import type { SimulationEvent } from '../core/simulation'

export const kindNames: Record<Kind, string> = { client: 'Computador', server: 'Servidor', switch: 'Switch L2', router: 'Roteador', external: 'Rede externa' }
const paths: Record<string, string> = {
  client: 'M3 4h18v13H3z M8 21h8 M12 17v4',
  server: 'M4 3h16v8H4z M4 13h16v8H4z M7 7h1 M7 17h1 M12 7h5 M12 17h5',
  switch: 'M3 6h18v12H3z M6 10h2m2 0h2m2 0h2m2 0h1 M6 14h2m2 0h2m2 0h2m2 0h1',
  router: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20 M5 12h14 M8 9l-3 3 3 3 M16 9l3 3-3 3',
  external: 'M6 19a5 5 0 1 1 1-10 6 6 0 0 1 11 1 4.5 4.5 0 0 1 0 9z',
  atlas: 'M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3z M9 3v15m6-12v15 M5 11l4 1 6-3 4 1',
}
export function Glyph(props: { name: string; size?: number }) {
  return <svg aria-hidden="true" width={props.size ?? 22} height={props.size ?? 22} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round"><path d={paths[props.name]} /></svg>
}

interface Props {
  topology: NetworkTopology; selected: string[]; select: (id: string, append?: boolean) => void
  move: (ids: string[], dx: number, dy: number) => void; snap: boolean; motion: boolean; flights: SimulationEvent[]
}
export function Canvas(props: Props) {
  const [zoom, setZoom] = createSignal(1)
  const [pan, setPan] = createSignal({ x: 0, y: 0 })
  const [drag, setDrag] = createSignal<{ ids: Set<string>; dx: number; dy: number; x: number; y: number; startX: number; startY: number }>()
  const [panning, setPanning] = createSignal<{ x: number; y: number }>()
  const [panTool, setPanTool] = createSignal(false)
  let svg!: SVGSVGElement
  const point = (event: PointerEvent) => new DOMPoint(event.clientX, event.clientY).matrixTransform(svg.getScreenCTM()!.inverse())
  const display = (d: Device) => {
    const item = drag()
    return item?.ids.has(d.id) ? { x: d.x + item.dx, y: d.y + item.dy } : d
  }
  const owners = createMemo(() => new Map(props.topology.devices.flatMap(d => d.ports.map(p => [p.id, d] as const))))
  const get = (port: string) => owners().get(port)
  const scale = (amount: number) => setZoom(z => Math.min(3, Math.max(.2, z * amount)))
  const fit = () => {
    const devices = props.topology.devices
    if (!devices.length) { setZoom(1); setPan({ x: 0, y: 0 }); return }
    const minX = Math.min(...devices.map(d => d.x)), maxX = Math.max(...devices.map(d => d.x))
    const minY = Math.min(...devices.map(d => d.y)), maxY = Math.max(...devices.map(d => d.y))
    const next = Math.min(1.5, 720 / (maxX - minX + 140), 340 / (maxY - minY + 120))
    setZoom(next)
    setPan({ x: 450 - (minX + maxX) / 2 * next, y: 225 - (minY + maxY) / 2 * next })
  }
  return <section class="map" aria-label="Editor de topologia">
    <div class="map-header"><span>MAPA DA TOPOLOGIA</span><span>{props.topology.devices.length} nós <i /> {props.topology.links.length} enlaces</span></div>
    <svg ref={svg} viewBox="0 0 900 450" class="topology" aria-label="Mapa de dispositivos e enlaces"
      onPointerDown={e => {
        if (e.button !== 0 && e.button !== 1) return
        const p = point(e)
        setPanning({ x: p.x - pan().x, y: p.y - pan().y })
        svg.setPointerCapture(e.pointerId)
      }}
      onPointerMove={e => {
        if (!drag() && !panning()) return
        const p = point(e), item = drag(), offset = panning()
        if (item) {
          const step = props.snap ? 15 : 1
          const x = Math.round(((p.x - pan().x) / zoom() - item.startX) / step) * step
          const y = Math.round(((p.y - pan().y) / zoom() - item.startY) / step) * step
          setDrag({ ...item, dx: x - item.x, dy: y - item.y })
        } else if (offset) setPan({ x: p.x - offset.x, y: p.y - offset.y })
      }}
      onPointerUp={() => {
        const item = drag()
        if (item && (item.dx || item.dy)) props.move([...item.ids], item.dx, item.dy)
        setDrag(undefined)
        setPanning(undefined)
      }}
      onPointerCancel={() => { setDrag(undefined); setPanning(undefined) }}>
      <g transform={`translate(${pan().x} ${pan().y}) scale(${zoom()})`}>
        <For each={props.topology.links}>{link => {
          const a = () => get(link.a), b = () => get(link.b)
          const active = () => link.enabled && a()?.ports.find(p => p.id === link.a)?.enabled && b()?.ports.find(p => p.id === link.b)?.enabled
          return <Show when={a() && b()}><g classList={{ wire: true, inactive: !active(), chosen: props.selected.includes(link.id) }}>
            <line class="wire-hit" x1={display(a()!).x} y1={display(a()!).y} x2={display(b()!).x} y2={display(b()!).y}
              onPointerDown={e => { e.stopPropagation(); props.select(link.id, e.shiftKey) }} />
            <line x1={display(a()!).x} y1={display(a()!).y} x2={display(b()!).x} y2={display(b()!).y} />
            <text x={(display(a()!).x + display(b()!).x) / 2} y={(display(a()!).y + display(b()!).y) / 2 - 12}
              text-anchor="middle">{active() ? link.latency + ' ms' : 'indisponível'}</text>
          </g></Show>
        }}</For>
        <Show when={props.motion}><For each={props.flights}>{e => {
          const link = props.topology.links.find(l => l.id === e.link)
          if (e.action === 'descarte') {
            const device = e.reason === 'Perda configurada no enlace' && link
              ? get(e.output === link.a ? link.b : link.a)
              : props.topology.devices.find(d => d.id === e.device)
            if (!device) return null
            return <g class="drop-marker" transform={`translate(${device.x + 36} ${device.y - 31})`}>
              <title>{e.reason}</title><circle r="10" /><path d="M-3 -3l6 6m0-6l-6 6" />
              <animate attributeName="opacity" from="1" to="0" dur=".42s" fill="freeze" />
            </g>
          }
          if (!link) return null
          const initial = get(e.output === link.a ? link.a : link.b)
          const target = get(e.output === link.a ? link.b : link.a)
          if (!initial || !target) return null
          return <circle r={6} class={e.dstMAC === 'ff:ff:ff:ff:ff:ff' ? 'flight broadcast' : 'flight'} cx={target.x} cy={target.y}>
            <animate attributeName="cx" from={initial.x} to={target.x} dur=".35s" />
            <animate attributeName="cy" from={initial.y} to={target.y} dur=".35s" />
            <animate attributeName="opacity" from="1" to="0" dur=".42s" fill="freeze" />
          </circle>
        }}</For></Show>
        <For each={props.topology.devices}>{device =>
          <g role="button" tabIndex={0} aria-label={device.name} aria-pressed={props.selected.includes(device.id)}
            classList={{ node: true, chosen: props.selected.includes(device.id), down: device.ports.every(p => !p.enabled) }}
            transform={`translate(${display(device).x} ${display(device).y})`}
            onKeyDown={e => {
              if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); props.select(device.id, e.shiftKey) }
              const delta = ({ ArrowLeft: [-15, 0], ArrowRight: [15, 0], ArrowUp: [0, -15], ArrowDown: [0, 15] } as Record<string, number[]>)[e.key]
              if (delta) { e.preventDefault(); props.move(props.selected.includes(device.id) ? props.selected : [device.id], delta[0], delta[1]) }
            }}
            onPointerDown={e => {
              if (e.button !== 0 || panTool()) return
              e.stopPropagation()
              if (e.shiftKey || !props.selected.includes(device.id)) props.select(device.id, e.shiftKey)
              if (!props.selected.includes(device.id)) return
              const p = point(e)
              setDrag({ ids: new Set(props.selected), x: device.x, y: device.y, dx: 0, dy: 0,
                startX: (p.x - pan().x) / zoom() - device.x, startY: (p.y - pan().y) / zoom() - device.y })
              svg.setPointerCapture(e.pointerId)
            }}>
            <rect x="-31" y="-31" width="62" height="62" rx="12" />
            <svg x="-14" y="-14" width="28" height="28" viewBox="0 0 24 24" aria-hidden="true">
              <path d={paths[device.kind]} fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />
            </svg>
            <circle class="port-dot" cx="27" cy="-27" r="5" />
            <text y="53" text-anchor="middle">{device.name}</text>
            <text y="72" text-anchor="middle" class="ip">{device.ports.find(p => p.ip)?.ip || kindNames[device.kind]}</text>
          </g>
        }</For>
      </g>
    </svg>
    <Show when={!props.topology.devices.length}><div class="map-empty">Adicione um dispositivo para começar.</div></Show>
    <div class="map-footer"><span>Arraste o fundo para mover o mapa</span><div class="zoom"><button aria-pressed={panTool()} onClick={() => setPanTool(!panTool())}>Mover</button><button aria-label="Reduzir zoom" onClick={() => scale(1 / 1.25)}>−</button><output>{Math.round(zoom() * 100)}%</output><button aria-label="Ampliar zoom" onClick={() => scale(1.25)}>+</button><button onClick={fit}>Ajustar</button></div></div>
  </section>
}
