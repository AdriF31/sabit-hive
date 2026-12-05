---
name: antislop-extended-ux
description: "Local extension of antislop (not vendored, survives make skills-update). Use for any screen, component or mockup with text: cuts over-explaining, redundant text and redundant UI. Adds a copy inventory and measurable budgets to the Delivery Gate. Load with antislop and antislop-copywriting."
allowed-tools: Read, Write, Edit, Glob, Grep
---
# antislop-extended-ux

`antislop-copywriting` catches text that sounds like a model wrote it. This skill catches text that should not exist. A sentence can be plain, specific and human and still be slop if the user did not need it.

Applies to: screens, components, mockups, empty/error/success states, emails, notifications. Not for marketing pages that were explicitly briefed as persuasive (see Mode below).

Rules are numbered `U-XX` so the Delivery Gate and PRs can cite them. They do not renumber the core `R-XX` rules.

## Mode

Decide per screen before writing any text, and record it in the copy inventory.

- **operate** (default for app screens: dashboards, forms, tables, settings, auth): the user already knows why they are here. Text only labels things, reports state, or tells them how to recover. No selling, no teaching, no welcoming.
- **persuade** (landing, pricing, onboarding the user asked for): text may explain value, but each sentence still has to pass U-01.

`DESIGN.md` may override a budget below. Say which one in the inventory.

## The test (U-01)

For every string: delete it. If the user can still understand the screen, decide, and recover from an error, it stays deleted. Keep it only if you can name what the user would lose.

Valid reasons to keep: names a thing, shows state or data, is the action, prevents a mistake, states a constraint the user cannot guess, explains how to recover.

## Patterns

Each entry: the tell, the fix.

**U-02 Restating the heading.** A subtitle or description under a title that says the same thing in more words. "Settings / Manage your account settings and preferences." Fix: delete the description. Keep one only if it adds a fact the title lacks.

**U-03 Explaining the UI to itself.** "Click the button below to save", "Use the form to create a project", "Select an item from the list to view details". Fix: delete. The control is the instruction.

**U-04 Welcome and intro text in operate mode.** "Welcome back!", "Here's an overview of your account", "Get started by creating your first project". Fix: show the thing. A greeting is allowed only if DESIGN.md asks for one.

**U-05 Helper text under every field.** Placeholders and hints that repeat the label ("Email" / "Enter your email address"). Fix: label only. Add helper text only for a constraint the user cannot guess (format, length, why a sensitive field is needed). Never put required information in a placeholder.

**U-06 Descriptive cards.** Card title plus a sentence that paraphrases it, repeated across a grid. Fix: title and data. If every card has a sentence, the sentences are filler.

**U-07 Padded empty states.** Illustration, headline, two-sentence explanation of what the feature is for, button. Fix: one short line saying what is empty and, when there is a next step, one action. "No projects yet" plus "Create project".

**U-08 Padded errors.** "Oops! Something went wrong. We're sorry for the inconvenience. Please try again later or contact support." Fix: say what failed and what to do, in one sentence. "Could not save. Check your connection and retry." Do not apologize, do not use "Oops". Do not remove detail the user needs to recover (field-level validation must name the field and the rule).

**U-09 Padded success.** "Your changes have been successfully saved!" Fix: "Saved", or no message when the UI already shows the new state.

**U-10 Tooltips and info icons that repeat the label.** Fix: remove. Keep a tooltip only for an icon-only control (and then it is the accessible name, see antislop-human).

**U-11 Confirmation text.** "Are you sure you want to delete this item? This action cannot be undone. Please confirm that you want to proceed." Fix: title names the object and verb, one line states the consequence, buttons say the action ("Delete project" / "Cancel"). Use a confirmation only for destructive or irreversible actions. Reversible actions get an undo instead.

**U-12 Banners, callouts and tips with no job.** "Tip: you can filter by date", "Did you know...", info alerts that restate the page. Fix: delete. A banner needs a state change, a deadline, or a blocking problem.

**U-13 Instruction paragraphs before a form.** Fix: the form's labels and the errors carry the instruction. A step indicator is allowed if the flow has real steps.

**U-14 Feature pitch inside the product.** Marketing copy on screens the user reached by signing in. Fix: remove, unless in persuade mode.

