import { createMemo, createSignal, For, onCleanup, onMount, Show } from 'solid-js'
import { render } from 'solid-js/web'
import { Canvas, Glyph, kindNames } from './app/Canvas'
import { Inspector, NumberField, PacketInspector, RoutingInspector, TextField } from './app/Inspector'
import { Subnet } from './app/Subnet'
import { buildSVG, download, exportPNG, report } from './app/export'
import { analyzeTopology } from './core/analysis'
import { diagnose, importTopology, kinds, limits, readTopology, type Kind, type NetworkTopology } from './core/domain'
import { labs, makeDevice, makeLink, type Laboratory } from './core/labs'
import type { SimulationEvent, SimulationSnapshot, TestRequest } from './core/simulation'
import { appendSummary, projects, saveProject, setting, storeSetting, type Preferences, type ProjectRevision, type RunSummary, type StoredProject } from './storage/projects'
import type { Command, Update } from './workers/protocol'
import './styles.css'

const tabs = ['Workspace', 'Topologias', 'Simulação', 'Packet Inspector', 'Rotas', 'Calculadora CIDR', 'Laboratórios', 'Diagnósticos', 'Preferências'] as const
type Tab = typeof tabs[number]
const id = () => crypto.randomUUID()
const fresh = (): NetworkTopology => ({ version: 1, id: id(), name: 'Nova topologia', devices: [], links: [] })
const sample = readTopology({ ...labs[1].topology, id: 'primeiro-mapa', name: 'Rede local' })
const defaultPreferences: Preferences = { theme: 'light', motion: true, snap: true }
const initialRequest: TestRequest = { ...labs[1].request }
const stringify = (t: NetworkTopology) => JSON.stringify(t, null, 2)
const message = (error: unknown) => error instanceof Error ? error.message : String(error)

