/**
 * One-off importer: copies the AssetBoard project ("Who Gets to Live Well") into Folio as
 * sample data. The AssetBoard folder is only read, never changed. Media files are cloned
 * (APFS copy-on-write), so the copy is instant and takes no extra disk space.
 *
 *   node apps/server/scripts/import-assetboard.ts [path/to/AssetBoard] [--slug who-gets-to-live-well] [--replace]
 *
 * Run it with the Folio server stopped, or restart the server afterwards.
 */
import fs from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import {
  createProjectSchema,
  registerSchema,
  setSlotSchema,
  upsertLibraryItemSchema,
  upsertSceneSchema,
  upsertShotSchema,
  type AssetStatus,
  type GenerationMode,
  type InputRole,
} from '@folio/shared'
import { projectDir } from '../src/config.ts'
import { getDb } from '../src/db.ts'
import * as store from '../src/store.ts'

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { slug: { type: 'string', default: 'who-gets-to-live-well' }, replace: { type: 'boolean' } },
})
const SRC = path.resolve(positionals[0] ?? path.join(process.env.HOME!, 'Documents/NYU/26Fall/FutureTech&Media/VideoProduction/AssetBoard'))
const slug = values.slug!
const read = (f: string) => JSON.parse(fs.readFileSync(path.join(SRC, 'data', f), 'utf8'))

type ABAsset = Record<string, any>
const scenesDoc = read('scenes.json')
const shotsDoc = read('shots.json')
const assets: ABAsset[] = read('assets.json').assets.sort((a: ABAsset, b: ABAsset) => a.id.localeCompare(b.id))
const db = getDb()

// ---------- project ----------
if (db.prepare('SELECT 1 FROM projects WHERE slug = ?').get(slug)) {
  if (!values.replace) {
    console.error(`Project "${slug}" already exists. Pass --replace to delete and re-import it.`)
    process.exit(1)
  }
  db.prepare('DELETE FROM projects WHERE slug = ?').run(slug)
  fs.rmSync(projectDir(slug), { recursive: true, force: true })
}

const world = scenesDoc.world
const context = [
  `## ${world.title}`,
  '',
  world.summary,
  '',
  ...world.sections.flatMap((s: { title: string; items: string[] }) => [`### ${s.title}`, '', ...s.items.map((i) => `- ${i}`), '']),
  '## Chapters',
  '',
  ...scenesDoc.chapters.map((c: any) => `- ${c.id} ${c.en} (${c.zh}, ${c.years}): ${c.scenes.join(', ')}`),
].join('\n')

store.createProject(createProjectSchema.parse({
  slug,
  name: 'Who Gets to Live Well',
  description: `${scenesDoc.project}. Imported from AssetBoard (read-only copy).`,
  context,
}))

// ---------- scenes ----------
for (const [i, s] of scenesDoc.scenes.entries()) {
  store.upsertScene(slug, upsertSceneSchema.parse({
    code: s.id,
    title: s.en,
    intention: [s.setting_en, '', `Location: ${s.location}`, ...(s.tech ?? []).map((t: string) => `- ${t}`)].join('\n'),
    position: i,
    meta: { zh: s.zh, tone: s.tone, priority: s.priority, characters: s.characters, uses: s.uses },
  }))
}
const sceneCodes = new Set<string>(scenesDoc.scenes.map((s: any) => s.id))

// ---------- library: characters, then design props ----------
for (const group of scenesDoc.references)
  for (const s of group.slots) store.upsertLibraryItem(slug, upsertLibraryItemSchema.parse({ code: s.id, kind: 'character', name: s.zh, description: s.summary, meta: {} }))

const libraryCodes = new Set<string>(scenesDoc.references.flatMap((g: any) => g.slots.map((s: any) => s.id)))
const shotCodes = new Set<string>()
let pos = 0
for (const part of shotsDoc.parts) {
  for (const item of part.items) {
    if (!item.id) continue
    if (part.asset && !part.video && /^(UI-|DOC-|DIARY-|PROP-|AIR-|CABINET)/.test(item.id)) {
      store.upsertLibraryItem(slug, upsertLibraryItemSchema.parse({ code: item.id, kind: 'prop', name: item.zh, description: item.script ?? '', meta: { scene: item.scene } }))
      libraryCodes.add(item.id)
      continue
    }
    store.upsertShot(slug, upsertShotSchema.parse({
      code: item.id,
      scene: sceneCodes.has(item.scene) ? item.scene : null,
      title: item.zh,
      intention: '',
      script: item.script ?? '',
      position: pos++,
      meta: { part: part.zh, who: item.who ?? '' },
    }))
    shotCodes.add(item.id)
  }
}
for (const r of shotsDoc.refs) {
  if (!r.id) continue
  if (libraryCodes.has(r.id) || shotCodes.has(r.id)) continue
  store.upsertLibraryItem(slug, upsertLibraryItemSchema.parse({ code: r.id, kind: sceneCodes.has(r.scene) ? 'location' : 'character', name: r.zh, description: '', meta: { scene: r.scene } }))
  libraryCodes.add(r.id)
}

// ---------- assets ----------
const STATUS: Record<string, AssetStatus> = {
  approved: 'approved',
  usable: 'alternate',
  pending: 'pending',
  revise: 'revise',
  rejected: 'rejected',
  revised: 'superseded',
}
const byId = new Map(assets.map((a) => [a.id, a]))
const isVideo = (a: ABAsset) => a.file.endsWith('.mp4')

function promptOf(a: ABAsset): { text: string; parts: Record<string, string> } {
  const parts: Record<string, string> = {}
  for (const [k, v] of Object.entries(a.prompt ?? {})) if (typeof v === 'string' && v && k !== 'tone') parts[k] = v
  return { text: a.promptSent || a.promptFull || '', parts }
}

