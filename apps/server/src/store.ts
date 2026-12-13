/**
 * Data access and domain rules. Routes stay thin; everything that changes data goes through
 * here so the rules (asset codes, version links, superseded status, events) live in one place.
 */
import type {
  Asset,
  AssetDetail,
  AssetSummary,
  AssetView,
  Comment,
  Generation,
  GenerationInput,
  GenerationView,
  InputRole,
  LibraryItem,
  LibraryRow,
  Project,
  ProjectDetail,
  ProjectSummary,
  QueueItem,
  Scene,
  SceneRow,
  Shot,
  ShotDetail,
  ShotRow,
  Slot,
  SlotView,
} from '@folio/shared'
import type { z } from 'zod'
import type {
  addCommentSchema,
  createProjectSchema,
  registerSchema,
  requestGenerationSchema,
  setSlotSchema,
  updateAssetSchema,
  updateGenerationSchema,
  updateProjectSchema,
  upsertLibraryItemSchema,
  upsertSceneSchema,
  upsertShotSchema,
} from '@folio/shared'
import { getDb, json, newId, now, parse, tx } from './db.ts'
import { emit } from './events.ts'
import { ensureProjectDir, mediaUrl, storeMedia, thumbUrl } from './media.ts'

type Row = Record<string, any>

export class HttpError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}
const notFound = (what: string) => new HttpError(404, `${what} not found`)

// ---------- row mappers ----------

const toProject = (r: Row): Project => ({
  id: r.id,
  slug: r.slug,
  name: r.name,
  description: r.description,
  context: r.context,
  coverAssetId: r.cover_asset_id,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
})
const toScene = (r: Row): Scene => ({
  id: r.id,
  projectId: r.project_id,
  code: r.code,
  title: r.title,
  intention: r.intention,
  position: r.position,
  meta: parse(r.meta, {}),
})
const toShot = (r: Row): Shot => ({
  id: r.id,
  projectId: r.project_id,
  sceneId: r.scene_id,
  code: r.code,
  title: r.title,
  intention: r.intention,
  script: r.script,
  position: r.position,
  meta: parse(r.meta, {}),
})
const toLibrary = (r: Row): LibraryItem => ({
  id: r.id,
  projectId: r.project_id,
  kind: r.kind,
  code: r.code,
  name: r.name,
  description: r.description,
  meta: parse(r.meta, {}),
})
const toAsset = (r: Row): Asset => ({
  id: r.id,
  projectId: r.project_id,
  code: r.code,
  kind: r.kind,
  file: r.file,
  mime: r.mime,
  width: r.width,
  height: r.height,
  durationSec: r.duration_sec,
  title: r.title,
  status: r.status,
  origin: r.origin,
  importedFrom: r.imported_from,
  generationId: r.generation_id,
  parentId: r.parent_id,
  replaces: parse(r.replaces, []),
  sceneId: r.scene_id,
  shotId: r.shot_id,
  libraryItemId: r.library_item_id,
  round: r.round,
  liked: !!r.liked,
  createdBy: r.created_by,
  createdAt: r.created_at,
})
const toGeneration = (r: Row): Generation => ({
  id: r.id,
  projectId: r.project_id,
  kind: r.kind,
  provider: r.provider,
  model: r.model,
  mode: r.mode,
  prompt: r.prompt,
  promptParts: parse(r.prompt_parts, {}),
  params: parse(r.params, {}),
  executor: r.executor,
  status: r.status,
  sceneId: r.scene_id,
  shotId: r.shot_id,
  libraryItemId: r.library_item_id,
  rerunOf: r.rerun_of,
  parentAssetId: r.parent_asset_id,
  resolves: parse(r.resolves, []),
  note: r.note,
  providerTaskId: r.provider_task_id,
  credits: r.credits,
  error: r.error,
  requestedBy: r.requested_by,
  createdAt: r.created_at,
  finishedAt: r.finished_at,
})
const toComment = (r: Row): Comment => ({
  id: r.id,
  assetId: r.asset_id,
  type: r.type,
  body: r.body,
  author: r.author,
  createdAt: r.created_at,
  resolvedBy: r.resolved_by,
})

const ASSET_SELECT = `
  SELECT a.*, sh.code AS shot_code, sc.code AS scene_code,
    (SELECT COUNT(*) FROM comments c WHERE c.asset_id = a.id) AS comment_count,
    (SELECT COUNT(*) FROM comments c WHERE c.asset_id = a.id AND c.type = 'revise' AND c.resolved_by IS NULL) AS open_revisions
  FROM assets a
  LEFT JOIN shots sh ON sh.id = a.shot_id
  LEFT JOIN scenes sc ON sc.id = a.scene_id`

