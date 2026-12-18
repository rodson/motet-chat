// @vitest-environment jsdom
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ChatSummary } from '@/lib/history'
import { MAX_FILE_BYTES } from '@/lib/attachments'
import { Chat } from './chat'

const {
  fetchMock,
  sendMessageMock,
  addToolApprovalResponseMock,
  addToolOutputMock,
  messagesMock,
  useChatOptionsMock,
} = vi.hoisted(() => ({
  fetchMock: vi.fn(),
  sendMessageMock: vi.fn(),
  addToolApprovalResponseMock: vi.fn(),
  addToolOutputMock: vi.fn(),
  messagesMock: { current: [] as unknown[] },
  useChatOptionsMock: { current: undefined as unknown },
}))

vi.mock('@ai-sdk/react', () => ({
  useChat: (options?: unknown) => {
    useChatOptionsMock.current = options
    return {
      messages: messagesMock.current,
      sendMessage: sendMessageMock,
      addToolApprovalResponse: addToolApprovalResponseMock,
      addToolOutput: addToolOutputMock,
      setMessages: vi.fn(),
      status: 'ready',
      stop: vi.fn(),
      clearError: vi.fn(),
      error: undefined,
    }
  },
}))

vi.mock('motet-ui', async (importOriginal) => {
  const actual = await importOriginal<typeof import('motet-ui')>()
  return {
    ...actual,
    FilePreviewPane: (props: Record<string, unknown>) => (
      <div data-testid="preview-pane-wrapper" data-has-renderer={String(typeof props.renderPreview === 'function')}>
        <actual.FilePreviewPane {...(props as Parameters<typeof actual.FilePreviewPane>[0])} />
      </div>
    ),
  }
})

// The real PDF renderer pulls in pdfjs-dist, which needs browser workers;
// these tests only care that the pane receives the host dispatcher.
vi.mock('@/components/pdf-preview', () => ({
  PdfPreviewBody: () => <div data-testid="pdf-body" />,
}))

const urlChatId = '11111111-1111-4111-8111-111111111111'

const history: ChatSummary[] = [
  { id: 'c1', title: 'First topic', createdAt: 1, updatedAt: Date.now(), messageCount: 2 },
  { id: urlChatId, title: 'From URL', createdAt: 2, updatedAt: Date.now(), messageCount: 1 },
]

const response = (body: unknown) => ({ ok: true, json: async () => body }) as Response

