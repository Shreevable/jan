import { describe, it, expect, vi, beforeEach } from 'vitest'

const { fsMock } = vi.hoisted(() => ({
  fsMock: {
    existsSync: vi.fn(),
    mkdir: vi.fn(),
    writeFileSync: vi.fn(),
    readdirSync: vi.fn(),
    readFileSync: vi.fn(),
  },
}))

vi.mock('@janhq/core', () => ({
  fs: fsMock,
}))

const { getJanDataFolderMock } = vi.hoisted(() => ({
  getJanDataFolderMock: vi.fn(),
}))

vi.mock('@/hooks/useServiceHub', () => ({
  getServiceHub: () => ({
    app: () => ({ getJanDataFolder: getJanDataFolderMock }),
  }),
}))

import {
  GuardFileExistsError,
  GuardRule,
  guardFilePath,
  guardRuleFromFile,
  guardRuleToFile,
  guardScopeDir,
  guardsRootDir,
  loadGuardFiles,
  slugForGuard,
  writeGuardFile,
} from '../guardFile'

const baseRule: GuardRule = {
  tool: 'fs_delete',
  field: 'path',
  pattern: '^/System/',
  action: 'block',
  scope: 'global',
  reason: 'repeatedly tried to delete OS paths outside the project',
  createdAt: '2026-08-25T00:00:00.000Z',
}

