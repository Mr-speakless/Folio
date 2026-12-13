/**
 * folio — the command line Claude Code (and you) use to work with Folio.
 * It talks to the running Folio server, so every change shows up live in open pages.
 * Run `folio help` for usage.
 */
import fs from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import {
  ASSET_STATUSES,
  GENERATION_MODES,
  INPUT_ROLES,
  type AssetDetail,
  type AssetView,
  type GenerationView,
  type ProjectDetail,
  type ProjectSummary,
  type QueueItem,
  type RegisterInput,
} from '@folio/shared'

const BASE = (process.env.FOLIO_URL ?? `http://localhost:${process.env.FOLIO_PORT ?? 4310}`).replace(/\/$/, '')

const HELP = `folio — work with the Folio server from the terminal

Usage: folio <command> [args] [--project <slug>] [--json]

Reading
  projects                          list projects
  context [shot]                    brief for the project, or for one shot (paste-ready for Claude)
  shots                             scenes and shots with counts
  show <asset>                      one asset: prompt, inputs, lineage, comments
  assets [--shot X] [--status s,s]  list assets
  queue                             generation requests from the UI + open revision notes

Writing
  register <file|url> [options]     record a result with everything that made it
      --shot/--scene/--library <code>  where it belongs
      --title <t>  --status <s>  --round <r>
      --model <m> --mode <mode>       e.g. --model gen4_image --mode text_to_image
      --prompt <text> | --prompt-file <path>
      --input <asset|path>:<role>    repeatable; roles: ${INPUT_ROLES.join(', ')}
      --param key=value              repeatable (aspect, resolution, duration, seed…)
      --parent <asset>               made directly from this asset (edit / redo)
      --replaces <asset>             repeatable; also takes over these versions
      --resolves <commentId>         repeatable; revision notes this answers
      --fulfils <generationId>       completes a request from the queue
      --generation <generationId>    add another output to the same run
      --task-id <id>  --credits <n>  --provider <name> (default runway)
      --imported-from <text>         existing material without generation context
  register --spec <file.json>       register a list of items (JSON array of register bodies)
  claim <generationId>              mark a queued request as running
  fail <generationId> <message>     mark a request as failed
  status <asset> <status>           ${ASSET_STATUSES.join(' | ')}
  comment <asset> <text> [--revise] add a note (or a revision request)
  pin <shot|scene|library>:<code> <role> <asset|none>   pin an asset to a slot
  scene <code> [--title] [--intention]
  shot <code> [--scene] [--title] [--intention] [--script]
  init <slug> --name <name>         create a project

Server: ${BASE} (FOLIO_URL to change). Project: --project, FOLIO_PROJECT, or the only project.`

