/**
 * HTTP API contract: request schemas (validated on the server with zod) and response shapes.
 * The CLI and the web app both talk to the server through these, so the server is the
 * only writer of the database and every change can be broadcast to open pages.
 */
import { z } from 'zod'
import {
  ASSET_KINDS,
  ASSET_STATUSES,
  COMMENT_TYPES,
  GENERATION_MODES,
  GENERATION_STATUSES,
  INPUT_ROLES,
  LIBRARY_KINDS,
  SLOT_OWNERS,
} from './domain.ts'
import type {
  Asset,
  Comment,
  Generation,
  GenerationInput,
  LibraryItem,
  Project,
  Scene,
  Shot,
  Slot,
} from './domain.ts'

const code = z.string().trim().min(1).max(64)
const slug = z
  .string()
  .trim()
  .regex(/^[a-z0-9][a-z0-9-]*$/, 'lowercase letters, digits and dashes')

export const createProjectSchema = z.object({
  slug,
  name: z.string().trim().min(1),
  description: z.string().default(''),
  context: z.string().default(''),
})
export type CreateProjectInput = z.input<typeof createProjectSchema>

export const updateProjectSchema = createProjectSchema.omit({ slug: true }).partial().extend({
  coverAsset: code.nullable().optional(),
})

export const upsertSceneSchema = z.object({
  code,
  title: z.string().default(''),
  intention: z.string().default(''),
  position: z.number().int().optional(),
  meta: z.record(z.string(), z.unknown()).default({}),
})

export const upsertShotSchema = z.object({
  code,
  scene: code.nullable().optional(),
  title: z.string().default(''),
  intention: z.string().default(''),
  script: z.string().default(''),
  position: z.number().int().optional(),
  meta: z.record(z.string(), z.unknown()).default({}),
})

export const upsertLibraryItemSchema = z.object({
  code,
  kind: z.enum(LIBRARY_KINDS),
  name: z.string().trim().min(1),
  description: z.string().default(''),
  meta: z.record(z.string(), z.unknown()).default({}),
})

/** An input asset: an existing asset code (A0012) or a file path to import on the fly. */
export const inputRefSchema = z.object({
  asset: z.string().min(1),
  role: z.enum(INPUT_ROLES),
  label: z.string().default(''),
})

/**
 * Record a result: the file plus everything that produced it. Used by `folio register`
 * after Claude ran a generation with its own tools, and by importers.
 */
export const registerSchema = z.object({
  /** Local absolute path or https URL. Remote files are downloaded; URLs are never stored. */
  source: z.string().min(1),
  kind: z.enum(ASSET_KINDS).optional(),
  title: z.string().default(''),
  scene: code.nullable().optional(),
  shot: code.nullable().optional(),
  library: code.nullable().optional(),
  status: z.enum(ASSET_STATUSES).default('pending'),
  round: z.string().nullable().optional(),
  createdBy: z.string().default('claude'),
  /** Keep an existing asset code (importers only); normally the server assigns the next one. */
  code: z.string().regex(/^A\d{4,}$/).optional(),
  /** Existing material without known generation context. */
  importedFrom: z.string().optional(),
  /** Direct parent asset code (what this was made from). */
  parent: code.nullable().optional(),
  replaces: z.array(code).default([]),
  /** Fulfil a generation request created from the UI (keeps rerun lineage). */
  fulfils: z.string().optional(),
  /** Several files from one run share one generation record: pass the id the first call returned. */
  generationId: z.string().optional(),
  generation: z
    .object({
      provider: z.string().default('runway'),
      model: z.string().min(1),
      mode: z.enum(GENERATION_MODES),
      prompt: z.string().default(''),
      promptParts: z.record(z.string(), z.string()).default({}),
      params: z.record(z.string(), z.unknown()).default({}),
      inputs: z.array(inputRefSchema).default([]),
      resolves: z.array(z.string()).default([]),
      providerTaskId: z.string().nullable().optional(),
      credits: z.number().nullable().optional(),
    })
    .optional(),
})
export type RegisterInput = z.input<typeof registerSchema>

