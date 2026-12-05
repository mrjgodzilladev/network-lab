import { gzipSync } from 'node:zlib'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { analyzeTopology } from '../src/core/analysis'
import { Simulation } from '../src/core/simulation'
import { labs } from '../src/core/labs'
import { scaleScenario } from './scenarios'

it('processa cenários representativos abaixo do limite de eventos', () => {
  const metrics: object[] = []
  for (const [nodes, links, fault] of [[6, 5, false], [36, 60, false], [100, 200, false], [100, 200, true]] as const) {
    const topology = scaleScenario(nodes, links)
    if (fault) topology.links[nodes - 2].enabled = false
    const { components, ...structure } = analyzeTopology(topology)
    expect(structure.activeLinks).toBe(nodes - 1 - Number(fault))
    expect(components.map(component => component.length)).toEqual(fault ? [99, 1] : [nodes])
    const times: number[] = []
    let processed = 0, virtual = 0
    for (let i = 0; i < 15; i++) {
      const start = performance.now()
      const engine = new Simulation(topology, { ...labs[0].request, source: 'd0', count: 20, destination: '192.0.2.20' })
      while (engine.step()) { /* drain */ }
      const state = engine.snapshot()
      times.push(performance.now() - start)
      expect(state.status).toBe('finished')
      expect(state.probes.filter(p => p.state === 'reply')).toHaveLength(fault ? 0 : 20)
      processed = state.processed
      virtual = state.time
    }
    const medianMs = times.sort((a, b) => a - b)[7]
    metrics.push({
      nodes, links, fault, ...structure, componentSizes: components.map(component => component.length), processed, virtualMs: virtual / 1000, medianMs, minMs: times[0], maxMs: times[14], eventsPerSecond: Math.round(processed * 1000 / medianMs),
    })
  }
  if (process.env.NETWORK_LAB_BENCH_PATH) for (const file of ['index.html', ...readdirSync('dist/assets').map(name => 'assets/' + name)]) {
    const data = readFileSync('dist/' + file)
    metrics.push({ file, bytes: data.length, gzip: gzipSync(data).length })
  }
  if (process.env.NETWORK_LAB_BENCH_PATH) writeFileSync(process.env.NETWORK_LAB_BENCH_PATH, JSON.stringify(metrics, null, 2) + '\n')
})
