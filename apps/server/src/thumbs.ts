import { execFile } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { config } from './config.ts'

const run = promisify(execFile)
const WIDTH = 640
const MAX_JOBS = 4

/**
 * Small JPEG previews for grids, made on first request and cached under
 * <dataDir>/.cache/thumbs (safe to delete; they are rebuilt). Originals can be 20 MB+ PNGs
 * and full videos, far too heavy for a screening grid.
 *
 * macOS tools for now (sips for images, Quick Look for video frames), no native deps.
 * Other platforms fall back to the original file; swap in sharp/ffmpeg when packaging.
 */
export async function thumbnailFor(file: string): Promise<string> {
  const src = path.join(config.dataDir, file)
  const out = path.join(config.dataDir, '.cache', 'thumbs', file.replace(/\.[^.]+$/, '') + '.jpg')
  if (fs.existsSync(out) && fs.statSync(out).mtimeMs >= fs.statSync(src).mtimeMs) return out
  if (process.platform !== 'darwin') return src
  return queue(async () => {
    fs.mkdirSync(path.dirname(out), { recursive: true })
    const isVideo = /\.(mp4|mov|webm)$/i.test(file)
    try {
      if (isVideo) {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'folio-ql-'))
        await run('/usr/bin/qlmanage', ['-t', '-s', String(WIDTH), '-o', dir, src], { timeout: 20_000 })
        const png = path.join(dir, path.basename(src) + '.png')
        await run('/usr/bin/sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '75', png, '--out', out])
        fs.rmSync(dir, { recursive: true, force: true })
      } else {
        await run('/usr/bin/sips', ['-Z', String(WIDTH), '-s', 'format', 'jpeg', '-s', 'formatOptions', '78', src, '--out', out])
      }
      return out
    } catch {
      return src
    }
  })
}

let active = 0
const waiting: (() => void)[] = []
async function queue<T>(job: () => Promise<T>): Promise<T> {
  if (active >= MAX_JOBS) await new Promise<void>((r) => waiting.push(r))
  active++
  try {
    return await job()
  } finally {
    active--
    waiting.shift()?.()
  }
}