**U-15 Duplicate surfaces.** The same fact or action shown twice in view: page title and breadcrumb and card heading all say "Projects"; two buttons with the same action; a status shown as badge, text and icon. Fix: keep the one that carries the information, drop the rest. A repeated primary action is allowed on a long page if the second is reachable without scrolling back.

**U-16 Decorative metrics.** Stat cards, counts and badges that nobody acts on. Fix: show a number only if it supports a decision on this screen. Real data only (R-17).

**U-17 Name inflation.** Long labels where a short one works. "Create a new project" / "Project". Use the project's CONTEXT.md term, one term per concept, same everywhere.

**U-18 Hedging and politeness filler in UI.** "Please", "Kindly", "Just", "Simply", "Easily", "Quickly", "Feel free to", "You can now". Fix: delete the word. Say what the thing does.

## Default budgets

Hard numbers so the gate is checkable. A string over budget needs a written reason in the inventory, or gets cut.

| Element | Budget |
|---|---|
| Page or section title | 1 to 4 words, noun or noun phrase |
| Page lead sentence under a title | none by default (operate); max 1 sentence, 20 words (persuade) |
| Button, link, tab, menu item | 1 to 3 words, verb plus object when it acts |
| Field label | 1 to 3 words |
| Helper text | none by default; max 1 sentence, 12 words |
| Empty state | 1 line, max 8 words, plus 1 action when a next step exists |
| Error message | 1 sentence, max 15 words, says what failed and what to do |
| Toast or inline success | max 4 words, or none |
| Confirmation dialog body | 1 sentence consequence, max 20 words |
| Tooltip | icon-only controls only, max 4 words |
| Table, card, list item | data and name only, no sentence descriptions |

Counts are for visible text. Do not shorten `aria-label`, alt text, or legal text to meet a budget (R-39, antislop-human).

## Process

1. **Mode.** Set operate or persuade per screen.
2. **Draft the screen with no explanatory text first.** Titles, labels, data, actions, states.
3. **Add text back only to fix a named gap.** Write the gap next to the string.
4. **Copy inventory.** One row per visible string group, in the mockup's `notes.md` (workflow `mockup`) or the PR (workflow `03-frontend`):

   | Location | Text | Role (title, label, action, state, error, help, other) | Words | Why it stays (U-01) |
   |---|---|---|---|---|

   Roles `other`, any help text and any over-budget string must have a specific reason. "Clarity" and "guidance" are not reasons.
5. **Totals.** Report visible words per screen before and after the cut pass. A first draft that survives with zero cuts was not reviewed.
6. **Compare with the mockup.** Frontend may not add text the approved mockup does not have. New text goes back to the mockup and the user.

## Delivery Gate supplement

Add to the antislop report, one line each with evidence. Any "yes" is FAIL.

- [ ] Is there any visible string whose deletion loses nothing for the user? (U-01)
- [ ] Does any title, card or field have a sentence that restates it? (U-02, U-05, U-06)
- [ ] Is there text that explains how to use the control it sits next to? (U-03, U-13)
- [ ] Is there welcome, intro, tip or pitch text on an operate screen? (U-04, U-12, U-14)
- [ ] Do empty, error, success or confirmation states exceed their budget, apologize, or use "Oops"? (U-07 to U-11)
- [ ] Is the same fact or action shown twice in one view without reason? (U-15)
- [ ] Is there a metric, badge or banner that supports no decision? (U-12, U-16)
- [ ] Does a label differ from the CONTEXT.md term, or two labels name one thing? (U-17)
- [ ] Do hedging or politeness fillers remain ("Please", "Simply", "Easily", "You can now")? (U-18)
- [ ] Is the copy inventory missing, or does any over-budget row lack a specific reason?

Report format: `U-01 PASS: inventory in notes.md, 142 words cut to 58, no row without a reason`.

## Not a reason to cut

- Text that prevents data loss or a wrong action.
- Field-level validation messages, accessible names, alt text, legal and consent text.
- Wording the user supplied or approved in the requirement.
- Onboarding the user explicitly asked for, in persuade mode, if each line passes U-01.

Cutting a needed explanation is also a defect. When unsure whether a user needs a sentence, keep it, mark it `TBD-important` in the inventory and ask.