beforeEach(() => {
  window.history.replaceState(null, '', '/')
  messagesMock.current = []
  useChatOptionsMock.current = undefined
  fetchMock.mockReset()
  sendMessageMock.mockReset()
  addToolApprovalResponseMock.mockReset()
  addToolOutputMock.mockReset()
  fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
    if (url === '/api/models') return response({ available: ['deepseek-flash'], webSearch: false })
    if (url === '/api/chats') return response(history)
    if (url.startsWith('/api/chats/') && init?.method === 'DELETE') return response({})
    if (url.startsWith('/api/chats/')) return response({ messages: [] })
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

  it('refreshes the sidebar after deleting the open conversation', async () => {
    window.history.replaceState(null, '', `/?chat=${urlChatId}`)
    let deleted = false
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/api/models') return response({ available: ['deepseek-flash'], webSearch: false })
      if (url === '/api/chats') return response(deleted ? history.filter((chat) => chat.id !== urlChatId) : history)
      if (url === `/api/chats/${urlChatId}`) {
        if (init?.method === 'DELETE') {
          deleted = true
          return response({ ok: true })
        }
        return response({ messages: [], workspace: [], plan: [] })
      }
      return response({})
    })
    const user = userEvent.setup()
    render(<Chat />)

    await waitFor(() => expect(screen.getByRole('button', { name: 'From URL' })).toHaveAttribute('aria-current', 'true'))
    await user.click(screen.getByRole('button', { name: 'Delete From URL' }))
    await user.click(screen.getByRole('button', { name: 'Delete' }))

    await waitFor(() => expect(fetchMock.mock.calls.filter(([url]) => url === '/api/chats').length).toBeGreaterThan(1))
    expect(screen.queryByRole('button', { name: 'Delete From URL' })).toBeNull()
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

describe('Composer control order', () => {
  it('keeps an icon-only attach button first, with spacing only and no dividers', async () => {
    const { container } = render(<Chat />)
    await screen.findByRole('button', { name: /DeepSeek Flash/ })

    const attach = screen.getByRole('button', { name: 'Attach files' })
    expect(attach).toHaveTextContent('')
    expect(attach.className).toContain('w-8')
    expect(container.querySelectorAll('[data-mt-composer-divider]')).toHaveLength(0)
    expect(container.querySelector('.motet-chat-composer')).not.toHaveAttribute('attachlabel')

    const picker = screen.getByRole('button', { name: /DeepSeek Flash/ })
    const think = screen.getByRole('button', { name: 'Think' })
    expect(attach.compareDocumentPosition(picker) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(picker.compareDocumentPosition(think) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })
})

describe('Chat URL state', () => {
  it('restores the conversation named in the URL on load', async () => {
    window.history.replaceState(null, '', `/?chat=${urlChatId}`)
    render(<Chat />)

    await waitFor(() => expect(fetchMock.mock.calls.some(([url]) => url === `/api/chats/${urlChatId}`)).toBe(true))
    expect(screen.getByRole('button', { name: 'From URL' })).toHaveAttribute('aria-current', 'true')
    expect(window.location.search).toBe(`?chat=${urlChatId}`)
  })

  it('clears an invalid chat id from the URL', async () => {
    window.history.replaceState(null, '', '/?chat=not-a-uuid')
    render(<Chat />)

    await waitFor(() => expect(window.location.search).toBe(''))
    expect(fetchMock.mock.calls.some(([url]) => url.startsWith('/api/chats/not-a-uuid'))).toBe(false)
  })

  it('writes the id when switching and clears it on a new chat', async () => {
    const user = userEvent.setup()
    render(<Chat />)
    await screen.findByText('From URL')

    await user.click(screen.getByRole('button', { name: 'From URL' }))
    await waitFor(() => expect(window.location.search).toBe(`?chat=${urlChatId}`))

    await user.click(screen.getByRole('button', { name: 'New chat' }))
    expect(window.location.search).toBe('')
  })

  it('writes the new chat id on the first send', async () => {
    const user = userEvent.setup()
    render(<Chat />)
    await screen.findByRole('button', { name: /DeepSeek Flash/ })

    await user.type(screen.getByRole('textbox'), 'hello{Enter}')
    await waitFor(() => expect(window.location.search).toMatch(/^\?chat=[0-9a-f-]{36}$/))
  })

  it('follows a browser back navigation', async () => {
    const user = userEvent.setup()
    render(<Chat />)
    await screen.findByText('From URL')

    await user.click(screen.getByRole('button', { name: 'From URL' }))
    await waitFor(() => expect(window.location.search).toBe(`?chat=${urlChatId}`))

    window.history.replaceState(null, '', '/')
    window.dispatchEvent(new PopStateEvent('popstate'))
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'From URL' })).not.toHaveAttribute('aria-current', 'true'),
    )
  })
})

