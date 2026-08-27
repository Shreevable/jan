/**
 * Proves the "survives restart" property without a real app restart: the
 * useGuards store is intentionally non-persisted (see useGuards.ts), so the
 * only way a guard can reappear after the in-memory store is wiped is if
 * loadGuards actually reads it back off the fake disk below. Unlike
 * useGuards.test.ts, this file does NOT mock guardFile.ts - registerGuard and
 * loadGuards run for real, against a stateful fake filesystem.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'

const { disk } = vi.hoisted(() => ({ disk: new Map<string, string>() }))

vi.mock('@janhq/core', () => ({
  fs: {
    existsSync: (path: string) => disk.has(path),
    mkdir: () => undefined,
    writeFileSync: (path: string, content: string) => {
      disk.set(path, content)
    },
    readdirSync: (dir: string) =>
      [...disk.keys()].filter((path) => path.startsWith(`${dir}/`)),
    readFileSync: (path: string) => {
      const content = disk.get(path)
      if (content === undefined) throw new Error(`ENOENT: ${path}`)
      return content
    },
  },
}))

vi.mock('@/hooks/useServiceHub', () => ({
  getServiceHub: () => ({
    app: () => ({ getJanDataFolder: async () => '/mock/jan/data' }),
  }),
}))

import { useGuards } from '../useGuards'

describe('useGuards restart durability', () => {
  beforeEach(() => {
    disk.clear()
    useGuards.setState({ guards: [] })
  })

  it('rehydrates a saved guard from disk after the in-memory store is wiped', async () => {
    await useGuards.getState().registerGuard({
      tool: 'fs_delete',
      field: 'path',
      pattern: '^/System/',
      reason: 'repeatedly tried to delete OS paths outside the project',
      scope: 'global',
    })
    expect(useGuards.getState().guards).toHaveLength(1)
    expect(disk.size).toBe(1) // it really did land on the fake disk, not just in memory

    // Simulate a full app restart: a fresh process gets a fresh, empty,
    // non-persisted store. Nothing here re-writes or copies state forward -
    // the disk map is all that's left standing in for durable storage.
    useGuards.setState({ guards: [] })
    expect(useGuards.getState().guards).toEqual([])

    await useGuards.getState().loadGuards()

    expect(useGuards.getState().guards).toEqual([
      expect.objectContaining({
        tool: 'fs_delete',
        field: 'path',
        pattern: '^/System/',
        reason: 'repeatedly tried to delete OS paths outside the project',
      }),
    ])
  })

  it('rehydrates project-scoped guards the same way, merged with global ones', async () => {
    await useGuards.getState().registerGuard({
      tool: 'bash',
      field: 'command',
      pattern: 'rm -rf',
      reason: 'blocked a destructive shell command',
      scope: 'global',
    })
    await useGuards.getState().registerGuard({
      tool: 'fs_delete',
      field: 'path',
      pattern: '^/System/',
      reason: 'project-specific guard',
      scope: 'project',
      projectId: 'proj-1',
    })

    useGuards.setState({ guards: [] })
    await useGuards.getState().loadGuards('proj-1')

    const tools = useGuards.getState().guards.map((g) => g.tool).sort()
    expect(tools).toEqual(['bash', 'fs_delete'])
  })
})
