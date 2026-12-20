# Architecture Note

## What I prioritized and why

The brief rewards depth in a few areas over breadth, so I optimized for **a complete, reviewable vertical slice**: every core requirement works end to end, with real access control and tests, and nothing is faked. Anything extra was cut.

1. **Correct access logic first.** Sharing is the part most likely to hide bugs, so permissions are enforced in one place on the server (`withDoc(minRole)` middleware) and tested exhaustively.
2. **A usable editor with a small surface.** Rather than building rich text from scratch, I used an established editor (Quill 2) that provides the required formatting with predictable behavior.
3. **Zero-friction review.** No build step, no external services, no paid dependencies, one command to run.

## Stack

| Layer | Choice | Why |
|---|---|---|
| Server | Node 22 + Express 5 | Small, familiar, one process serves API and static frontend. |
| Storage | SQLite via built-in `node:sqlite` | Relational fits users/documents/shares; no native compile, no service to provision. |
| Editor | Quill 2 (served from `node_modules`) | Bold/italic/underline/headings/lists out of the box, HTML in/out, no bundler needed. |
| Frontend | Vanilla JS, hash routing | Three screens; a framework would add build tooling without adding value at this scale. |
| Import | `mammoth` (.docx), `marked` (.md), plain text | Covers the three most common draft formats. |
| Sanitizing | `sanitize-html` | Content is stored and re-rendered as HTML, so it must be allow-listed. |

## Data model

- `users(id, email, name, password_hash)` — scrypt-hashed passwords.
- `documents(id, owner_id, title, content, created_at, updated_at)` — `content` is sanitized HTML.
- `shares(document_id, user_id, role['viewer'|'editor'])` — composite primary key, cascades on delete.

Ownership is a column on the document, not a share row, so an owner can never lose access by editing share data.

## Access model

| Action | Owner | Editor | Viewer | No access |
|---|---|---|---|---|
| Read | yes | yes | yes | 404 |
| Edit title/content | yes | yes | 403 | 404 |
| Delete, manage sharing | yes | 403 | 403 | 404 |

No-access returns **404 rather than 403** so document existence isn't leaked. The UI mirrors the server: viewers get a read-only editor, only owners see Share/Delete. The server is the source of truth; the UI is a convenience.

## Key decisions and trade-offs

- **Seeded accounts + signed-cookie sessions instead of real signup.** The brief explicitly allows simulated users. Passwords are hashed and sessions are HMAC-signed, httpOnly cookies, but there is no registration, reset, or CSRF token (SameSite=Lax only). Fine for a demo; not production auth.
- **Last-write-wins saves, no real-time collaboration.** Auto-save is debounced (800 ms) with retry on failure and a flush on navigation. Two people editing the same document simultaneously can overwrite each other. Correct concurrent editing needs OT/CRDT (e.g. Yjs), which would have consumed the timebox and weakened the core slice.
- **HTML as the storage format.** Simple, preserves the required formatting, and round-trips through Quill. Cost: HTML is a lossy interchange for exotic content, hence the strict tag allow-list (also applied to imported files).
- **Upload creates a new document.** The most direct product-relevant behavior ("bring your existing draft in"). Unsupported types are rejected and the allowed types are shown in the UI. Imported `.docx` keeps headings, bold/italic/underline, and lists; images, tables, and comments are dropped.
- **Sharing by email to existing users.** No invitations to unknown emails.
- **Single process, single SQLite file.** Right-sized for the scope; the schema ports to Postgres with minimal change.

## Deliberately not built

Real-time presence/cursors, comments, version history, export, signup/password reset, tables/images, search, rate limiting, audit log.
