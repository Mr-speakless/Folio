# Folio — notes for Claude

Folio is Lucas's local AI-filmmaking workspace. Read README.md and docs/ARCHITECTURE.md
first; docs/DATA-MODEL.md explains scenes / shots / library / generations / assets / lineage.

## Part 1: using Folio for production work

When asked to make, revise or organize shots, **use the `folio` CLI**, never edit
`FolioData/folio.db` or move files in `FolioData/` by hand: the server keeps version links,
statuses and live page updates consistent. The server must be running (`npm run dev`).

1. **Get context, don't ask for it.** `npx folio context` (project) or
   `npx folio context <SHOT>` (shot brief with project rules, scene, casting file paths,
   picked results, open revision notes, recent prompts). Read the image files it lists.
2. **Check the queue.** `npx folio queue` lists reruns requested in the UI (with model, mode,
   prompt, inputs and a note) and open revision notes. `npx folio claim <id>` before working on
   a request; `npx folio fail <id> <reason>` if it can't be done.
3. **Generate** with the Runway MCP. Use the exact inputs from the context/queue.
4. **Register every result**, including failures worth keeping:
   ```bash
   npx folio register <file|url> --shot <SHOT> --model <model> --mode <mode> \
     --prompt-file prompt.txt --input <A0123|path>:<role> --param aspect=16:9 \
     [--parent A0100] [--resolves <commentId>] [--fulfils <requestId>] [--task-id … --credits …]
   ```
   - Several outputs of one run: pass all files in one go or reuse `--generation <id>`.
   - Made from an earlier asset (edit, image-to-image, redo)? `--parent`. Answers a revision
     note? `--resolves`. Fulfils a UI request? `--fulfils` (inherits shot, inputs, parent).
   - Modes: text_to_image, image_to_image, inpaint, first_frame, first_last_frame, omni, text_to_video.
   - Roles: start_frame, end_frame, keyframe, character, scene, composition, style, reference, source.
5. **Don't grade for Lucas.** New results are `pending`; Lucas approves in the Screening room.
   Only change statuses when asked.
6. Set up structure with `folio scene`, `folio shot`, `folio pin`; see `npx folio help`.

## Part 2: developing Folio

- npm workspaces: `apps/web`, `apps/server`, `packages/shared`, `packages/cli`. Node 24+.
- `npm run dev` (server :4310 + web :5173), `npm run typecheck`, `npm run lint`,
  `npm run build && npm start` (single port).
- Server and CLI run TypeScript directly in Node: keep `erasableSyntaxOnly` (no enums,
  namespaces or parameter properties) and import local files with `.ts`.
- Change the API in `packages/shared/src/api.ts` first (zod schema + response type), then
  `store.ts`, then `routes.ts`, then the web hook in `apps/web/src/lib/api.ts`.
- Schema changes: append a migration in `apps/server/src/db.ts`; never edit a shipped one.
- UI: shadcn/ui with Base UI primitives (preset b44sj62wF: base-mira, olive, Phosphor icons,
  Manrope). Add components with `npx shadcn@latest add <name>` in `apps/web`. Base UI uses the
  `render` prop (not `asChild`). English UI copy.
- Every write must `emit()` an event so open pages refresh.
- Never modify the AssetBoard folder (`~/Documents/NYU/26Fall/FutureTech&Media/VideoProduction`);
  the importer only reads it.
- Data folder `../FolioData` is not in git.
