# Brief: auth screens (starter, for REQ-001)

A content and state brief, with no visual design. Use it in the `mockup` workflow after `DESIGN.md` is filled in. Delete it if the project does not use REQ-001.

## Screens
| Proposed ID | Screen | Purpose | Primary action |
|---|---|---|---|
| MK-### | Sign in | Existing user signs in | Submit username + password; alternative: Continue with Google |
| MK-### | Register | New user creates an account | Submit username + password; alternative: Continue with Google |
| MK-### | Choose username | First Google sign-in only | Submit a username |

## Fields and rules (from REQ-001)
- Username: 3 to 32 characters, `a-z 0-9 _ . -`, starts with a letter or digit.
- Password: 12 to 128 characters. Show the rule before the user types, not only after an error.
- Google option appears only when Google sign-in is configured (hide it otherwise).

## States per screen
Default, submitting (button busy, fields locked), field error (inline, tied to the field), generic error ("Username or password is incorrect", never says which), rate limited (says when to retry), Google failed (offers to retry or use a password).

## Accessibility notes
Labels visible and associated, errors announced, focus moves to the first error, password field supports paste and password managers, no placeholder-as-label.

## Out of scope
Password reset, email verification, multi-factor.
