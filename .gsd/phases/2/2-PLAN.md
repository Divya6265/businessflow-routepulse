---
phase: 2
plan: 2
wave: 1
depends_on: []
files_modified:
  - packages/ui/src/components/date-picker.tsx
  - packages/ui/src/components/textarea.tsx
  - packages/ui/src/layouts/sidebar.tsx
  - packages/ui/src/index.ts
  - packages/ui/src/__tests__/components.test.tsx
autonomous: true
gap_closure: false

must_haves:
  truths:
    - "Sidebar supports collapsible/expandable navigation groups (collapsible + defaultOpen), auto-expanding any group matching currentPath and exposing accessible aria-expanded toggles"
    - "DatePicker and Textarea components follow @workspace/ui design tokens, forward refs cleanly for react-hook-form, and support hasError/aria-invalid states"
    - "RTL tests in packages/ui verify expandable Sidebar behavior, permission filtering inside collapsible groups, DatePicker, and Textarea"
  artifacts:
    - "packages/ui/src/components/date-picker.tsx and textarea.tsx exported from packages/ui/src/index.ts"
    - "packages/ui/src/layouts/sidebar.tsx supports collapsible SidebarNavGroup sections"
    - "packages/ui/src/__tests__/components.test.tsx passes all existing + new RTL tests"
  key_links:
    - "ApplicationLayout continues forwarding SidebarNavGroup[] seamlessly to Sidebar"
    - "@workspace/ui remains decoupled from @workspace/shared and feature API logic"
---

# Plan 2.2: Expandable Sidebar, `DatePicker`, `Textarea` & RTL Tests (`packages/ui`)

## Objective
Extend `@workspace/ui` with expandable/collapsible `Sidebar` navigation groups (`DECISION-008`), add the missing `DatePicker` (`DESIGN.md` §12) and `Textarea` form primitives, export them from `packages/ui/src/index.ts`, and verify accessibility, keyboard behavior, and error states via React Testing Library.

## Context
Load these files for context:
- `.gsd/SPEC.md`
- `DECISIONS.md` (`DECISION-008`)
- `docs/03-design/DESIGN.md` (§3, §4.2, §11, §12, §14)
- `.gsd/phases/2/RESEARCH.md` (§4.1, §4.2)
- `packages/ui/src/layouts/sidebar.tsx`
- `packages/ui/src/components/input.tsx`
- `packages/ui/src/index.ts`

## Tasks

<task type="auto">
  <name>Add DatePicker, Textarea, and collapsible Sidebar navigation groups in packages/ui</name>
  <files>
    packages/ui/src/components/date-picker.tsx
    packages/ui/src/components/textarea.tsx
    packages/ui/src/layouts/sidebar.tsx
    packages/ui/src/index.ts
  </files>
  <action>
    Implement the missing UI primitives and expandable sidebar behavior (`DESIGN.md` §4.2, §12, `RESEARCH.md` §4.1, §4.2).

    Steps:
    1. Create `packages/ui/src/components/date-picker.tsx`:
       - `DatePickerProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'> { hasError?: boolean; }`.
       - `React.forwardRef<HTMLInputElement, DatePickerProps>` rendering `<input type="date" ... />` using the same Tailwind CSS custom property tokens, focus ring, and `hasError` (`border-danger`) styling as `Input` (`packages/ui/src/components/input.tsx`).
    2. Create `packages/ui/src/components/textarea.tsx`:
       - `TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> { hasError?: boolean; }`.
       - `React.forwardRef<HTMLTextAreaElement, TextareaProps>` with consistent `min-h-[88px]`, `rounded-[var(--radius-input)]`, `border-border` / `border-danger`, and focus ring tokens.
    3. Update `packages/ui/src/layouts/sidebar.tsx`:
       - Extend `SidebarNavGroup` with optional `collapsible?: boolean` and `defaultOpen?: boolean` (defaulting to `true` when omitted so existing Phase 1 groups remain unchanged).
       - Track open/closed group state in a `Record<string, boolean>` initialized from `defaultOpen` and auto-expanding any group whose visible item matches `currentPath` (`currentPath === item.href || currentPath.startsWith(\`${item.href}/\`)`) via `useEffect` on `currentPath`.
       - When `!isCollapsed && group.collapsible`, render an accessible `<button type="button" aria-expanded={isOpen} aria-controls={...}>` header with `ChevronDown` / `ChevronRight` toggling the group's list visibility. When `isCollapsed`, render item icons directly so collapsed icon navigation stays usable.
    4. Export `DatePicker`, `DatePickerProps`, `Textarea`, and `TextareaProps` from `packages/ui/src/index.ts`.

    AVOID: Importing `@workspace/shared` or adding business domain terms inside `packages/ui` (`DESIGN.md` §12).
    USE: Generic `collapsible` / `defaultOpen` props and `React.forwardRef` compatible with `react-hook-form`.
  </action>
  <verify>
    pnpm --filter @workspace/ui typecheck
  </verify>
  <done>`DatePicker`, `Textarea`, and collapsible `Sidebar` compile cleanly under strict TS.</done>
</task>

<task type="auto">
  <name>Add RTL unit tests for collapsible Sidebar, DatePicker, and Textarea</name>
  <files>
    packages/ui/src/__tests__/components.test.tsx
  </files>
  <action>
    Update `packages/ui/src/__tests__/components.test.tsx` to verify all new UI behavior (`TESTING_STRATEGY.md` §9).

    Steps:
    1. Add tests for `Sidebar` collapsible groups:
       - Clicking a collapsible group header button toggles `aria-expanded` between `"true"` and `"false"` and hides/shows child nav items.
       - Passing a `currentPath` matching a child item inside a `defaultOpen: false` collapsible group automatically expands that group and marks `aria-current="page"`.
       - Permission filtering still hides unauthorized items and hides the entire collapsible group if zero child items remain visible.
    2. Add tests for `DatePicker` and `Textarea`:
       - Verify `DatePicker` renders `<input type="date" />`, supports `aria-invalid` when `hasError={true}`, and fires `onChange`.
       - Verify `Textarea` supports `hasError={true}` and label association.
    3. Run `pnpm --filter @workspace/ui lint` and `pnpm --filter @workspace/ui test`.

    AVOID: Breaking existing Phase 1 `Sidebar` tests where `collapsible` is omitted.
    USE: `userEvent` + `@testing-library/react` accessible role/state assertions.
  </action>
  <verify>
    pnpm --filter @workspace/ui typecheck
    pnpm --filter @workspace/ui lint
    pnpm --filter @workspace/ui test
  </verify>
  <done>All `packages/ui` RTL tests and lint/typecheck pass cleanly.</done>
</task>

## Must-Haves
- [ ] `Sidebar` supports `collapsible` / `defaultOpen` nav groups with `aria-expanded` toggle and active-path auto-expand
- [ ] `DatePicker` and `Textarea` exported from `@workspace/ui` with `forwardRef` and `hasError` support
- [ ] `packages/ui` RTL tests, lint, and typecheck pass

## Success Criteria
- [ ] All tasks verified passing
- [ ] Must-haves confirmed
- [ ] No regressions in tests
