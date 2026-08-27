import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import '@testing-library/jest-dom'
import type { ComponentProps } from 'react'
import GuardReviewDialog, { GuardAnchor } from '../GuardReviewDialog'

const { registerGuardMock } = vi.hoisted(() => ({
  registerGuardMock: vi.fn(),
}))

vi.mock('@/hooks/useGuards', () => ({
  useGuards: (selector: (state: { registerGuard: typeof registerGuardMock }) => unknown) =>
    selector({ registerGuard: registerGuardMock }),
}))

const { GuardFileExistsErrorMock, loadGuardFilesMock } = vi.hoisted(() => {
  class GuardFileExistsErrorMock extends Error {
    filePath: string
    constructor(filePath: string) {
      super(`Guard file already exists: ${filePath}`)
      this.filePath = filePath
    }
  }
  return { GuardFileExistsErrorMock, loadGuardFilesMock: vi.fn() }
})

vi.mock('@/lib/guards/guardFile', () => ({
  GuardFileExistsError: GuardFileExistsErrorMock,
  loadGuardFiles: loadGuardFilesMock,
}))

const anchor: GuardAnchor = {
  toolName: 'fs_delete',
  input: { path: '/System/etc', force: true },
}

function renderDialog(overrides: Partial<ComponentProps<typeof GuardReviewDialog>> = {}) {
  const onOpenChange = vi.fn()
  const onSaved = vi.fn()
  const utils = render(
    <GuardReviewDialog
      open
      onOpenChange={onOpenChange}
      anchor={anchor}
      complaint="stop deleting system files"
      onSaved={onSaved}
      {...overrides}
    />
  )
  return { ...utils, onOpenChange, onSaved }
}

describe('GuardReviewDialog', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    loadGuardFilesMock.mockResolvedValue([])
  })

  it('pre-fills tool, field, pattern, and reason from the anchor + complaint', () => {
    renderDialog()

    expect(screen.getByLabelText('Tool')).toHaveValue('fs_delete')
    expect(screen.getByLabelText('Field')).toHaveValue('path')
    expect(screen.getByLabelText('Pattern (regex)')).toHaveValue('/System/etc')
    expect(screen.getByLabelText('Reason')).toHaveValue('stop deleting system files')
  })

  it('disables Save and shows an inline error when a required field is cleared', () => {
    renderDialog()

    fireEvent.change(screen.getByLabelText('Reason'), { target: { value: '' } })

    expect(screen.getByText('Reason is required')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Save guard' })).toBeDisabled()
  })

  it('disables Save and shows an inline error for an invalid regex pattern', () => {
    renderDialog()

    fireEvent.change(screen.getByLabelText('Pattern (regex)'), {
      target: { value: '(unclosed' },
    })

    expect(screen.getByText(/invalid regex/i)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Save guard' })).toBeDisabled()
  })

  it('re-derives the suggested pattern when switching to another known field', () => {
    renderDialog()

    fireEvent.change(screen.getByLabelText('Field'), { target: { value: 'force' } })

    expect(screen.getByLabelText('Pattern (regex)')).toHaveValue('true')
  })

  it('saves globally by default when there is no project, and closes on success', async () => {
    registerGuardMock.mockResolvedValue({
      tool: 'fs_delete',
      field: 'path',
      pattern: '/System/etc',
      action: 'block',
      scope: 'global',
      reason: 'stop deleting system files',
      createdAt: '2026-08-26T00:00:00.000Z',
    })

    const { onOpenChange, onSaved } = renderDialog()
    fireEvent.click(screen.getByRole('button', { name: 'Save guard' }))

    await waitFor(() => expect(registerGuardMock).toHaveBeenCalledTimes(1))
    expect(registerGuardMock).toHaveBeenCalledWith({
      tool: 'fs_delete',
      field: 'path',
      pattern: '/System/etc',
      reason: 'stop deleting system files',
      scope: 'global',
      projectId: undefined,
    })
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it('offers an explicit project/global scope choice when a project is given, defaulting to project', async () => {
    registerGuardMock.mockResolvedValue({})
    renderDialog({ projectId: 'proj-1', projectName: 'My Project' })

    expect(screen.getByLabelText(/This project \(My Project\)/)).toBeChecked()

    fireEvent.click(screen.getByRole('button', { name: 'Save guard' }))
    await waitFor(() => expect(registerGuardMock).toHaveBeenCalledTimes(1))
    expect(registerGuardMock).toHaveBeenCalledWith(
      expect.objectContaining({ scope: 'project', projectId: 'proj-1' })
    )
  })

  it('switches to global when explicitly chosen even with a project available', async () => {
    registerGuardMock.mockResolvedValue({})
    renderDialog({ projectId: 'proj-1', projectName: 'My Project' })

    fireEvent.click(screen.getByLabelText('Global (all projects)'))
    fireEvent.click(screen.getByRole('button', { name: 'Save guard' }))

    await waitFor(() => expect(registerGuardMock).toHaveBeenCalledTimes(1))
    expect(registerGuardMock).toHaveBeenCalledWith(
      expect.objectContaining({ scope: 'global', projectId: undefined })
    )
  })

  it('requires an explicit overwrite confirm when a same-name guard already exists', async () => {
    registerGuardMock.mockRejectedValueOnce(
      new GuardFileExistsErrorMock('/mock/jan/data/guards/global/fs-delete-path.md')
    )
    loadGuardFilesMock.mockResolvedValue([
      {
        tool: 'fs_delete',
        field: 'path',
        pattern: 'old-pattern',
        action: 'block',
        scope: 'global',
        reason: 'old reason',
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    ])

    renderDialog()
    fireEvent.click(screen.getByRole('button', { name: 'Save guard' }))

    expect(await screen.findByText('A guard for this already exists')).toBeInTheDocument()
    expect(screen.getByText('old-pattern')).toBeInTheDocument()
    expect(screen.getByText('old reason')).toBeInTheDocument()
    // Still just the one attempt - overwrite has not been confirmed yet.
    expect(registerGuardMock).toHaveBeenCalledTimes(1)

    registerGuardMock.mockResolvedValueOnce({})
    fireEvent.click(screen.getByRole('button', { name: 'Overwrite' }))

    await waitFor(() => expect(registerGuardMock).toHaveBeenCalledTimes(2))
    expect(registerGuardMock).toHaveBeenLastCalledWith(expect.anything(), { overwrite: true })
  })

  it('returns to the edit view on Back without writing anything', async () => {
    registerGuardMock.mockRejectedValueOnce(
      new GuardFileExistsErrorMock('/mock/jan/data/guards/global/fs-delete-path.md')
    )
    loadGuardFilesMock.mockResolvedValue([])

    renderDialog()
    fireEvent.click(screen.getByRole('button', { name: 'Save guard' }))
    expect(await screen.findByText('A guard for this already exists')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Back' }))

    expect(screen.getByText('Create a hard guard')).toBeInTheDocument()
    expect(registerGuardMock).toHaveBeenCalledTimes(1)
  })

  it('shows an inline error and stays open when the write fails for another reason', async () => {
    registerGuardMock.mockRejectedValue(new Error('disk is full'))

    const { onOpenChange } = renderDialog()
    fireEvent.click(screen.getByRole('button', { name: 'Save guard' }))

    expect(await screen.findByText('disk is full')).toBeInTheDocument()
    expect(onOpenChange).not.toHaveBeenCalled()
  })

  it('cancels without registering a guard', () => {
    const { onOpenChange } = renderDialog()

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))

    expect(onOpenChange).toHaveBeenCalledWith(false)
    expect(registerGuardMock).not.toHaveBeenCalled()
  })
})