async function call<T>(method: string, url: string, body?: unknown): Promise<T> {
  let res: Response
  try {
    res = await fetch(BASE + '/api' + url, {
      method,
      headers: body ? { 'content-type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    })
  } catch {
    fail(`Folio server is not running at ${BASE}. Start it with "npm run dev" in the Folio repo.`)
  }
  const text = await res.text()
  if (!res.ok) fail(safeJson(text)?.error ?? `${res.status} ${text}`)
  return (res.headers.get('content-type')?.includes('json') ? JSON.parse(text) : text) as T
}

function fail(msg: string): never {
  console.error(`folio: ${msg}`)
  process.exit(1)
}
const safeJson = (s: string) => {
  try {
    return JSON.parse(s)
  } catch {
    return null
  }
}
const list = (v: unknown) => (Array.isArray(v) ? v : v == null ? [] : [v]) as string[]

const { values: opt, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    project: { type: 'string', short: 'p' },
    json: { type: 'boolean' },
    help: { type: 'boolean', short: 'h' },
    spec: { type: 'string' },
    shot: { type: 'string' },
    scene: { type: 'string' },
    library: { type: 'string' },
    title: { type: 'string' },
    status: { type: 'string' },
    round: { type: 'string' },
    model: { type: 'string' },
    mode: { type: 'string' },
    provider: { type: 'string' },
    prompt: { type: 'string' },
    'prompt-file': { type: 'string' },
    input: { type: 'string', multiple: true },
    param: { type: 'string', multiple: true },
    parent: { type: 'string' },
    replaces: { type: 'string', multiple: true },
    resolves: { type: 'string', multiple: true },
    fulfils: { type: 'string' },
    generation: { type: 'string' },
    'task-id': { type: 'string' },
    credits: { type: 'string' },
    'imported-from': { type: 'string' },
    revise: { type: 'boolean' },
    intention: { type: 'string' },
    script: { type: 'string' },
    name: { type: 'string' },
    'created-by': { type: 'string' },
  },
})

const out = (data: unknown, human: () => string) => console.log(opt.json ? JSON.stringify(data, null, 2) : human())

async function project(): Promise<string> {
  if (opt.project) return opt.project
  if (process.env.FOLIO_PROJECT) return process.env.FOLIO_PROJECT
  const all = await call<ProjectSummary[]>('GET', '/projects')
  if (all.length === 1) return all[0].slug
  fail(all.length ? `Several projects — pass --project (${all.map((p) => p.slug).join(', ')})` : 'No projects yet — run "folio init <slug> --name <name>"')
}

const line = (a: AssetView) =>
  `${a.code}  ${a.kind.padEnd(5)}  ${a.status.padEnd(10)}  ${(a.shotCode ?? a.sceneCode ?? '-').padEnd(10)}  ${a.title}${a.openRevisions ? `  [${a.openRevisions} open note]` : ''}`

function parseParams(pairs: string[]) {
  const params: Record<string, unknown> = {}
  for (const p of pairs) {
    const i = p.indexOf('=')
    if (i < 1) fail(`--param needs key=value, got "${p}"`)
    const raw = p.slice(i + 1)
    params[p.slice(0, i)] = raw !== '' && !Number.isNaN(Number(raw)) ? Number(raw) : raw
  }
  return params
}

function parseInputs(items: string[]) {
  return items.map((s) => {
    const i = s.lastIndexOf(':')
    const asset = i > 0 ? s.slice(0, i) : s
    const role = i > 0 ? s.slice(i + 1) : 'reference'
    if (!(INPUT_ROLES as readonly string[]).includes(role)) fail(`Unknown input role "${role}" (${INPUT_ROLES.join(', ')})`)
    const isPath = asset.includes('/') || asset.startsWith('~')
    return { asset: isPath ? path.resolve(asset) : asset, role: role as (typeof INPUT_ROLES)[number], label: '' }
  })
}

function registerBody(source: string): RegisterInput {
  const isUrl = /^https?:\/\//.test(source)
  const prompt = opt['prompt-file'] ? fs.readFileSync(opt['prompt-file'], 'utf8').trim() : (opt.prompt ?? '')
  const hasGen = !!(opt.model || opt.mode || prompt || opt.input?.length)
  if (hasGen && opt.mode && !(GENERATION_MODES as readonly string[]).includes(opt.mode))
    fail(`Unknown mode "${opt.mode}" (${GENERATION_MODES.join(', ')})`)
  return {
    source: isUrl ? source : path.resolve(source),
    title: opt.title ?? '',
    shot: opt.shot,
    scene: opt.scene,
    library: opt.library,
    status: opt.status as RegisterInput['status'],
    round: opt.round,
    createdBy: opt['created-by'] ?? 'claude',
    importedFrom: opt['imported-from'],
    parent: opt.parent,
    replaces: list(opt.replaces),
    fulfils: opt.fulfils,
    generationId: opt.generation,
    generation: hasGen
      ? {
          provider: opt.provider ?? 'runway',
          model: opt.model ?? fail('--model is required when recording a generation'),
          mode: (opt.mode ?? fail('--mode is required when recording a generation')) as (typeof GENERATION_MODES)[number],
          prompt,
          params: parseParams(list(opt.param)),
          inputs: parseInputs(list(opt.input)),
          resolves: list(opt.resolves),
          providerTaskId: opt['task-id'],
          credits: opt.credits ? Number(opt.credits) : undefined,
        }
      : undefined,
  }
}

function showGeneration(g: GenerationView) {
  const lines = [`generation ${g.id}  ${g.kind} · ${g.provider}/${g.model || '?'} · ${g.mode} · ${g.status}`]
  if (g.note) lines.push(`  note: ${g.note}`)
  if (g.prompt) lines.push('  prompt:', ...g.prompt.split('\n').map((l) => '    ' + l))
  if (Object.keys(g.params).length) lines.push(`  params: ${JSON.stringify(g.params)}`)
  for (const i of g.inputs) lines.push(`  input  ${i.role.padEnd(12)} ${i.asset.code} ${i.asset.title}`)
  if (g.parentAssetId) lines.push(`  from asset: ${g.parentAssetId}`)
  if (g.resolves.length) lines.push(`  resolves: ${g.resolves.join(', ')}`)
  if (g.outputs.length) lines.push(`  outputs: ${g.outputs.map((o) => `${o.code} (${o.status})`).join(', ')}`)
  return lines.join('\n')
}

async function main() {
  const [cmd, ...args] = positionals
  if (!cmd || opt.help || cmd === 'help') return console.log(HELP)

  switch (cmd) {
    case 'projects': {
      const all = await call<ProjectSummary[]>('GET', '/projects')
      return out(all, () =>
        all.map((p) => `${p.slug.padEnd(24)} ${p.name}  (${p.counts.shots} shots, ${p.counts.assets} assets, ${p.counts.pending} pending)`).join('\n') ||
        'No projects yet.',
      )
    }
    case 'init': {
      const slug = args[0] ?? fail('folio init <slug> --name <name>')
      const p = await call('POST', '/projects', { slug, name: opt.name ?? slug })
      return out(p, () => `Created project ${slug}`)
    }
    case 'context': {
      const slug = await project()
      return console.log(await call<string>('GET', args[0] ? `/projects/${slug}/context/shots/${encodeURIComponent(args[0])}` : `/projects/${slug}/context`))
    }
    case 'shots': {
      const d = await call<ProjectDetail>('GET', `/projects/${await project()}`)
      return out(d, () => {
        const rows: string[] = []
        for (const sc of d.scenes) {
          rows.push(`${sc.code}  ${sc.title}`)
          for (const sh of d.shots.filter((s) => s.sceneId === sc.id))
            rows.push(`  ${sh.code.padEnd(12)} ${sh.counts.assets} assets · ${sh.counts.approved} approved · ${sh.counts.pending} pending  ${sh.title}`)
        }
        for (const sh of d.shots.filter((s) => !s.sceneId)) rows.push(`${sh.code.padEnd(14)} ${sh.title}`)
        return rows.join('\n') || 'No scenes or shots yet.'
      })
    }
    case 'assets': {
      const q = new URLSearchParams()
      for (const k of ['shot', 'scene', 'library', 'status', 'round'] as const) if (opt[k]) q.set(k, String(opt[k]))
      const rows = await call<AssetView[]>('GET', `/projects/${await project()}/assets?${q}`)
      return out(rows, () => rows.map(line).join('\n') || 'No assets.')
    }
    case 'show': {
      const d = await call<AssetDetail>('GET', `/projects/${await project()}/assets/${args[0] ?? fail('folio show <asset>')}`)
      return out(d, () => {
        const a = d.asset
        const l = [`${a.code} ${a.kind} "${a.title}"  ${a.status}  ${a.shotCode ?? a.sceneCode ?? ''}`, `  file: ${a.file}`]
        if (a.importedFrom) l.push(`  imported from: ${a.importedFrom}`)
        if (d.generation) l.push(showGeneration(d.generation))
        if (d.lineage.ancestors.length) l.push(`  ancestors: ${d.lineage.ancestors.map((x) => x.code).join(' → ')}`)
        if (d.lineage.children.length) l.push(`  newer versions: ${d.lineage.children.map((x) => `${x.code} (${x.status})`).join(', ')}`)
        if (d.lineage.siblings.length) l.push(`  same run: ${d.lineage.siblings.map((x) => x.code).join(', ')}`)
        for (const u of d.lineage.usedIn) l.push(`  used as ${u.role} → ${u.outputs.map((x) => x.code).join(', ') || '(pending)'}`)
        for (const c of d.comments) l.push(`  ${c.type === 'revise' ? (c.resolvedBy ? '✓ revise' : '! revise') : '· note'}  ${c.body}  (${c.id})`)
        return l.join('\n')
      })
    }
    case 'queue': {
      const items = await call<QueueItem[]>('GET', `/projects/${await project()}/queue`)
      return out(items, () =>
        items
          .map((i) =>
            i.kind === 'request'
              ? `REQUEST ${showGeneration(i.generation!)}`
              : `REVISION on ${i.comment!.asset.code} (${i.comment!.asset.shotCode ?? '-'}): "${i.comment!.body}"  comment ${i.comment!.id}`,
          )
          .join('\n\n') || 'Queue is empty.',
      )
    }
    case 'register': {
      const slug = await project()
      const bodies: RegisterInput[] = opt.spec
        ? JSON.parse(fs.readFileSync(opt.spec, 'utf8'))
        : [registerBody(args[0] ?? fail('folio register <file|url> [options] (or --spec file.json)'))]
      const results: { asset: AssetView; generationId: string | null }[] = []
      let sharedGen: string | undefined = opt.generation
      for (const [i, b] of bodies.entries()) {
        // Several files in one call: the first creates the generation, the rest join it.
        if (!opt.spec && i > 0 && sharedGen) b.generationId = sharedGen
        const r = await call<{ asset: AssetView; generationId: string | null }>('POST', `/projects/${slug}/register`, b)
        sharedGen ??= r.generationId ?? undefined
        results.push(r)
      }
      return out(results, () => results.map((r) => `Registered ${line(r.asset)}${r.generationId ? `\n  generation ${r.generationId}` : ''}`).join('\n'))
    }
    case 'claim':
    case 'fail': {
      const id = args[0] ?? fail(`folio ${cmd} <generationId>`)
      const body = cmd === 'claim' ? { status: 'running' } : { status: 'failed', error: args.slice(1).join(' ') || 'failed' }
      const g = await call<GenerationView>('PATCH', `/projects/${await project()}/generations/${id}`, body)
      return out(g, () => `${g.id} → ${g.status}`)
    }
    case 'status': {
      const [code, status] = args
      if (!code || !status) fail('folio status <asset> <status>')
      const a = await call<AssetView>('PATCH', `/projects/${await project()}/assets/${code}`, { status })
      return out(a, () => line(a))
    }
    case 'comment': {
      const [code, ...text] = args
      if (!code || !text.length) fail('folio comment <asset> <text> [--revise]')
      const c = await call('POST', `/projects/${await project()}/assets/${code}/comments`, {
        type: opt.revise ? 'revise' : 'note',
        body: text.join(' '),
        author: opt['created-by'] ?? 'claude',
      })
      return out(c, () => `Added ${opt.revise ? 'revision request' : 'note'} on ${code}`)
    }
    case 'pin': {
      const [target, role, asset] = args
      const m = /^(shot|scene|library):(.+)$/.exec(target ?? '')
      if (!m || !role || !asset) fail('folio pin <shot|scene|library>:<code> <role> <asset|none>')
      const r = await call('PUT', `/projects/${await project()}/slots`, { ownerType: m[1], owner: m[2], role, asset: asset === 'none' ? null : asset })
      return out(r, () => `Pinned ${asset} as ${role} on ${target}`)
    }
    case 'scene':
    case 'shot': {
      const code = args[0] ?? fail(`folio ${cmd} <code> [--title …]`)
      const body =
        cmd === 'scene'
          ? { code, title: opt.title ?? '', intention: opt.intention ?? '' }
          : { code, scene: opt.scene, title: opt.title ?? '', intention: opt.intention ?? '', script: opt.script ?? '' }
      const r = await call('PUT', `/projects/${await project()}/${cmd === 'scene' ? 'scenes' : 'shots'}`, body)
      return out(r, () => `Saved ${cmd} ${code}`)
    }
    default:
      fail(`Unknown command "${cmd}". Run "folio help".`)
  }
}

await main()