/** "Rerun" / "Rerun with changes" from the UI: creates a request the agent (or server) runs. */
export const requestGenerationSchema = z.object({
  rerunOf: z.string().optional(),
  fromAsset: code.optional(),
  shot: code.nullable().optional(),
  scene: code.nullable().optional(),
  kind: z.enum(ASSET_KINDS).optional(),
  model: z.string().optional(),
  mode: z.enum(GENERATION_MODES).optional(),
  prompt: z.string().optional(),
  params: z.record(z.string(), z.unknown()).optional(),
  inputs: z.array(inputRefSchema).optional(),
  resolves: z.array(z.string()).default([]),
  note: z.string().default(''),
  count: z.number().int().min(1).max(8).default(1),
  requestedBy: z.string().default('lucas'),
})
export type RequestGenerationInput = z.input<typeof requestGenerationSchema>

export const updateGenerationSchema = z.object({
  status: z.enum(GENERATION_STATUSES).optional(),
  providerTaskId: z.string().nullable().optional(),
  error: z.string().nullable().optional(),
})

export const updateAssetSchema = z.object({
  status: z.enum(ASSET_STATUSES).optional(),
  title: z.string().optional(),
  liked: z.boolean().optional(),
  round: z.string().nullable().optional(),
  shot: code.nullable().optional(),
  scene: code.nullable().optional(),
})

export const addCommentSchema = z.object({
  type: z.enum(COMMENT_TYPES).default('note'),
  body: z.string().trim().min(1),
  author: z.string().default('lucas'),
})

export const setSlotSchema = z.object({
  ownerType: z.enum(SLOT_OWNERS),
  owner: code,
  role: z.enum(INPUT_ROLES),
  asset: code.nullable(),
})

// ---------- response shapes ----------

export interface AssetSummary {
  id: string
  code: string
  kind: Asset['kind']
  title: string
  status: Asset['status']
  url: string
  /** Small JPEG preview (also for videos). */
  thumbUrl: string
  shotCode: string | null
  sceneCode: string | null
}

export interface ProjectSummary extends Project {
  counts: { scenes: number; shots: number; assets: number; pending: number; openRevisions: number }
  cover: AssetSummary | null
}

export interface ShotRow extends Shot {
  sceneCode: string | null
  counts: { assets: number; pending: number; approved: number; openRevisions: number }
  slots: SlotView[]
  latest: AssetSummary | null
}

export interface SceneRow extends Scene {
  slots: SlotView[]
}

export interface SlotView extends Slot {
  asset: AssetSummary | null
}

export interface LibraryRow extends LibraryItem {
  slots: SlotView[]
  assets: AssetSummary[]
}

export interface ProjectDetail {
  project: Project
  scenes: SceneRow[]
  shots: ShotRow[]
  library: LibraryRow[]
}

export interface AssetView extends Asset {
  url: string
  thumbUrl: string
  shotCode: string | null
  sceneCode: string | null
  openRevisions: number
  commentCount: number
}

export interface GenerationView extends Generation {
  inputs: (GenerationInput & { asset: AssetSummary })[]
  outputs: AssetSummary[]
}

export interface AssetDetail {
  asset: AssetView
  generation: GenerationView | null
  comments: Comment[]
  lineage: {
    /** Chain from the oldest ancestor to the direct parent. */
    ancestors: AssetSummary[]
    /** Made from this asset (edits, redos, videos it started). */
    children: AssetSummary[]
    /** Same generation run: parallel tries. */
    siblings: AssetSummary[]
    /** Generations that used this asset as an input (e.g. videos from this start frame). */
    usedIn: { generationId: string; role: GenerationInput['role']; outputs: AssetSummary[] }[]
  }
}

export interface QueueItem {
  kind: 'revision' | 'request'
  /** Revision: the comment; request: the requested generation. */
  comment?: Comment & { asset: AssetSummary }
  generation?: GenerationView
}

export interface ShotDetail {
  shot: ShotRow
  scene: SceneRow | null
  assets: AssetView[]
  generations: GenerationView[]
}
