import type { GuardRule } from '@/lib/guards/guardFile'

export type GuardCandidate = Pick<
  GuardRule,
  'tool' | 'field' | 'pattern' | 'reason' | 'scope' | 'projectId'
>

export type GuardValidationErrors = Partial<Record<keyof GuardCandidate, string>>

export function validateGuardCandidate(candidate: GuardCandidate): GuardValidationErrors {
  const errors: GuardValidationErrors = {}

  if (!candidate.tool?.trim()) errors.tool = 'Tool is required'
  if (!candidate.field?.trim()) errors.field = 'Field is required'
  if (!candidate.reason?.trim()) errors.reason = 'Reason is required'

  if (!candidate.pattern?.trim()) {
    errors.pattern = 'Pattern is required'
  } else {
    try {
      new RegExp(candidate.pattern)
    } catch (err) {
      errors.pattern = `Invalid regex: ${(err as Error).message}`
    }
  }

  if (candidate.scope === 'project' && !candidate.projectId) {
    errors.scope = 'A project must be selected for project-scoped guards'
  }

  return errors
}

export function isGuardCandidateValid(candidate: GuardCandidate): boolean {
  return Object.keys(validateGuardCandidate(candidate)).length === 0
}
