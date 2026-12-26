import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const find = vi.fn()
const remove = vi.fn()
let online = true
vi.mock('../../src/trash/unusedImages', () => ({ findUnusedImages: (...a: unknown[]) => find(...a), removeUnusedImages: (...a: unknown[]) => remove(...a) }))
vi.mock('../../src/sync/index', () => ({ isOnline: () => online }))
vi.mock('../../src/notes/pagesStore', () => ({ usePagesStore: { getState: () => ({ ctx: () => 'ctx' }) } }))
import { UnusedPictures } from '../../src/account/UnusedPictures'

const click = (name: string) => userEvent.click(screen.getByRole('button', { name }))
beforeEach(() => { online = true; find.mockReset(); remove.mockReset() })
afterEach(cleanup)

it('asks with the number and size, and removes only after a yes', async () => {
  const list = [{ bytes: 900_000 }, { bytes: 600_000 }]
  find.mockResolvedValue(list)
  remove.mockResolvedValue(2)
  render(<UnusedPictures />)
  await click('Find unused pictures')
  expect(await screen.findByRole('heading', { name: 'Remove 2 pictures (1.5 MB)?' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Keep' })).toHaveFocus()
  await click('Keep')
  expect(remove).not.toHaveBeenCalled()
  await click('Find unused pictures')
  await click('Remove')
  expect(remove).toHaveBeenCalledWith('ctx', list)
  expect(await screen.findByText('Removed 2 pictures.')).toBeInTheDocument()
})
it('says when there are none, when offline, and when it failed', async () => {
  find.mockResolvedValueOnce([])
  render(<UnusedPictures />)
  await click('Find unused pictures')
  expect(await screen.findByText('There are no unused pictures.')).toBeInTheDocument()
  online = false
  await click('Find unused pictures')
  expect(screen.getByRole('alert')).toHaveTextContent('You are offline.')
  expect(find).toHaveBeenCalledTimes(1)
  online = true
  vi.spyOn(console, 'error').mockImplementation(() => {})
  find.mockRejectedValueOnce(new Error('x'))
  await click('Find unused pictures')
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not look')
})
