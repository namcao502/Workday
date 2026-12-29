import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { GroupTrees } from './GroupTrees.js'

afterEach(cleanup)

it('a group heading is a button that collapses and expands its tree', () => {
  render(
    <GroupTrees
      view="files"
      tabId="MDP-1"
      groups={[{ id: 'docs', label: 'docs', paths: ['plan.md'], error: null }]}
      selected={null}
      onSelect={() => undefined}
      defaultOpen
    />,
  )
  const heading = screen.getByRole('button', { name: 'docs' })
  expect(heading).toHaveAttribute('aria-expanded', 'true')
  expect(screen.getByRole('button', { name: /plan\.md/ })).toBeInTheDocument()
  fireEvent.click(heading)
  expect(heading).toHaveAttribute('aria-expanded', 'false')
  expect(screen.queryByRole('button', { name: /plan\.md/ })).not.toBeInTheDocument()
})

it('one filter covers every group: those without a match go, and a folded one opens', async () => {
  const onSelect = vi.fn()
  render(
    <GroupTrees
      view="files"
      tabId="MDP-2"
      groups={[
        { id: 'docs', label: 'docs', paths: ['plan.md'], error: null },
        { id: 'be', label: 'BE', paths: ['src/Guide.cs', 'src/other.cs'], error: null },
      ]}
      selected={null}
      onSelect={onSelect}
      defaultOpen
    />,
  )
  fireEvent.click(screen.getByRole('button', { name: 'BE' }))
  const box = screen.getByRole('searchbox')
  fireEvent.change(box, { target: { value: 'GUIDE' } })
  expect(await screen.findByRole('button', { name: 'src/Guide.cs' })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'docs' })).toBeNull()
  fireEvent.keyDown(box, { key: 'Enter' })
  expect(onSelect).toHaveBeenCalledWith({ group: 'be', path: 'src/Guide.cs' })
})
