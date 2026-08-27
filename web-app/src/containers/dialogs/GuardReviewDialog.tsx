import { useEffect, useState } from 'react'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { useGuards } from '@/hooks/useGuards'
import {
  GuardFileExistsError,
  GuardRule,
  GuardScope,
  loadGuardFiles,
} from '@/lib/guards/guardFile'
import { validateGuardCandidate } from '@/lib/guards/validateGuardCandidate'

export interface GuardAnchor {
  toolName: string
  input: Record<string, unknown>
}

interface GuardReviewDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  anchor: GuardAnchor
  /** The complaint text typed after `/guard `, used to pre-fill the reason. */
  complaint: string
  projectId?: string
  projectName?: string
  onSaved?: (rule: GuardRule) => void
}

type Phase = 'edit' | 'confirm-overwrite' | 'saving'

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function firstFieldOf(input: Record<string, unknown>): string {
  return Object.keys(input)[0] ?? ''
}

function patternFor(input: Record<string, unknown>, field: string): string {
  const value = input[field]
  return value === undefined ? '' : escapeRegExp(String(value))
}

export default function GuardReviewDialog({
  open,
  onOpenChange,
  anchor,
  complaint,
  projectId,
  projectName,
  onSaved,
}: GuardReviewDialogProps) {
  const registerGuard = useGuards((s) => s.registerGuard)

  const [tool, setTool] = useState(anchor.toolName)
  const [field, setField] = useState(firstFieldOf(anchor.input))
  const [pattern, setPattern] = useState(patternFor(anchor.input, firstFieldOf(anchor.input)))
  const [reason, setReason] = useState(complaint)
  const [scope, setScope] = useState<GuardScope>(projectId ? 'project' : 'global')
  const [phase, setPhase] = useState<Phase>('edit')
  const [conflict, setConflict] = useState<GuardRule | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    const initialField = firstFieldOf(anchor.input)
    setTool(anchor.toolName)
    setField(initialField)
    setPattern(patternFor(anchor.input, initialField))
    setReason(complaint)
    setScope(projectId ? 'project' : 'global')
    setPhase('edit')
    setConflict(null)
    setSaveError(null)
  }, [open, anchor, complaint, projectId])

  const candidate = {
    tool,
    field,
    pattern,
    reason,
    scope,
    projectId: scope === 'project' ? projectId : undefined,
  }
  const errors = validateGuardCandidate(candidate)
  const isValid = Object.keys(errors).length === 0
  const availableFields = Object.keys(anchor.input)

  function handleFieldChange(nextField: string) {
    setField(nextField)
    if (nextField in anchor.input) {
      setPattern(patternFor(anchor.input, nextField))
    }
  }

  function resetAndClose() {
    onOpenChange(false)
  }

  async function handleSave() {
    if (!isValid) return
    setSaveError(null)
    setPhase('saving')
    try {
      const rule = await registerGuard(candidate)
      onSaved?.(rule)
      resetAndClose()
    } catch (err) {
      if (err instanceof GuardFileExistsError) {
        const existing = (await loadGuardFiles(scope, candidate.projectId)).find(
          (g) => g.tool === tool && g.field === field
        )
        setConflict(existing ?? null)
        setPhase('confirm-overwrite')
      } else {
        setSaveError(err instanceof Error ? err.message : String(err))
        setPhase('edit')
      }
    }
  }

  async function handleConfirmOverwrite() {
    setSaveError(null)
    setPhase('saving')
    try {
      const rule = await registerGuard(candidate, { overwrite: true })
      onSaved?.(rule)
      resetAndClose()
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : String(err))
      setPhase('edit')
    }
  }

  if (phase === 'confirm-overwrite') {
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>A guard for this already exists</DialogTitle>
            <DialogDescription>
              A guard blocking &quot;{tool}&quot; on field &quot;{field}&quot; is already saved.
              Overwriting replaces its pattern and reason.
            </DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-4 text-sm">
            <div className="space-y-1">
              <p className="font-medium">Existing</p>
              <p className="text-muted-foreground break-all">{conflict?.pattern ?? '—'}</p>
              <p className="text-muted-foreground">{conflict?.reason ?? '—'}</p>
            </div>
            <div className="space-y-1">
              <p className="font-medium">New</p>
              <p className="text-muted-foreground break-all">{pattern}</p>
              <p className="text-muted-foreground">{reason}</p>
            </div>
          </div>
          {saveError && <p className="text-destructive text-sm">{saveError}</p>}
          <DialogFooter>
            <Button size="sm" variant="ghost" onClick={() => setPhase('edit')}>
              Back
            </Button>
            <Button size="sm" variant="destructive" onClick={handleConfirmOverwrite}>
              Overwrite
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    )
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Create a hard guard</DialogTitle>
          <DialogDescription>
            Review and edit before saving. Nothing is written until you confirm.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div>
            <label htmlFor="guard-review-tool" className="text-sm font-medium mb-1.5 block">
              Tool
            </label>
            <Input id="guard-review-tool" value={tool} onChange={(e) => setTool(e.target.value)} />
            {errors.tool && <p className="text-destructive text-sm mt-1">{errors.tool}</p>}
          </div>

          <div>
            <label htmlFor="guard-review-field" className="text-sm font-medium mb-1.5 block">
              Field
            </label>
            <Input
              id="guard-review-field"
              value={field}
              onChange={(e) => handleFieldChange(e.target.value)}
              list="guard-review-field-options"
              placeholder="e.g. path"
            />
            <datalist id="guard-review-field-options">
              {availableFields.map((key) => (
                <option key={key} value={key} />
              ))}
            </datalist>
            {errors.field && <p className="text-destructive text-sm mt-1">{errors.field}</p>}
          </div>

          <div>
            <label htmlFor="guard-review-pattern" className="text-sm font-medium mb-1.5 block">
              Pattern (regex)
            </label>
            <Input
              id="guard-review-pattern"
              value={pattern}
              onChange={(e) => setPattern(e.target.value)}
            />
            {errors.pattern && <p className="text-destructive text-sm mt-1">{errors.pattern}</p>}
          </div>

          <div>
            <label htmlFor="guard-review-reason" className="text-sm font-medium mb-1.5 block">
              Reason
            </label>
            <Textarea
              id="guard-review-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
            {errors.reason && <p className="text-destructive text-sm mt-1">{errors.reason}</p>}
          </div>

          <div>
            <label className="text-sm font-medium mb-1.5 block">Scope</label>
            {projectId ? (
              <RadioGroup value={scope} onValueChange={(value) => setScope(value as GuardScope)}>
                <div className="flex items-center gap-2">
                  <RadioGroupItem value="project" id="guard-scope-project" />
                  <label htmlFor="guard-scope-project" className="cursor-pointer">
                    This project{projectName ? ` (${projectName})` : ''}
                  </label>
                </div>
                <div className="flex items-center gap-2">
                  <RadioGroupItem value="global" id="guard-scope-global" />
                  <label htmlFor="guard-scope-global" className="cursor-pointer">
                    Global (all projects)
                  </label>
                </div>
              </RadioGroup>
            ) : (
              <p className="text-sm text-muted-foreground">
                This thread isn&apos;t in a project, so the guard will be saved globally.
              </p>
            )}
            {errors.scope && <p className="text-destructive text-sm mt-1">{errors.scope}</p>}
          </div>

          {saveError && <p className="text-destructive text-sm">{saveError}</p>}
        </div>

        <DialogFooter>
          <Button size="sm" variant="ghost" onClick={resetAndClose}>
            Cancel
          </Button>
          <Button size="sm" onClick={handleSave} disabled={!isValid || phase === 'saving'}>
            {phase === 'saving' ? 'Saving…' : 'Save guard'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
