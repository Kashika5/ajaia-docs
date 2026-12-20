# Submission

## Links

- **Live product URL:** `[(https://ajaia-docs-t0n4.onrender.com/#/)]`
- **Walkthrough video:** `<https://drive.google.com/file/d/1jMaCCFDyvUjcGlBh3hM9deOcChfAAgu-/view?usp=sharing>` (also in `VIDEO_LINK.txt`)

## Review credentials

Password for all accounts: `demo1234`

- `alice@ajaia.test` (Alice, owns the sample doc)
- `bob@ajaia.test`
- `carol@ajaia.test`

A 2-minute sharing walkthrough is in `README.md`.

## What is included

| Path | Contents |
|---|---|
| `server/` | Express API, SQLite schema/seed, access control, file importer |
| `public/` | Frontend (vanilla JS + Quill), styles |
| `test/api.test.js` | 8 automated integration tests (`npm test`) |
| `Dockerfile`, `render.yaml` | Deployment config |
| `package.json`, `package-lock.json` | Dependencies and scripts |
| `README.md` | Setup, run, test, deploy instructions, demo accounts |
| `ARCHITECTURE.md` | Architecture note: priorities, stack, data model, trade-offs |
| `AI_WORKFLOW.md` | AI-native workflow note |
| `SUBMISSION.md` | This file |
| `VIDEO_LINK.txt` | Walkthrough video URL |

No screenshots/GIF are included because setup is a single `npm install && npm start`.

## What is working

- Create, rename, edit, auto-save, reopen, and delete (owner) documents
- Bold, italic, underline, headings 1-3, bulleted and numbered lists; preserved after reload
- Upload `.txt` / `.md` / `.docx` (max 5 MB) into a new editable document; supported types shown in the UI; bad files rejected with clear errors
- Sharing by email with **editor** or **viewer** roles; change/revoke access; "My documents" vs "Shared with me" with role and owner shown
- Server-enforced permissions (owner / editor / viewer / none) and HTML sanitization
- SQLite persistence across refresh and restart
- Input validation and error handling on API and UI (toasts, save retry)
- 8 passing automated tests

## What is incomplete

- No real-time collaboration: concurrent edits are last-write-wins
- Auth is demo-grade: seeded users, no signup/reset/CSRF token
- `.docx` import drops images and tables; only headings, inline formatting, and lists are kept
- No browser/E2E tests; UI behavior was checked manually
- On the Render free tier, data resets when the service restarts (demo accounts are re-seeded)

## What I would build next with another 2-4 hours

1. Conflict-safe editing with Yjs (live cursors / presence indicators)
2. Version history with restore
3. Export to Markdown/PDF
4. Playwright E2E test of the share flow
5. Postgres + persistent volume, real signup, CSRF protection and rate limiting
