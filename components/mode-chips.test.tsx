// @vitest-environment jsdom
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { ModeChips } from './mode-chips'

const modes = { think: true, web: false }

describe('ModeChips', () => {
  it('shows the two chips with their pressed state', () => {
    render(<ModeChips modes={modes} onModesChange={() => {}} webAllowed />)
    expect(screen.getByRole('button', { name: 'Think' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'Search' })).toHaveAttribute('aria-pressed', 'false')
  })

  it('reports the Think toggle', async () => {
    const user = userEvent.setup()
    const onModesChange = vi.fn()
    render(<ModeChips modes={modes} onModesChange={onModesChange} webAllowed />)
    await user.click(screen.getByRole('button', { name: 'Think' }))
    expect(onModesChange).toHaveBeenCalledWith({ think: false, web: false })
  })

  it('reports the Search toggle when web search is allowed', async () => {
    const user = userEvent.setup()
    const onModesChange = vi.fn()
    render(<ModeChips modes={modes} onModesChange={onModesChange} webAllowed />)
    await user.click(screen.getByRole('button', { name: 'Search' }))
    expect(onModesChange).toHaveBeenCalledWith({ think: true, web: true })
  })

  it('disables Search when web search is unavailable', async () => {
    const user = userEvent.setup()
    const onModesChange = vi.fn()
    render(<ModeChips modes={{ think: true, web: true }} onModesChange={onModesChange} webAllowed={false} />)
    const search = screen.getByRole('button', { name: 'Search' })
    expect(search).toBeDisabled()
    expect(search).toHaveAttribute('aria-pressed', 'true')
    await user.click(search)
    expect(onModesChange).not.toHaveBeenCalled()
  })
})
