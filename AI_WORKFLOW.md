# AI-Native Workflow Note

> **Before submitting:** this note describes how this project was actually produced. Review it, and edit anything that doesn't match your own experience. Reviewers will ask about it in follow-ups, so every sentence should be something you can explain.

## Tools used

- **Claude (Anthropic)** as the coding assistant for planning, scaffolding, implementation, tests, and documentation.
- No other AI tools.

## Where AI materially sped things up

- **Scaffolding the full slice at once:** Express routes, SQLite schema + seed data, the Quill-based frontend, and Docker/Render config were generated in one pass instead of hand-wiring each piece.
- **Test authoring:** the sharing/permission matrix (owner / editor / viewer / no-access, revocation) and import edge cases (empty, corrupt, unsupported, oversized) were enumerated and written quickly. Fixtures for `.docx` are generated in-test with the `docx` library rather than checked in as binaries.
- **Documentation drafts:** README, architecture note, and submission checklist.

## Decisions made on the engineering side (AI output changed or rejected)

- **Rejected `contenteditable` + `document.execCommand`** for the editor: deprecated and inconsistent across browsers. Chose Quill 2.
- **Rejected a Vite/React + Tiptap build** as unnecessary tooling for a three-screen app; Quill is served straight from `node_modules`, so reviewers run one command.
- **Rejected `better-sqlite3`** (native compilation can fail on reviewers' machines) in favor of Node's built-in `node:sqlite`.
- **Server-side HTML sanitization** was added deliberately: content is stored as HTML and re-rendered, so trusting client output would be an XSS hole. Applied to both edits and imports, and covered by a test.
- **404 instead of 403 for documents a user can't access**, to avoid leaking existence; 403 only when the user has some access but not enough.
- **Test harness fixes:** the first `npm test` invocation failed (Node 22 treats a bare directory as a module path); changed to a glob. A hacky hard-coded user id in the revoke test was replaced by looking up the share from the API.
- **Save logic:** the first draft of the auto-save `finally` block could drop edits typed while a save was in flight; rewritten so those edits trigger a follow-up save and failures retry.

## How correctness was verified

- **Automated:** 8 API integration tests (`npm test`) covering auth, create/rename/edit/reload with formatting preserved, validation, sanitization, the sharing matrix, and `.txt`/`.md`/`.docx` import including rejection paths. All pass.
- **Runtime smoke test:** started the real server, confirmed static assets (including Quill) are served, created a document, restarted the process, and confirmed the document and session persisted.
- **Not verified by automation:** the browser UI (editor toolbar behavior, share dialog, read-only state for viewers). There are no browser/E2E tests.

### Manual UX checklist (fill in after you run it yourself)

- [ ] Bold / italic / underline / headings / both list types work and survive reload
- [ ] Rename persists
- [ ] Upload a `.txt`, `.md`, and `.docx` and open each
- [ ] Share with Bob (edit) and Carol (view) and confirm each sees the right UI
- [ ] Viewer cannot type or change the title
- [ ] Layout is acceptable at a narrow window width
