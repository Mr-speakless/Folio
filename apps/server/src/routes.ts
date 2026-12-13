import { execFileSync } from 'node:child_process'
import { Hono } from 'hono'
import { streamSSE } from 'hono/streaming'
import type { ZodType } from 'zod'
import {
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
import { config } from './config.ts'
import { projectContext, shotContext } from './context.ts'
import { subscribe } from './events.ts'
import { absolutePath } from './media.ts'
import * as store from './store.ts'

async function body<S extends ZodType>(c: { req: { json: () => Promise<unknown> } }, schema: S) {
  const parsed = schema.safeParse(await c.req.json().catch(() => ({})))
  if (!parsed.success) throw new store.HttpError(400, parsed.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; '))
  return parsed.data as S['_output']
}

export const api = new Hono()

api.get('/health', (c) => c.json({ ok: true, dataDir: config.dataDir, runwayServerKey: !!config.runwayApiKey }))

// Live updates for open pages (SSE). The UI refetches whatever an event touches.
api.get('/events', (c) =>
  streamSSE(c, async (stream) => {
    const off = subscribe((e) => void stream.writeSSE({ data: JSON.stringify(e) }))
    stream.onAbort(off)
    while (!stream.aborted) {
      await stream.writeSSE({ event: 'ping', data: '' })
      await stream.sleep(25_000)
    }
    off()
  }),
)

api.get('/projects', (c) => c.json(store.listProjects()))
api.post('/projects', async (c) => c.json(store.createProject(await body(c, createProjectSchema)), 201))
api.get('/projects/:slug', (c) => c.json(store.projectDetail(c.req.param('slug'))))
api.patch('/projects/:slug', async (c) => c.json(store.updateProject(c.req.param('slug'), await body(c, updateProjectSchema))))

api.put('/projects/:slug/scenes', async (c) => c.json(store.upsertScene(c.req.param('slug'), await body(c, upsertSceneSchema))))
api.put('/projects/:slug/shots', async (c) => c.json(store.upsertShot(c.req.param('slug'), await body(c, upsertShotSchema))))
api.get('/projects/:slug/shots/:code', (c) => c.json(store.shotDetail(c.req.param('slug'), c.req.param('code'))))
api.put('/projects/:slug/library', async (c) => c.json(store.upsertLibraryItem(c.req.param('slug'), await body(c, upsertLibraryItemSchema))))
api.put('/projects/:slug/slots', async (c) => c.json(store.setSlot(c.req.param('slug'), await body(c, setSlotSchema))))

api.get('/projects/:slug/assets', (c) => {
  const q = c.req.query()
  return c.json(
    store.listAssets(c.req.param('slug'), {
      shot: q.shot,
      scene: q.scene,
      library: q.library,
      kind: q.kind,
      round: q.round,
      status: q.status ? q.status.split(',') : undefined,
      includeRejected: q.rejected === '1',
      limit: q.limit ? Number(q.limit) : undefined,
    }),
  )
})
api.get('/projects/:slug/assets/:code', (c) => c.json(store.assetDetail(c.req.param('slug'), c.req.param('code'))))
api.patch('/projects/:slug/assets/:code', async (c) =>
  c.json(store.updateAsset(c.req.param('slug'), c.req.param('code'), await body(c, updateAssetSchema))),
)
api.post('/projects/:slug/assets/:code/comments', async (c) =>
  c.json(store.addComment(c.req.param('slug'), c.req.param('code'), await body(c, addCommentSchema)), 201),
)

// Hand a file to a desktop app: Compositor for Photoshop-style work, or reveal it in Finder.
// The edited result comes back with `folio register <file> --parent <code>`.
api.post('/projects/:slug/assets/:code/open', async (c) => {
  const { app } = (await c.req.json().catch(() => ({}))) as { app?: string }
  const file = absolutePath(store.assetDetail(c.req.param('slug'), c.req.param('code')).asset.file)
  if (process.platform !== 'darwin') throw new store.HttpError(501, 'Opening in desktop apps is only supported on macOS')
  const args = app === 'finder' ? ['-R', file] : ['-a', 'Compositor', file]
  try {
    execFileSync('/usr/bin/open', args, { stdio: 'pipe' })
  } catch {
    throw new store.HttpError(424, app === 'finder' ? 'Could not reveal the file' : 'Compositor is not installed (robbietilton.com/compositor)')
  }
  return c.json({ ok: true, file })
})

api.post('/projects/:slug/register', async (c) => c.json(await store.register(c.req.param('slug'), await body(c, registerSchema)), 201))
api.post('/projects/:slug/generations', async (c) =>
  c.json(store.requestGeneration(c.req.param('slug'), await body(c, requestGenerationSchema)), 201),
)
api.get('/projects/:slug/generations/:id', (c) => c.json(store.getGeneration(c.req.param('slug'), c.req.param('id'))))
api.patch('/projects/:slug/generations/:id', async (c) =>
  c.json(store.updateGeneration(c.req.param('slug'), c.req.param('id'), await body(c, updateGenerationSchema))),
)
api.get('/projects/:slug/queue', (c) => c.json(store.queue(c.req.param('slug'))))

api.get('/projects/:slug/context', (c) => c.text(projectContext(c.req.param('slug'))))
api.get('/projects/:slug/context/shots/:code', (c) => c.text(shotContext(c.req.param('slug'), c.req.param('code'))))

api.onError((err, c) => {
  const status = err instanceof store.HttpError ? err.status : 500
  if (status === 500) console.error(err)
  return c.json({ error: err.message }, status as 400)
})
