# Sidebar Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Restyle the history sidebar to match the reference: pill New chat button, date-grouped single-line rows with a bubble icon, and a footer card that holds the Dark/Light toggle.

**Architecture:** A pure `groupChatsByDate` helper in `lib/history.ts` buckets the already-sorted list. `components/chat-history.tsx` renders the groups plus a footer card and gains `theme` / `onToggleTheme` props. `components/chat.tsx` drops the header `SegmentedControl` and wires the new props.

**Tech Stack:** Next 16, React 19, Tailwind v4, motet-ui 0.1.0 (`MotetMark`, renders with `currentColor`), Vitest with `renderToStaticMarkup` (node environment, no DOM).

**Spec:** `docs/superpowers/specs/2026-12-11-sidebar-redesign-design.md`

## Global Constraints

- Colors only via `--mt-*` tokens; no hex, `rgb(`, `white`, `black` in rendered markup (enforced by an existing test).
- No new dependencies. Icons are inline SVGs: 16×16, `fill="none" stroke="currentColor" strokeWidth={1.5}`, `aria-hidden="true"`.
- Sidebar width stays `w-60`.
- Group labels, in this order: `Today`, `Previous 7 days`, `Previous 30 days`, `Older`. Empty groups are not rendered.
- Footer copy: title `Motet Chat`, subtitle `DeepSeek · Local history` (mono font).
- Theme button `aria-label`: `Switch to light theme` when theme is `obsidian`, `Switch to dark theme` when `paper`.
- Delete keeps `aria-label="Delete <title>"` and the existing `window.confirm` in `chat.tsx`.
- Work on branch `feat/sidebar-redesign`, not `main`. Every commit must pass `pnpm test && pnpm typecheck`.

## Review Focus

1. A chat updated at exactly local midnight belongs to Today; one a millisecond earlier belongs to Previous 7 days. Same at the 7- and 30-day edges. → Task 1 tests.
2. `updatedAt` in the future (clock skew between server and browser) still shows under Today, not dropped. → Task 1 test.
3. Touch screens have no hover: delete must still be visible there. → Task 2 test asserts `[@media(hover:none)]:opacity-100`.
4. The footer card and theme toggle stay pinned at the bottom in the loading, empty and error states, not only when chats exist. → Task 2 test.
5. A very long title with no spaces (e.g. CJK) stays on one line and truncates without pushing out the delete button. → Task 2 test asserts `truncate` on the title and `min-w-0` on the select button.

---

### Task 1: Date grouping helper

**Files:**
- Modify: `lib/history.ts` (append after `toChatSummary`)
- Test: `lib/history.test.ts`
- Also commit: `docs/superpowers/` (spec and this plan)

**Interfaces:**
- Produces:
  ```ts
  export type ChatGroupLabel = 'Today' | 'Previous 7 days' | 'Previous 30 days' | 'Older'
  export interface ChatGroup { label: ChatGroupLabel; chats: ChatSummary[] }
  export function groupChatsByDate(chats: ChatSummary[], now: number): ChatGroup[]
  ```

- [ ] **Step 1: Branch**

Run: `git switch -c feat/sidebar-redesign`

- [ ] **Step 2: Write the failing tests** in `lib/history.test.ts`. Add `groupChatsByDate` and `type ChatSummary` to the `./history` import. All dates use the local-time `Date` constructor, so the tests pass in any time zone.

```ts
describe('groupChatsByDate', () => {
  const now = new Date(2026, 11, 11, 15, 0).getTime()
  const at = (id: string, date: Date): ChatSummary => ({
    id, title: id, createdAt: 0, updatedAt: date.getTime(), messageCount: 1,
  })
  const labelOf = (date: Date) => groupChatsByDate([at('x', date)], now)[0].label

  it('puts local midnight in Today and the instant before in Previous 7 days', () => {
    expect(labelOf(new Date(2026, 11, 11, 0, 0))).toBe('Today')
    expect(labelOf(new Date(2026, 11, 10, 23, 59, 59, 999))).toBe('Previous 7 days')
  })

  it('splits Previous 7 days from Previous 30 days at midnight seven days ago', () => {
    expect(labelOf(new Date(2026, 11, 4, 0, 0))).toBe('Previous 7 days')
    expect(labelOf(new Date(2026, 11, 3, 23, 59))).toBe('Previous 30 days')
  })

  it('splits Previous 30 days from Older at midnight thirty days ago', () => {
    expect(labelOf(new Date(2026, 10, 11, 0, 0))).toBe('Previous 30 days')
    expect(labelOf(new Date(2026, 10, 10, 23, 59))).toBe('Older')
  })

  it('treats a future timestamp as Today', () => {
    expect(labelOf(new Date(2026, 11, 12, 9, 0))).toBe('Today')
  })

  it('keeps group order and input order, and omits empty groups', () => {
    const groups = groupChatsByDate(
      [at('t1', new Date(2026, 11, 11, 14)), at('t2', new Date(2026, 11, 11, 9)), at('o1', new Date(2020, 0, 1))],
      now,
    )
    expect(groups.map((g) => g.label)).toEqual(['Today', 'Older'])
    expect(groups[0].chats.map((c) => c.id)).toEqual(['t1', 't2'])
  })

  it('returns no groups for no chats', () => {
    expect(groupChatsByDate([], now)).toEqual([])
  })
})
```

