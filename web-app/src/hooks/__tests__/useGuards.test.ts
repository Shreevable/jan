import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { GuardRule } from '@/lib/guards/guardFile'

const { loadGuardFilesMock, writeGuardFileMock } = vi.hoisted(() => ({
  loadGuardFilesMock: vi.fn(),
  writeGuardFileMock: vi.fn(),
}))

vi.mock('@/lib/guards/guardFile', () => ({
  loadGuardFiles: loadGuardFilesMock,
  writeGuardFile: writeGuardFileMock,
}))

import { useGuards } from '../useGuards'

const globalRule: GuardRule = {
  tool: 'fs_delete',
  field: 'path',
  pattern: '^/System/',
  action: 'block',
  scope: 'global',
  reason: 'repeatedly tried to delete OS paths outside the project',
  createdAt: '2026-08-25T00:00:00.000Z',
}

const projectRule: GuardRule = {
  ...globalRule,
  tool: 'bash',
  field: 'command',
  pattern: 'rm -rf',
  scope: 'project',
  projectId: 'proj-1',
}

describe('useGuards', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    useGuards.setState({ guards: [] })
    loadGuardFilesMock.mockResolvedValue([])
    writeGuardFileMock.mockResolvedValue('/mock/path.md')
  })

  describe('loadGuards', () => {
    it('starts empty', () => {
      expect(useGuards.getState().guards).toEqual([])
    })

    it('loads only global guards when no projectId is given', async () => {
      loadGuardFilesMock.mockImplementation(async (scope: string) =>
        scope === 'global' ? [globalRule] : []
      )

      await useGuards.getState().loadGuards()

      expect(loadGuardFilesMock).toHaveBeenCalledWith('global')
      expect(loadGuardFilesMock).not.toHaveBeenCalledWith('project', expect.anything())
      expect(useGuards.getState().guards).toEqual([globalRule])
    })

    it('merges global and project guards when a projectId is given', async () => {
      loadGuardFilesMock.mockImplementation(async (scope: string) =>
        scope === 'global' ? [globalRule] : [projectRule]
      )

      await useGuards.getState().loadGuards('proj-1')

      expect(loadGuardFilesMock).toHaveBeenCalledWith('project', 'proj-1')
      expect(useGuards.getState().guards).toEqual([globalRule, projectRule])
    })
  })

  describe('registerGuard', () => {
    it('rejects an invalid candidate without touching disk', async () => {
      await expect(
        useGuards.getState().registerGuard({
          tool: '',
          field: 'path',
          pattern: '.*',
          reason: 'reason',
          scope: 'global',
        })
      ).rejects.toThrow(/invalid guard candidate/i)

      expect(writeGuardFileMock).not.toHaveBeenCalled()
      expect(useGuards.getState().guards).toEqual([])
    })

    it('writes the file and registers the guard live on success', async () => {
      const rule = await useGuards.getState().registerGuard({
        tool: globalRule.tool,
        field: globalRule.field,
        pattern: globalRule.pattern,
        reason: globalRule.reason,
        scope: 'global',
      })

      expect(writeGuardFileMock).toHaveBeenCalledWith(
        expect.objectContaining({
          tool: globalRule.tool,
          field: globalRule.field,
          pattern: globalRule.pattern,
          action: 'block',
          scope: 'global',
        }),
        undefined
      )
      expect(rule.createdAt).toEqual(expect.any(String))
      expect(useGuards.getState().guards).toEqual([rule])
    })

    it('passes the overwrite option through to writeGuardFile', async () => {
      await useGuards.getState().registerGuard(
        {
          tool: globalRule.tool,
          field: globalRule.field,
          pattern: globalRule.pattern,
          reason: globalRule.reason,
          scope: 'global',
        },
        { overwrite: true }
      )

      expect(writeGuardFileMock).toHaveBeenCalledWith(expect.anything(), { overwrite: true })
    })

    it('replaces an existing guard with the same tool + field instead of duplicating', async () => {
      useGuards.setState({ guards: [globalRule] })

      const updated = await useGuards.getState().registerGuard({
        tool: globalRule.tool,
        field: globalRule.field,
        pattern: 'new-pattern',
        reason: 'updated reason',
        scope: 'global',
      })

      const guards = useGuards.getState().guards
      expect(guards).toHaveLength(1)
      expect(guards[0]).toEqual(updated)
      expect(guards[0].pattern).toBe('new-pattern')
    })

    it('does not register the guard when writeGuardFile rejects', async () => {
      writeGuardFileMock.mockRejectedValue(new Error('already exists'))

      await expect(
        useGuards.getState().registerGuard({
          tool: globalRule.tool,
          field: globalRule.field,
          pattern: globalRule.pattern,
          reason: globalRule.reason,
          scope: 'global',
        })
      ).rejects.toThrow('already exists')

      expect(useGuards.getState().guards).toEqual([])
    })
  })

  describe('matchGuard', () => {
    beforeEach(() => {
      useGuards.setState({ guards: [globalRule, projectRule] })
    })

    it('matches when the tool and named field both match', () => {
      const match = useGuards.getState().matchGuard('fs_delete', { path: '/System/etc' })
      expect(match).toEqual(globalRule)
    })

    it('returns undefined when the tool does not match any guard', () => {
      expect(useGuards.getState().matchGuard('web_fetch', { path: '/System/' })).toBeUndefined()
    })

    it('returns undefined when the named field is absent from the input', () => {
      expect(useGuards.getState().matchGuard('fs_delete', { other: 'x' })).toBeUndefined()
    })

    it('returns undefined when the field value does not match the pattern', () => {
      expect(
        useGuards.getState().matchGuard('fs_delete', { path: '/Users/me/file' })
      ).toBeUndefined()
    })

    it('handles a null/undefined input object without throwing', () => {
      expect(useGuards.getState().matchGuard('fs_delete', undefined)).toBeUndefined()
      expect(useGuards.getState().matchGuard('fs_delete', null)).toBeUndefined()
    })

    it('never throws for a guard with an invalid regex on disk', () => {
      useGuards.setState({
        guards: [{ ...globalRule, pattern: '(unclosed' }],
      })
      expect(() =>
        useGuards.getState().matchGuard('fs_delete', { path: '/System/etc' })
      ).not.toThrow()
      expect(useGuards.getState().matchGuard('fs_delete', { path: '/System/etc' })).toBeUndefined()
    })
  })
})