const toSummary = (r: Row): AssetSummary => ({
  id: r.id,
  code: r.code,
  kind: r.kind,
  title: r.title,
  status: r.status,
  url: mediaUrl(r.file),
  thumbUrl: thumbUrl(r.file),
  shotCode: r.shot_code ?? null,
  sceneCode: r.scene_code ?? null,
})
const toAssetView = (r: Row): AssetView => ({
  ...toAsset(r),
  url: mediaUrl(r.file),
  thumbUrl: thumbUrl(r.file),
  shotCode: r.shot_code ?? null,
  sceneCode: r.scene_code ?? null,
  openRevisions: r.open_revisions ?? 0,
  commentCount: r.comment_count ?? 0,
})

// ---------- lookups ----------

const db = () => getDb()

export function projectBySlug(slug: string): Project {
  const r = db().prepare('SELECT * FROM projects WHERE slug = ?').get(slug)
  if (!r) throw notFound(`Project "${slug}"`)
  return toProject(r as Row)
}

function idByCode(table: 'scenes' | 'shots' | 'library_items', projectId: string, code: string | null | undefined) {
  if (code == null) return null
  const r = db().prepare(`SELECT id FROM ${table} WHERE project_id = ? AND code = ?`).get(projectId, code) as Row | undefined
  if (!r) throw notFound(`${table === 'library_items' ? 'Library item' : table.slice(0, -1)} "${code}"`)
  return r.id as string
}

function assetRow(projectId: string, codeOrId: string): Row {
  const r = db()
    .prepare(`${ASSET_SELECT} WHERE a.project_id = ? AND (a.code = ? OR a.id = ?)`)
    .get(projectId, codeOrId, codeOrId) as Row | undefined
  if (!r) throw notFound(`Asset "${codeOrId}"`)
  return r
}

const summariesWhere = (where: string, ...args: any[]) =>
  (db().prepare(`${ASSET_SELECT} WHERE ${where} ORDER BY a.created_at, a.code`).all(...args) as Row[]).map(toSummary)

// ---------- projects ----------

export function listProjects(): ProjectSummary[] {
  const rows = db().prepare('SELECT * FROM projects ORDER BY updated_at DESC').all() as Row[]
  return rows.map((r) => {
    const p = toProject(r)
    const c = db()
      .prepare(
        `SELECT
          (SELECT COUNT(*) FROM scenes WHERE project_id = $id) AS scenes,
          (SELECT COUNT(*) FROM shots WHERE project_id = $id) AS shots,
          (SELECT COUNT(*) FROM assets WHERE project_id = $id AND status != 'rejected') AS assets,
          (SELECT COUNT(*) FROM assets WHERE project_id = $id AND status = 'pending') AS pending,
          (SELECT COUNT(*) FROM comments c JOIN assets a ON a.id = c.asset_id
             WHERE a.project_id = $id AND c.type = 'revise' AND c.resolved_by IS NULL) AS openRevisions`,
      )
      .get({ id: p.id }) as ProjectSummary['counts']
    const coverRow = p.coverAssetId
      ? (db().prepare(`${ASSET_SELECT} WHERE a.id = ?`).get(p.coverAssetId) as Row | undefined)
      : (db()
          .prepare(`${ASSET_SELECT} WHERE a.project_id = ? AND a.kind = 'image' AND a.status = 'approved' ORDER BY a.created_at DESC LIMIT 1`)
          .get(p.id) as Row | undefined)
    return { ...p, counts: { ...c }, cover: coverRow ? toSummary(coverRow) : null }
  })
}