describe('guardFile', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    getJanDataFolderMock.mockResolvedValue('/mock/jan/data')
  })

  describe('slugForGuard', () => {
    it('lowercases and dashes tool + field', () => {
      expect(slugForGuard('fs_delete', 'path')).toBe('fs-delete-path')
    })

    it('collapses non-alphanumeric runs and trims edges', () => {
      expect(slugForGuard('  My Tool!! ', '..field..')).toBe('my-tool-field')
    })
  })

  describe('guardRuleToFile / guardRuleFromFile', () => {
    it('round-trips a global guard', () => {
      const content = guardRuleToFile(baseRule)
      expect(guardRuleFromFile(content)).toEqual(baseRule)
    })

    it('round-trips a project guard including projectId', () => {
      const rule: GuardRule = { ...baseRule, scope: 'project', projectId: 'proj-1' }
      const content = guardRuleToFile(rule)
      expect(guardRuleFromFile(content)).toEqual(rule)
    })

    it('preserves a reason body that itself contains a "---" line', () => {
      const rule: GuardRule = {
        ...baseRule,
        reason: 'first line\n---\nsecond line',
      }
      const content = guardRuleToFile(rule)
      expect(guardRuleFromFile(content)).toEqual(rule)
    })

    it('throws when required frontmatter fields are missing', () => {
      const content = '---\ntool: fs_delete\n---\nreason'
      expect(() => guardRuleFromFile(content)).toThrow(/missing required field/i)
    })

    it('throws on an unsupported action', () => {
      const content = [
        '---',
        'tool: fs_delete',
        'field: path',
        'pattern: ".*"',
        'action: warn',
        'scope: global',
        '---',
        'reason',
      ].join('\n')
      expect(() => guardRuleFromFile(content)).toThrow(/unsupported guard action/i)
    })

    it('throws on an unsupported scope', () => {
      const content = [
        '---',
        'tool: fs_delete',
        'field: path',
        'pattern: ".*"',
        'action: block',
        'scope: team',
        '---',
        'reason',
      ].join('\n')
      expect(() => guardRuleFromFile(content)).toThrow(/unsupported guard scope/i)
    })

    it('throws on a project scope file missing projectId', () => {
      const content = [
        '---',
        'tool: fs_delete',
        'field: path',
        'pattern: ".*"',
        'action: block',
        'scope: project',
        '---',
        'reason',
      ].join('\n')
      expect(() => guardRuleFromFile(content)).toThrow(/missing projectId/i)
    })

    it('throws when the opening delimiter is missing', () => {
      expect(() => guardRuleFromFile('tool: fs_delete\n---\nreason')).toThrow(
        /missing the opening frontmatter delimiter/i
      )
    })

    it('throws when the frontmatter block is unterminated', () => {
      expect(() => guardRuleFromFile('---\ntool: fs_delete')).toThrow(/not terminated/i)
    })
  })

  describe('path resolution', () => {
    it('resolves the guards root under the Jan data folder', async () => {
      await expect(guardsRootDir()).resolves.toBe('/mock/jan/data/guards')
    })

    it('throws when the Jan data folder is unavailable', async () => {
      getJanDataFolderMock.mockResolvedValue(undefined)
      await expect(guardsRootDir()).rejects.toThrow(/jan data folder is not available/i)
    })

    it('resolves the global scope dir', async () => {
      await expect(guardScopeDir('global')).resolves.toBe('/mock/jan/data/guards/global')
    })

    it('resolves the project scope dir', async () => {
      await expect(guardScopeDir('project', 'proj-1')).resolves.toBe(
        '/mock/jan/data/guards/projects/proj-1'
      )
    })

    it('throws for project scope without a projectId', async () => {
      await expect(guardScopeDir('project')).rejects.toThrow(/projectId is required/i)
    })

    it('builds the full file path from tool + field', async () => {
      await expect(guardFilePath(baseRule)).resolves.toBe(
        '/mock/jan/data/guards/global/fs-delete-path.md'
      )
    })
  })

  describe('writeGuardFile', () => {
    it('creates the scope dir and writes the file when none exists', async () => {
      fsMock.existsSync.mockResolvedValue(false)

      const filePath = await writeGuardFile(baseRule)

      expect(fsMock.mkdir).toHaveBeenCalledWith('/mock/jan/data/guards/global')
      expect(fsMock.writeFileSync).toHaveBeenCalledWith(
        '/mock/jan/data/guards/global/fs-delete-path.md',
        guardRuleToFile(baseRule)
      )
      expect(filePath).toBe('/mock/jan/data/guards/global/fs-delete-path.md')
    })

    it('throws GuardFileExistsError instead of writing when a file is already there', async () => {
      fsMock.existsSync.mockResolvedValue(true)

      await expect(writeGuardFile(baseRule)).rejects.toBeInstanceOf(GuardFileExistsError)
      expect(fsMock.writeFileSync).not.toHaveBeenCalled()
    })

    it('overwrites when explicitly asked to', async () => {
      fsMock.existsSync.mockResolvedValue(true)

      await writeGuardFile(baseRule, { overwrite: true })

      expect(fsMock.writeFileSync).toHaveBeenCalled()
    })
  })

  describe('loadGuardFiles', () => {
    it('returns an empty list when the scope folder does not exist yet', async () => {
      fsMock.readdirSync.mockRejectedValue(new Error('ENOENT'))
      await expect(loadGuardFiles('global')).resolves.toEqual([])
    })

    it('parses every .md entry and ignores non-markdown files', async () => {
      fsMock.readdirSync.mockResolvedValue([
        '/mock/jan/data/guards/global/fs-delete-path.md',
        '/mock/jan/data/guards/global/.DS_Store',
      ])
      fsMock.readFileSync.mockResolvedValue(guardRuleToFile(baseRule))

      const rules = await loadGuardFiles('global')

      expect(rules).toEqual([baseRule])
      expect(fsMock.readFileSync).toHaveBeenCalledTimes(1)
    })

    it('skips files that fail to parse instead of throwing', async () => {
      fsMock.readdirSync.mockResolvedValue([
        '/mock/jan/data/guards/global/broken.md',
        '/mock/jan/data/guards/global/fs-delete-path.md',
      ])
      fsMock.readFileSync.mockImplementation(async (p: string) =>
        p.includes('broken') ? 'not frontmatter at all' : guardRuleToFile(baseRule)
      )
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})

      const rules = await loadGuardFiles('global')

      expect(rules).toEqual([baseRule])
      expect(warnSpy).toHaveBeenCalled()
      warnSpy.mockRestore()
    })
  })
})
