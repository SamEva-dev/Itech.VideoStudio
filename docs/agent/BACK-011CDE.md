# BACK-011C/D/E — Local reviewed interactions (partial)
Apply after BACK-011B. No package or database changes. Use only a trusted, isolated test app with synthetic data; local operator approval is required for every navigation, interaction, capture, review and encoding. The browser origin policy is not a network sandbox. A click handler can still change application state; test IDs and `modifies:false` are not proof that an action is read-only. Never use this workflow against production or real customer data.

## Existing scenario export
Keep mode `assisted`, tab 0, `modifies:false`, `requiresApproval:true`, failure `stop`, and empty precondition. First step must be Navigate, with absolute allowed URL without query/fragment. Subsequent supported steps:
- `Click`: target `testid:help-menu`, matching `data-testid="help-menu"` on a link or explicit `type="button"` outside a form. Optional expected field `url:https://demo.test/help` permits exactly that final URL; leave empty to require the current URL. The matching element must be visible and unique.
- `Wait for a visible element`: target `testid:help-panel`, empty expected field.
- `Navigate`: unchanged.
Interaction timeout is fixed at 15 seconds per Playwright operation for exported scenarios. Raw local tour profiles can specify `timeoutSeconds` 1–30. Capture sampling remains 2 FPS for exported scenarios, encoded at 30 FPS. Capture is after interaction, not recording the actual mouse movement or navigation transition.

Example raw local step (after a navigation): `{ "id":"help", "action":"click", "target":"testid:help-menu", "expectedUrl":"https://demo.test/help", "timeoutSeconds":15, "seconds":3, "fps":2 }`.

Run `npm test` and `npm run capture:tour -- --scenario "C:\\path\\scenario.json"`. Report includes action type per successfully reviewed segment, alongside existing timestamps and SHA-256. A failure/refusal deletes the incomplete tour; no durable restart checkpoint yet. No arbitrary selectors, text entry, form submission, SSO, multi-tab, remote execution, automatic upload or publication. Explicit expected URL is a final check, not a prevention of side effects or redirect network egress. Cancellation is checked between browser operations; in-flight operations may finish before cancellation. Real Chromium/FFmpeg and Windows recipe not executed in this environment. No fix to BUG-CORE-001.
