---
phase: 1
plan: 4
wave: 3
depends_on: ["02"]
files_modified:
  - packages/ui/src/lib/utils.ts
  - packages/ui/src/tokens/globals.css
  - packages/ui/src/tokens/theme.ts
  - packages/ui/src/themes/theme-provider.tsx
  - packages/ui/src/components/button.tsx
  - packages/ui/src/components/input.tsx
  - packages/ui/src/components/select.tsx
  - packages/ui/src/components/dialog.tsx
  - packages/ui/src/components/table.tsx
  - packages/ui/src/components/card.tsx
  - packages/ui/src/components/badge.tsx
  - packages/ui/src/components/dropdown-menu.tsx
  - packages/ui/src/components/toast.tsx
  - packages/ui/src/components/form-field.tsx
autonomous: true
gap_closure: false

must_haves:
  truths:
    - "Light and dark CSS variables match DESIGN.md section 11.1 palette exactly"
    - "ThemeProvider persists light/dark preference and toggles html.dark"
    - "Accessible Radix-backed UI primitives (Button, Input, SelectInput, Dialog, Table, Card, Badge, DropdownMenu, Toast, FormField) compile strictly without hardcoded colors"
  artifacts:
    - "packages/ui/src/tokens/globals.css defines Tailwind v4 @theme and light/dark CSS custom properties"
    - "packages/ui/src/themes/theme-provider.tsx provides ThemeProvider and useTheme"
    - "packages/ui/src/components/*.tsx implement accessible primitives"
  key_links:
    - "Token colors match docs/03-design/DESIGN.md section 11.1"
    - "FormField wires label htmlFor and aria-describedby error accessibility attributes"
---

# Plan 1.4: Shared UI Tokens, Theme & Accessible Primitives (`packages/ui`)

## Objective
Implement the design system foundation in `packages/ui`: centralized Tailwind CSS v4 light/dark tokens (`DESIGN.md` §11.1–11.5), `ThemeProvider`, and accessible Radix UI primitives (`Button`, `Input`, `SelectInput`, `Dialog`, `Table`, `Card`, `Badge`, `DropdownMenu`, `ToastProvider`/`useToast`, `FormField`).

## Context
Load these files for context:
- `.gsd/SPEC.md`
- `docs/03-design/DESIGN.md` (§11, §12, §14)

## Tasks

<task type="auto">
  <name>Implement Tailwind v4 light/dark design tokens and ThemeProvider</name>
  <files>
    packages/ui/src/lib/utils.ts
    packages/ui/src/tokens/globals.css
    packages/ui/src/tokens/theme.ts
    packages/ui/src/themes/theme-provider.tsx
  </files>
  <action>
    Create the design tokens stylesheet and theme management utilities in `packages/ui`.

    Steps:
    1. Create `utils.ts` exporting `cn(...inputs)` using `clsx` and `tailwind-merge`.
    2. Create `tokens/globals.css` with `@import "tailwindcss";`, `@custom-variant dark (&:where(.dark, .dark *));`, and CSS custom properties matching `DESIGN.md` §11.1–11.4:
       - Light (`:root`): `--primary: #2563EB`, `--primary-hover: #1D4ED8`, `--primary-tint: #DBEAFE`, `--background: #F8FAFC`, `--surface: #FFFFFF`, `--border: #E2E8F0`, `--text-primary: #0F172A`, `--text-secondary: #64748B`, `--success: #16A34A`, `--warning: #D97706`, `--danger: #DC2626`, `--info: #0284C7`.
       - Dark (`.dark`): `--primary: #3B82F6`, `--primary-hover: #60A5FA`, `--primary-tint: #1E3A8A`, `--background: #0B1120`, `--surface: #111827`, `--border: #1E293B`, `--text-primary: #F8FAFC`, `--text-secondary: #94A3B8`, `--success: #22C55E`, `--warning: #F59E0B`, `--danger: #EF4444`, `--info: #38BDF8`.
       - Map tokens in `@theme inline` with radii (`6px`, `8px`, `10px`, `12px`) and `Inter` font family.
    3. Create `tokens/theme.ts` and `themes/theme-provider.tsx` supporting `'light' | 'dark' | 'system'` persisted to `localStorage` (`bf-theme`) and updating `document.documentElement.classList`.

    AVOID: Hardcoding hex colors directly inside component JSX (`DESIGN.md` §11.1).
    USE: Semantic CSS custom properties exposed through Tailwind v4 `@theme inline`.
  </action>
  <verify>
    pnpm --filter @workspace/ui typecheck
  </verify>
  <done>Design tokens CSS and ThemeProvider match `DESIGN.md` §11 and pass strict TypeScript checks.</done>
</task>

<task type="auto">
  <name>Build accessible shadcn/ui Radix primitives and FormField</name>
  <files>
    packages/ui/src/components/button.tsx
    packages/ui/src/components/input.tsx
    packages/ui/src/components/select.tsx
    packages/ui/src/components/dialog.tsx
    packages/ui/src/components/table.tsx
    packages/ui/src/components/card.tsx
    packages/ui/src/components/badge.tsx
    packages/ui/src/components/dropdown-menu.tsx
    packages/ui/src/components/toast.tsx
    packages/ui/src/components/form-field.tsx
  </files>
  <action>
    Implement the core Radix-backed UI primitives using `class-variance-authority` and token-driven Tailwind utilities (`DESIGN.md` §12, §14).

    Steps:
    1. Build `Button` (`primary`, `secondary`, `outline`, `ghost`, `danger` variants, `loading` spinner + `disabled` guard), `Input` (focus-visible ring, error border state), `SelectInput` (Radix Select wrapper accepting `{ value, label, disabled? }[]`), `Dialog` (Radix Dialog with accessible `DialogTitle` & `DialogDescription`), `Table` (`Table`, `TableHeader`, `TableBody`, `TableRow`, `TableHead`, `TableCell`), `Card` (`Card`, `CardHeader`, `CardTitle`, `CardDescription`, `CardContent`, `CardFooter`), `Badge`, `DropdownMenu` (Radix DropdownMenu), and `ToastProvider` + `useToast` (Radix Toast with semantic success/warning/danger/info variants).
    2. Build `FormField` (`id`, `label`, `required?`, `hint?`, `error?`, `children`) linking `htmlFor={id}` and `aria-describedby` / `aria-invalid` cleanly for screen readers and keyboard accessibility (`DESIGN.md` §14).

    AVOID: Missing accessible labels, focus indicators, or `DialogTitle` requirements in Radix Dialog (`DESIGN.md` §14).
    USE: Token classes (`bg-surface`, `text-text-primary`, `border-border`, `bg-primary`) and Radix primitives.
  </action>
  <verify>
    pnpm --filter @workspace/ui typecheck
    pnpm --filter @workspace/ui lint
  </verify>
  <done>All 10 UI primitives and `FormField` compile and pass ESLint cleanly.</done>
</task>

## Must-Haves
- [ ] Light and dark CSS tokens in `globals.css` match `DESIGN.md` §11.1 verbatim
- [ ] `ThemeProvider` manages light/dark mode toggles and persistence cleanly
- [ ] Accessible Radix primitives and `FormField` compile with zero errors

## Success Criteria
- [ ] All tasks verified passing
- [ ] Must-haves confirmed
- [ ] No regressions in tests
