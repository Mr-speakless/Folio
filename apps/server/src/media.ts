import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { AssetKind } from '@folio/shared'
import { config, projectDir } from './config.ts'

const TYPES: Record<string, { mime: string; kind: AssetKind }> = {
  '.png': { mime: 'image/png', kind: 'image' },
  '.jpg': { mime: 'image/jpeg', kind: 'image' },
  '.jpeg': { mime: 'image/jpeg', kind: 'image' },
  '.webp': { mime: 'image/webp', kind: 'image' },
  '.gif': { mime: 'image/gif', kind: 'image' },
  '.mp4': { mime: 'video/mp4', kind: 'video' },
  '.mov': { mime: 'video/quicktime', kind: 'video' },
  '.webm': { mime: 'video/webm', kind: 'video' },
}
const EXT_BY_MIME = Object.fromEntries(Object.entries(TYPES).map(([ext, t]) => [t.mime, ext]))

export interface StoredFile {
  file: string // relative to dataDir
  mime: string
  kind: AssetKind
  width: number | null
  height: number | null
}

/**
 * Put a source file into the project's media folder as <folder>/<code><ext>.
 * Local files are cloned (APFS copy-on-write: instant, no extra disk) or copied;
 * https sources are downloaded and the URL itself is not kept (provider URLs expire).
 */
export async function storeMedia(slug: string, folder: string, code: string, source: string): Promise<StoredFile> {
  const { localPath, cleanup } = await materialize(source)
  try {
    const ext = path.extname(localPath).toLowerCase()
    const type = TYPES[ext]
    if (!type) throw new Error(`Unsupported file type "${ext}" (${source})`)
    const rel = path.join('projects', slug, 'media', safe(folder), `${code}${ext}`)
    const abs = path.join(config.dataDir, rel)
    fs.mkdirSync(path.dirname(abs), { recursive: true })
    cloneOrCopy(localPath, abs)
    const size = type.kind === 'image' ? imageSize(abs) : null
    return { file: rel, mime: type.mime, kind: type.kind, width: size?.width ?? null, height: size?.height ?? null }
  } finally {
    cleanup()
  }
}

export const mediaUrl = (file: string) => '/media/' + file.split(path.sep).map(encodeURIComponent).join('/')
export const thumbUrl = (file: string) => '/thumbs/' + file.split(path.sep).map(encodeURIComponent).join('/')
export const absolutePath = (file: string) => path.join(config.dataDir, file)
export const ensureProjectDir = (slug: string) => fs.mkdirSync(projectDir(slug), { recursive: true })

async function materialize(source: string): Promise<{ localPath: string; cleanup: () => void }> {
  if (/^https?:\/\//.test(source)) {
    const res = await fetch(source, { headers: { 'User-Agent': 'folio' } })
    if (!res.ok) throw new Error(`Download failed: HTTP ${res.status}`)
    const mime = (res.headers.get('content-type') ?? '').split(';')[0].trim()
    const ext = EXT_BY_MIME[mime] ?? path.extname(new URL(source).pathname).toLowerCase()
    if (!TYPES[ext]) throw new Error(`Downloaded file is not an image or video (${mime || 'unknown type'})`)
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'folio-'))
    const localPath = path.join(dir, 'download' + ext)
    fs.writeFileSync(localPath, Buffer.from(await res.arrayBuffer()))
    return { localPath, cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) }
  }
  const localPath = path.resolve(source.replace(/^~(?=\/)/, os.homedir()))
  if (!fs.existsSync(localPath)) throw new Error(`File not found: ${localPath}`)
  return { localPath, cleanup: () => {} }
}

/**
 * Node's COPYFILE_FICLONE is not implemented on macOS (it silently copies), so use
 * `cp -c`, which makes an APFS clone: instant and no extra disk until either file changes.
 */
function cloneOrCopy(from: string, to: string) {
  if (process.platform === 'darwin') {
    try {
      execFileSync('/bin/cp', ['-c', from, to], { stdio: 'ignore' })
      return
    } catch {
      // different volume or not APFS: fall through to a plain copy
    }
  }
  fs.copyFileSync(from, to)
}

const safe = (s: string) => s.replace(/[^\w.-]+/g, '_') || 'unsorted'

/** Read pixel size from PNG / JPEG / WebP / GIF headers without an image library. */
export function imageSize(file: string): { width: number; height: number } | null {
  const fd = fs.openSync(file, 'r')
  try {
    const head = Buffer.alloc(64 * 1024)
    const n = fs.readSync(fd, head, 0, head.length, 0)
    const b = head.subarray(0, n)
    if (b.readUInt32BE(0) === 0x89504e47) return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) }
    if (b.toString('ascii', 0, 3) === 'GIF') return { width: b.readUInt16LE(6), height: b.readUInt16LE(8) }
    if (b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') {
      const chunk = b.toString('ascii', 12, 16)
      if (chunk === 'VP8X') return { width: 1 + b.readUIntLE(24, 3), height: 1 + b.readUIntLE(27, 3) }
      if (chunk === 'VP8 ') return { width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff }
      if (chunk === 'VP8L') {
        const bits = b.readUInt32LE(21)
        return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 }
      }
    }
    if (b[0] === 0xff && b[1] === 0xd8) {
      let i = 2
      while (i + 9 < b.length) {
        if (b[i] !== 0xff) return null
        const marker = b[i + 1]
        const len = b.readUInt16BE(i + 2)
        if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker))
          return { height: b.readUInt16BE(i + 5), width: b.readUInt16BE(i + 7) }
        i += 2 + len
      }
    }
    return null
  } finally {
    fs.closeSync(fd)
  }
}
