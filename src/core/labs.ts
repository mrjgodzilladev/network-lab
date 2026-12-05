import type { Device, Kind, Link, NetworkTopology } from './domain'
import type { SimulationEvent, SimulationSnapshot, TestRequest } from './simulation'

export const names: Record<Kind, string> = {
  client: 'Computador', server: 'Servidor', switch: 'Switch L2', router: 'Roteador', external: 'Rede externa',
}
export function makeDevice(id: string, kind: Kind, x: number, y: number, addresses: string[] = []) : Device {
  const count = kind === 'switch' ? 4 : kind === 'router' ? 2 : 1
  return { id, kind, name: names[kind], note: '', x, y, gateway: '', routes: [], destinations: [],
    ports: Array.from({ length: count }, (_, n) => ({
      id: id + 'p' + n, name: 'eth' + n, ip: addresses[n] ?? '', prefix: 24, enabled: true,
    })),
  }
}
export function makeLink(id: string, a: string, b: string): Link {
  return { id, a, b, enabled: true, latency: 2, mbps: 100, loss: 0, queue: 8 }
}
export interface Laboratory {
  id: string; title: string; objective: string; task: string; expected: string; hint: string
  topology: NetworkTopology; request: TestRequest
  verify: (state: SimulationSnapshot, events: SimulationEvent[]) => boolean
}
const success = (state: SimulationSnapshot) => state.probes.some(p => p.state === 'reply')
function build(index: number): Laboratory {
  const a = makeDevice('a', 'client', 170, 235, ['192.0.2.10'])
  const b = makeDevice('b', 'server', index === 1 || index === 6 ? 630 : 715, 235, [index >= 3 && index <= 5 ? '203.0.113.20' : '192.0.2.20'])
  a.name = 'Estação A'
  b.name = 'Servidor B'
  const devices = [a, b]
  const links: Link[] = []
  const connect = (p: string, q: string) => links.push(makeLink('l' + (links.length + 1), p, q))
  if (index === 1 || index === 6) connect('ap0', 'bp0')
  if (index === 2) {
    const sw = makeDevice('s', 'switch', 440, 235)
    sw.name = 'Comutador 01'
    devices.push(sw)
    connect('ap0', 'sp0')
    connect('sp1', 'bp0')
  }
  if (index >= 3 && index <= 5) {
    const multi = index >= 4
    const router = makeDevice('r', 'router', multi ? 355 : 440, 235, ['192.0.2.1', multi ? '198.51.100.1' : '203.0.113.1'])
    router.name = 'Roteador A'
    devices.push(router)
    a.gateway = index === 5 ? '198.51.100.100' : '192.0.2.1'
    b.gateway = '203.0.113.1'
    connect('ap0', 'rp0')
    if (multi) {
      const second = makeDevice('t', 'router', 530, 235, ['198.51.100.2', '203.0.113.1'])
      second.name = 'Roteador B'
      devices.push(second)
      if (index === 4) router.routes.push({ destination: '203.0.113.0/24', via: '198.51.100.2', port: 'rp1', metric: 10 })
      second.routes.push({ destination: '192.0.2.0/24', via: '198.51.100.1', port: 'tp0', metric: 10 })
      connect('rp1', 'tp0')
      connect('tp1', 'bp0')
    } else connect('rp1', 'bp0')
  }
  if (index === 6) Object.assign(links[0], { latency: 20, mbps: 0.01, queue: 1, loss: 15 })
  const lessons = [
    ['Primeiro contato', 'Dois nós no mesmo segmento Ethernet resolvem IPv4 em endereços MAC.', 'Execute um ping de Estação A para Servidor B.', 'Troca ARP seguida de Echo Reply.', 'Compare o MAC de broadcast com o MAC unicast da resposta.'],
    ['Memória do switch', 'O switch aprende o MAC de origem ao receber cada quadro.', 'Execute o ping e abra a tabela MAC do Comutador 01.', 'Dois MACs aprendidos e um quadro encaminhado em unicast conhecido.', 'A solicitação ARP é enviada por flooding.'],
    ['Entre sub-redes', 'O roteador recebe um quadro local e cria outro no enlace de saída.', 'Execute o ping e compare os MACs nos dois enlaces.', 'Resposta ICMP com encaminhamento IPv4 e redução do TTL.', 'A estação resolve o MAC do gateway.'],
    ['Rotas estáticas', 'Cada roteador decide o próximo salto a partir da própria tabela.', 'Execute o ping e depois use traceroute.', 'O ping atravessa os dois roteadores e retorna.', 'No traceroute, TTL 1 expira no primeiro roteador.'],
    ['Rota interrompida', 'Um gateway fora da sub-rede impede a saída. Depois de corrigi-lo, ainda falta a rota de ida.', 'Corrija o gateway da Estação A e adicione uma rota no Roteador A.', 'O ping responde após as duas correções.', 'Gateway 192.0.2.1. Rota 203.0.113.0/24 via 198.51.100.2 em eth1.'],
    ['Enlace sob pressão', 'A capacidade e a fila controlam quanto tempo cada quadro leva para ser transmitido.', 'Execute a rajada sugerida e inspecione a fila e as perdas.', 'A fila FIFO fica cheia e pelo menos um quadro registra perda probabilística.', 'Experimente aumentar a capacidade após a primeira execução.'],
  ]
  const [title, objective, task, expected, hint] = lessons[index - 1]
  return {
    id: 'lab-' + index, title, objective, task, expected, hint,
    topology: { version: 1, id: 'lab-' + index, name: title, devices, links },
    request: { source: 'a', destination: b.ports[0].ip, mode: 'ping', count: index === 6 ? 20 : 3, ttl: 64,
      seed: index === 6 ? 123 : 42, intervalMs: index === 6 ? 0 : 1000, timeoutMs: 2500 },
    verify: (state, events) => state.status === 'finished' && (index === 6
      ? events.some(e => e.reason.includes('fila FIFO')) && events.some(e => e.reason === 'Perda configurada no enlace')
      : success(state) && (index === 1 ? events.some(e => e.action === 'ARP Reply')
        : index === 2 ? state.mac.filter(e => e.device === 's').length >= 2 && events.some(e => e.reason === 'Unicast conhecido')
        : [3, 4].includes(index) ? new Set(events.filter(e => e.protocol === 'IPv4' && e.action === 'encaminhamento').map(e => e.device)).size >= index - 2
        : state.arp.some(e => e.device === 'a' && e.ip === '192.0.2.1') && events.some(e => e.device === 'r' && e.reason.includes('198.51.100.2')))),
  }
}


