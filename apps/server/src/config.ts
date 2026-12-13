import path from 'node:path'

const repoRoot = path.resolve(import.meta.dirname, '../../..')

/**
 * All runtime state lives in one data directory, outside the git repo:
 *   <dataDir>/folio.db                      SQLite database
 *   <dataDir>/projects/<slug>/media/...     image and video files, readable by humans and Claude
 * Default: the folder next to the repo (…/Projects/Folio/FolioData). Override with FOLIO_DATA_DIR,
 * which is also how a packaged desktop build will point at the user's app-data folder.
 */
export const config = {
  repoRoot,
  dataDir: path.resolve(process.env.FOLIO_DATA_DIR ?? path.join(repoRoot, '..', 'FolioData')),
  port: Number(process.env.FOLIO_PORT ?? 4310),
  /** Built web app, served by this server in production (`npm run build && npm start`). */
  webDist: path.join(repoRoot, 'apps', 'web', 'dist'),
  runwayApiKey: process.env.RUNWAYML_API_SECRET ?? null,
}

export const dbPath = () => path.join(config.dataDir, 'folio.db')
export const projectDir = (slug: string) => path.join(config.dataDir, 'projects', slug)