- [ ] **Step 3: Run to verify failure**

Run: `pnpm vitest run lib/history.test.ts`
Expected: FAIL, `groupChatsByDate` is not a function.

- [ ] **Step 4: Implement `groupChatsByDate(chats, now)` in `lib/history.ts`**

Boundaries are local calendar midnights: `new Date(y, m, d - n).getTime()` from `now`'s local date, with n = 0, 7, 30. Letting `Date` do the arithmetic handles DST days. Thresholds: `>= midnight(0)` Today, `>= midnight(7)` Previous 7 days, `>= midnight(30)` Previous 30 days, else Older. One pass, preserving input order; return only non-empty groups, in the fixed label order.

- [ ] **Step 5: Run to verify pass**

Run: `pnpm vitest run lib/history.test.ts && pnpm typecheck`
Expected: PASS (existing `history` tests included), 0 type errors.

- [ ] **Step 6: Commit**

```bash
git add lib/history.ts lib/history.test.ts docs/superpowers
git commit -m "feat: group chat history by date"
```

---

### Task 2: Restyle the sidebar and move the theme toggle into it

**Files:**
- Modify: `components/chat-history.tsx` (rewrite JSX; keep file and export name)
- Modify: `components/chat-history.test.ts`
- Modify: `lib/theme.ts`, `lib/theme.test.ts`
- Modify: `components/chat.tsx` (imports; `<ChatHistory>` props; header block ~lines 159–187)
- Modify: `README.md:48`, `README.zh-CN.md:48`

**Interfaces:**
- Consumes: `groupChatsByDate` (Task 1); `MotetTheme` from `lib/theme.ts`; `MotetMark` from `motet-ui`.
- Produces:
  ```ts
  // lib/theme.ts
  export function nextTheme(theme: MotetTheme): MotetTheme
  // components/chat-history.tsx: two new required props
  export interface ChatHistoryProps {
    chats: ChatSummary[]; activeId: string | null; loading?: boolean; error?: string | null
    theme: MotetTheme
    onNew: () => void; onSelect: (id: string) => void; onDelete: (id: string) => void
    onToggleTheme: () => void
  }
  ```

**Layout**, top to bottom inside the existing `<aside>`, which keeps `flex h-full w-60 shrink-0 flex-col border-r … bg-[var(--mt-bg-sidebar)]`:

1. **New chat:** `rounded-full`, full width, `border border-[var(--mt-border-default)] bg-[var(--mt-bg-elevated)]`, hover `--mt-bg-hover`; a plus icon, then the text `New chat`.
2. **Error:** the `role="alert"` paragraph, behaviour unchanged.
3. **Scroll region:** `<nav aria-label="Conversation history" className="min-h-0 flex-1 overflow-y-auto …">`. It is always rendered, so the footer stays at the bottom, and it holds the loading, empty, or grouped content. Each group is an `<h2>` label (`text-[11px] font-medium uppercase tracking-wider text-[var(--mt-text-tertiary)]`) followed by a `<ul>`.
4. **Row:** `<li className="group flex items-center rounded-lg hover:bg-[var(--mt-bg-hover)]">`; the active row adds `bg-[var(--mt-bg-active)]`. The select button (`min-w-0 flex-1`, with `aria-current` when active) holds a bubble icon (`text-[var(--mt-text-tertiary)]`) and a `truncate` title span. The delete button holds a trash icon with `opacity-0 group-hover:opacity-100 group-has-[:focus-visible]:opacity-100 [@media(hover:none)]:opacity-100`, and hover color `--mt-status-danger`.
5. **Footer card:** `rounded-xl border border-[var(--mt-border-subtle)] bg-[var(--mt-bg-elevated)]`. It holds a round avatar (`bg-[var(--mt-accent-solid)] text-[var(--mt-accent-solid-fg)]` with `<MotetMark size={16} />`), the title and mono subtitle (both `truncate`), and an icon button that calls `onToggleTheme`: a sun icon when `obsidian`, a moon icon when `paper`.

- [ ] **Step 1: Write the failing tests**

`lib/theme.test.ts` (add `nextTheme` to the import):

```ts
describe('nextTheme', () => {
  it('flips between the two Motet themes', () => {
    expect(nextTheme('obsidian')).toBe('paper')
    expect(nextTheme('paper')).toBe('obsidian')
  })
})
```