function App() {
  const [tab, setTab] = createSignal<Tab>('Workspace')
  const [topology, setTopology] = createSignal(sample)
  const [selected, setSelected] = createSignal<string[]>(['a'])
  const [restore, setRestore] = createSignal<{ project: StoredProject; revision: ProjectRevision }>()
  const [projectSearch, setProjectSearch] = createSignal('')
  const [saved, setSaved] = createSignal<StoredProject[]>([])
  const visibleProjects = createMemo(() => {
    const normalize = (value: string) => value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase('pt-BR')
    const query = normalize(projectSearch().trim())
    return saved().filter(project => normalize(project.topology.name).includes(query))
  })
  const structure = createMemo(() => analyzeTopology(topology()))
  const [preferences, setPreferences] = createSignal(defaultPreferences)
  const [notice, setNotice] = createSignal('')
  const [storageStatus, setStorageStatus] = createSignal('Abrindo armazenamento…')
  const [lesson, setLesson] = createSignal<Laboratory>()
  const [progress, setProgress] = createSignal<string[]>([])
  const [request, setRequest] = createSignal(initialRequest)
  const [events, setEvents] = createSignal<SimulationEvent[]>([])
  const [flights, setFlights] = createSignal<SimulationEvent[]>([])
  const [snapshot, setSnapshot] = createSignal<SimulationSnapshot>()
  const [runTopology, setRunTopology] = createSignal<NetworkTopology>()
  const [run, setRun] = createSignal(0)
  const [status, setStatus] = createSignal('Pronto')
  const [speed, setSpeed] = createSignal(1)
  const [clock, setClock] = createSignal(0)
  const [processed, setProcessed] = createSignal(0)
  const [portA, setPortA] = createSignal('')
  const [portB, setPortB] = createSignal('')
  const [history, setHistory] = createSignal<RunSummary[]>([])
  const [reduced, setReduced] = createSignal(matchMedia('(prefers-reduced-motion: reduce)').matches)
  const [past, setPast] = createSignal<NetworkTopology[]>([])
  const [future, setFuture] = createSignal<NetworkTopology[]>([])
  const [ready, setReady] = createSignal(false)
  const [connectOpen, setConnectOpen] = createSignal(false)
  const [runs, setRuns] = createSignal<{ id: number; topology: NetworkTopology; events: SimulationEvent[] }[]>([])
  const [inspectedRun, setInspectedRun] = createSignal(0)
  const revisions = new Map<string, number>()
  const blocked = new Set<string>()
  let lastSequence = 0
  let worker: Worker | undefined
  let storageAvailable = false
  let settled: Promise<void> = Promise.resolve()
  let saveTimer: ReturnType<typeof setTimeout> | undefined
  let pendingSave: NetworkTopology | undefined
  let flightTimer: ReturnType<typeof setTimeout> | undefined
  let activeLesson: Laboratory | undefined
  let activeMode: TestRequest['mode'] = 'ping'
  let importInput!: HTMLInputElement

  const active = () => ['Executando', 'Pausada', 'Cancelando'].includes(status())
  const staticIssues = createMemo(() => diagnose(topology()))
  const inspectorTopology = () => runTopology() ?? topology()
  const selectedRun = () => runs().find(r => r.id === inspectedRun())
  function fail(error: unknown) { setNotice(message(error)) }

  onMount(async () => {
    const media = matchMedia('(prefers-reduced-motion: reduce)')
    const mediaChanged = () => setReduced(media.matches)
    media.addEventListener('change', mediaChanged)
    onCleanup(() => media.removeEventListener('change', mediaChanged))
    try {
      const [stored, prefs, complete, summaries] = await Promise.all([
        projects(), setting<Preferences>('preferences'), setting<string[]>('completed'), setting<RunSummary[]>('history'),
      ])
      for (const item of stored) revisions.set(item.id, item.revision)
      setSaved(stored)
      if (prefs) setPreferences({ ...defaultPreferences, ...prefs })
      setProgress(complete ?? [])
      setHistory(summaries ?? [])
      const current = stored.find(p => p.id === prefs?.current && !p.archived) ?? stored.find(p => !p.archived)
      if (current) setWorkspace(current.topology)
      else if (stored.some(p => p.id === sample.id)) setWorkspace(fresh())
      storageAvailable = true
      setStorageStatus('Salvo neste navegador')
      if (!current) enqueue(topology())
    } catch (error) { setStorageStatus('Armazenamento indisponível'); fail(error) }
    finally { setReady(true) }
  })

  function enqueue(t: NetworkTopology) {
    if (!storageAvailable) return
    setStorageStatus('Alterações locais…')
    pendingSave = t
    clearTimeout(saveTimer)
    saveTimer = setTimeout(flush, 220)
  }

  function flush() {
    clearTimeout(saveTimer)
    const target = pendingSave
    pendingSave = undefined
    if (!target) return
    settled = settled.then(async () => {
      if (blocked.has(target.id)) return
      try {
        const stored = saved().find(project => project.id === target.id)
        const savedProject = await saveProject(target, revisions.get(target.id) ?? 0, stored?.archived)
        revisions.set(target.id, savedProject.revision)
        setSaved(list => [...list.filter(p => p.id !== savedProject.id), savedProject])
        setStorageStatus('Salvo neste navegador')
      } catch (error) {
        blocked.add(target.id)
        setStorageStatus('Alterações pendentes')
        fail(error)
      }
    })
  }

  function pref(patch: Partial<Preferences>) {
    const value = setPreferences(p => ({ ...p, ...patch }))
    if (storageAvailable) void storeSetting('preferences', value).catch(fail)
  }

  function change(edit: (draft: NetworkTopology) => void) {
    const before = topology()
    const draft = structuredClone(before)
    try {
      edit(draft)
      const after = readTopology(draft)
      if (stringify(after) === stringify(before)) return
      setPast(list => [...list.slice(-39), before])
      setFuture([])
      setTopology(after)
      setNotice('')
      enqueue(after)
    } catch (error) { fail(error) }
  }

  function undo(redo = false) {
    const [from, setFrom, to] = redo ? [future, setFuture, setPast] : [past, setPast, setFuture]
    const next = from().at(-1)
    if (!next) return
    setFrom(list => list.slice(0, -1))
    to(list => [...list.slice(-39), topology()])
    setSelected([])
    setTopology(next)
    enqueue(next)
  }

  function resetSimulation() {
    if (run()) send({ id: run(), type: 'reset' })
    setStatus('Pronto')
    setEvents([])
    setSnapshot(undefined)
    setRunTopology(undefined)
    setFlights([])
    setClock(0)
    setProcessed(0)
  }

  function setWorkspace(t: NetworkTopology, lab = labs.find(item => item.id === t.laboratory)) {
    flush()
    resetSimulation()
    setTopology(t)
    setSelected(t.devices.length ? [t.devices[0].id] : [])
    setPast([])
    setFuture([])
    setPortA('')
    setPortB('')
    setLesson(lab)
    const host = t.devices.find(d => d.kind !== 'switch')
    const target = t.devices.find(d => d.id !== host?.id && d.kind !== 'switch')
    setRequest(lab ? { ...lab.request } : { ...initialRequest, source: host?.id ?? '', destination: target?.ports[0]?.ip ?? '' })
  }

  function openProject(t: NetworkTopology, lab?: Laboratory, persist = false) {
    setWorkspace(t, lab)
    if (persist) enqueue(t)
    pref({ current: t.id })
    setTab('Workspace')
    setNotice('')
  }

  const select = (key: string, append = false) => setSelected(list => !append ? [key] : list.includes(key) ? list.filter(id => id !== key) : [...list, key])
  function add(kind: Kind) {
    const key = id()
    const index = topology().devices.length
    const device = makeDevice(key, kind, 135 + index % 6 * 125, 130 + Math.floor(index / 6) % 4 * 95)
    device.name += ' ' + (topology().devices.filter(d => d.kind === kind).length + 1)
    change(t => t.devices.push(device))
    if (!topology().devices.some(d => d.id === key)) return
    select(key)
    if (kind !== 'switch' && !request().source) setRequest(r => ({ ...r, source: key }))
  }

  function remove() {
    const keys = new Set(selected())
    change(t => {
      const removed = new Set(t.devices.filter(d => keys.has(d.id)).flatMap(d => d.ports.map(p => p.id)))
      t.devices = t.devices.filter(d => !keys.has(d.id))
      t.links = t.links.filter(l => !keys.has(l.id) && !removed.has(l.a) && !removed.has(l.b))
    })
    setSelected([])
  }

  const selectedDevices = () => topology().devices.filter(d => selected().includes(d.id))
  function alignSelection(axis: 'x' | 'y') {
    const anchor = selectedDevices().find(d => d.id === selected().at(-1)) ?? selectedDevices().at(-1)
    if (!anchor) return
    change(t => {
      for (const d of t.devices) if (selected().includes(d.id)) d[axis] = anchor[axis]
    })
  }

  function duplicateSelection() {
    const keys = new Set(selected())
    const newKeys: string[] = []
    change(t => {
      const ports = new Map<string, string>()
      const copies = t.devices.filter(d => keys.has(d.id)).map(d => {
        const copy = structuredClone(d)
        copy.id = id()
        newKeys.push(copy.id)
        copy.name = d.name.slice(0, 90) + ' cópia'
        copy.x = Math.min(20000, d.x + 60)
        copy.y = Math.min(20000, d.y + 75)
        for (const port of copy.ports) {
          const newID = id()
          ports.set(port.id, newID)
          port.id = newID
        }
        copy.routes = copy.routes.map(r => ({ ...r, port: ports.get(r.port)! }))
        return copy
      })
      t.devices.push(...copies)
      t.links.push(...t.links.filter(l => ports.has(l.a) && ports.has(l.b)).map(l => ({
        ...l, id: id(), a: ports.get(l.a)!, b: ports.get(l.b)!,
      })))
    })
    setSelected(newKeys.filter(key => topology().devices.some(d => d.id === key)))
  }

  const available = createMemo(() => {
    const used = new Set(topology().links.flatMap(l => [l.a, l.b]))
    return topology().devices.flatMap(d => d.ports.filter(p => !used.has(p.id)).map(p => ({ ...p, device: d })))
  })
  const connect = () => {
    const key = id()
    change(t => t.links.push(makeLink(key, portA(), portB())))
    if (topology().links.some(l => l.id === key)) {
      select(key)
      setPortA('')
      setPortB('')
      setConnectOpen(false)
    }
  }
  const connectionValid = () => {
    const a = available().find(p => p.id === portA()), b = available().find(p => p.id === portB())
    return !!a && !!b && a.device.id !== b.device.id
  }

  function send(command: Command) { worker?.postMessage(command) }
  function createWorker() {
    if (worker) return
    worker = new Worker(new URL('./workers/simulation.worker.ts', import.meta.url), { type: 'module' })
    const failed = () => {
      worker?.terminate()
      worker = undefined
      setStatus('Erro')
      fail('O worker de simulação falhou. Uma nova execução recriará o worker.')
    }
    worker.onerror = failed
    worker.onmessageerror = failed
    worker.onmessage = (e: MessageEvent<Update>) => {
      const update = e.data
      if (update.id !== run() || !active() || update.sequence <= lastSequence) return
      lastSequence = update.sequence
      if (update.type === 'failure') { setStatus('Erro'); fail(update.message); return }
      setClock(update.time)
      setProcessed(update.processed)
      if (update.events.length) {
        setEvents(list => [...list, ...update.events].slice(-limits.logs))
        if (!reduced() && preferences().motion && status() === 'Executando') {
          setFlights(update.events.filter(e => e.action === 'transmissão' || e.action === 'descarte').slice(-24))
          clearTimeout(flightTimer)
          flightTimer = setTimeout(() => setFlights([]), 450)
        }
      }
      if (update.snapshot) setSnapshot(update.snapshot)
      if (update.status === 'error') { setStatus('Erro'); fail(update.snapshot?.error ?? 'Limite de simulação'); }
      if (update.status === 'cancelled') setStatus('Cancelada')
      if (['error', 'cancelled', 'finished'].includes(update.status) && runTopology()) {
        setRuns(records => [{ id: update.id, topology: runTopology()!, events: events() }, ...records].slice(0, 3))
      }
      if (update.status === 'finished' && update.snapshot && runTopology()) {
        setStatus('Concluída')
        const result = update.snapshot
        if (activeLesson?.verify(result, events()) && !progress().includes(activeLesson.id)) {
          setProgress(list => [...list, activeLesson!.id])
          if (storageAvailable) void storeSetting('completed', progress()).catch(fail)
          setNotice('Laboratório concluído: ' + activeLesson.title)
        }
        const summary = { project: runTopology()!.name, mode: activeMode, sent: result.probes.length,
          received: result.probes.filter(p => p.state === 'reply').length, time: result.time }
        setHistory(h => [summary, ...h].slice(0, 30))
        if (storageAvailable) void appendSummary(summary).catch(fail)
      }
    }
  }

  function start() {
    if (active()) return
    try {
      createWorker()
      const current = setRun(r => r + 1)
      lastSequence = 0
      setInspectedRun(0)
      setEvents([])
      setSnapshot(undefined)
      setFlights([])
      setClock(0)
      setProcessed(0)
      setNotice('')
      setRunTopology(topology())
      activeLesson = lesson()
      activeMode = request().mode
      setStatus('Executando')
      send({ id: current, type: 'start', topology: topology(), request: request(), speed: speed() })
    } catch (error) { setStatus('Erro'); fail(error) }
  }
  function pause() {
    if (status() === 'Pausada') {
      setStatus('Executando')
      send({ id: run(), type: 'resume' })
    } else {
      setStatus('Pausada')
      setFlights([])
      send({ id: run(), type: 'pause' })
    }
  }
  function cancel() {
    setStatus('Cancelando')
    setFlights([])
    send({ id: run(), type: 'cancel' })
  }

  function keys(event: KeyboardEvent) {
    if ((event.target as HTMLElement).closest('input, select, textarea, button, [contenteditable]')) return
    if (tab() !== 'Workspace') return
    if (event.key === 'Delete' && selected().length) { event.preventDefault(); remove() }
    if (!(event.ctrlKey || event.metaKey)) return
    switch (event.key.toLowerCase()) {
      case 'z': event.preventDefault(); undo(event.shiftKey); break
      case 'y': event.preventDefault(); undo(true); break
      case 'd': event.preventDefault(); duplicateSelection(); break
    }
  }
  onMount(() => {
    window.addEventListener('keydown', keys)
    window.addEventListener('pagehide', flush)
    onCleanup(() => {
      window.removeEventListener('keydown', keys)
      window.removeEventListener('pagehide', flush)
      worker?.terminate()
      clearTimeout(flightTimer)
      flush()
    })
  })

  function archive(project: StoredProject, value: boolean) {
    flush()
    settled = settled.then(async () => {
      try {
        if (blocked.has(project.id)) throw new Error('Revisão alterada em outra aba. Recarregue antes de arquivar.')
        const entry = saved().find(p => p.id === project.id) ?? project
        const stored = await saveProject(entry.topology, entry.revision, value)
        revisions.set(stored.id, stored.revision)
        setSaved(list => list.map(p => p.id === stored.id ? stored : p))
        if (value && topology().id === stored.id) {
          const next = saved().find(p => !p.archived)
          if (next) openProject(next.topology)
          else openProject(fresh(), undefined, true)
          setTab('Topologias')
        }
      } catch (error) { fail(error) }
    })
  }

  function restoreRevision() {
    const choice = restore()
    if (!choice) return
    setRestore(undefined)
    openProject({ ...choice.revision.topology, id: id(),
      name: choice.revision.topology.name.slice(0, 80) + ' · rev. ' + choice.revision.revision }, undefined, true)
  }

  const loadLesson = (lab: Laboratory, projectID: string = id()) =>
    openProject({ ...lab.topology, id: projectID, name: lab.title, laboratory: lab.id }, lab, true)
  const testForm = () => <section class="run-panel" aria-label="Execução da simulação">
    <div class="run-heading"><div><span class="panel-label">MOTOR DE SIMULAÇÃO</span><h2>Teste de conectividade</h2></div><span class="run-status" role="status"><i />{status()}</span></div>
    <div class="controls">
      <label>Modo<select value={request().mode} onChange={e => setRequest(r => ({ ...r, mode: e.currentTarget.value as TestRequest['mode'], count: e.currentTarget.value === 'trace' ? 12 : 3 }))}>
        <option value="ping">Ping ICMP</option><option value="trace">Traceroute ICMP</option>
      </select></label>
      <label>Origem<select value={request().source} onChange={e => setRequest(r => ({ ...r, source: e.currentTarget.value }))}>
        <option value="" selected={!request().source}>Selecionar</option>
        <For each={topology().devices.filter(d => d.kind !== 'switch')}>{d =>
          <option value={d.id} selected={d.id === request().source}>{d.name}</option>
        }</For>
      </select></label>
      <TextField label="IPv4 de destino" value={request().destination} placeholder="192.0.2.20" edit={destination => setRequest(r => ({ ...r, destination }))} />
      <button class="primary run-button" disabled={active() || !topology().devices.some(d => d.id === request().source && d.kind !== 'switch') || !request().destination} onClick={start}>▷ Executar teste</button>
    </div>
    <details class="run-options"><summary>Parâmetros do teste</summary><div class="controls">
      <NumberField label={request().mode === 'ping' ? 'Solicitações' : 'Máximo de saltos'} value={request().count} min={1} max={request().mode === 'ping' ? 20 : 30} edit={count => setRequest(r => ({ ...r, count }))} />
      <Show when={request().mode === 'ping'}><NumberField label="TTL" min={1} max={255} value={request().ttl} edit={ttl => setRequest(r => ({ ...r, ttl }))} /></Show>
      <NumberField label="Seed" min={0} max={4294967295} value={request().seed} edit={seed => setRequest(r => ({ ...r, seed }))} />
      <NumberField label="Intervalo (ms)" min={0} max={60000} value={request().intervalMs} edit={intervalMs => setRequest(r => ({ ...r, intervalMs }))} />
      <NumberField label="Timeout (ms)" min={1} max={120000} value={request().timeoutMs} edit={timeoutMs => setRequest(r => ({ ...r, timeoutMs }))} />
    </div></details>
    <div class="transport">
      <button disabled={!['Pausada', 'Executando'].includes(status())} onClick={pause}>{status() === 'Pausada' ? 'Retomar' : 'Pausar'}</button>
      <button disabled={status() !== 'Pausada'} onClick={() => send({ id: run(), type: 'step' })}>Avançar evento</button>
      <button disabled={!active() || status() === 'Cancelando'} onClick={cancel}>Cancelar</button>
      <button disabled={status() === 'Pronto'} onClick={resetSimulation}>Reiniciar</button>
      <label>Velocidade<select value={speed()} onChange={e => { const value = +e.currentTarget.value; setSpeed(value); if (active()) send({ id: run(), type: 'speed', value }) }}>
        <For each={[1, 2, 4, 8]}>{value => <option value={value} selected={value === speed()}>{value}×</option>}</For>
      </select></label>
      <output class="mono">{(clock() / 1000).toFixed(3)} ms virtual · {processed()} eventos</output>
    </div>
    <Show when={snapshot()?.probes.length}><div class="probe-results">
      <Show when={activeMode === 'ping'}><p>{snapshot()!.probes.filter(p => p.state === 'reply').length}/{snapshot()!.probes.length} respostas
        <Show when={status() === 'Concluída'}> · {Math.round(100 * snapshot()!.probes.filter(p => p.state !== 'reply').length / snapshot()!.probes.length)}% de perda</Show></p></Show>
      <For each={snapshot()!.probes}>{p => <div class="mono">#{p.number} · TTL {p.ttl} · {({ pending: 'pendente', reply: 'resposta', timeout: 'timeout', 'time-exceeded': 'TTL expirado', unreachable: 'inalcançável' })[p.state]} · {p.responder ?? '—'} · {p.rtt === undefined ? '—' : (p.rtt / 1000).toFixed(3) + ' ms'}</div>}</For>
    </div></Show>
  </section>

  return <div class="shell" data-theme={preferences().theme}>
    <a class="skip" href="#main">Pular para conteúdo</a>
    <header class="masthead"><div class="brand"><span class="brand-mark"><Glyph name="atlas" size={24} /></span><div><strong>Network Lab</strong><small>NETWORK ENGINEERING STUDIO</small></div></div>
      <nav aria-label="Navegação principal"><For each={tabs}>{item => <button aria-current={tab() === item ? 'page' : undefined} onClick={() => setTab(item)}>{item}</button>}</For></nav>
      <span class="version">v0.2.0</span>
    </header>
    <main id="main" inert={!ready()}>
      <Show when={notice()}><div class="notice" role="status">{notice()} <button onClick={() => setNotice('')} aria-label="Dispensar mensagem">×</button></div></Show>
      <Show when={tab() === 'Workspace'}><>
        <div class="workspace-title"><div><span class="panel-label">BANCADA DE REDES</span><h1>{topology().name}</h1><span class="storage"><i />{storageStatus()}</span></div>
          <div class="toolbar"><button onClick={() => openProject(fresh(), undefined, true)}>+ Nova topologia</button>
            <button onClick={() => importInput.click()}>Importar</button>
            <details class="export-menu"><summary>Exportar ↓</summary><div>
              <button onClick={() => download(stringify(topology()), 'topologia.json', 'application/json')}>JSON</button>
              <button onClick={() => download(buildSVG(topology()), 'topologia.svg', 'image/svg+xml')}>SVG</button>
              <button onClick={() => void exportPNG(buildSVG(topology())).catch(fail)}>PNG</button>
              <button onClick={() => download(report(topology(), runTopology() === topology() ? snapshot() : undefined), 'relatorio.md', 'text/markdown')}>Markdown</button>
            </div></details>
          </div>
        </div>
        <Show when={lesson()}>{lab => <div class="lesson-banner"><div><strong>{lab().title}</strong><p>{lab().task}</p><details><summary>Dica e resultado esperado</summary>{lab().hint} {lab().expected}</details></div>
          <button onClick={() => loadLesson(lab(), topology().id)}>Reiniciar laboratório</button></div>}</Show>
        <div class="editor">
          <aside class="palette"><div class="panel-label">DISPOSITIVOS</div>
            <For each={kinds}>{kind => <button class="device-add" disabled={topology().devices.length >= limits.devices} onClick={() => add(kind)}><span><Glyph name={kind} /></span>{kindNames[kind]}<i>+</i></button>}</For>
            <div class="palette-tools"><div class="panel-label">EDIÇÃO</div>
              <button aria-expanded={connectOpen()} onClick={() => setConnectOpen(!connectOpen())}>↔ Conectar portas</button>
              <button disabled={!selected().length} onClick={duplicateSelection}>Duplicar seleção</button>
              <div class="field-pair">
                <button disabled={selectedDevices().length < 2} onClick={() => alignSelection('y')}>Alinhar linha</button>
                <button disabled={selectedDevices().length < 2} onClick={() => alignSelection('x')}>Alinhar coluna</button>
              </div>
              <button disabled={!selected().length} onClick={remove}>Excluir seleção</button>
              <div class="field-pair"><button disabled={!past().length} onClick={() => undo()}>↶ Desfazer</button><button disabled={!future().length} onClick={() => undo(true)}>↷ Refazer</button></div>
            </div>
          </aside>
          <div class="board">
            <Show when={connectOpen()}><div class="connect controls">
              <label>Primeira porta<select value={portA()} onChange={e => setPortA(e.currentTarget.value)}><option value="">Selecionar</option>
                <For each={available()}>{p => <option value={p.id}>{p.device.name} / {p.name}</option>}</For></select></label>
              <label>Segunda porta<select value={portB()} onChange={e => setPortB(e.currentTarget.value)}><option value="">Selecionar</option>
                <For each={available().filter(p => p.device.id !== available().find(a => a.id === portA())?.device.id)}>{p => <option value={p.id}>{p.device.name} / {p.name}</option>}</For></select></label>
              <button class="primary" disabled={!connectionValid()} onClick={connect}>Criar enlace</button>
            </div></Show>
            <Canvas topology={topology()} selected={selected()} select={select} snap={preferences().snap}
              motion={preferences().motion && !reduced()} flights={runTopology() === topology() ? flights() : []}
              move={(ids, dx, dy) => change(t => {
                for (const d of t.devices) if (ids.includes(d.id)) { d.x += dx; d.y += dy }
              })} />
          </div>
          <Inspector topology={topology()} selected={selected()} select={select} change={change} snapshot={runTopology() === topology() ? snapshot() : undefined} />
        </div>
        {testForm()}
        <PacketInspector events={events()} topology={inspectorTopology()} run={run()} />
      </></Show>
      <Show when={tab() === 'Simulação'}><div class="tool-page"><h1>Simulação</h1>{testForm()}
        <Show when={history().length}><h2>Histórico resumido</h2><ul><For each={history()}>{entry => <li>{entry.project} · {entry.mode} · {entry.received}/{entry.sent} respostas · {entry.time / 1000} ms virtuais</li>}</For></ul></Show></div></Show>
      <Show when={tab() === 'Packet Inspector'}><div class="tool-page">
        <label>Execução inspecionada<select value={inspectedRun()} onChange={e => setInspectedRun(+e.currentTarget.value)}>
          <option value="0">Atual</option><For each={runs()}>{item => <option value={item.id}>#{item.id} · {item.topology.name}</option>}</For>
        </select></label>
        <PacketInspector events={selectedRun()?.events ?? events()} topology={selectedRun()?.topology ?? inspectorTopology()} run={selectedRun()?.id ?? run()} />
      </div></Show>
      <Show when={tab() === 'Rotas'}><RoutingInspector topology={inspectorTopology()} run={runTopology() ? run() : undefined} /></Show>
      <Show when={tab() === 'Calculadora CIDR'}><Subnet /></Show>
      <Show when={tab() === 'Diagnósticos'}><section class="tool-page"><h1>Diagnósticos</h1>
        <h2>Estrutura física simulada</h2>
        <dl class="network-counts">
          <div><dt>Enlaces ativos</dt><dd>{structure().activeLinks}</dd></div>
          <div><dt>Enlaces inativos</dt><dd>{structure().inactiveLinks}</dd></div>
          <div><dt>Componentes</dt><dd>{structure().components.length}</dd></div>
          <div><dt>Dispositivos isolados</dt><dd>{structure().components.filter(group => group.length === 1).length}</dd></div>
        </dl>
        <details><summary>Dispositivos por componente</summary><ol>
          <For each={structure().components}>{group => <li>{group.map(id => topology().devices.find(device => device.id === id)!.name).join(', ')}</li>}</For>
        </ol></details>
        <h2>Configuração da topologia</h2><ul class="issues"><For each={staticIssues()} fallback={<li>Nenhum problema estático encontrado.</li>}>{d =>
          <li><strong>{d.severity === 'error' ? 'Erro' : 'Aviso'} · {d.message}</strong><p>{d.subject} · {d.fix}</p></li>
        }</For></ul>
        <h2>Falhas observadas no motor</h2><ul class="issues"><For each={[...new Set(events().filter(e => e.action === 'descarte').map(e => e.reason))]} fallback={<li>Nenhum descarte na execução em exibição.</li>}>{reason =>
          <li>{reason}<p>{reason.includes('TTL') ? 'Verifique loops nas rotas e o TTL da sonda.' : reason.includes('fila') ? 'Reduza a rajada ou revise capacidade e fila.' : reason.includes('rota') ? 'Verifique rotas de ida e retorno em cada roteador.' : 'Confira endereços, portas ativas e parâmetros do enlace.'}</p></li>
        }</For></ul>
      </section></Show>
      <Show when={tab() === 'Laboratórios'}><section class="tool-page"><h1>Laboratórios</h1><div class="lab-list"><For each={labs}>{(lab, index) =>
        <article><span class="lab-no mono">0{index() + 1}</span><div><h2>{lab.title}</h2><p>{lab.objective}</p><p>{lab.task}</p><details><summary>Resultado esperado e dica</summary><p>{lab.expected} {lab.hint}</p></details></div>
          <div><Show when={progress().includes(lab.id)}><span class="success">Concluído</span></Show><button onClick={() => loadLesson(lab)}>Abrir laboratório</button></div></article>
      }</For></div></section></Show>
      <Show when={tab() === 'Topologias'}><section class="tool-page"><h1>Topologias</h1>
        <div class="toolbar"><button class="primary" onClick={() => openProject(fresh(), undefined, true)}>+ Nova topologia</button><button onClick={() => importInput.click()}>Importar JSON</button></div>
        <TextField label="Nome da topologia atual" value={topology().name} edit={name => change(t => t.name = name)} />
        <label>Buscar topologias<input type="search" value={projectSearch()} onInput={e => setProjectSearch(e.currentTarget.value)} /></label>
        <Show when={restore()}>{choice => <div class="notice">
          <p>Recuperar a revisão {choice().revision.revision} de {choice().project.topology.name} como projeto separado?</p>
          <div class="toolbar"><button class="primary" onClick={restoreRevision}>Confirmar recuperação</button>
            <button onClick={() => setRestore(undefined)}>Cancelar recuperação</button></div>
        </div>}</Show>
        <ul class="project-list"><For each={visibleProjects()} fallback={<li>{saved().length ? 'Nenhuma topologia corresponde à busca.' : 'Nenhuma topologia salva.'}</li>}>{p => <li>
          <div><strong>{p.topology.name}</strong><p>{p.archived ? 'Arquivada' : p.topology.devices.length + ' nós · revisão ' + p.revision}</p></div>
          <button disabled={p.archived} onClick={() => openProject(p.id === topology().id ? topology() : p.topology)}>Abrir</button>
          <button onClick={() => openProject({ ...(p.id === topology().id ? topology() : p.topology), id: id(), name: p.topology.name.slice(0, 90) + ' cópia' }, undefined, true)}>Duplicar projeto</button>
          <button onClick={() => void archive(p, !p.archived)}>{p.archived ? 'Restaurar' : 'Arquivar'}</button>
          <Show when={p.previous?.length}><details>
            <summary>Revisões</summary>
            <For each={p.previous}>{revision => <button onClick={() => setRestore({ project: p, revision })}>
              Recuperar revisão {revision.revision}
            </button>}</For>
          </details></Show>
        </li>}</For></ul>
        <Show when={!saved().some(p => p.id === topology().id) || blocked.has(topology().id)}>
          <button onClick={() => openProject({ ...topology(), id: id(), name: topology().name.slice(0, 90) + ' cópia' }, undefined, true)}>Duplicar topologia atual</button>
        </Show>
      </section></Show>
      <Show when={tab() === 'Preferências'}><section class="tool-page"><h1>Preferências</h1>
        <label>Tema<select value={preferences().theme} onChange={e => pref({ theme: e.currentTarget.value as Preferences['theme'] })}><option value="light">Claro</option><option value="dark">Escuro</option></select></label>
        <label class="check"><input type="checkbox" checked={preferences().motion} onChange={e => pref({ motion: e.currentTarget.checked })} /> Animar quadros no mapa</label>
        <label class="check"><input type="checkbox" checked={preferences().snap} onChange={e => pref({ snap: e.currentTarget.checked })} /> Alinhar à grade ao arrastar</label>
        <p>O estado fica no IndexedDB deste navegador. Limpar os dados do site pode apagar projetos, preferências e progresso.</p>
        <h2>Atalhos</h2><p>Shift + seleção adiciona itens. Use Enter ou Espaço para selecionar nós, setas para mover, Delete para excluir, Ctrl/⌘ + D para duplicar e Ctrl/⌘ + Z para desfazer. Shift + Ctrl/⌘ + Z refaz.</p>
      </section></Show>
      <input ref={importInput} type="file" accept=".json,application/json" class="visually-hidden" tabindex="-1" aria-label="Arquivo JSON da topologia"
        onChange={async e => {
          const file = e.currentTarget.files?.[0]
          e.currentTarget.value = ''
          if (!file) return
          try {
            if (file.size > limits.bytes) throw new Error('Arquivo acima de 1 MiB')
            const imported = importTopology(await file.text())
            openProject({ ...imported, id: id() }, undefined, true)
          } catch (error) { fail(error) }
        }} />
    </main>
    <footer><span>Network Lab</span><span>Laboratório virtual de redes</span></footer>
  </div>
}

render(() => <App />, document.getElementById('app')!)