let done = 0
for (const a of assets) {
  const file = path.join(SRC, a.file)
  if (!fs.existsSync(file)) {
    console.warn(`skip ${a.id}: missing file ${a.file}`)
    continue
  }
  const shot = a.shot && shotCodes.has(a.shot) ? a.shot : null
  const library = !shot && a.shot && libraryCodes.has(a.shot) ? a.shot : libraryCodes.has(a.slot) ? a.slot : null
  const scene = sceneCodes.has(a.slot) ? a.slot : null
  const { text, parts } = promptOf(a)
  const inputs: { asset: string; role: InputRole; label: string }[] = []
  if (a.startFrame && byId.has(a.startFrame)) inputs.push({ asset: a.startFrame, role: 'start_frame', label: '' })
  for (const r of a.references ?? []) {
    const ref = byId.get(r.ref)
    if (!ref || r.ref === a.startFrame || r.ref >= a.id) continue // only earlier, known assets
    inputs.push({ asset: r.ref, role: ref.slot.startsWith('C-') ? 'character' : r.label === '起始帧' ? 'start_frame' : 'reference', label: r.label ?? '' })
  }
  const hasGeneration = !a.imported && (text || a.model)
  const mode: GenerationMode = isVideo(a) ? 'first_frame' : a.parentId ? 'image_to_image' : 'text_to_image'
  const parent = a.parentId && byId.has(a.parentId) && a.parentId < a.id ? a.parentId : null

  await store.register(slug, registerSchema.parse({
    code: a.id,
    source: file,
    title: a.title ?? '',
    shot,
    scene,
    library,
    status: 'pending',
    round: null,
    createdBy: a.createdBy ?? '',
    importedFrom: a.imported || undefined,
    parent,
    replaces: (a.replaces ?? []).filter((r: string) => byId.has(r) && r < a.id),
    generation: hasGeneration
      ? {
          provider: isVideo(a) ? 'runway' : 'runway',
          model: a.model || 'unknown',
          mode,
          prompt: text,
          promptParts: parts,
          params: Object.fromEntries(
            Object.entries({ aspect: a.aspect, resolution: a.resolution, duration: a.duration, tone: a.prompt?.tone, option: a.option }).filter(
              ([, v]) => v != null && v !== '',
            ),
          ),
          inputs,
          resolves: [],
          providerTaskId: a.taskId || null,
          credits: typeof a.credits === 'number' ? a.credits : null,
        }
      : undefined,
  }))
  if (++done % 100 === 0) console.log(`  ${done} / ${assets.length}`)
}

// ---------- restore exact statuses, dates, likes and comments ----------
const project = store.projectBySlug(slug)
const idOf = (code: string) => (db.prepare('SELECT id FROM assets WHERE project_id = ? AND code = ?').get(project.id, code) as { id: string } | undefined)?.id
const setAsset = db.prepare('UPDATE assets SET status = ?, status_before_superseded = ?, created_at = ?, liked = ? WHERE id = ?')
const setGenDate = db.prepare('UPDATE generations SET created_at = ?, finished_at = ? WHERE id = (SELECT generation_id FROM assets WHERE id = ?)')
const addComment = db.prepare('INSERT INTO comments (id, asset_id, type, body, author, created_at, resolved_by) VALUES (?, ?, ?, ?, ?, ?, ?)')
db.exec('BEGIN')
for (const a of assets) {
  const id = idOf(a.id)
  if (!id) continue
  const status = STATUS[a.status] ?? 'pending'
  setAsset.run(status, status === 'superseded' ? (STATUS[a.revisedFrom] ?? 'pending') : null, a.createdAt, a.likes?.length ? 1 : 0, id)
  setGenDate.run(a.createdAt, a.createdAt, id)
  for (const c of a.comments ?? [])
    addComment.run(`${slug}:${c.id}`, id, c.type === 'revise' ? 'revise' : 'note', c.text ?? '', c.author ?? '', c.createdAt ?? a.createdAt, c.resolvedBy ? (idOf(c.resolvedBy) ?? null) : null)
}
db.exec('COMMIT')

// ---------- pins: approved casting looks, and each shot's approved start frame ----------
for (const code of libraryCodes) {
  const pick = assets.filter((a) => (a.slot === code || a.shot === code) && a.status === 'approved' && !isVideo(a)).at(-1)
  if (pick && idOf(pick.id)) store.setSlot(slug, setSlotSchema.parse({ ownerType: 'library', owner: code, role: libraryCodeIsCharacter(code) ? 'character' : 'reference', asset: pick.id }))
}
for (const code of shotCodes) {
  const frames = new Set(assets.filter((a) => a.shot === code && isVideo(a) && a.startFrame).map((a) => a.startFrame))
  const pick =
    assets.filter((a) => frames.has(a.id) && a.status === 'approved').at(-1) ??
    assets.filter((a) => a.shot === code && !isVideo(a) && a.status === 'approved').at(-1)
  if (pick && idOf(pick.id)) store.setSlot(slug, setSlotSchema.parse({ ownerType: 'shot', owner: code, role: 'start_frame', asset: pick.id }))
}
function libraryCodeIsCharacter(code: string) {
  return (db.prepare('SELECT kind FROM library_items WHERE project_id = ? AND code = ?').get(project.id, code) as { kind: string } | undefined)?.kind === 'character'
}

const counts = db.prepare('SELECT status, COUNT(*) AS n FROM assets WHERE project_id = ? GROUP BY status').all(project.id)
console.log(`Imported ${done} assets into "${slug}"`, counts)
