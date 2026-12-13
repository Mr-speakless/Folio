# Architecture

## Shape

```
 Claude Code ──folio CLI──┐
                          ▼
 Browser (React) ──HTTP──► Folio server (Hono) ──► SQLite  (FolioData/folio.db)
        ▲                  │                  └──► media   (FolioData/projects/<slug>/media/<shot>/<A0001>.png)
        └──── SSE events ──┘
```

- **One writer.** Only the server writes the database and media folder. The web app and the
  CLI both go through the HTTP API, so every rule (asset codes, version links, superseded
  status, revision resolution) lives in `apps/server/src/store.ts`, and every change is
  broadcast on `/api/events`. Pages refetch what changed; nobody refreshes.
- **Files stay human-readable.** Media is stored as `<shot or scene or library code>/<asset code>.<ext>`
  so you (and Claude) can browse it in Finder. The database holds the relationships.
- **Shared vocabulary.** `packages/shared` defines entities, enums and zod request schemas.
  Server validates with them; web and CLI type against them.
- **No build step on the server.** Node 24 runs TypeScript directly (type stripping), so
  code is `erasableSyntaxOnly` (no enums, no parameter properties) and imports use `.ts`.

## How generation flows

Folio does not need its own Runway key for v1. Claude has the Runway MCP:

1. Claude reads `folio context <shot>` (project context, scene, shot intention, casting
   files, picked results, open revisions, recent runs) instead of being re-briefed.
2. Claude generates with Runway, downloads the result.
3. `folio register` records the file with model, mode, prompt, params, inputs (by role),
   parent and the revision notes it answers. The page updates live.
4. In the UI you grade, note, or press **Rerun / Rerun with changes**. That creates a
   generation *request* (`executor: agent`). Claude picks it up with `folio queue` and
   fulfils it with `folio register … --fulfils <id>`.

Later, with `RUNWAYML_API_SECRET` set, the server can run requests itself (`executor: server`)
without changing the data model or UI.

## Extending toward multi-user

Kept deliberately easy:

- All writes already pass through one API with an `author` / `createdBy` / `requestedBy` on
  records. Adding accounts means filling those from a session, not reshaping data.
- IDs are UUIDs; asset codes are per project.
- SQLite → Postgres: the SQL is plain and in one module; media → object storage: only
  `media.ts` touches files.
- SSE events are already per project id.

## Packaging as a desktop app

The production server already serves the built web app on one port, reads its data folder
from `FOLIO_DATA_DIR`, and uses no browser-only features. Wrapping it in Electron (Node built
in, `node:sqlite` available) or Tauri with a Node sidecar is mostly configuration. Two
macOS-only conveniences need cross-platform fallbacks then: APFS clone copies (`cp -c`, falls
back to a normal copy) and thumbnails (`sips` / Quick Look → sharp / ffmpeg).

## Where things are

| Concern | File |
| --- | --- |
| Schema + migrations | `apps/server/src/db.ts` |
| Domain rules | `apps/server/src/store.ts` |
| Claude context briefs | `apps/server/src/context.ts` |
| Media storage, image size | `apps/server/src/media.ts` |
| Thumbnails | `apps/server/src/thumbs.ts` |
| HTTP routes | `apps/server/src/routes.ts` |
| API contract | `packages/shared/src/api.ts` |
| Entities and enums | `packages/shared/src/domain.ts` |
| Data fetching + live updates | `apps/web/src/lib/api.ts` |
| Asset viewer (grading, lineage, rerun) | `apps/web/src/components/asset-viewer.tsx` |