describe('File preview panel', () => {
  it('opens composer attachments as tabs and closes them', async () => {
    const user = userEvent.setup()
    const { container } = render(<Chat />)
    await screen.findByRole('button', { name: /DeepSeek Flash/ })

    await user.upload(container.querySelector('input[type="file"]') as HTMLInputElement, [
      new File(['pdf'], 'report.pdf', { type: 'application/pdf' }),
      new File(['hello'], 'notes.txt', { type: 'text/plain' }),
    ])
    await user.click(await screen.findByRole('button', { name: 'Open report.pdf' }))
    expect(screen.getAllByRole('tab')).toHaveLength(1)
    expect(screen.getByTestId('pdf-body')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Open notes.txt' }))
    expect(screen.getAllByRole('tab')).toHaveLength(2)
    expect(screen.getByRole('tab', { name: 'notes.txt' })).toHaveAttribute('aria-selected', 'true')

    await user.click(screen.getByRole('button', { name: 'Close notes.txt' }))
    expect(screen.getAllByRole('tab')).toHaveLength(1)

    expect(screen.queryByRole('button', { name: 'Close preview panel' })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Hide file preview' }))
    expect(screen.queryByRole('tabpanel')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Show file preview' }))
    expect(screen.getAllByRole('tab')).toHaveLength(1)
  })

  it('resizes the pane with the separator, keyboard and pointer', async () => {
    const user = userEvent.setup()
    const { container } = render(<Chat />)
    await screen.findByRole('button', { name: /DeepSeek Flash/ })

    await user.upload(container.querySelector('input[type="file"]') as HTMLInputElement,
      new File(['pdf'], 'report.pdf', { type: 'application/pdf' }))
    await user.click(await screen.findByRole('button', { name: 'Open report.pdf' }))

    const separator = screen.getByRole('separator', { name: 'Resize file preview' })
    expect(separator).toHaveAttribute('aria-orientation', 'vertical')
    expect(separator).toHaveAttribute('aria-valuenow', '45')

    fireEvent.keyDown(separator, { key: 'ArrowLeft' })
    expect(separator).toHaveAttribute('aria-valuenow', '47')
    fireEvent.keyDown(separator, { key: 'ArrowRight' })
    expect(separator).toHaveAttribute('aria-valuenow', '45')

    fireEvent.pointerDown(separator, { clientX: 1000, pointerId: 1 })
    fireEvent.pointerMove(separator, { clientX: 900, pointerId: 1 })
    fireEvent.pointerUp(separator, { clientX: 900, pointerId: 1 })
    expect(separator).toHaveAttribute('aria-valuenow', '55')

    await user.click(screen.getByRole('button', { name: 'Hide file preview' }))
    expect(screen.queryByRole('separator')).toBeNull()
  })

  it('gives the resize handle a hover, focus and drag highlight', async () => {
    const user = userEvent.setup()
    const { container } = render(<Chat />)
    await user.upload(container.querySelector('input[type="file"]') as HTMLInputElement,
      new File(['pdf'], 'report.pdf', { type: 'application/pdf' }))
    await user.click(await screen.findByRole('button', { name: 'Open report.pdf' }))

    const separator = screen.getByRole('separator', { name: 'Resize file preview' })
    expect(separator).toHaveClass('group')
    const [line] = Array.from(separator.children)
    const [grip] = Array.from(line.children)
    for (const state of ['group-hover', 'group-focus-visible', 'group-active']) {
      expect(line).toHaveClass(`${state}:bg-[var(--mt-border-strong)]`)
      expect(grip).toHaveClass(`${state}:opacity-70`)
    }
    expect(line).toHaveClass('transition-colors', '[@media(hover:none)]:bg-[var(--mt-border-strong)]')
    expect(grip).toHaveClass('opacity-0', 'transition-opacity', '[@media(hover:none)]:opacity-70')
  })

  it('opens a file part from an earlier message', async () => {
    const user = userEvent.setup()
    messagesMock.current = [{
      id: 'm1',
      role: 'user',
      parts: [{
        type: 'file',
        mediaType: 'application/pdf',
        filename: 'report.pdf',
        url: 'data:application/pdf;base64,AAAA',
      }],
    }]
    render(<Chat />)

    await user.click(screen.getByRole('button', { name: 'Open report.pdf' }))
    expect(screen.getByRole('tab', { name: 'report.pdf' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('tabpanel')).toContainElement(screen.getByTestId('pdf-body'))
  })
})

describe('Chat loading and welcome', () => {
  const deferredChat = () => {
    let resolveChat: ((value: Response) => void) | undefined
    fetchMock.mockImplementation(async (url: string) => {
      if (url === '/api/models') return response({ available: ['deepseek-flash'], webSearch: false })
      if (url === '/api/chats') return response(history)
      if (url === `/api/chats/${urlChatId}`) {
        return new Promise<Response>((resolve) => { resolveChat = resolve })
      }
      return response({})
    })
    return { resolve: (value: Response) => resolveChat?.(value) }
  }

  it('shows a loading placeholder instead of the welcome while restoring a URL chat', async () => {
    window.history.replaceState(null, '', `/?chat=${urlChatId}`)
    const chat = deferredChat()
    render(<Chat />)

    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Loading conversation…'))
    expect(screen.queryByText('How can I help you today?')).toBeNull()

    chat.resolve(response({ messages: [] }))
    await waitFor(() => expect(screen.queryByRole('status')).toBeNull())
    // A restored conversation is not a new chat, even when it has no messages.
    expect(screen.queryByText('How can I help you today?')).toBeNull()
    expect(screen.getByRole('button', { name: 'From URL' })).toHaveAttribute('aria-current', 'true')
  })

  it('prerenders a new chat without any loading placeholder', () => {
    const html = renderToStaticMarkup(createElement(Chat))
    expect(html).not.toContain('Loading conversation…')
    expect(html).not.toContain('role="status"')
  })

  it('shows the animated welcome after hydration on a new chat', async () => {
    render(<Chat />)

    const heading = await screen.findByText('How can I help you today?')
    expect(heading.closest('.motet-chat-welcome')?.className).toContain('motet-animate-fade-in')
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('keeps the thread visible without a loader while switching from the sidebar', async () => {
    const user = userEvent.setup()
    const chat = deferredChat()
    render(<Chat />)
    await screen.findByText('From URL')

    await user.click(screen.getByRole('button', { name: 'From URL' }))
    await waitFor(() => expect(fetchMock.mock.calls.some(([url]) => url === `/api/chats/${urlChatId}`)).toBe(true))
    expect(screen.queryByRole('status')).toBeNull()
    expect(screen.queryByText('How can I help you today?')).toBeNull()

    chat.resolve(response({ messages: [] }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'From URL' })).toHaveAttribute('aria-current', 'true'))
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('does not show the loader on browser back/forward between conversations', async () => {
    const chat = deferredChat()
    render(<Chat />)
    await screen.findByText('From URL')

    window.history.replaceState(null, '', `/?chat=${urlChatId}`)
    window.dispatchEvent(new PopStateEvent('popstate'))
    await waitFor(() => expect(fetchMock.mock.calls.some(([url]) => url === `/api/chats/${urlChatId}`)).toBe(true))
    expect(screen.queryByRole('status')).toBeNull()

    chat.resolve(response({ messages: [] }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'From URL' })).toHaveAttribute('aria-current', 'true'))
  })
})

describe('Chat attachments', () => {
  const notes = () => new File(['hello'], 'notes.txt', { type: 'text/plain' })
  const fileInput = (container: HTMLElement) => container.querySelector('input[type="file"]') as HTMLInputElement

  it('previews images above colour-coded document chips', async () => {
    const user = userEvent.setup()
    const { container } = render(<Chat />)
    await screen.findByRole('button', { name: /DeepSeek Flash/ })

    await user.upload(fileInput(container), [
      new File(['png'], 'photo.png', { type: 'image/png' }),
      new File(['pdf'], 'report.pdf', { type: 'application/pdf' }),
    ])

    const thumbnail = await screen.findByRole('img', { name: 'photo.png' })
    expect(thumbnail.getAttribute('src')).toMatch(/^data:image\/png/)
    const label = screen.getByText('report.pdf')
    expect(thumbnail.compareDocumentPosition(label) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(document.querySelector('[data-mt-file-kind="pdf"]')).not.toBeNull()
    expect(screen.queryByText('application/pdf')).toBeNull()
  })

  it('shows only a capped file name in the attachment row', async () => {
    const user = userEvent.setup()
    const { container } = render(<Chat />)
    await screen.findByRole('button', { name: /DeepSeek Flash/ })
    const longName = 'a-very-long-report-name-that-would-otherwise-fill-the-composer-2026.pdf'

    await user.upload(fileInput(container), new File(['x'], longName, { type: 'application/pdf' }))
    const label = await screen.findByText(longName)
    expect(container.querySelector('[data-mt-attachment-chip]')?.className).toContain('max-w-[240px]')
    expect(label).toHaveAttribute('title', longName)
    expect(screen.queryByText('1 B')).toBeNull()
    expect(screen.queryByText('application/pdf')).toBeNull()
  })

  it('sends selected files with the message', async () => {
    const user = userEvent.setup()
    const { container } = render(<Chat />)
    await screen.findByRole('button', { name: /DeepSeek Flash/ })

    await user.upload(fileInput(container), notes())
    expect(await screen.findByText('notes.txt')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Remove notes.txt' })).toBeInTheDocument()

    await user.type(screen.getByRole('textbox'), 'summarize{Enter}')
    expect(sendMessageMock).toHaveBeenCalledWith(
      {
        text: 'summarize',
        files: [{
          type: 'file',
          mediaType: 'text/plain',
          filename: 'notes.txt',
          url: expect.stringMatching(/^data:/),
        }],
      },
      expect.objectContaining({ body: expect.objectContaining({ model: 'deepseek-flash' }) }),
    )
    await waitFor(() => expect(screen.queryByText('notes.txt')).toBeNull())
  })

  it('removes a pending attachment', async () => {
    const user = userEvent.setup()
    const { container } = render(<Chat />)
    await screen.findByRole('button', { name: /DeepSeek Flash/ })

    await user.upload(fileInput(container), notes())
    expect(await screen.findByText('notes.txt')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Remove notes.txt' }))
    expect(screen.queryByText('notes.txt')).toBeNull()

    await user.type(screen.getByRole('textbox'), 'hello{Enter}')
    expect(sendMessageMock).toHaveBeenCalledWith(
      { text: 'hello' },
      expect.objectContaining({ body: expect.objectContaining({ model: 'deepseek-flash' }) }),
    )
  })

  it('refuses an oversized attachment', async () => {
    const user = userEvent.setup()
    const { container } = render(<Chat />)
    await screen.findByRole('button', { name: /DeepSeek Flash/ })

    const big = notes()
    Object.defineProperty(big, 'size', { value: MAX_FILE_BYTES + 1 })
    await user.upload(fileInput(container), big)

    await screen.findByRole('alert')
    expect(screen.getByRole('alert')).toHaveTextContent('Each file must be 10 MB or smaller.')
    expect(screen.queryByText('notes.txt')).toBeNull()

    await user.type(screen.getByRole('textbox'), 'hello{Enter}')
    expect(sendMessageMock.mock.calls[0]?.[0]).not.toHaveProperty('files')
  })

  it('clears attachments on a new chat', async () => {
    const user = userEvent.setup()
    const { container } = render(<Chat />)
    await screen.findByRole('button', { name: /DeepSeek Flash/ })

    await user.upload(fileInput(container), notes())
    expect(await screen.findByText('notes.txt')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'New chat' }))
    expect(screen.queryByText('notes.txt')).toBeNull()
  })

  it('clears attachments when restoring a chat', async () => {
    const user = userEvent.setup()
    const { container } = render(<Chat />)
    await screen.findByText('First topic')

    await user.upload(fileInput(container), notes())
    expect(await screen.findByText('notes.txt')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'First topic' }))
    await waitFor(() => expect(screen.queryByText('notes.txt')).toBeNull())
  })

  it('keeps both batches when two selections overlap', async () => {
    const user = userEvent.setup()
    const { container } = render(<Chat />)
    await screen.findByRole('button', { name: /DeepSeek Flash/ })

    const realRead = FileReader.prototype.readAsDataURL
    let releaseFirst!: () => void
    let reads = 0
    const spy = vi.spyOn(FileReader.prototype, 'readAsDataURL').mockImplementation(function (this: FileReader, blob: Blob) {
      reads += 1
      if (reads === 1) {
        releaseFirst = () => realRead.call(this, blob)
        return
      }
      realRead.call(this, blob)
    })

    try {
      await user.upload(fileInput(container), new File(['one'], 'one.txt', { type: 'text/plain' }))
      await user.upload(fileInput(container), new File(['two'], 'two.txt', { type: 'text/plain' }))

      releaseFirst()

      expect(await screen.findByText('one.txt')).toBeInTheDocument()
      expect(await screen.findByText('two.txt')).toBeInTheDocument()
    } finally {
      spy.mockRestore()
    }
  })

  it('enforces the file cap across overlapping selections', async () => {
    const user = userEvent.setup()
    const { container } = render(<Chat />)
    await screen.findByRole('button', { name: /DeepSeek Flash/ })

    const realRead = FileReader.prototype.readAsDataURL
    let releaseFirst!: () => void
    let deferred = false
    const spy = vi.spyOn(FileReader.prototype, 'readAsDataURL').mockImplementation(function (this: FileReader, blob: Blob) {
      if (!deferred) {
        deferred = true
        releaseFirst = () => realRead.call(this, blob)
        return
      }
      realRead.call(this, blob)
    })
    const batch = (prefix: string, count: number) =>
      Array.from({ length: count }, (_, index) => new File([prefix], `${prefix}${index + 1}.txt`, { type: 'text/plain' }))

    try {
      await user.upload(fileInput(container), batch('a', 4))
      await user.upload(fileInput(container), batch('b', 2))

      releaseFirst()

      expect(await screen.findByText('a1.txt')).toBeInTheDocument()
      await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('You can attach up to 5 files.'))
      expect(screen.queryByText('b1.txt')).toBeNull()
      expect(screen.queryByText('b2.txt')).toBeNull()
      expect(screen.getAllByRole('button', { name: /^Remove / })).toHaveLength(4)
    } finally {
      spy.mockRestore()
    }
  })

  it('clears an attachment error when removing a file', async () => {
    const user = userEvent.setup()
    const { container } = render(<Chat />)
    await screen.findByRole('button', { name: /DeepSeek Flash/ })

    const five = Array.from({ length: 5 }, (_, index) => new File(['x'], `${index + 1}.txt`, { type: 'text/plain' }))
    await user.upload(fileInput(container), five)
    expect(await screen.findAllByRole('button', { name: /^Remove / })).toHaveLength(5)

    await user.upload(fileInput(container), new File(['x'], '6.txt', { type: 'text/plain' }))
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('You can attach up to 5 files.'))

    await user.click(screen.getByRole('button', { name: 'Remove 1.txt' }))
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('does not send a files-only message', async () => {
    const user = userEvent.setup()
    const { container } = render(<Chat />)
    await screen.findByRole('button', { name: /DeepSeek Flash/ })

    await user.upload(fileInput(container), notes())
    expect(await screen.findByText('notes.txt')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Send message' })).toBeDisabled()

    await user.click(screen.getByRole('textbox'))
    await user.keyboard('{Enter}')
    expect(sendMessageMock).not.toHaveBeenCalled()
  })

  it('gives the preview pane the Office renderer', async () => {
    const user = userEvent.setup()
    messagesMock.current = [{
      id: 'm1',
      role: 'user',
      parts: [{
        type: 'file',
        mediaType: 'application/vnd.ms-excel',
        filename: '成绩表.xls',
        url: 'data:application/vnd.ms-excel;base64,QUJD',
      }],
    }]
    render(<Chat />)

    await user.click(await screen.findByRole('button', { name: 'Open 成绩表.xls' }))
    expect(await screen.findByTestId('preview-pane-wrapper')).toHaveAttribute('data-has-renderer', 'true')
  })
})

describe('Agent harness wiring', () => {
  const approval = (id: string, path: string, toolCallId: string) => ({
    type: 'tool-writeFile',
    toolCallId,
    state: 'approval-requested',
    input: { path, content: '# Report' },
    approval: { id },
  })
  const askUserPart = (question = 'Which format?') => ({
    type: 'tool-askUser',
    toolCallId: 'ask-1',
    state: 'input-available',
    input: { question },
  })
  const assistant = (...parts: unknown[]) => ({ id: 'a1', role: 'assistant', parts })
  const artifactPart = {
    type: 'tool-writeFile',
    toolCallId: 'write-1',
    state: 'output-available',
    input: { path: 'notes/report.md', content: '# Report' },
    output: {
      action: { type: 'write_file', path: 'notes/report.md' },
      diff: { before: '', after: '# Report' },
      artifact: { id: 'notes/report.md', name: 'report.md', mediaType: 'text/markdown', size: 9 },
    },
  }
  const bytes = (text: string, contentType: string) =>
    new Response(text, { headers: { 'content-type': contentType } })
  const autoContinue = () =>
    (useChatOptionsMock.current as { sendAutomaticallyWhen?: (options: { messages: unknown[] }) => boolean } | undefined)
      ?.sendAutomaticallyWhen

  it('asks before a write tool call and approves it', async () => {
    messagesMock.current = [assistant(approval('approval-1', 'notes/report.md', 'call-1'))]
    const user = userEvent.setup()
    render(<Chat />)

    const dialog = await screen.findByRole('dialog', { name: 'Approve tool call' })
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    expect(dialog).toHaveTextContent('writeFile')
    expect(dialog).toHaveTextContent('notes/report.md')
    expect(dialog.className).toContain('max-w-sm')
    expect(within(dialog).getByRole('button', { name: 'Deny' })).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Always allow' })).toBeInTheDocument()

    await user.click(within(dialog).getByRole('button', { name: 'Approve' }))
    expect(addToolApprovalResponseMock).toHaveBeenCalledWith({ id: 'approval-1', approved: true })
    expect(screen.queryByRole('dialog', { name: 'Approve tool call' })).toBeNull()
  })

  it('sends the Always allow reason only from that button', async () => {
    messagesMock.current = [assistant(
      approval('approval-1', 'notes/one.md', 'call-1'),
      approval('approval-2', 'notes/two.md', 'call-2'),
    )]
    const user = userEvent.setup()
    render(<Chat />)

    const first = await screen.findByRole('dialog', { name: 'Approve tool call' })
    expect(screen.getAllByRole('dialog')).toHaveLength(1)
    await user.click(within(first).getByRole('button', { name: 'Approve' }))
    expect(addToolApprovalResponseMock.mock.calls[0]?.[0]).toEqual({ id: 'approval-1', approved: true })
    expect(addToolApprovalResponseMock.mock.calls[0]?.[0]).not.toHaveProperty('reason')

    const second = await screen.findByRole('dialog', { name: 'Approve tool call' })
    expect(second).toHaveTextContent('notes/two.md')
    await user.click(within(second).getByRole('button', { name: 'Always allow' }))
    expect(addToolApprovalResponseMock.mock.calls[1]?.[0]).toEqual({
      id: 'approval-2',
      approved: true,
      reason: 'Always allow',
    })
  })

  it('denying or closing the dialog denies and keeps the conversation usable', async () => {
    messagesMock.current = [assistant(
      approval('approval-1', 'notes/one.md', 'call-1'),
      approval('approval-2', 'notes/two.md', 'call-2'),
      approval('approval-3', 'notes/three.md', 'call-3'),
    )]
    const user = userEvent.setup()
    render(<Chat />)

    await user.click(within(await screen.findByRole('dialog', { name: 'Approve tool call' }))
      .getByRole('button', { name: 'Deny' }))
    expect(addToolApprovalResponseMock.mock.calls[0]?.[0]).toEqual({
      id: 'approval-1',
      approved: false,
      reason: expect.stringMatching(/denied/i),
    })

    const second = await screen.findByRole('dialog', { name: 'Approve tool call' })
    expect(second).toHaveTextContent('notes/two.md')
    await user.keyboard('{Escape}')
    expect(addToolApprovalResponseMock.mock.calls[1]?.[0]).toEqual({
      id: 'approval-2',
      approved: false,
      reason: expect.stringMatching(/dismissed|denied/i),
    })

    const third = await screen.findByRole('dialog', { name: 'Approve tool call' })
    expect(third).toHaveTextContent('notes/three.md')
    fireEvent.mouseDown(third.parentElement as HTMLElement)
    expect(addToolApprovalResponseMock.mock.calls[2]?.[0]).toEqual({
      id: 'approval-3',
      approved: false,
      reason: expect.stringMatching(/dismissed|denied/i),
    })
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Approve tool call' })).toBeNull())

    await user.type(screen.getByRole('textbox'), 'hello{Enter}')
    expect(sendMessageMock).toHaveBeenCalledWith(
      { text: 'hello' },
      expect.objectContaining({ body: expect.objectContaining({ model: 'deepseek-flash' }) }),
    )
  })

  it('answers askUser through addToolOutput', async () => {
    messagesMock.current = [assistant(askUserPart())]
    const user = userEvent.setup()
    render(<Chat />)

    const dialog = await screen.findByRole('dialog', { name: 'Assistant question' })
    expect(dialog).toHaveTextContent('Which format?')
    await user.type(within(dialog).getByRole('textbox', { name: 'Your answer' }), 'Markdown')
    await user.click(within(dialog).getByRole('button', { name: 'Send answer' }))

    expect(addToolOutputMock).toHaveBeenCalledWith({
      tool: 'askUser',
      toolCallId: 'ask-1',
      output: { answer: 'Markdown' },
    })
    expect(screen.queryByRole('dialog', { name: 'Assistant question' })).toBeNull()
  })

  it('serializes decisions when an approval and a question are both pending', async () => {
    messagesMock.current = [assistant(approval('approval-1', 'notes/one.md', 'call-1'), askUserPart())]
    const user = userEvent.setup()
    render(<Chat />)

    expect(await screen.findByRole('dialog', { name: 'Approve tool call' })).toBeInTheDocument()
    expect(screen.getAllByRole('dialog')).toHaveLength(1)
    expect(screen.queryByRole('dialog', { name: 'Assistant question' })).toBeNull()

    await user.click(screen.getByRole('button', { name: 'Approve' }))
    expect(await screen.findByRole('dialog', { name: 'Assistant question' })).toHaveTextContent('Which format?')
    expect(screen.getAllByRole('dialog')).toHaveLength(1)
  })

  it('auto-continues only when both helpers are satisfied', () => {
    render(<Chat />)
    const predicate = autoContinue()
    expect(typeof predicate).toBe('function')

    const responded = {
      type: 'tool-writeFile',
      toolCallId: 'call-2',
      state: 'approval-responded',
      input: { path: 'notes/two.md' },
      approval: { id: 'approval-2', approved: true },
      providerExecuted: true,
    }
    const answered = {
      ...askUserPart(),
      state: 'output-available',
      output: { answer: 'Markdown' },
    }
    // Each helper alone is a documented auto-submit pattern; OR resumes either
    // an approval turn or a client-side tool (askUser) turn.
    expect(predicate?.({ messages: [] })).toBe(false)
    expect(predicate?.({ messages: [{ id: 'u1', role: 'user', parts: [{ type: 'text', text: 'hi' }] }] })).toBe(false)
    expect(predicate?.({ messages: [assistant({ type: 'text', text: 'Done', state: 'done' })] })).toBe(false)
    expect(predicate?.({ messages: [assistant(approval('approval-2', 'notes/two.md', 'call-2'), askUserPart())] })).toBe(false)
    expect(predicate?.({ messages: [assistant({ ...responded, providerExecuted: false })] })).toBe(true)
    expect(predicate?.({ messages: [assistant(answered)] })).toBe(true)
    expect(predicate?.({ messages: [assistant(responded)] })).toBe(true)
    expect(predicate?.({ messages: [assistant(responded, answered)] })).toBe(true)
  })

  it('opens and downloads an artifact through the workspace route', async () => {
    window.history.replaceState(null, '', `/?chat=${urlChatId}`)
    messagesMock.current = [assistant(artifactPart)]
    fetchMock.mockImplementation(async (url: string) => {
      if (url === '/api/models') return response({ available: ['deepseek-flash'], webSearch: false })
      if (url === '/api/chats') return response(history)
      if (url === `/api/chats/${urlChatId}`) return response({ messages: [], workspace: [], plan: [] })
      if (url === `/api/workspaces/${urlChatId}/files/notes/report.md`) return bytes('# Report', 'text/markdown')
      return response({})
    })
    const anchors: Array<{ href: string; download: string }> = []
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      anchors.push({ href: this.href, download: this.download })
    })
    try {
      const user = userEvent.setup()
      render(<Chat />)
      await user.click(await screen.findByRole('button', { name: 'Open report.md' }))

      await waitFor(() => expect(fetchMock.mock.calls.some(([url]) =>
        url === `/api/workspaces/${urlChatId}/files/notes/report.md`)).toBe(true))
      expect(await screen.findByRole('tab', { name: 'report.md' })).toHaveAttribute('aria-selected', 'true')
      expect(screen.getByRole('tabpanel')).toHaveTextContent('# Report')
      expect(document.body.innerHTML).not.toContain('src="/api/workspaces/')

      await user.click(screen.getByRole('button', { name: 'Download report.md' }))
      expect(anchors).toEqual([{
        href: `${window.location.origin}/api/workspaces/${urlChatId}/files/notes/report.md?download=1`,
        download: 'report.md',
      }])
      expect(fetchMock.mock.calls.some(([url]) => String(url).includes('download=1'))).toBe(false)
    } finally {
      clickSpy.mockRestore()
    }
  })

  it('seeds preview tabs from the restore summary', async () => {
    window.history.replaceState(null, '', `/?chat=${urlChatId}`)
    fetchMock.mockImplementation(async (url: string) => {
      if (url === '/api/models') return response({ available: ['deepseek-flash'], webSearch: false })
      if (url === '/api/chats') return response(history)
      if (url === `/api/chats/${urlChatId}`) return response({
        messages: [],
        workspace: [
          { path: 'notes/report.md', mediaType: 'text/markdown', size: 9, version: 1 },
          { path: 'notes/second.txt', mediaType: 'text/plain', size: 3, version: 1 },
          { path: 'huge.txt', mediaType: 'text/plain', size: MAX_FILE_BYTES + 1, version: 1 },
        ],
        plan: [{ id: 's1', label: 'Read files', status: 'completed' }],
      })
      if (url === `/api/workspaces/${urlChatId}/files/notes/report.md`) return bytes('# Report', 'text/markdown')
      if (url === `/api/workspaces/${urlChatId}/files/notes/second.txt`) return bytes('second', 'text/plain')
      return response({})
    })
    render(<Chat />)

    await waitFor(() => expect(screen.getAllByRole('tab')).toHaveLength(2))
    expect(screen.getByRole('tab', { name: 'report.md' })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'second.txt' })).toBeInTheDocument()
    expect(screen.getByRole('tabpanel')).toHaveTextContent('second')
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes('huge.txt'))).toBe(false)
    expect(document.body.innerHTML).not.toContain('src="/api/workspaces/')
    expect(screen.getAllByRole('tablist')).toHaveLength(1)
    expect(screen.queryByRole('heading', { name: /workspace files/i })).toBeNull()
  })

  it('keeps existing composer props and send body unchanged', async () => {
    const user = userEvent.setup()
    render(<Chat />)

    const trigger = await screen.findByRole('button', { name: /DeepSeek Flash/ })
    expect(document.querySelector('.motet-chat-composer')).toContainElement(trigger)
    expect(screen.getByRole('button', { name: 'Attach files' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Think' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'Search' })).toBeDisabled()

    await user.type(screen.getByRole('textbox'), 'hello{Enter}')
    expect(sendMessageMock).toHaveBeenCalledWith(
      { text: 'hello' },
      expect.objectContaining({
        body: { chatId: expect.any(String), model: 'deepseek-flash', think: true, web: false },
      }),
    )
  })

  it('keeps chatId and modes on the auto-continued request after an approval', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url === '/api/models') return response({ available: ['deepseek-flash'], webSearch: false })
      if (url === '/api/chats') return response(history)
      if (url === '/api/chat') return new Response('', { headers: { 'content-type': 'text/event-stream' } })
      return response({})
    })
    const user = userEvent.setup()
    render(<Chat />)
    await screen.findByRole('button', { name: /DeepSeek Flash/ })
    await user.type(screen.getByRole('textbox'), 'hello{Enter}')

    const first = sendMessageMock.mock.calls[0]?.[1] as {
      body: { chatId: string; model: string; think: boolean; web: boolean }
    }
    const transport = (useChatOptionsMock.current as {
      transport?: { sendMessages: (options: object) => Promise<unknown> }
    } | undefined)?.transport
    expect(transport).toBeDefined()

    // The SDK's approval/client-tool auto-continuation calls makeRequest with
    // no per-call body; only transport-level config reaches that POST.
    await transport!.sendMessages({
      trigger: 'submit-message',
      chatId: 'sdk-chat-id',
      messageId: undefined,
      messages: [{ id: 'u1', role: 'user', parts: [{ type: 'text', text: 'hello' }] }],
      abortSignal: undefined,
    })

    const call = fetchMock.mock.calls.find(([url]) => url === '/api/chat')
    expect(call).toBeDefined()
    const body = JSON.parse((call?.[1] as RequestInit).body as string)
    expect(body).toMatchObject({
      chatId: first.body.chatId,
      model: 'deepseek-flash',
      think: true,
      web: false,
    })
  })
})
