# Sidebar redesign — short design

Date: 2026-12-11 · Size: small change (sidebar component + one header edit)

## Intent

Restyle the history sidebar to match the reference screenshot the user supplied
(dark "Aether" chat UI): a pill New Chat button, date-grouped single-line
conversation rows with a chat-bubble icon, and a footer card at the bottom.

## Goals

- Pill-shaped "New chat" button with a `+` icon, full width, bordered, elevated background.
- Conversations grouped by `updatedAt` under small uppercase labels:
  **Today / Previous 7 days / Previous 30 days / Older** (empty groups hidden).
- Each row: chat-bubble icon + one truncated title line. Active row gets a
  rounded `--mt-bg-active` background.
- Footer card (option A, chosen by the user): `MotetMark` avatar,
  "Motet Chat", a small mono subtitle ("DeepSeek · Local history"), and an icon
  button on the right that toggles Dark/Light theme.
- Theme toggle moves from the header into the footer card; the header's
  `SegmentedControl` is removed.

## Non-goals

- The reference's outer rounded app frame and the header "collapse sidebar"
  icon (outside the area the user marked).
- Any change to data, API routes, or history storage.

## Anti-goals

- No fake account / workspace / plan content.
- No hardcoded colors: only `--mt-*` tokens, so both themes work (an existing
  test enforces this).

## Constraints

- `motet-ui` has no sidebar component; `lucide-react` is not a direct
  dependency → icons are small inline SVGs (`currentColor`, `aria-hidden`).
- Sidebar width stays `w-60` (240px), which matches the reference.
- List arrives sorted by `updated_at DESC`, and is fetched client-side, so
  date grouping (which depends on "now") causes no hydration mismatch.
- On mobile the sidebar is hidden until ☰ is tapped, so theme switching on
  mobile now requires opening the sidebar (accepted trade-off of option A).

## Approaches (footer card)

| Option | What | Trade-off |
|---|---|---|
| **A (picked)** | Brand card + theme toggle moved into it | Slot does real work; mobile needs ☰ to switch theme |
| B | Brand card, decorative; toggle stays in header | Smallest change; right-side icon has no function |
| C | No footer card | Avoids invented content; diverges most from reference |

The rest of the design had one sensible path (restyle the existing local
component), so no alternatives were weighed there.

## Decided behaviour (my calls, stated to the user, not objected to)

- Drop the "date · N messages" sub-line; the group label carries the time.
- Keep delete: a trash icon button per row, visible on row hover and on
  keyboard focus (`group-hover` / `focus-visible`), keeps `aria-label="Delete <title>"`
  and the existing `window.confirm`.
- Keep loading, empty and error states, restyled to match.
- Group labels in English, consistent with the rest of the UI.

## Left to the builder

- Date grouping as a pure helper (e.g. `groupChatsByDate(chats, now)` in
  `lib/history.ts`) with unit tests for day boundaries, using local calendar days.
- Exact spacing/radii, guided by the reference (rows ~32px tall, footer card ~52px).
- Theme toggle icon (sun/moon) and its `aria-label` ("Switch to light theme" /
  "Switch to dark theme").
- Update `components/chat-history.test.ts` for the new markup (no "Recent",
  no "N messages"; add group labels and theme toggle).
