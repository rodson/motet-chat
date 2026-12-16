// @vitest-environment jsdom
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Chat } from './chat'

const { followMock, optionsMock, sendMessageMock, setMessagesMock, fetchMock } = vi.hoisted(() => ({
  followMock: vi.fn(),
  optionsMock: vi.fn(),
  sendMessageMock: vi.fn(),
  setMessagesMock: vi.fn(),
  fetchMock: vi.fn(),
}))

// jsdom has no layout, so observe the hook's options and follow() calls instead of scrollTop.
vi.mock('motet-ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('motet-ui')>()),
  useStickyScroll: (options?: unknown) => {
    optionsMock(options)
    return { ref: { current: null }, follow: followMock }
  },
}))

vi.mock('@ai-sdk/react', () => ({
  useChat: () => ({
    messages: [],
    sendMessage: sendMessageMock,
    setMessages: setMessagesMock,
    status: 'ready',
    stop: vi.fn(),
    clearError: vi.fn(),
    error: undefined,
  }),
}))

const response = (body: unknown) => ({ ok: true, json: async () => body }) as Response
const history = [{ id: 'c1', title: 'First topic', createdAt: 1, updatedAt: Date.now(), messageCount: 2 }]

beforeEach(() => {
  followMock.mockReset()
  optionsMock.mockReset()
  sendMessageMock.mockReset()
  setMessagesMock.mockReset()
  fetchMock.mockReset()
  fetchMock.mockImplementation(async (url: string) => {
    if (url === '/api/models') return response({ available: ['deepseek-flash'], webSearch: false })
    if (url === '/api/chats') return response(history)
    if (url === '/api/chats/c1') return response({ messages: [] })
    return response({})
  })
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('thread follow', () => {
  it('hands changing thread values to the hook and forces the bottom on a new turn', async () => {
    const user = userEvent.setup()
    render(<Chat />)
    await waitFor(() => expect(screen.getByRole('button', { name: /DeepSeek Flash/ })).toBeEnabled())
    expect(optionsMock).toHaveBeenLastCalledWith({ deps: [[], 'ready', undefined] })
    expect(followMock).not.toHaveBeenCalledWith()

    await user.type(screen.getByRole('textbox'), 'hello{Enter}')
    expect(sendMessageMock).toHaveBeenCalled()
    expect(followMock).toHaveBeenCalledWith(true)
  })

  it('forces the bottom after restoring a conversation', async () => {
    const user = userEvent.setup()
    render(<Chat />)
    await screen.findByText('First topic')
    followMock.mockClear()

    await user.click(screen.getByRole('button', { name: 'First topic' }))
    await waitFor(() => expect(setMessagesMock).toHaveBeenCalledWith([]))
    expect(followMock).toHaveBeenCalledWith(true)
  })
})
