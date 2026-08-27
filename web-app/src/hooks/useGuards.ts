import { create } from 'zustand'
import {
  GuardRule,
  loadGuardFiles,
  writeGuardFile,
} from '@/lib/guards/guardFile'
import {
  GuardCandidate,
  validateGuardCandidate,
} from '@/lib/guards/validateGuardCandidate'

// Guard files are the source of truth (see guardFile.ts) - this store is a
// deliberately non-persisted in-memory index so a save registers live via
// `set()` without waiting for a thread remount or a disk re-read.
function guardKey(tool: string, field: string): string {
  return `${tool}::${field}`
}

interface GuardsState {
  guards: GuardRule[]
  loadGuards: (projectId?: string) => Promise<void>
  registerGuard: (
    candidate: GuardCandidate,
    options?: { overwrite?: boolean }
  ) => Promise<GuardRule>
  matchGuard: (
    toolName: string,
    input: Record<string, unknown> | undefined | null
  ) => GuardRule | undefined
}

export const useGuards = create<GuardsState>()((set, get) => ({
  guards: [],

  loadGuards: async (projectId) => {
    const [global, project] = await Promise.all([
      loadGuardFiles('global'),
      projectId ? loadGuardFiles('project', projectId) : Promise.resolve([]),
    ])
    set({ guards: [...global, ...project] })
  },

  registerGuard: async (candidate, options) => {
    const errors = validateGuardCandidate(candidate)
    if (Object.keys(errors).length > 0) {
      throw new Error(`Invalid guard candidate: ${Object.values(errors).join(', ')}`)
    }

    const rule: GuardRule = {
      tool: candidate.tool,
      field: candidate.field,
      pattern: candidate.pattern,
      action: 'block',
      scope: candidate.scope,
      projectId: candidate.projectId,
      reason: candidate.reason,
      createdAt: new Date().toISOString(),
    }

    // Written before the store updates, so a failed/rejected write (e.g. a
    // GuardFileExistsError the caller hasn't confirmed an overwrite for yet)
    // never lands a guard that isn't actually on disk.
    await writeGuardFile(rule, options)

    set((state) => {
      const key = guardKey(rule.tool, rule.field)
      const withoutExisting = state.guards.filter(
        (guard) => guardKey(guard.tool, guard.field) !== key
      )
      return { guards: [...withoutExisting, rule] }
    })

    return rule
  },

  matchGuard: (toolName, input) => {
    return get().guards.find((guard) => {
      if (guard.tool !== toolName) return false
      const value = input?.[guard.field]
      if (value === undefined || value === null) return false
      try {
        return new RegExp(guard.pattern).test(String(value))
      } catch {
        // A guard file with an invalid regex (hand-edited on disk, bypassing
        // validateGuardCandidate) never matches instead of throwing mid-loop.
        return false
      }
    })
  },
}))
