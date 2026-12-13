# Folio

A local workspace for AI filmmaking: scenes, shots, casting and props; every generated image
and video with the exact prompt, inputs and settings that made it; version lineage; and a
screening room for review. Claude Code does the generating; Folio is where you see, judge and
steer it.

v1 is local and single-user. The design keeps a later move to a multi-user server open
(see [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)).

## Run it

Requires Node 24+.

```bash
npm install
npm run dev          # server on :4310 + web on http://localhost:5173
```

Production-style (one port, the shape a desktop build will use):

```bash
npm run build && npm start      # http://localhost:4310
```

Data lives outside the repo, in `../FolioData` (override with `FOLIO_DATA_DIR`). See `.env.example`.

### Sample data

Imports a read-only copy of the AssetBoard project *Who Gets to Live Well* (854 images and
videos with prompts, reviews and version links). Files are APFS clones, so it is instant and
takes no extra disk.

```bash
node apps/server/scripts/import-assetboard.ts            # add --replace to re-import
```

## Working with Claude Code

Claude uses the `folio` CLI (`npx folio help`). Typical loop:

```bash
npx folio context CH3-08                 # everything about the shot, paste-ready
# … Claude generates with the Runway MCP …
npx folio register out.png --shot CH3-08 --model gen4_image --mode text_to_image \
  --prompt-file prompt.txt --input A0421:start_frame --param aspect=16:9
npx folio queue                          # reruns requested in the UI + revision notes
```

Open pages update live: no refresh needed. Full conventions for Claude are in [CLAUDE.md](CLAUDE.md).

## Layout

```
apps/web        React + Vite + shadcn/ui (Base UI, preset b44sj62wF)
apps/server     Hono on Node, SQLite (node:sqlite), media on disk, live events (SSE)
packages/shared domain types + zod API schemas — the one vocabulary for all three
packages/cli    `folio` command
docs/           architecture and data model
```