`components/chat-history.test.ts`. Fixture changes: `c1.updatedAt = Date.now()` (Today), `c2.updatedAt` stays `4` (Older); `props` adds `theme: 'obsidian'` and `onToggleTheme: () => {}`. Keep the existing tests for the `aria-current` count, delete labels, empty/loading/error, theme tokens, and the single `--mt-bg-active`. Replace the first test and add the rest:

```ts
it('renders the new-chat button and titles, without the old Recent heading or counts', () => {
  expect(html).toContain('New chat')
  expect(html).toContain('First topic')
  expect(html).toContain('Second topic')
  expect(html).not.toContain('Recent')
  expect(html).not.toContain('2 messages')
})

it('groups conversations under date labels in order, hiding empty groups', () => {
  expect(html).toContain('Today')
  expect(html.indexOf('Today')).toBeLessThan(html.indexOf('First topic'))
  expect(html.indexOf('First topic')).toBeLessThan(html.indexOf('Older'))
  expect(html.indexOf('Older')).toBeLessThan(html.indexOf('Second topic'))
  expect(html).not.toContain('Previous 7 days')
})

it('keeps delete reachable on hover, keyboard focus and touch screens', () => {
  expect(html).toContain('group-hover:opacity-100')
  expect(html).toContain('group-has-[:focus-visible]:opacity-100')
  expect(html).toContain('[@media(hover:none)]:opacity-100')
})

it('truncates long titles on one line', () => {
  const long = '长'.repeat(200)
  const out = renderToStaticMarkup(
    createElement(ChatHistory, { ...props, chats: [{ ...chats[0], title: long }] }),
  )
  expect(out).toMatch(new RegExp(`class="[^"]*\\btruncate\\b[^"]*">${long}<`))
  const selectTag = out.match(/<button[^>]*aria-current="true"[^>]*>/)?.[0]
  expect(selectTag).toMatch(/\bmin-w-0\b/)
})

it('shows the footer card with a theme toggle labelled for the next theme', () => {
  expect(html).toContain('Motet Chat')
  expect(html).toContain('DeepSeek · Local history')
  expect(html).toContain('aria-label="Switch to light theme"')
  const paper = renderToStaticMarkup(createElement(ChatHistory, { ...props, theme: 'paper' }))
  expect(paper).toContain('aria-label="Switch to dark theme"')
})

it.each([
  ['loading', { loading: true }],
  ['empty', { chats: [] }],
  ['error', { error: 'Could not load history' }],
] as const)('keeps the footer and theme toggle in the %s state', (_, extra) => {
  const out = renderToStaticMarkup(createElement(ChatHistory, { ...props, ...extra }))
  expect(out).toContain('DeepSeek · Local history')
  expect(out).toContain('aria-label="Switch to light theme"')
})
```

- [ ] **Step 2: Run to verify failure**

Run: `pnpm vitest run lib/theme.test.ts components/chat-history.test.ts`
Expected: FAIL. `nextTheme` is missing, `Recent` is still rendered, there are no group labels, and there is no footer.

- [ ] **Step 3: Implement**

- `nextTheme` in `lib/theme.ts`.
- Rewrite `ChatHistory` per the layout above. Call `groupChatsByDate(chats, Date.now())` during render. Keep the five icons (plus, bubble, trash, sun, moon) as small local components in the same file.
- In `components/chat.tsx`: pass `theme={theme}` and `onToggleTheme={() => changeTheme(nextTheme(theme))}` to `<ChatHistory>`, and don't close the mobile sidebar on toggle, so the change stays visible. Delete the header `<SegmentedControl>` and its import. The header keeps ☰, `BrandLogo`, the `Motet Chat` h1, and `ModelSelector`.
- READMEs, line 48. `README.md`: replace "the header's `SegmentedControl` changes" with "the sun/moon button in the sidebar footer toggles". `README.zh-CN.md`: replace "header 里的 `SegmentedControl` 改" with "侧边栏底部卡片里的太阳/月亮按钮切换". The rest of each sentence stays the same.

- [ ] **Step 4: Full verification**

Run: `pnpm test && pnpm typecheck && pnpm build`
Expected: all tests pass, 0 type errors, the build succeeds.

Then run `pnpm dev` and open http://localhost:3000. Check:
- the sidebar matches the reference: pill button, group labels, bubble rows, footer card at the bottom;
- the toggle switches Dark ↔ Light, and the choice survives a reload;
- delete appears on row hover and on Tab focus, and still asks for confirmation;
- **Tab from a row's select button lands on its delete button (not `BODY`), and every sidebar control shows a visible 2px focus ring** — Node/`renderToStaticMarkup` tests cannot catch `:focus-visible` or CSS cascade bugs, so this must be checked in a real browser;
- below 768px the sidebar opens via ☰, the trash icon is visible, and the theme toggle works.

- [ ] **Step 5: Commit**

```bash
git add components/chat-history.tsx components/chat-history.test.ts lib/theme.ts lib/theme.test.ts components/chat.tsx README.md README.zh-CN.md
git commit -m "feat: restyle history sidebar with date groups and theme footer"
```
