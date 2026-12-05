import type { NetworkTopology } from '../core/domain'
import type { SimulationEvent, SimulationSnapshot, TestRequest } from '../core/simulation'

export const playbackSpeeds = [1, 2, 4, 8]

export type Command =
  | { id: number; type: 'start'; topology: NetworkTopology; request: TestRequest; speed: number }
  | { id: number; type: 'step' | 'pause' | 'resume' | 'cancel' | 'reset' }
  | { id: number; type: 'speed'; value: number }

export type Update =
  | { id: number; sequence: number; type: 'batch'; events: SimulationEvent[]; status: SimulationSnapshot['status']; time: number; processed: number; snapshot?: SimulationSnapshot }
  | { id: number; sequence: number; type: 'failure'; message: string }
