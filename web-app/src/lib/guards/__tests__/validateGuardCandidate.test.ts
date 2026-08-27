import { describe, it, expect } from 'vitest'
import {
  GuardCandidate,
  isGuardCandidateValid,
  validateGuardCandidate,
} from '../validateGuardCandidate'

const validCandidate: GuardCandidate = {
  tool: 'fs_delete',
  field: 'path',
  pattern: '^/System/',
  reason: 'repeatedly tried to delete OS paths outside the project',
  scope: 'global',
}

describe('validateGuardCandidate', () => {
  it('accepts a fully-filled global candidate', () => {
    expect(validateGuardCandidate(validCandidate)).toEqual({})
    expect(isGuardCandidateValid(validCandidate)).toBe(true)
  })

  it('accepts a project candidate with a projectId', () => {
    const candidate: GuardCandidate = { ...validCandidate, scope: 'project', projectId: 'p1' }
    expect(validateGuardCandidate(candidate)).toEqual({})
  })

  it.each([
    ['tool', { ...validCandidate, tool: '' }],
    ['field', { ...validCandidate, field: '  ' }],
    ['reason', { ...validCandidate, reason: '' }],
    ['pattern', { ...validCandidate, pattern: '' }],
  ] as const)('flags a missing %s', (key, candidate) => {
    const errors = validateGuardCandidate(candidate)
    expect(errors[key]).toBeTruthy()
    expect(isGuardCandidateValid(candidate)).toBe(false)
  })

  it('flags an invalid regex pattern', () => {
    const errors = validateGuardCandidate({ ...validCandidate, pattern: '(unclosed' })
    expect(errors.pattern).toMatch(/invalid regex/i)
  })

  it('flags project scope without a projectId', () => {
    const errors = validateGuardCandidate({ ...validCandidate, scope: 'project' })
    expect(errors.scope).toMatch(/project must be selected/i)
  })

  it('reports every failing field at once', () => {
    const errors = validateGuardCandidate({
      tool: '',
      field: '',
      pattern: '',
      reason: '',
      scope: 'project',
    })
    expect(Object.keys(errors).sort()).toEqual(
      ['field', 'pattern', 'reason', 'scope', 'tool'].sort()
    )
  })
})
