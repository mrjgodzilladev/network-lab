import { For, Show, createEffect, createMemo, createSignal, on } from 'solid-js'
import { limits, type Device, type Link, type NetworkTopology, type RouteEntry } from '../core/domain'
import type { SimulationEvent, SimulationSnapshot } from '../core/simulation'
import { formatIP, unicast } from '../core/ip'
import { routesFor, selectRoute } from '../core/routing'
import { kindNames } from './Canvas'

export function TextField(props: { label: string; value: string; edit: (value: string) => void; placeholder?: string; max?: number }) {
  return <label>{props.label}<input value={props.value} placeholder={props.placeholder} maxlength={props.max ?? 100}
    onChange={e => props.edit(e.currentTarget.value)} /></label>
}
export function NumberField(props: { label: string; value: number; edit: (value: number) => void; min: number; max: number; step?: number }) {
  return <label>{props.label}<input type="number" value={props.value} min={props.min} max={props.max} step={props.step ?? 1}
    onChange={e => { if (e.currentTarget.checkValidity() && e.currentTarget.value !== '') props.edit(e.currentTarget.valueAsNumber) }} /></label>
}

export function Inspector(props: {
  topology: NetworkTopology; selected: string[]; change: (edit: (t: NetworkTopology) => void) => void
  snapshot?: SimulationSnapshot; select: (id: string, append?: boolean) => void
}) {
  const device = () => props.topology.devices.find(d => d.id === props.selected.at(-1))
  const link = () => props.topology.links.find(l => l.id === props.selected.at(-1))
  const editDevice = (edit: (d: Device) => void) => {
    const id = device()?.id
    props.change(t => { const d = t.devices.find(d => d.id === id); if (d) edit(d) })
  }
  const editLink = (edit: (l: Link) => void) => {
    const id = link()?.id
    props.change(t => { const l = t.links.find(l => l.id === id); if (l) edit(l) })
  }
  const editRoute = (index: number, patch: Partial<RouteEntry>) => editDevice(d => Object.assign(d.routes[index], patch))
  const [routeNet, setRouteNet] = createSignal('0.0.0.0/0')
  const [routeVia, setRouteVia] = createSignal('')
  const [routePort, setRoutePort] = createSignal('')
  const [routeMetric, setRouteMetric] = createSignal(10)
  return <aside class="inspector">
    <div class="panel-label">INSPETOR</div>
    <Show when={device()}>{d => <>
      <div class="object-heading"><span>{kindNames[d().kind]}</span><h2>{d().name}</h2></div>
      <TextField label="Nome do dispositivo" value={d().name} edit={name => editDevice(d => d.name = name)} />
      <TextField label="Anotação" value={d().note} max={500} edit={note => editDevice(d => d.note = note)} />
      <div class="field-pair">
        <NumberField label="Posição X" value={d().x} min={-20000} max={20000} edit={x => editDevice(d => d.x = x)} />
        <NumberField label="Posição Y" value={d().y} min={-20000} max={20000} edit={y => editDevice(d => d.y = y)} />
      </div>
      <Show when={d().kind !== 'switch' && d().kind !== 'router'}>
        <TextField label="Gateway padrão" value={d().gateway} placeholder="192.0.2.1" edit={gateway => editDevice(d => d.gateway = gateway)} />
      </Show>
      <Show when={d().kind === 'external'}><TextField label="Destinos virtuais (separados por vírgula)" value={d().destinations.join(', ')} max={1100}
        edit={value => editDevice(d => d.destinations = value.split(',').map(ip => ip.trim()).filter(Boolean))} /></Show>
      <h3>Interfaces</h3>
      <For each={d().ports.map(p => p.id)}>{id => {
        const port = () => d().ports.find(p => p.id === id)!
        const edit = (patch: Partial<Device['ports'][number]>) => editDevice(d => Object.assign(d.ports.find(p => p.id === id)!, patch))
        return <details open={d().ports.length <= 2}>
          <summary>{port().name} <small>{port().enabled ? 'habilitada' : 'desabilitada'}</small></summary>
          <label class="check"><input type="checkbox" checked={port().enabled} onChange={e => edit({ enabled: e.currentTarget.checked })} /> Porta habilitada</label>
          <Show when={d().kind !== 'switch'}><div class="field-pair">
            <TextField label="IPv4" value={port().ip} max={15} placeholder="192.0.2.10" edit={ip => edit({ ip })} />
            <NumberField label="Prefixo" value={port().prefix} min={0} max={32} edit={prefix => edit({ prefix })} />
          </div></Show>
          <button disabled={d().ports.length < 2 || props.topology.links.some(l => l.a === id || l.b === id) || d().routes.some(r => r.port === id)}
            onClick={() => editDevice(d => d.ports = d.ports.filter(p => p.id !== id))}>Remover porta</button>
        </details>
      }}</For>
      <button disabled={d().ports.length >= limits.ports} onClick={() => editDevice(d => {
        let n = 0
        while (d.ports.some(p => p.name === 'eth' + n)) n++
        d.ports.push({ id: crypto.randomUUID(), name: 'eth' + n, ip: '', prefix: 24, enabled: true })
      })}>+ Interface</button>
      <Show when={d().kind === 'router'}>
        <h3>Rotas estáticas</h3>
        <For each={d().routes.map((_, i) => i)}>{i => {
          const route = () => d().routes[i]
          return <details><summary>{route().destination} via {route().via}</summary>
            <TextField label="Destino CIDR" value={route().destination} edit={destination => editRoute(i, { destination })} />
            <TextField label="Próximo salto" value={route().via} edit={via => editRoute(i, { via })} />
            <label>Interface de saída<select value={route().port} onChange={e => editRoute(i, { port: e.currentTarget.value })}>
              <For each={d().ports}>{p => <option value={p.id}>{p.name}</option>}</For></select></label>
            <NumberField label="Métrica" value={route().metric} min={0} max={65535} edit={metric => editRoute(i, { metric })} />
            <button onClick={() => editDevice(d => d.routes.splice(i, 1))}>Remover rota</button>
          </details>
        }}</For>
        <TextField label="Novo destino CIDR" value={routeNet()} edit={setRouteNet} />
        <TextField label="Novo próximo salto" value={routeVia()} edit={setRouteVia} />
        <label>Interface da nova rota<select onChange={e => setRoutePort(e.currentTarget.value)}>
          <option value="">Primeira interface</option><For each={d().ports}>{p => <option value={p.id}>{p.name}</option>}</For>
        </select></label>
        <NumberField label="Métrica da nova rota" value={routeMetric()} min={0} max={65535} edit={setRouteMetric} />
        <button disabled={d().routes.length >= limits.routes} onClick={() => editDevice(d => {
          const port = d.ports.find(p => p.id === routePort()) ?? d.ports[0]
          if (port) d.routes.push({ destination: routeNet(), via: routeVia(), port: port.id, metric: routeMetric() })
        })}>Adicionar rota</button>
      </Show>
      <Show when={d().kind === 'switch'}>
        <h3>Tabela MAC</h3>
        <For each={props.snapshot?.mac.filter(e => e.device === d().id)} fallback={<p class="muted">Nenhum MAC aprendido nesta execução.</p>}>
          {entry => <p class="mono">{entry.mac} · {d().ports.find(p => p.id === entry.port)?.name}</p>}
        </For>
      </Show>
    </>}</Show>
    <Show when={link()}>{l => <>
      <div class="object-heading"><span>Ethernet</span><h2>Enlace</h2></div>
      <p class="mono">{l().a} ↔ {l().b}</p>
      <label class="check"><input type="checkbox" checked={l().enabled} onChange={e => editLink(l => l.enabled = e.currentTarget.checked)} /> Enlace ativo</label>
      <NumberField label="Propagação (ms)" value={l().latency} min={0} max={10000} step={.001} edit={value => editLink(l => l.latency = value)} />
      <NumberField label="Capacidade (Mb/s)" value={l().mbps} min={.001} max={100000} step={.001} edit={value => editLink(l => l.mbps = value)} />
      <NumberField label="Perda (%)" value={l().loss} min={0} max={100} step={.001} edit={value => editLink(l => l.loss = value)} />
      <NumberField label="Fila (quadros à espera)" value={l().queue} min={0} max={256} edit={value => editLink(l => l.queue = value)} />
    </>}</Show>
    <Show when={!device() && !link()}><p class="muted">Selecione um dispositivo ou enlace para ver suas propriedades.</p></Show>
    <details class="accessible-list"><summary>Lista de dispositivos e enlaces</summary>
      <ul><For each={props.topology.devices}>{d => <li><button aria-pressed={props.selected.includes(d.id)} onClick={e => props.select(d.id, e.shiftKey)}>{d.name}</button></li>}</For></ul>
      <ul><For each={props.topology.links}>{l => <li><button onClick={e => props.select(l.id, e.shiftKey)}>{l.a} ↔ {l.b}</button></li>}</For></ul>
    </details>
  </aside>
}

