# ADR 0001: Tailwind CSS v4 for styling

- Status: accepted
- Date: 2026-12-01

## Context
The frontend needs one styling approach before any component is written. Visual direction comes from `DESIGN.md` and approved mockups, and antislop forbids ad-hoc colors and default-looking output.

## Decision
Use Tailwind CSS v4 through `@tailwindcss/vite`. Design tokens live in one file, `frontend/src/lib/shared/ui/tokens.css`, inside `@theme`. The default Tailwind palette is cleared (`--color-*: initial`), so only colors defined from `DESIGN.md` exist as utilities. Arbitrary values for color, font and radius (`bg-[#123]`) are not allowed.

## Alternatives considered
- Plain CSS with custom properties: no build dependency, but slower to write and easier to drift from the tokens.
- Svelte scoped styles only: fine for one-off rules, weak for shared consistency.

## Consequences
- Utility classes in markup. Repeated patterns become Svelte components in `shared/ui`, not `@apply` blocks.
- Clearing the default palette means every color must be defined in `DESIGN.md` first. Runtime-defined colors use CSS custom properties set at runtime. If the clearing proves too strict, the user can drop `--color-*: initial` without a new ADR; the rest of this decision stands.
- Moving off Tailwind later touches every component's markup.
