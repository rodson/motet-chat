// @vitest-environment jsdom
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ChatSummary } from '@/lib/history'
import { Chat } from './chat'

const { fetchMock, sendMessageMock } = vi.hoisted(() => ({ fetchMock: vi.fn(), sendMessageMock: vi.fn() }))

vi.mock('@ai-sdk/react', () => ({
  useChat: () => ({
    messages: [],
    sendMessage: sendMessageMock,
    setMessages: vi.fn(),
    status: 'ready',
    stop: vi.fn(),
    clearError: vi.fn(),
    error: undefined,
  }),
}))

const history: ChatSummary[] = [
  { id: 'c1', title: 'First topic', createdAt: 1, updatedAt: Date.now(), messageCount: 2 },
]

const response = (body: unknown) => ({ ok: true, json: async () => body }) as Response

beforeEach(() => {
  fetchMock.mockReset()
  sendMessageMock.mockReset()
  fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
    if (url === '/api/models') return response({ available: ['deepseek-flash'], webSearch: false })
    if (url === '/api/chats') return response(history)
    if (url.startsWith('/api/chats/') && init?.method === 'DELETE') return response({})
    return response({})
  })
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

const deleteCalls = () => fetchMock.mock.calls.filter(([, init]) => init?.method === 'DELETE')

describe('Chat delete confirmation', () => {
  it('opens the dialog from the sidebar, cancels without a request, then deletes', async () => {
    const user = userEvent.setup()
    render(<Chat />)
    await screen.findByText('First topic')

    await user.click(screen.getByRole('button', { name: 'Delete First topic' }))
    expect(screen.getByRole('dialog')).toHaveAttribute('aria-modal', 'true')
    expect(screen.getByRole('dialog')).toHaveTextContent(/First topic/)

    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(deleteCalls()).toHaveLength(0)

    await user.click(screen.getByRole('button', { name: 'Delete First topic' }))
    await user.click(screen.getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(deleteCalls()).toEqual([['/api/chats/c1', { method: 'DELETE' }]]))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('opens the mobile history drawer as a library dialog and closes on Escape', async () => {
    const user = userEvent.setup()
    render(<Chat />)
    await screen.findByText('First topic')

    await user.click(screen.getByRole('button', { name: 'Toggle history' }))
    const dialog = await screen.findByRole('dialog', { name: 'Conversation history' })
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    expect(within(dialog).getByRole('button', { name: 'Delete First topic' })).toBeInTheDocument()

    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Conversation history' })).toBeNull())
  })

  it('shows only the two mode chips the library offers', () => {
    render(<Chat />)

    expect(screen.queryByRole('button', { name: 'Deep search' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Think' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Search' })).toBeInTheDocument()
  })

  it('shows the gated model selector inside the composer, with no Enter hint', async () => {
    render(<Chat />)

    const user = userEvent.setup()
    const trigger = await screen.findByRole('button', { name: /DeepSeek Flash/ })
    expect(document.querySelector('.motet-chat-composer')).toContainElement(trigger)
    expect(screen.queryByText('↵ Send')).toBeNull()

    await user.click(trigger)
    await screen.findByText('1 available')
    const options = screen.getAllByRole('option')
    expect(options).toHaveLength(7)
    expect(options[0]).toHaveTextContent('DeepSeek Flash')
    expect(options.slice(1).every((option) => option.getAttribute('aria-disabled') === 'true')).toBe(true)
  })

  it('disables the selector while availability loads', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url === '/api/models') return new Promise<Response>(() => {})
      return response(url === '/api/chats' ? history : {})
    })
    render(<Chat />)
    expect(await screen.findByRole('button', { name: /DeepSeek Flash/ })).toBeDisabled()
  })

  it('tells the reader no model is configured', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url === '/api/models') return response({ available: [], webSearch: false })
      return response(url === '/api/chats' ? history : {})
    })
    render(<Chat />)
    expect(await screen.findByRole('button', { name: 'No models configured' })).toBeDisabled()
    expect(screen.queryByRole('button', { name: /DeepSeek Flash/ })).toBeNull()
  })

  it('disables sending until a configured model is available', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url === '/api/models') return response({ available: [], webSearch: false })
      return response(url === '/api/chats' ? history : {})
    })
    const user = userEvent.setup()
    render(<Chat />)
    await screen.findByRole('button', { name: 'No models configured' })

    await user.type(screen.getByRole('textbox'), 'hello')
    expect(screen.getByRole('button', { name: 'Send message' })).toBeDisabled()
    await user.keyboard('{Enter}')
    expect(sendMessageMock).not.toHaveBeenCalled()
  })

  it('disables Search through disabledModes', async () => {
    const user = userEvent.setup()
    render(<Chat />)

    const search = screen.getByRole('button', { name: 'Search' })
    expect(search).toBeDisabled()
    await user.click(search)
    expect(search).toHaveAttribute('aria-pressed', 'false')

    const think = screen.getByRole('button', { name: 'Think' })
    expect(think).toHaveAttribute('aria-pressed', 'true')
    await user.click(think)
    expect(think).toHaveAttribute('aria-pressed', 'false')
  })

  it('keeps Search on when switching to another model', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url === '/api/models') return response({ available: ['deepseek-flash', 'kimi-k3'], webSearch: true })
      return response(url === '/api/chats' ? history : {})
    })
    const user = userEvent.setup()
    render(<Chat />)
    const trigger = await screen.findByRole('button', { name: /DeepSeek Flash/ })

    const search = screen.getByRole('button', { name: 'Search' })
    await user.click(search)
    expect(search).toHaveAttribute('aria-pressed', 'true')

    await user.click(trigger)
    await user.click(screen.getByRole('option', { name: /Kimi K3/ }))
    expect(screen.getByRole('button', { name: /Kimi K3/ })).toBeInTheDocument()
    expect(search).toHaveAttribute('aria-pressed', 'true')

    await user.type(screen.getByRole('textbox'), 'hello{Enter}')
    expect(sendMessageMock).toHaveBeenCalledWith(
      { text: 'hello' },
      expect.objectContaining({ body: expect.objectContaining({ model: 'kimi-k3', web: true }) }),
    )
  })

  it('closes on Escape without deleting', async () => {
    const user = userEvent.setup()
    render(<Chat />)
    await screen.findByText('First topic')

    await user.click(screen.getByRole('button', { name: 'Delete First topic' }))
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    await user.keyboard('{Escape}')

    expect(screen.queryByRole('dialog')).toBeNull()
    expect(deleteCalls()).toHaveLength(0)
  })
})