export function PacketInspector(props: { events: SimulationEvent[]; topology: NetworkTopology; run: number }) {
  const [protocol, setProtocol] = createSignal('')
  const [device, setDevice] = createSignal('')
  const [packet, setPacket] = createSignal('')
  const [state, setState] = createSignal('')
  const [page, setPage] = createSignal(0)
  const [selection, setSelection] = createSignal<SimulationEvent>()
  createEffect(on(() => props.run, () => { setPage(0); setSelection(undefined) }, { defer: true }))
  const filtered = () => props.events.filter(e => (!protocol() || e.protocol === protocol()) && (!device() || e.device === device()) &&
    (!packet() || String(e.packet ?? '') === packet()) && (!state() || (state() === 'descarte' ? e.action === state() : e.action !== 'descarte')))
  const name = (id?: string) => props.topology.devices.find(d => d.id === id)?.name ?? id ?? '—'
  const choose = (setter: (value: string) => unknown, value: string) => { setter(value); setPage(0) }
  return <section class="timeline" aria-label="Packet Inspector">
    <div class="timeline-head"><div><span class="panel-label">CAPTURA SIMULADA</span><h2>Packet Inspector</h2></div>
      <span class="muted">Execução {props.run || '—'} · {filtered().length} registros</span></div>
    <div class="controls filters">
      <label>Protocolo<select onChange={e => choose(setProtocol, e.currentTarget.value)}><option value="">Todos</option><For each={['ARP', 'Ethernet', 'IPv4', 'ICMP']}>{p => <option>{p}</option>}</For></select></label>
      <label>Dispositivo<select onChange={e => choose(setDevice, e.currentTarget.value)}><option value="">Todos</option><For each={props.topology.devices}>{d => <option value={d.id}>{d.name}</option>}</For></select></label>
      <label>Pacote<input type="number" min="1" placeholder="ID" value={packet()} onInput={e => choose(setPacket, e.currentTarget.value)} /></label>
      <label>Estado<select onChange={e => choose(setState, e.currentTarget.value)}><option value="">Todos</option><option value="descarte">Descartes</option><option value="other">Demais eventos</option></select></label>
    </div>
    <Show when={filtered().length} fallback={<p class="empty-events">Nenhum evento nesta visualização. Execute um teste ou revise os filtros.</p>}>
      <div class="table-wrap"><table><thead><tr><th>Tempo virtual</th><th>Protocolo</th><th>Dispositivo</th><th>Evento</th><th>Motivo</th></tr></thead>
      <tbody><For each={filtered().slice(page() * 40, (page() + 1) * 40)}>{e =>
        <tr classList={{ discard: e.action === 'descarte' }}><td class="mono">{(e.time / 1000).toFixed(3)} ms</td><td><span class="protocol">{e.protocol}</span></td>
          <td>{name(e.device)}</td><td><button aria-label={e.action + ' #' + e.seq} onClick={() => setSelection(e)}>{e.action}</button></td><td>{e.reason}</td></tr>
      }</For></tbody></table></div>
      <div class="pagination"><button disabled={!page()} onClick={() => setPage(page() - 1)}>Anterior</button><span>Página {page() + 1}</span><button disabled={(page() + 1) * 40 >= filtered().length} onClick={() => setPage(page() + 1)}>Próxima</button></div>
    </Show>
    <Show when={selection() && props.events.includes(selection()!) && selection()}>{e => <div class="event-detail">
      <button onClick={() => setSelection(undefined)}>Fechar detalhes</button>
      <dl class="facts">
        <dt>Evento / quadro / pacote</dt><dd>{e().seq} / {e().frame ?? '—'} / {e().packet ?? '—'}</dd>
        <dt>Protocolo / dispositivo</dt><dd>{e().protocol} / {name(e().device)}</dd>
        <dt>Entrada / saída</dt><dd>{e().input ?? '—'} / {e().output ?? '—'}</dd>
        <dt>MAC origem → destino</dt><dd>{e().srcMAC ?? '—'} → {e().dstMAC ?? '—'}</dd>
        <dt>IPv4 origem → destino</dt><dd>{e().source ?? '—'} → {e().destination ?? '—'}</dd>
        <dt>TTL / tamanho</dt><dd>{e().ttl ?? '—'} / {e().bytes === undefined ? '—' : e().bytes + ' B'}</dd>
        <dt>Fila / transmissão / propagação (μs)</dt><dd>{e().waitUs ?? '—'} / {e().transmissionUs ?? '—'} / {e().propagationUs ?? '—'}</dd>
        <dt>Decisão</dt><dd>{e().reason}</dd>
      </dl>
      <Show when={e().packet}><button onClick={() => choose(setPacket, String(e().packet))}>Filtrar pacote {e().packet}</button></Show>
    </div>}</Show>
  </section>
}