export function createProject(input: z.output<typeof createProjectSchema>): Project {
  if (db().prepare('SELECT 1 FROM projects WHERE slug = ?').get(input.slug))
    throw new HttpError(409, `Project "${input.slug}" already exists`)
  const id = newId()
  const t = now()
  db()
    .prepare('INSERT INTO projects (id, slug, name, description, context, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(id, input.slug, input.name, input.description, input.context, t, t)
  ensureProjectDir(input.slug)
  emit({ type: 'project.changed', projectId: id })
  return projectBySlug(input.slug)
}

export function updateProject(slug: string, input: z.output<typeof updateProjectSchema>): Project {
  const p = projectBySlug(slug)
  const cover = input.coverAsset === undefined ? p.coverAssetId : input.coverAsset && assetRow(p.id, input.coverAsset).id
  db()
    .prepare('UPDATE projects SET name = ?, description = ?, context = ?, cover_asset_id = ?, updated_at = ? WHERE id = ?')
    .run(input.name ?? p.name, input.description ?? p.description, input.context ?? p.context, cover ?? null, now(), p.id)
  emit({ type: 'project.changed', projectId: p.id })
  return projectBySlug(slug)
}

const touch = (projectId: string) => db().prepare('UPDATE projects SET updated_at = ? WHERE id = ?').run(now(), projectId)

function nextPosition(table: string, projectId: string) {
  const r = db().prepare(`SELECT COALESCE(MAX(position), -1) + 1 AS n FROM ${table} WHERE project_id = ?`).get(projectId) as Row
  return r.n as number
}

export function upsertScene(slug: string, input: z.output<typeof upsertSceneSchema>): Scene {
  const p = projectBySlug(slug)
  const existing = db().prepare('SELECT * FROM scenes WHERE project_id = ? AND code = ?').get(p.id, input.code) as Row | undefined
  if (existing) {
    db()
      .prepare('UPDATE scenes SET title = ?, intention = ?, position = ?, meta = ? WHERE id = ?')
      .run(input.title, input.intention, input.position ?? existing.position, json(input.meta), existing.id)
  } else {
    db()
      .prepare('INSERT INTO scenes (id, project_id, code, title, intention, position, meta) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(newId(), p.id, input.code, input.title, input.intention, input.position ?? nextPosition('scenes', p.id), json(input.meta))
  }
  touch(p.id)
  emit({ type: 'project.changed', projectId: p.id })
  return toScene(db().prepare('SELECT * FROM scenes WHERE project_id = ? AND code = ?').get(p.id, input.code) as Row)
}

export function upsertShot(slug: string, input: z.output<typeof upsertShotSchema>): Shot {
  const p = projectBySlug(slug)
  const sceneId = idByCode('scenes', p.id, input.scene)
  const existing = db().prepare('SELECT * FROM shots WHERE project_id = ? AND code = ?').get(p.id, input.code) as Row | undefined
  if (existing) {
    db()
      .prepare('UPDATE shots SET scene_id = ?, title = ?, intention = ?, script = ?, position = ?, meta = ? WHERE id = ?')
      .run(
        input.scene === undefined ? existing.scene_id : sceneId,
        input.title,
        input.intention,
        input.script,
        input.position ?? existing.position,
        json(input.meta),
        existing.id,
      )
  } else {
    db()
      .prepare('INSERT INTO shots (id, project_id, scene_id, code, title, intention, script, position, meta) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(newId(), p.id, sceneId, input.code, input.title, input.intention, input.script, input.position ?? nextPosition('shots', p.id), json(input.meta))
  }
  touch(p.id)
  emit({ type: 'project.changed', projectId: p.id })
  return toShot(db().prepare('SELECT * FROM shots WHERE project_id = ? AND code = ?').get(p.id, input.code) as Row)
}

export function upsertLibraryItem(slug: string, input: z.output<typeof upsertLibraryItemSchema>): LibraryItem {
  const p = projectBySlug(slug)
  const existing = db().prepare('SELECT * FROM library_items WHERE project_id = ? AND code = ?').get(p.id, input.code) as Row | undefined
  if (existing) {
    db()
      .prepare('UPDATE library_items SET kind = ?, name = ?, description = ?, meta = ? WHERE id = ?')
      .run(input.kind, input.name, input.description, json(input.meta), existing.id)
  } else {
    db()
      .prepare('INSERT INTO library_items (id, project_id, kind, code, name, description, meta) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(newId(), p.id, input.kind, input.code, input.name, input.description, json(input.meta))
  }
  touch(p.id)
  emit({ type: 'project.changed', projectId: p.id })
  return toLibrary(db().prepare('SELECT * FROM library_items WHERE project_id = ? AND code = ?').get(p.id, input.code) as Row)
}

// ---------- slots ----------

function slotsFor(ownerType: Slot['ownerType'], ownerId: string): SlotView[] {
  const rows = db().prepare('SELECT * FROM slots WHERE owner_type = ? AND owner_id = ? ORDER BY position').all(ownerType, ownerId) as Row[]
  return rows.map((r) => {
    const a = r.asset_id ? (db().prepare(`${ASSET_SELECT} WHERE a.id = ?`).get(r.asset_id) as Row | undefined) : undefined
    return {
      id: r.id,
      projectId: r.project_id,
      ownerType: r.owner_type,
      ownerId: r.owner_id,
      role: r.role,
      assetId: r.asset_id,
      position: r.position,
      asset: a ? toSummary(a) : null,
    }
  })
}

/** Pin an asset to a role on a scene / shot / library item. One asset per (owner, role); null clears it. */
export function setSlot(slug: string, input: z.output<typeof setSlotSchema>): SlotView[] {
  const p = projectBySlug(slug)
  const table = input.ownerType === 'scene' ? 'scenes' : input.ownerType === 'shot' ? 'shots' : 'library_items'
  const ownerId = idByCode(table, p.id, input.owner)!
  const assetId = input.asset ? assetRow(p.id, input.asset).id : null
  const existing = db().prepare('SELECT id FROM slots WHERE owner_type = ? AND owner_id = ? AND role = ?').get(input.ownerType, ownerId, input.role) as
    | Row
    | undefined
  if (existing) db().prepare('UPDATE slots SET asset_id = ? WHERE id = ?').run(assetId, existing.id)
  else {
    const pos = (db().prepare('SELECT COUNT(*) AS n FROM slots WHERE owner_type = ? AND owner_id = ?').get(input.ownerType, ownerId) as Row).n
    db()
      .prepare('INSERT INTO slots (id, project_id, owner_type, owner_id, role, asset_id, position) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(newId(), p.id, input.ownerType, ownerId, input.role, assetId, pos)
  }
  emit({ type: 'project.changed', projectId: p.id })
  return slotsFor(input.ownerType, ownerId)
}

// ---------- project detail ----------

function shotRow(r: Row): ShotRow {
  const shot = toShot(r)
  const c = db()
    .prepare(
      `SELECT COUNT(*) AS assets,
        SUM(status = 'pending') AS pending,
        SUM(status = 'approved') AS approved,
        (SELECT COUNT(*) FROM comments c JOIN assets a2 ON a2.id = c.asset_id
          WHERE a2.shot_id = $id AND c.type = 'revise' AND c.resolved_by IS NULL) AS openRevisions
       FROM assets WHERE shot_id = $id AND status != 'rejected'`,
    )
    .get({ id: shot.id }) as Row
  const latest = db().prepare(`${ASSET_SELECT} WHERE a.shot_id = ? AND a.status != 'rejected' ORDER BY a.created_at DESC LIMIT 1`).get(shot.id) as
    | Row
    | undefined
  return {
    ...shot,
    sceneCode: r.scene_code ?? null,
    counts: { assets: c.assets ?? 0, pending: c.pending ?? 0, approved: c.approved ?? 0, openRevisions: c.openRevisions ?? 0 },
    slots: slotsFor('shot', shot.id),
    latest: latest ? toSummary(latest) : null,
  }
}

const sceneRow = (r: Row): SceneRow => ({ ...toScene(r), slots: slotsFor('scene', r.id) })

export function projectDetail(slug: string): ProjectDetail {
  const project = projectBySlug(slug)
  const scenes = (db().prepare('SELECT * FROM scenes WHERE project_id = ? ORDER BY position, code').all(project.id) as Row[]).map(sceneRow)
  const shots = (
    db()
      .prepare('SELECT s.*, sc.code AS scene_code FROM shots s LEFT JOIN scenes sc ON sc.id = s.scene_id WHERE s.project_id = ? ORDER BY s.position, s.code')
      .all(project.id) as Row[]
  ).map(shotRow)
  const library = (db().prepare('SELECT * FROM library_items WHERE project_id = ? ORDER BY kind, code').all(project.id) as Row[]).map(
    (r): LibraryRow => ({
      ...toLibrary(r),
      slots: slotsFor('library', r.id),
      assets: summariesWhere(`a.library_item_id = ? AND a.status != 'rejected'`, r.id),
    }),
  )
  return { project, scenes, shots, library }
}

// ---------- assets ----------

export interface AssetFilter {
  shot?: string
  scene?: string
  library?: string
  kind?: string
  status?: string[]
  includeRejected?: boolean
  round?: string
  limit?: number
}

export function listAssets(slug: string, f: AssetFilter = {}): AssetView[] {
  const p = projectBySlug(slug)
  const where = ['a.project_id = $project']
  const args: Record<string, any> = { project: p.id }
  const add = (clause: string, key: string, value: unknown) => {
    where.push(clause)
    args[key] = value
  }
  if (f.shot) add('a.shot_id = $shot', 'shot', idByCode('shots', p.id, f.shot))
  if (f.scene) add('a.scene_id = $scene', 'scene', idByCode('scenes', p.id, f.scene))
  if (f.library) add('a.library_item_id = $lib', 'lib', idByCode('library_items', p.id, f.library))
  if (f.kind) add('a.kind = $kind', 'kind', f.kind)
  if (f.round) add('a.round = $round', 'round', f.round)
  if (f.status?.length) where.push(`a.status IN (${f.status.map((s) => `'${s.replace(/'/g, '')}'`).join(',')})`)
  else if (!f.includeRejected) where.push(`a.status != 'rejected'`)
  const sql = `${ASSET_SELECT} WHERE ${where.join(' AND ')} ORDER BY a.created_at DESC, a.code DESC ${f.limit ? `LIMIT ${Math.floor(f.limit)}` : ''}`
  return (db().prepare(sql).all(args) as Row[]).map(toAssetView)
}

function generationView(r: Row): GenerationView {
  const g = toGeneration(r)
  const inputs = (
    db()
      .prepare(`SELECT gi.*, x.* , gi.position AS input_position FROM generation_inputs gi
        JOIN (${ASSET_SELECT}) x ON x.id = gi.asset_id
        WHERE gi.generation_id = ? ORDER BY gi.position`)
      .all(g.id) as Row[]
  ).map(
    (x): GenerationInput & { asset: AssetSummary } => ({
      generationId: g.id,
      assetId: x.asset_id,
      role: x.role,
      label: x.label,
      position: x.input_position,
      asset: toSummary(x),
    }),
  )
  return { ...g, inputs, outputs: summariesWhere('a.generation_id = ?', g.id) }
}

export function assetDetail(slug: string, code: string): AssetDetail {
  const p = projectBySlug(slug)
  const r = assetRow(p.id, code)
  const asset = toAssetView(r)
  const genRow = asset.generationId ? (db().prepare('SELECT * FROM generations WHERE id = ?').get(asset.generationId) as Row | undefined) : undefined
  const comments = (db().prepare('SELECT * FROM comments WHERE asset_id = ? ORDER BY created_at').all(asset.id) as Row[]).map(toComment)

  const ancestors: AssetSummary[] = []
  const seen = new Set([asset.id])
  let parentId = asset.parentId
  while (parentId && !seen.has(parentId)) {
    seen.add(parentId)
    const pr = db().prepare(`${ASSET_SELECT} WHERE a.id = ?`).get(parentId) as Row | undefined
    if (!pr) break
    ancestors.unshift(toSummary(pr))
    parentId = pr.parent_id
  }
  const usedIn = (
    db()
      .prepare(`SELECT generation_id, role FROM generation_inputs WHERE asset_id = ? ORDER BY generation_id`)
      .all(asset.id) as Row[]
  ).map((u) => ({ generationId: u.generation_id, role: u.role as InputRole, outputs: summariesWhere('a.generation_id = ?', u.generation_id) }))

  return {
    asset,
    generation: genRow ? generationView(genRow) : null,
    comments,
    lineage: {
      ancestors,
      children: summariesWhere(`a.parent_id = ? OR EXISTS (SELECT 1 FROM json_each(a.replaces) WHERE value = ?)`, asset.id, asset.id),
      siblings: asset.generationId ? summariesWhere('a.generation_id = ? AND a.id != ?', asset.generationId, asset.id) : [],
      usedIn,
    },
  }
}

export function shotDetail(slug: string, code: string): ShotDetail {
  const p = projectBySlug(slug)
  const r = db()
    .prepare('SELECT s.*, sc.code AS scene_code FROM shots s LEFT JOIN scenes sc ON sc.id = s.scene_id WHERE s.project_id = ? AND s.code = ?')
    .get(p.id, code) as Row | undefined
  if (!r) throw notFound(`Shot "${code}"`)
  const shot = shotRow(r)
  const sceneR = shot.sceneId ? (db().prepare('SELECT * FROM scenes WHERE id = ?').get(shot.sceneId) as Row) : null
  const generations = (db().prepare('SELECT * FROM generations WHERE shot_id = ? ORDER BY created_at DESC').all(shot.id) as Row[]).map(generationView)
  return {
    shot,
    scene: sceneR ? sceneRow(sceneR) : null,
    assets: (db().prepare(`${ASSET_SELECT} WHERE a.shot_id = ? ORDER BY a.created_at DESC`).all(shot.id) as Row[]).map(toAssetView),
    generations,
  }
}

export function updateAsset(slug: string, code: string, input: z.output<typeof updateAssetSchema>): AssetView {
  const p = projectBySlug(slug)
  const r = assetRow(p.id, code)
  tx(db(), () => {
    db()
      .prepare(
        `UPDATE assets SET status = ?, status_before_superseded = ?, title = ?, liked = ?, round = ?, shot_id = ?, scene_id = ? WHERE id = ?`,
      )
      .run(
        input.status ?? r.status,
        input.status && input.status !== 'superseded' ? null : r.status_before_superseded,
        input.title ?? r.title,
        input.liked === undefined ? r.liked : input.liked ? 1 : 0,
        input.round === undefined ? r.round : input.round,
        input.shot === undefined ? r.shot_id : idByCode('shots', p.id, input.shot),
        input.scene === undefined ? r.scene_id : idByCode('scenes', p.id, input.scene),
        r.id,
      )
    if (input.status) refreshVersions(p.id, [r.id])
  })
  touch(p.id)
  emit({ type: 'asset.changed', projectId: p.id, assetId: r.id })
  return toAssetView(assetRow(p.id, r.id))
}

export function addComment(slug: string, code: string, input: z.output<typeof addCommentSchema>): Comment {
  const p = projectBySlug(slug)
  const r = assetRow(p.id, code)
  const id = newId()
  tx(db(), () => {
    db()
      .prepare('INSERT INTO comments (id, asset_id, type, body, author, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(id, r.id, input.type, input.body, input.author, now())
    // A revision request marks the asset "needs revision" and puts it on the queue.
    if (input.type === 'revise' && r.status !== 'revise') db().prepare(`UPDATE assets SET status = 'revise' WHERE id = ?`).run(r.id)
  })
  touch(p.id)
  emit({ type: 'asset.changed', projectId: p.id, assetId: r.id })
  return toComment(db().prepare('SELECT * FROM comments WHERE id = ?').get(id) as Row)
}

// ---------- register: record a finished result ----------

function allocateCode(projectId: string): string {
  const r = db().prepare('SELECT next_asset_no FROM projects WHERE id = ?').get(projectId) as Row
  db().prepare('UPDATE projects SET next_asset_no = next_asset_no + 1 WHERE id = ?').run(projectId)
  return 'A' + String(r.next_asset_no).padStart(4, '0')
}

/**
 * Add one file with everything that produced it. Creates (or reuses) a generation record,
 * links inputs by role, sets parent / replaces / resolves, and supersedes older versions.
 * Returns the new asset and the generation id, so several outputs of one run can share it.
 */
export async function register(slug: string, input: z.output<typeof registerSchema>) {
  const p = projectBySlug(slug)
  const sceneIdIn = idByCode('scenes', p.id, input.scene)
  let shotId = idByCode('shots', p.id, input.shot)
  const libraryItemId = idByCode('library_items', p.id, input.library)
  const parentRow = input.parent ? assetRow(p.id, input.parent) : null
  const replaces = input.replaces.map((c) => assetRow(p.id, c).id)
  const fulfils = input.fulfils ? (db().prepare('SELECT * FROM generations WHERE id = ?').get(input.fulfils) as Row | undefined) : undefined
  if (input.fulfils && !fulfils) throw notFound(`Generation request "${input.fulfils}"`)
  const shared = input.generationId ? (db().prepare('SELECT * FROM generations WHERE id = ?').get(input.generationId) as Row | undefined) : undefined
  if (input.generationId && !shared) throw notFound(`Generation "${input.generationId}"`)

  // Inputs given as file paths are imported first, so every input is an asset with a lineage.
  const inputs: { assetId: string; role: InputRole; label: string }[] = []
  for (const ref of input.generation?.inputs ?? []) {
    const isPath = ref.asset.includes('/') || ref.asset.startsWith('~')
    const id = isPath
      ? (await register(slug, { ...emptyRegister, source: ref.asset, importedFrom: ref.asset, title: ref.label, createdBy: input.createdBy })).asset.id
      : assetRow(p.id, ref.asset).id
    inputs.push({ assetId: id, role: ref.role, label: ref.label })
  }
  // Default placement: inherit shot / scene from the fulfilled request or the parent.
  shotId ??= (fulfils?.shot_id as string | undefined) ?? (shared?.shot_id as string | undefined) ?? parentRow?.shot_id ?? null
  const sceneId =
    sceneIdIn ??
    ((shotId ? (db().prepare('SELECT scene_id FROM shots WHERE id = ?').get(shotId) as Row | undefined)?.scene_id : null) as string | null) ??
    parentRow?.scene_id ??
    null

  const code = tx(db(), () => {
    if (!input.code) return allocateCode(p.id)
    if (db().prepare('SELECT 1 FROM assets WHERE project_id = ? AND code = ?').get(p.id, input.code))
      throw new HttpError(409, `Asset code ${input.code} is already used`)
    db().prepare('UPDATE projects SET next_asset_no = MAX(next_asset_no, ?) WHERE id = ?').run(Number(input.code.slice(1)) + 1, p.id)
    return input.code
  })
  const folder =
    (shotId && (db().prepare('SELECT code FROM shots WHERE id = ?').get(shotId) as Row).code) ||
    (libraryItemId && (db().prepare('SELECT code FROM library_items WHERE id = ?').get(libraryItemId) as Row).code) ||
    (sceneId && (db().prepare('SELECT code FROM scenes WHERE id = ?').get(sceneId) as Row).code) ||
    'unsorted'
  const stored = await storeMedia(p.slug, folder, code, input.source)
  if (input.kind && input.kind !== stored.kind) throw new HttpError(400, `Expected a ${input.kind}, got a ${stored.kind}`)

  const assetId = newId()
  const t = now()
  let generationId: string | null = shared?.id ?? null
  tx(db(), () => {
    if (!generationId && fulfils) {
      generationId = fulfils.id
      const g = input.generation
      db()
        .prepare(
          `UPDATE generations SET status = 'succeeded', finished_at = ?, model = COALESCE(?, model), mode = COALESCE(?, mode),
           prompt = COALESCE(?, prompt), params = COALESCE(?, params), provider_task_id = COALESCE(?, provider_task_id),
           credits = COALESCE(?, credits) WHERE id = ?`,
        )
        .run(t, g?.model ?? null, g?.mode ?? null, g?.prompt || null, g ? json(g.params) : null, g?.providerTaskId ?? null, g?.credits ?? null, fulfils.id)
    } else if (!generationId && input.generation) {
      generationId = newId()
      const g = input.generation
      db()
        .prepare(
          `INSERT INTO generations (id, project_id, kind, provider, model, mode, prompt, prompt_parts, params, executor, status,
            scene_id, shot_id, library_item_id, parent_asset_id, resolves, provider_task_id, credits, requested_by, created_at, finished_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'external', 'succeeded', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          generationId,
          p.id,
          stored.kind,
          g.provider,
          g.model,
          g.mode,
          g.prompt,
          json(g.promptParts),
          json(g.params),
          sceneId,
          shotId,
          libraryItemId,
          parentRow?.id ?? null,
          json(g.resolves),
          g.providerTaskId ?? null,
          g.credits ?? null,
          input.createdBy,
          t,
          t,
        )
    }
    if (generationId && inputs.length) {
      const ins = db().prepare('INSERT OR IGNORE INTO generation_inputs (generation_id, asset_id, role, label, position) VALUES (?, ?, ?, ?, ?)')
      inputs.forEach((x, i) => ins.run(generationId, x.assetId, x.role, x.label, i))
    }
    const parentId = parentRow?.id ?? (fulfils?.parent_asset_id as string | undefined) ?? (shared?.parent_asset_id as string | undefined) ?? null
    db()
      .prepare(
        `INSERT INTO assets (id, project_id, code, kind, file, mime, width, height, title, status, origin, imported_from, generation_id,
          parent_id, replaces, scene_id, shot_id, library_item_id, round, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        assetId,
        p.id,
        code,
        stored.kind,
        stored.file,
        stored.mime,
        stored.width,
        stored.height,
        input.title,
        input.status,
        generationId ? 'generated' : parentId ? 'edited' : 'imported',
        input.importedFrom ?? null,
        generationId,
        parentId,
        json(replaces),
        sceneId,
        shotId,
        libraryItemId,
        input.round ?? null,
        input.createdBy,
        t,
      )
    // Revision comments this result answers.
    const resolves = [
      ...(input.generation?.resolves ?? []),
      ...parse<string[]>(fulfils?.resolves, []),
      ...parse<string[]>(shared?.resolves, []),
    ]
    for (const cid of resolves) db().prepare('UPDATE comments SET resolved_by = ? WHERE id = ? AND resolved_by IS NULL').run(assetId, cid)
    refreshVersions(p.id, [assetId])
  })
  touch(p.id)
  emit({ type: 'asset.changed', projectId: p.id, assetId })
  if (generationId) emit({ type: 'generation.changed', projectId: p.id, generationId })
  return { asset: toAssetView(assetRow(p.id, assetId)), generationId }
}

const emptyRegister: z.output<typeof registerSchema> = {
  source: '',
  title: '',
  status: 'approved',
  createdBy: 'claude',
  replaces: [],
}

/**
 * Keep "superseded" honest after assets are added or re-judged (ported from AssetBoard):
 * an older version that was pending / revise becomes superseded once a newer, non-rejected
 * version exists, and its open revision comments are resolved by the newest one. If every
 * newer version is later rejected, the older one gets its previous status back.
 * Picked versions (approved, alternate) are never changed.
 */
function refreshVersions(projectId: string, changed: string[]) {
  const rows = db().prepare('SELECT id, status, status_before_superseded, parent_id, replaces, created_at FROM assets WHERE project_id = ?').all(projectId) as Row[]
  const by = new Map(rows.map((r) => [r.id as string, r]))
  const parentsOf = (r: Row) => [...new Set([...(parse<string[]>(r.replaces, [])), ...(r.parent_id ? [r.parent_id] : [])])]
  const kids = new Map<string, string[]>()
  for (const r of rows) for (const pid of parentsOf(r)) kids.set(pid, [...(kids.get(pid) ?? []), r.id])

  const newer = (id: string, seen = new Set<string>()): Row[] => {
    const out: Row[] = []
    for (const k of kids.get(id) ?? []) {
      if (seen.has(k)) continue
      seen.add(k)
      const kr = by.get(k)!
      if (kr.status !== 'rejected') out.push(kr)
      out.push(...newer(k, seen))
    }
    return out
  }

  const todo = changed.flatMap((id) => (by.get(id) ? parentsOf(by.get(id)!) : []))
  const seen = new Set<string>()
  while (todo.length) {
    const id = todo.pop()!
    if (seen.has(id) || !by.has(id)) continue
    seen.add(id)
    const a = by.get(id)!
    todo.push(...parentsOf(a))
    if (changed.includes(id)) continue
    const later = newer(id)
    if (later.length && (a.status === 'pending' || a.status === 'revise')) {
      const latest = later.sort((x, y) => String(y.created_at).localeCompare(String(x.created_at)))[0]
      db().prepare(`UPDATE assets SET status_before_superseded = status, status = 'superseded' WHERE id = ?`).run(id)
      db().prepare(`UPDATE comments SET resolved_by = ? WHERE asset_id = ? AND type = 'revise' AND resolved_by IS NULL`).run(latest.id, id)
    } else if (!later.length && a.status === 'superseded' && a.status_before_superseded) {
      db().prepare('UPDATE assets SET status = status_before_superseded, status_before_superseded = NULL WHERE id = ?').run(id)
      db()
        .prepare(`UPDATE comments SET resolved_by = NULL WHERE asset_id = ? AND resolved_by IN (SELECT id FROM assets WHERE status = 'rejected')`)
        .run(id)
    }
  }
}

// ---------- generation requests (Rerun from the UI) ----------

/**
 * Queue a generation for the agent: a fresh copy of an earlier generation with optional
 * changes, or a new request on a shot. Claude Code picks these up with `folio queue` and
 * fulfils them with `folio register --fulfils <id>`.
 */
export function requestGeneration(slug: string, input: z.output<typeof requestGenerationSchema>): GenerationView[] {
  const p = projectBySlug(slug)
  const base = input.rerunOf ? (db().prepare('SELECT * FROM generations WHERE id = ?').get(input.rerunOf) as Row | undefined) : undefined
  if (input.rerunOf && !base) throw notFound(`Generation "${input.rerunOf}"`)
  const from = input.fromAsset ? assetRow(p.id, input.fromAsset) : null
  const baseInputs = base
    ? (db().prepare('SELECT asset_id, role, label FROM generation_inputs WHERE generation_id = ? ORDER BY position').all(base.id) as Row[])
    : []
  const inputs = input.inputs
    ? input.inputs.map((x) => ({ asset_id: assetRow(p.id, x.asset).id, role: x.role, label: x.label }))
    : baseInputs
  const shotId = input.shot !== undefined ? idByCode('shots', p.id, input.shot) : (base?.shot_id ?? from?.shot_id ?? null)
  const sceneId = input.scene !== undefined ? idByCode('scenes', p.id, input.scene) : (base?.scene_id ?? from?.scene_id ?? null)
  const kind = input.kind ?? base?.kind ?? from?.kind ?? 'image'
  const ids: string[] = []
  tx(db(), () => {
    for (let i = 0; i < input.count; i++) {
      const id = newId()
      ids.push(id)
      db()
        .prepare(
          `INSERT INTO generations (id, project_id, kind, provider, model, mode, prompt, prompt_parts, params, executor, status,
            scene_id, shot_id, library_item_id, rerun_of, parent_asset_id, resolves, note, requested_by, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'agent', 'requested', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          id,
          p.id,
          kind,
          base?.provider ?? 'runway',
          input.model ?? base?.model ?? '',
          input.mode ?? base?.mode ?? (kind === 'video' ? 'first_frame' : 'text_to_image'),
          input.prompt ?? base?.prompt ?? '',
          base?.prompt_parts ?? '{}',
          json({ ...parse(base?.params, {}), ...(input.params ?? {}) }),
          sceneId,
          shotId,
          base?.library_item_id ?? from?.library_item_id ?? null,
          base?.id ?? null,
          from?.id ?? base?.parent_asset_id ?? null,
          json(input.resolves),
          input.note,
          input.requestedBy,
          now(),
        )
      const ins = db().prepare('INSERT OR IGNORE INTO generation_inputs (generation_id, asset_id, role, label, position) VALUES (?, ?, ?, ?, ?)')
      inputs.forEach((x, j) => ins.run(id, x.asset_id, x.role, x.label, j))
    }
  })
  touch(p.id)
  for (const id of ids) emit({ type: 'generation.changed', projectId: p.id, generationId: id })
  return ids.map((id) => generationView(db().prepare('SELECT * FROM generations WHERE id = ?').get(id) as Row))
}

export function updateGeneration(slug: string, id: string, input: z.output<typeof updateGenerationSchema>): GenerationView {
  const p = projectBySlug(slug)
  const r = db().prepare('SELECT * FROM generations WHERE id = ? AND project_id = ?').get(id, p.id) as Row | undefined
  if (!r) throw notFound(`Generation "${id}"`)
  const status = input.status ?? r.status
  const done = ['succeeded', 'failed', 'cancelled'].includes(status)
  db()
    .prepare('UPDATE generations SET status = ?, provider_task_id = ?, error = ?, finished_at = ? WHERE id = ?')
    .run(
      status,
      input.providerTaskId === undefined ? r.provider_task_id : input.providerTaskId,
      input.error === undefined ? r.error : input.error,
      done ? (r.finished_at ?? now()) : null,
      id,
    )
  emit({ type: 'generation.changed', projectId: p.id, generationId: id })
  return generationView(db().prepare('SELECT * FROM generations WHERE id = ?').get(id) as Row)
}

export function getGeneration(slug: string, id: string): GenerationView {
  const p = projectBySlug(slug)
  const r = db().prepare('SELECT * FROM generations WHERE id = ? AND project_id = ?').get(id, p.id) as Row | undefined
  if (!r) throw notFound(`Generation "${id}"`)
  return generationView(r)
}

/** Work waiting for someone: open revision comments, then requested / running generations. */
export function queue(slug: string): QueueItem[] {
  const p = projectBySlug(slug)
  const revisions = (
    db()
      .prepare(
        `SELECT c.*, x.id AS a_id FROM comments c JOIN assets a ON a.id = c.asset_id
         JOIN (${ASSET_SELECT}) x ON x.id = a.id
         WHERE a.project_id = ? AND c.type = 'revise' AND c.resolved_by IS NULL AND a.status != 'rejected'
         ORDER BY c.created_at`,
      )
      .all(p.id) as Row[]
  ).map((r): QueueItem => ({ kind: 'revision', comment: { ...toComment(r), asset: toSummary(assetRow(p.id, r.a_id)) } }))
  const requests = (
    db()
      .prepare(`SELECT * FROM generations WHERE project_id = ? AND status IN ('requested', 'running') ORDER BY created_at`)
      .all(p.id) as Row[]
  ).map((r): QueueItem => ({ kind: 'request', generation: generationView(r) }))
  return [...requests, ...revisions]
}
