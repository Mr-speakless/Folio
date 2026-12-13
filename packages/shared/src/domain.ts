/**
 * Folio domain model — the single vocabulary shared by server, web and CLI.
 * See docs/DATA-MODEL.md for the reasoning behind each entity.
 *
 *   Project
 *   ├── Library item   reusable across shots: character (casting), prop, location, style
 *   ├── Scene          a place in the script; owns its setting images
 *   │   └── Shot       a camera shot; owns its keyframes and shot-only references
 *   ├── Generation     one attempt: model + mode + prompt + params + inputs (assets with roles)
 *   └── Asset          one file (image / video): produced by a generation, imported, or edited
 *
 * Slots pin the chosen asset for a role on a scene / shot / library item
 * (e.g. the shot's start frame); every other try stays in history.
 */

export const ASSET_KINDS = ['image', 'video'] as const
export type AssetKind = (typeof ASSET_KINDS)[number]

/** Review status. "superseded" is set automatically when a newer version exists. */
export const ASSET_STATUSES = ['pending', 'approved', 'alternate', 'revise', 'rejected', 'superseded'] as const
export type AssetStatus = (typeof ASSET_STATUSES)[number]

export const STATUS_LABELS: Record<AssetStatus, string> = {
  pending: 'Pending',
  approved: 'Approved',
  alternate: 'Alternate',
  revise: 'Needs revision',
  rejected: 'Rejected',
  superseded: 'Superseded',
}

/** How an asset came to exist. */
export const ASSET_ORIGINS = ['generated', 'imported', 'edited'] as const
export type AssetOrigin = (typeof ASSET_ORIGINS)[number]

/** Reusable things referenced by many shots. */
export const LIBRARY_KINDS = ['character', 'prop', 'location', 'style'] as const
export type LibraryKind = (typeof LIBRARY_KINDS)[number]

/** What an asset is used as, when it is fed into a generation or pinned to a slot. */
export const INPUT_ROLES = [
  'start_frame',
  'end_frame',
  'keyframe',
  'character',
  'scene',
  'composition',
  'style',
  'reference',
  'source', // the image being edited (image-to-image, inpaint)
] as const
export type InputRole = (typeof INPUT_ROLES)[number]

export const SLOT_OWNERS = ['scene', 'shot', 'library'] as const
export type SlotOwner = (typeof SLOT_OWNERS)[number]

/** Generation modes. Video modes mirror the user's Kling / Runway practice. */
export const GENERATION_MODES = [
  'text_to_image',
  'image_to_image',
  'inpaint',
  'first_frame',
  'first_last_frame',
  'omni',
  'text_to_video',
] as const
export type GenerationMode = (typeof GENERATION_MODES)[number]

/**
 * Who runs a generation. "agent" = Claude Code picks the request up from the queue and
 * runs it with its own tools (e.g. the Runway MCP); "server" = the Folio server calls the
 * provider API itself (needs an API key). "external" = it already ran elsewhere and is
 * only being recorded.
 */
export const EXECUTORS = ['agent', 'server', 'external'] as const
export type Executor = (typeof EXECUTORS)[number]

export const GENERATION_STATUSES = ['requested', 'running', 'succeeded', 'failed', 'cancelled'] as const
export type GenerationStatus = (typeof GENERATION_STATUSES)[number]

export const COMMENT_TYPES = ['note', 'revise'] as const
export type CommentType = (typeof COMMENT_TYPES)[number]

export interface Project {
  id: string
  slug: string
  name: string
  description: string
  /** Project-wide context Claude needs on every task: world, style, rules. Markdown. */
  context: string
  coverAssetId: string | null
  createdAt: string
  updatedAt: string
}

export interface Scene {
  id: string
  projectId: string
  code: string
  title: string
  intention: string
  position: number
  meta: Record<string, unknown>
}

export interface Shot {
  id: string
  projectId: string
  sceneId: string | null
  code: string
  title: string
  /** What the shot must achieve (art treatment guidance + the user's brief). */
  intention: string
  script: string
  position: number
  meta: Record<string, unknown>
}

export interface LibraryItem {
  id: string
  projectId: string
  kind: LibraryKind
  code: string
  name: string
  description: string
  meta: Record<string, unknown>
}

export interface Slot {
  id: string
  projectId: string
  ownerType: SlotOwner
  ownerId: string
  role: InputRole
  assetId: string | null
  position: number
}

export interface Asset {
  id: string
  projectId: string
  /** Human code, stable and short: A0001. */
  code: string
  kind: AssetKind
  /** Path relative to the data directory. */
  file: string
  mime: string
  width: number | null
  height: number | null
  durationSec: number | null
  title: string
  status: AssetStatus
  origin: AssetOrigin
  /** Where an imported file came from (free text). */
  importedFrom: string | null
  generationId: string | null
  /** The asset this one was directly made from (inheritance). */
  parentId: string | null
  /** Older versions this one also takes over. */
  replaces: string[]
  sceneId: string | null
  shotId: string | null
  libraryItemId: string | null
  /** Production round label, e.g. "R2" — a filter, not a hierarchy level. */
  round: string | null
  liked: boolean
  createdBy: string
  createdAt: string
}

export interface Generation {
  id: string
  projectId: string
  kind: AssetKind
  provider: string
  model: string
  mode: GenerationMode
  prompt: string
  /** Optional structured prompt (e.g. character / story / composition / camera / light). */
  promptParts: Record<string, string>
  params: Record<string, unknown>
  executor: Executor
  status: GenerationStatus
  sceneId: string | null
  shotId: string | null
  libraryItemId: string | null
  /** For "Rerun" / "Rerun with changes": the generation this one repeats. */
  rerunOf: string | null
  /** Asset this generation starts from (image-to-image, edits, video redo). */
  parentAssetId: string | null
  /** Revision comments this generation answers. */
  resolves: string[]
  /** Free-text instruction for the agent when it picks the request up. */
  note: string
  providerTaskId: string | null
  credits: number | null
  error: string | null
  requestedBy: string
  createdAt: string
  finishedAt: string | null
}

export interface GenerationInput {
  generationId: string
  assetId: string
  role: InputRole
  label: string
  position: number
}

export interface Comment {
  id: string
  assetId: string
  type: CommentType
  body: string
  author: string
  createdAt: string
  /** Asset that addressed this revision request. */
  resolvedBy: string | null
}

/** Events pushed to the web UI so it never needs a manual refresh. */
export type FolioEvent =
  | { type: 'project.changed'; projectId: string }
  | { type: 'asset.changed'; projectId: string; assetId: string }
  | { type: 'generation.changed'; projectId: string; generationId: string }