export function RoutingInspector(props: { topology: NetworkTopology; run?: number }) {
  const [deviceId, setDeviceId] = createSignal('')
  const [destination, setDestination] = createSignal('')
  const devices = () => props.topology.devices.filter(device => device.kind !== 'switch')
  const device = () => devices().find(device => device.id === deviceId()) ?? devices()[0]
  const routes = createMemo(() => { const current = device(); return current ? routesFor(current) : [] })
  const valid = () => {
    try { return unicast(destination()) } catch { return false }
  }
  const selected = () => valid() ? selectRoute(routes(), destination()) : undefined
  return <section class="tool-page">
    <h1>Rotas</h1>
    <p>{props.topology.name} · {props.run ? 'configuração da execução #' + props.run : 'configuração do editor'}</p>
    <div class="controls">
      <label>Dispositivo<select value={device()?.id ?? ''} onChange={e => setDeviceId(e.currentTarget.value)}>
        <For each={devices()}>{item => <option value={item.id} selected={item.id === device()?.id}>{item.name}</option>}</For>
      </select></label>
      <label>Consultar IPv4 de destino<input value={destination()} onInput={e => setDestination(e.currentTarget.value)} maxLength={15} /></label>
    </div>
    <Show when={destination()}>
      <p role="status">{!valid() ? 'Informe um IPv4 unicast válido.' : !selected() ? 'Sem rota para este destino.' :
        !selected()!.port.enabled ? 'Interface de saída indisponível.' : 'Rota selecionada pelo prefixo mais específico entre interfaces habilitadas.'}</p>
    </Show>
    <Show when={routes().length} fallback={<p>Nenhuma rota candidata.</p>}>
      <div class="table-wrap"><table>
        <thead><tr><th>Rede de destino</th><th>Próximo salto</th><th>Interface</th><th>Origem</th><th>Métrica</th><th>Estado</th></tr></thead>
        <tbody><For each={routes()}>{route => <tr>
          <td class="mono">{formatIP(route.network.network)}/{route.network.prefix}</td><td>{route.via ?? 'Direto'}</td>
          <td>{route.port.name}</td><td>{route.direct ? 'Conectada' : device()?.kind === 'router' ? 'Estática' : 'Gateway padrão'}</td>
          <td>{route.metric}</td><td>{!route.port.enabled ? 'Porta desativada' : selected() === route ? 'Selecionada' : 'Disponível'}</td>
        </tr>}</For></tbody>
      </table></div>
      <p class="muted">Em empate valem origem conectada, menor métrica, ID da interface e ordem de declaração.</p>
    </Show>
  </section>
}
