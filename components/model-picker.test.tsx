// @vitest-environment jsdom
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { ModelPicker } from './model-picker'

describe('ModelPicker', () => {
  it('shows every model but only lets the reader choose the configured ones', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    render(<ModelPicker available={['deepseek-flash', 'kimi-k3']} value="deepseek-flash" onChange={onChange} />)

    await user.click(screen.getByRole('button', { name: /DeepSeek Flash/ }))
    const options = await screen.findAllByRole('option')
    expect(options).toHaveLength(7)
    expect(options.filter((option) => option.getAttribute('aria-disabled') === 'true')).toHaveLength(5)

    await user.click(screen.getByRole('option', { name: /Kimi K3/ }))
    expect(onChange).toHaveBeenCalledWith('kimi-k3')
  })

  it('does not let a disabled model be chosen', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    render(<ModelPicker available={['deepseek-flash']} value="deepseek-flash" onChange={onChange} />)

    await user.click(screen.getByRole('button', { name: /DeepSeek Flash/ }))
    await user.click(screen.getByRole('option', { name: /Kimi K3/ }))
    expect(onChange).not.toHaveBeenCalled()
  })

  it('disables the picker while availability loads', () => {
    render(<ModelPicker available={null} value="" onChange={() => {}} />)
    expect(screen.getByRole('button', { name: /Select model/ })).toBeDisabled()
  })

  it('tells the reader no model is configured', () => {
    render(<ModelPicker available={[]} value="" onChange={() => {}} />)
    expect(screen.getByRole('button', { name: '未配置模型' })).toBeDisabled()
    expect(screen.queryByRole('button', { name: /Select model/ })).toBeNull()
  })
})
