import { limits, readTopology, type NetworkTopology } from '../core/domain'

export interface ProjectRevision { revision: number; topology: NetworkTopology }
export interface StoredProject {
  id: string; topology: NetworkTopology; revision: number; archived: boolean; previous?: ProjectRevision[]
}
export interface Preferences { theme: 'light' | 'dark'; motion: boolean; snap: boolean; current?: string }
export interface RunSummary { project: string; mode: string; sent: number; received: number; time: number }
let opening: Promise<IDBDatabase> | undefined
export function openDatabase() {
  return opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('signal-atlas', 2)
    let blocked = false
    request.onupgradeneeded = event => {
      if (event.oldVersion < 1) request.result.createObjectStore('projects', { keyPath: 'id' })
      if (event.oldVersion < 2) request.result.createObjectStore('settings')
    }
    request.onsuccess = () => {
      if (blocked) { request.result.close(); return }
      request.result.onversionchange = () => { request.result.close(); opening = undefined }
      resolve(request.result)
    }
    request.onerror = () => { opening = undefined; reject(request.error) }
    request.onblocked = () => { blocked = true; opening = undefined; reject(new Error('Feche a aba antiga para atualizar o armazenamento.')) }
  })
}

export async function projects() {
  const db = await openDatabase()
  return new Promise<StoredProject[]>((resolve, reject) => {
    const request = db.transaction('projects').objectStore('projects').getAll()
    request.onsuccess = () => {
      try {
        resolve((request.result as StoredProject[]).map(p => ({ ...p, archived: !!p.archived, topology: readTopology(p.topology),
          ...(p.previous && { previous: p.previous.slice(0, limits.revisions).map(r => ({ revision: r.revision, topology: readTopology(r.topology) })) }) })))
      } catch (error) { reject(error) }
    }
    request.onerror = () => reject(request.error)
  })
}

export async function saveProject(topology: NetworkTopology, revision: number, archived = false) {
  const clean = readTopology(topology)
  if (new TextEncoder().encode(JSON.stringify(clean, null, 2)).length > limits.bytes) throw new Error('A topologia excede o limite de exportação de 1 MiB.')
  const db = await openDatabase()
  return new Promise<StoredProject>((resolve, reject) => {
    const transaction = db.transaction('projects', 'readwrite')
    const store = transaction.objectStore('projects')
    const read = store.get(clean.id)
    const result: StoredProject = { id: clean.id, topology: clean, revision: revision + 1, archived }
    let failure: string | undefined
    const abort = (message: string) => { failure = message; transaction.abort() }
    read.onsuccess = () => {
      const previous = read.result as StoredProject | undefined
      if ((previous?.revision ?? 0) !== revision) {
        abort('Revisão alterada em outra aba. Duplique este projeto para preservar a edição.')
        return
      }
      if (previous) {
        result.previous = [{ revision: previous.revision, topology: previous.topology }, ...(previous.previous ?? [])].slice(0, limits.revisions)
        store.put(result)
        return
      }
      const count = store.count()
      count.onsuccess = () => {
        if (count.result >= limits.projects) abort('Limite de projetos atingido. Exporte a topologia para preservar a edição.')
        else store.put(result)
      }
    }
    transaction.oncomplete = () => resolve(result)
    transaction.onabort = () => reject(failure ? new Error(failure) : transaction.error)
  })
}

export async function setting<T>(key: string): Promise<T | undefined> {
  const db = await openDatabase()
  return new Promise((resolve, reject) => {
    const request = db.transaction('settings').objectStore('settings').get(key)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

export async function storeSetting<T>(key: string, value: T) {
  const db = await openDatabase()
  return new Promise<void>((resolve, reject) => {
    const transaction = db.transaction('settings', 'readwrite')
    transaction.objectStore('settings').put(value, key)
    transaction.oncomplete = () => resolve()
    transaction.onabort = () => reject(transaction.error)
  })
}

export async function appendSummary(summary: RunSummary) {
  const db = await openDatabase()
  return new Promise<void>((resolve, reject) => {
    const transaction = db.transaction('settings', 'readwrite')
    const store = transaction.objectStore('settings')
    const read = store.get('history')
    read.onsuccess = () => store.put([summary, ...((read.result as RunSummary[] | undefined) ?? [])].slice(0, 30), 'history')
    transaction.oncomplete = () => resolve()
    transaction.onabort = () => reject(transaction.error)
  })
}
