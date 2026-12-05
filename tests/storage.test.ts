import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { limits } from '../src/core/domain'
import { labs } from '../src/core/labs'
import { appendSummary, openDatabase, projects, saveProject, setting, storeSetting } from '../src/storage/projects'

describe('IndexedDB', () => {
  it('migra banco v1, salva, verifica revisão e arquiva', async () => {
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.open('signal-atlas', 1)
      request.onupgradeneeded = () => {
        const store = request.result.createObjectStore('projects', { keyPath: 'id' })
        store.add({ id: labs[0].topology.id, topology: labs[0].topology, revision: 1 })
      }
      request.onsuccess = () => { request.result.close(); resolve() }
      request.onerror = () => reject(request.error)
    })
    expect((await openDatabase()).version).toBe(2)
    const [initial] = await projects()
    expect(initial).toMatchObject({ revision: 1, archived: false })
    const failed = saveProject(initial.topology, 0)
    await expect(failed).rejects.toThrow(/Revisão/)
    const archived = await saveProject(initial.topology, 1, true)
    expect(await projects()).toEqual([archived])
    const [first, second] = await Promise.allSettled([saveProject(initial.topology, 2), saveProject(initial.topology, 2)])
    expect([first.status, second.status].sort()).toEqual(['fulfilled', 'rejected'])
  })
  it('mantém revisões limitadas e permite recuperar uma cópia sem alterar a original', async () => {
    const base = { ...labs[1].topology, id: 'revisoes' }
    let previous = await saveProject(base, 0)
    for (let index = 0; index < limits.revisions + 2; index++) {
      previous = await saveProject({ ...base, name: 'Alteração ' + index }, previous.revision)
    }
    const record = (await projects()).find(project => project.id === base.id)!
    expect(record.previous).toHaveLength(limits.revisions)
    expect(record.previous!.map(item => item.revision)).toEqual(
      Array.from({ length: limits.revisions }, (_, index) => record.revision - index - 1),
    )
    const restored = await saveProject({ ...record.previous!.at(-1)!.topology, id: 'recuperada' }, 0)
    expect(restored.topology.name).toBe('Alteração 1')
    expect((await projects()).find(project => project.id === base.id)).toEqual(record)
  })
  it('guarda preferências e limita o histórico', async () => {
    await storeSetting('preferences', { theme: 'dark' })
    expect(await setting('preferences')).toEqual({ theme: 'dark' })
    await Promise.all(Array.from({ length: 34 }, (_, n) => appendSummary({ project: 'Projeto', mode: 'ping', sent: 3, received: 3, time: n })))
    expect(await setting('history')).toHaveLength(30)
  })
})
