import { readTopology, type NetworkTopology } from '../core/domain'

export interface StoredProject { id: string; topology: NetworkTopology; revision: number; archived: boolean }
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
        resolve((request.result as StoredProject[]).map(p => ({ ...p, archived: !!p.archived, topology: readTopology(p.topology) })))
      } catch (error) { reject(error) }
    }
    request.onerror = () => reject(request.error)
  })
}

export async function saveProject(topology: NetworkTopology, revision: number, archived = false) {
  const clean = readTopology(topology)
  const db = await openDatabase()
  return new Promise<StoredProject>((resolve, reject) => {
    const transaction = db.transaction('projects', 'readwrite')
    const store = transaction.objectStore('projects')
    const read = store.get(clean.id)
    const result = { id: clean.id, topology: clean, revision: revision + 1, archived }
    let conflict = false
    read.onsuccess = () => {
      if ((read.result?.revision ?? 0) !== revision) { conflict = true; transaction.abort() }
      else store.put(result)
    }
    transaction.oncomplete = () => resolve(result)
    transaction.onabort = () => reject(conflict ? new Error('Revisão alterada em outra aba. Duplique este projeto para preservar a edição.') : transaction.error)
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
