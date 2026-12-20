# Ajaia Docs

A lightweight collaborative document editor: create and edit rich-text documents, import files, and share with other users.

**Live demo:** `[(https://ajaia-docs-t0n4.onrender.com/#/)]`

## Demo accounts

All seeded accounts use password **`demo1234`**.

| User | Email |
|---|---|
| Alice Anderson | `alice@ajaia.test` |
| Bob Brown | `bob@ajaia.test` |
| Carol Chen | `carol@ajaia.test` |

The login page has one-click buttons that fill these in.

### Quick sharing demo (2 minutes)
1. Sign in as **Alice**, open "Welcome to Ajaia Docs", click **Share**, enter `bob@ajaia.test` with **Can edit**, and `carol@ajaia.test` with **Can view**.
2. Open a second browser/private window and sign in as **Bob**: the doc appears under **Shared with me** with a "Can edit" badge. Edit it.
3. Sign in as **Carol** (third window): the doc is **View only**, with the toolbar and title locked.
4. Back as Alice, reload the doc to see Bob's edit persisted.

## Features

- **Documents:** create, rename (title field in the editor), edit, auto-save (debounced), reopen, delete (owner only).
- **Rich text:** headings 1-3, bold, italic, underline, bulleted and numbered lists, clear formatting. Stored as sanitized HTML.
- **File upload:** upload **`.txt`, `.md`, or `.docx`** (max 5 MB) from the home screen; each becomes a new editable document owned by the uploader. Other types are rejected with a clear message. (The supported types are also shown in the UI.)
- **Sharing:** owner shares by email with **Can edit** or **Can view**; owners can change or revoke access. Home screen separates **My documents** from **Shared with me** and shows the role and owner.
- **Persistence:** SQLite; data survives refresh and server restarts.

## Run locally

Requires **Node.js 22.13+** (uses the built-in `node:sqlite`, so there is no native build step).

```bash
npm install
npm start          # http://localhost:3000
```

Optional environment variables: `PORT` (default 3000), `DATA_DIR` (default `./data`, where the SQLite file lives), `SESSION_SECRET` (set this in any real deployment).

The first start creates the database and seeds the demo users and one sample document. Delete `./data` to reset.

## Tests

```bash
npm test
```

Runs 8 API-level integration tests against an in-memory database (Node's built-in test runner): auth, create/rename/edit/reload with formatting preserved, validation, HTML sanitization, the full sharing/permission matrix (owner / editor / viewer / no-access, revocation), and `.txt` / `.md` / `.docx` import plus rejection of bad files.

## Deploy

A `Dockerfile` and Render blueprint (`render.yaml`) are included. On Render: **New > Blueprint**, point at the repo, deploy. Any Docker host works (set `PORT`, `SESSION_SECRET`, and mount a volume at `/data` if you want data to survive restarts). On the Render free tier the disk is ephemeral, so data resets on restart, and demo accounts are re-seeded automatically.

## Project layout

```
server/   app.js (routes + access control), db.js (schema + seed), importer.js (txt/md/docx -> HTML), index.js
public/   index.html, app.js (vanilla JS + Quill), styles.css
test/     api.test.js
```

See `ARCHITECTURE.md` for design decisions and `AI_WORKFLOW.md` for the AI-usage note.

## Known limitations

See "What is incomplete / next steps" in `SUBMISSION.md`.
