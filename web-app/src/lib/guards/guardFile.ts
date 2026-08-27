/**
 * Declarative hard-guard files: one markdown file per guard, frontmatter holds
 * the matcher (tool/field/pattern/action/scope), the body is the human-readable
 * reason. Files under the Jan data folder are the source of truth - there is
 * no separate database record for a guard.
 */
import path from 'path'
import { fs } from '@janhq/core'
import { getServiceHub } from '@/hooks/useServiceHub'

export type GuardScope = 'global' | 'project'

export interface GuardRule {
  tool: string
  field: string
  pattern: string
  /** ponytail: block is the only supported action in v1; field exists so saved files don't need a migration if that changes. */
  action: 'block'
  scope: GuardScope
  projectId?: string
  reason: string
  createdAt: string
}

const FRONTMATTER_DELIMITER = '---'
const REQUIRED_FRONTMATTER_FIELDS = ['tool', 'field', 'pattern', 'action', 'scope'] as const

export class GuardFileExistsError extends Error {
  constructor(public readonly filePath: string) {
    super(`Guard file already exists: ${filePath}`)
    this.name = 'GuardFileExistsError'
  }
}

function needsQuoting(value: string): boolean {
  return value === '' || value.trim() !== value || /[:#'"\n]/.test(value)
}

function parseFrontmatter(content: string): { data: Record<string, string>; body: string } {
  const lines = content.split(/\r?\n/)
  if (lines[0]?.trim() !== FRONTMATTER_DELIMITER) {
    throw new Error('Guard file is missing the opening frontmatter delimiter')
  }
  const endIndex = lines.findIndex(
    (line, index) => index > 0 && line.trim() === FRONTMATTER_DELIMITER
  )
  if (endIndex === -1) {
    throw new Error('Guard file frontmatter block is not terminated')
  }

  const data: Record<string, string> = {}
  for (const line of lines.slice(1, endIndex)) {
    if (!line.trim()) continue
    const separatorIndex = line.indexOf(':')
    if (separatorIndex === -1) continue
    const key = line.slice(0, separatorIndex).trim()
    let value = line.slice(separatorIndex + 1).trim()
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1)
    }
    data[key] = value
  }

  const body = lines
    .slice(endIndex + 1)
    .join('\n')
    .trim()
  return { data, body }
}

function serializeFrontmatter(data: Record<string, string>, body: string): string {
  const lines = [FRONTMATTER_DELIMITER]
  for (const [key, value] of Object.entries(data)) {
    lines.push(`${key}: ${needsQuoting(value) ? JSON.stringify(value) : value}`)
  }
  lines.push(FRONTMATTER_DELIMITER, body)
  return lines.join('\n') + '\n'
}

export function slugForGuard(tool: string, field: string): string {
  return `${tool}-${field}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

export function guardRuleToFile(rule: GuardRule): string {
  const data: Record<string, string> = {
    tool: rule.tool,
    field: rule.field,
    pattern: rule.pattern,
    action: rule.action,
    scope: rule.scope,
    createdAt: rule.createdAt,
  }
  if (rule.scope === 'project' && rule.projectId) {
    data.projectId = rule.projectId
  }
  return serializeFrontmatter(data, rule.reason)
}

export function guardRuleFromFile(content: string): GuardRule {
  const { data, body } = parseFrontmatter(content)

  const missing = REQUIRED_FRONTMATTER_FIELDS.filter((field) => !data[field])
  if (missing.length > 0) {
    throw new Error(`Guard file is missing required field(s): ${missing.join(', ')}`)
  }
  if (data.action !== 'block') {
    throw new Error(`Unsupported guard action: ${data.action}`)
  }
  if (data.scope !== 'global' && data.scope !== 'project') {
    throw new Error(`Unsupported guard scope: ${data.scope}`)
  }
  if (data.scope === 'project' && !data.projectId) {
    throw new Error('Project-scoped guard file is missing projectId')
  }

  return {
    tool: data.tool,
    field: data.field,
    pattern: data.pattern,
    action: 'block',
    scope: data.scope,
    projectId: data.projectId,
    reason: body,
    createdAt: data.createdAt ?? '',
  }
}

export async function guardsRootDir(): Promise<string> {
  const janDataFolder = await getServiceHub().app().getJanDataFolder()
  if (!janDataFolder) {
    throw new Error('Jan data folder is not available')
  }
  return path.join(janDataFolder, 'guards')
}

export async function guardScopeDir(scope: GuardScope, projectId?: string): Promise<string> {
  const root = await guardsRootDir()
  if (scope === 'global') {
    return path.join(root, 'global')
  }
  if (!projectId) {
    throw new Error('projectId is required for project-scoped guards')
  }
  return path.join(root, 'projects', projectId)
}

export async function guardFilePath(
  rule: Pick<GuardRule, 'tool' | 'field' | 'scope' | 'projectId'>
): Promise<string> {
  const dir = await guardScopeDir(rule.scope, rule.projectId)
  return path.join(dir, `${slugForGuard(rule.tool, rule.field)}.md`)
}

export async function writeGuardFile(
  rule: GuardRule,
  options: { overwrite?: boolean } = {}
): Promise<string> {
  const dir = await guardScopeDir(rule.scope, rule.projectId)
  const filePath = await guardFilePath(rule)

  if (!options.overwrite && (await fs.existsSync(filePath))) {
    throw new GuardFileExistsError(filePath)
  }

  await fs.mkdir(dir)
  await fs.writeFileSync(filePath, guardRuleToFile(rule))
  return filePath
}

export async function loadGuardFiles(
  scope: GuardScope,
  projectId?: string
): Promise<GuardRule[]> {
  const dir = await guardScopeDir(scope, projectId)

  let entries: string[]
  try {
    entries = (await fs.readdirSync(dir)) ?? []
  } catch {
    // Guard folder doesn't exist yet - nothing saved for this scope.
    return []
  }

  const rules: GuardRule[] = []
  for (const entry of entries) {
    if (!entry.endsWith('.md')) continue
    try {
      const content = await fs.readFileSync(entry)
      rules.push(guardRuleFromFile(content))
    } catch (err) {
      console.warn(`Skipping unreadable guard file ${entry}:`, err)
    }
  }
  return rules
}
