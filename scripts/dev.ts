/**
 * `npm run dev`: start the Folio server (API + live events, restarts on change) and the
 * Vite dev server together. Open http://localhost:5173. Ctrl-C stops both.
 */
import { spawn, type ChildProcess } from 'node:child_process'

const procs: ChildProcess[] = []
const run = (name: string, args: string[], color: number) => {
  const p = spawn('npm', args, { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, FORCE_COLOR: '1' } })
  const tag = `\x1b[${color}m${name.padEnd(6)}\x1b[0m │ `
  const pipe = (s: NodeJS.ReadableStream, out: NodeJS.WriteStream) =>
    s.on('data', (b: Buffer) => out.write(b.toString().replace(/^(?=.)/gm, tag)))
  pipe(p.stdout!, process.stdout)
  pipe(p.stderr!, process.stderr)
  p.on('exit', (code) => {
    if (code) console.error(`${tag}exited with ${code}`)
    shutdown()
  })
  procs.push(p)
}

let stopping = false
function shutdown() {
  if (stopping) return
  stopping = true
  for (const p of procs) p.kill('SIGTERM')
  setTimeout(() => process.exit(0), 300)
}
process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)

run('server', ['run', 'dev', '-w', '@folio/server'], 36)
run('web', ['run', 'dev', '-w', '@folio/web'], 35)
