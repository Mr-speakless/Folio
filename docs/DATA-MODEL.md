# Data model

```
Project ─┬─ Library item   reusable: character (casting) · prop · location · style
         ├─ Scene          a place in the script; owns setting images
         │   └─ Shot       one camera shot; owns keyframes and shot-only references
         ├─ Generation     one run: provider, model, mode, prompt, params, inputs[]
         └─ Asset          one file: image or video
```

## Assets

Every file is an asset with a short code (`A0001`) that never changes or gets reused. An
asset belongs to at most one shot, scene and/or library item (for placement and filtering)
and records how it came to exist:

| origin | meaning |
| --- | --- |
| `generated` | produced by a generation (prompt, inputs, settings known) |
| `edited` | made from a parent asset outside a recorded run (e.g. Compositor) |
| `imported` | existing material; `importedFrom` says where from |

## Lineage

Lineage is derived from the records, never typed in by hand:

- **Inheritance**: `asset.parentId` (made directly from) and `asset.replaces` (also takes
  over these versions). Image-to-image, inpaint, rerun-with-changes and Compositor edits
  all set a parent.
- **Parallel tries**: assets with the same `generationId` came from one run.
- **Used as input**: `generation_inputs` links a run to the assets it consumed, each with a
  role (`start_frame`, `end_frame`, `character`, `scene`, `composition`, `style`,
  `reference`, `source`). This is how a video knows its start frame and casting, and how a
  still knows which videos were made from it.

## Review

Statuses: `pending → approved | alternate | revise | rejected`, plus `superseded`, which
is set automatically: when a newer, non-rejected version of a pending or revise asset
appears, the old one becomes superseded and its open revision notes are marked resolved by
the newest version. If every newer version is later rejected, the old one gets its status
back. Picked assets (approved, alternate) are never changed automatically.

A revision note (`comment.type = revise`) marks the asset `revise` and puts it in the queue
until a new version resolves it.

## Slots

A slot pins the chosen asset for a role on a shot, scene or library item ("this is the
start frame of CH3-08", "this is Xu Ran's casting look"). Everything else stays in history.

## Rounds, not batches

Production rounds are a label on assets (`round`, e.g. `R2`), used as a filter. They are not
a hierarchy level: a new round re-does only some shots.