export function twoLanScenario(): NetworkTopology {
  const left = makeDevice('left', 'switch', 270, 220)
  const right = makeDevice('right', 'switch', 630, 220)
  const router = makeDevice('router', 'router', 450, 130, ['192.168.10.1', '192.168.20.1'])
  const a = makeDevice('a', 'client', 120, 120, ['192.168.10.10'])
  const b = makeDevice('b', 'client', 120, 310, ['192.168.10.11'])
  const c = makeDevice('c', 'server', 780, 120, ['192.168.20.20'])
  const d = makeDevice('d', 'client', 780, 310, ['192.168.20.21'])
  Object.assign(left, { name: 'Switch LAN 10' })
  Object.assign(right, { name: 'Switch LAN 20' })
  Object.assign(router, { name: 'Roteador das LANs' })
  Object.assign(a, { name: 'Estação A', gateway: '192.168.10.1' })
  Object.assign(b, { name: 'Estação B', gateway: '192.168.10.1' })
  Object.assign(c, { name: 'Servidor C', gateway: '192.168.20.1' })
  Object.assign(d, { name: 'Estação D', gateway: '192.168.20.1' })
  return {
    version: 1, id: 'duas-lans', name: 'Estúdio · duas LANs',
    devices: [a, b, c, d, left, right, router],
    links: [
      makeLink('lan10a', 'ap0', 'leftp0'), makeLink('lan10b', 'bp0', 'leftp1'),
      makeLink('uplink10', 'leftp2', 'routerp0'), makeLink('uplink20', 'routerp1', 'rightp2'),
      makeLink('lan20c', 'rightp0', 'cp0'), makeLink('lan20d', 'rightp1', 'dp0'),
    ],
  }
}

const twoLanLab: Laboratory = {
  id: 'lab-duas-lans', title: 'Estúdio · duas LANs',
  objective: 'Distinguir entrega local, encaminhamento IPv4 e caminho de retorno.',
  task: 'Teste primeiro Estação A → Estação B. Em seguida teste Estação A → Servidor C. Duplique o projeto e desative o uplink da LAN 20 para investigar a falha.',
  expected: 'As duas comunicações funcionam antes da falha. Ao interromper o uplink da LAN 20, o teste local segue funcionando e o teste roteado perde as respostas Echo Reply.',
  hint: 'Compare a resolução ARP diretamente para Estação B com a resolução do gateway para Servidor C. Examine os eventos de ida e de retorno no roteador.',
  topology: twoLanScenario(),
  request: { ...build(1).request, destination: '192.168.20.20' },
  verify: (state, events) => state.status === 'finished' && success(state) &&
    ['192.168.10.10', '192.168.20.20'].every(source => events.some(event =>
      event.protocol === 'IPv4' && event.action === 'encaminhamento' && event.device === 'router' && event.source === source)),
}

export const labs = [...Array.from({ length: 6 }, (_, i) => build(i + 1)), twoLanLab]
