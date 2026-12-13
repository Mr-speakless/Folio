import fs from 'node:fs'
import path from 'node:path'
import { serve } from '@hono/node-server'
import { serveStatic } from '@hono/node-server/serve-static'
import { Hono } from 'hono'
import { config } from './config.ts'
import { getDb } from './db.ts'
import { api } from './routes.ts'
import { thumbnailFor } from './thumbs.ts'

getDb() // open + migrate before accepting requests

const app = new Hono()
app.route('/api', api)

// Media files straight from the data directory (immutable: a code is never reused).
app.use(
  '/media/*',
  serveStatic({
    root: config.dataDir,
    rewriteRequestPath: (p) => decodeURIComponent(p.replace(/^\/media/, '')),
    onFound: (_p, c) => c.header('Cache-Control', 'public, max-age=31536000, immutable'),
  }),
)

// Grid previews: small cached JPEGs (falls back to the original if one can't be made).
app.get('/thumbs/*', async (c) => {
  const file = decodeURIComponent(c.req.path.replace(/^\/thumbs\//, ''))
  if (file.split('/').includes('..') || !fs.existsSync(path.join(config.dataDir, file))) return c.notFound()
  const out = await thumbnailFor(file)
  const type = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' }[path.extname(out).toLowerCase()] ?? 'application/octet-stream'
  return c.body(fs.readFileSync(out), 200, { 'Content-Type': type, 'Cache-Control': 'public, max-age=86400' })
})

// Production: serve the built web app (single port — the same shape a desktop build will use).
if (fs.existsSync(config.webDist)) {
  app.use('/*', serveStatic({ root: config.webDist }))
  app.get('*', serveStatic({ root: config.webDist, path: 'index.html' }))
}

serve({ fetch: app.fetch, port: config.port, hostname: '127.0.0.1' }, (info) => {
  console.log(`Folio server  http://localhost:${info.port}`)
  console.log(`Data          ${config.dataDir}`)
})
