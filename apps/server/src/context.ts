/**
 * Context briefs for Claude: everything needed to work on a shot in one document, so the
 * project never has to be re-explained. Files are given as absolute paths Claude can read.
 */
import type { AssetSummary, SlotView } from '@folio/shared'
import { absolutePath } from './media.ts'
import { assetDetail, projectBySlug, projectDetail, shotDetail } from './store.ts'

const fileOf = (slug: string, a: AssetSummary) => absolutePath(assetDetail(slug, a.code).asset.file)

function slotLines(slug: string, slots: SlotView[]) {
  return slots.filter((s) => s.asset).map((s) => `- ${s.role}: ${s.asset!.code} "${s.asset!.title}" — ${fileOf(slug, s.asset!)}`)
}

export function projectContext(slug: string): string {
  const d = projectDetail(slug)
  const out = [`# ${d.project.name} (${d.project.slug})`, '', d.project.description, '', '## Project context', '', d.project.context || '_none yet_', '']
  if (d.library.length) {
    out.push('## Library (reusable)', '')
    for (const item of d.library) {
      out.push(`### ${item.kind}: ${item.name} [${item.code}]`, item.description)
      out.push(...slotLines(slug, item.slots))
      const picked = item.assets.filter((a) => a.status === 'approved')
      for (const a of picked) out.push(`- approved: ${a.code} "${a.title}" — ${fileOf(slug, a)}`)
      out.push('')
    }
  }
  out.push('## Scenes and shots', '')
  for (const sc of d.scenes) {
    out.push(`- ${sc.code} ${sc.title}`)
    for (const sh of d.shots.filter((s) => s.sceneId === sc.id)) out.push(`  - ${sh.code} ${sh.title} (${sh.counts.approved} approved, ${sh.counts.pending} pending)`)
  }
  const loose = d.shots.filter((s) => !s.sceneId)
  for (const sh of loose) out.push(`- ${sh.code} ${sh.title}`)
  return out.join('\n')
}

export function shotContext(slug: string, code: string): string {
  const project = projectBySlug(slug)
  const d = shotDetail(slug, code)
  const lib = projectDetail(slug).library
  const out = [
    `# Shot ${d.shot.code} — ${d.shot.title}`,
    `Project: ${project.name} (${slug})${d.scene ? ` · Scene ${d.scene.code} ${d.scene.title}` : ''}`,
    '',
    '## Project context',
    '',
    project.context || '_none yet_',
    '',
  ]
  if (d.scene) {
    out.push(`## Scene ${d.scene.code}`, '', d.scene.intention || '_no intention written_', ...slotLines(slug, d.scene.slots), '')
  }
  out.push('## Shot intention', '', d.shot.intention || '_no intention written_', '')
  if (d.shot.script) out.push('## Script', '', d.shot.script, '')
  const pinned = slotLines(slug, d.shot.slots)
  if (pinned.length) out.push('## Pinned for this shot', '', ...pinned, '')
  const cast = lib.filter((l) => l.kind === 'character' && l.assets.some((a) => a.status === 'approved'))
  if (cast.length) {
    out.push('## Casting (approved looks)', '')
    for (const c of cast)
      for (const a of c.assets.filter((x) => x.status === 'approved')) out.push(`- ${c.name} [${c.code}]: ${a.code} — ${fileOf(slug, a)}`)
    out.push('')
  }
  const approved = d.assets.filter((a) => a.status === 'approved' || a.status === 'alternate')
  if (approved.length) {
    out.push('## Picked results so far', '')
    for (const a of approved) out.push(`- ${a.code} ${a.kind} (${a.status}) "${a.title}" — ${absolutePath(a.file)}`)
    out.push('')
  }
  const open = d.assets.filter((a) => a.openRevisions > 0)
  if (open.length) {
    out.push('## Open revision requests', '')
    for (const a of open) {
      const det = assetDetail(slug, a.code)
      for (const c of det.comments.filter((c) => c.type === 'revise' && !c.resolvedBy)) out.push(`- on ${a.code}: "${c.body}" (comment ${c.id})`)
    }
    out.push('')
  }
  const recent = d.generations.slice(0, 5)
  if (recent.length) {
    out.push('## Recent generations', '')
    for (const g of recent) {
      out.push(`### ${g.id} · ${g.kind} · ${g.model || '?'} · ${g.mode} · ${g.status}`)
      if (g.prompt) out.push('```text', g.prompt, '```')
      for (const i of g.inputs) out.push(`- input ${i.role}: ${i.asset.code}`)
      out.push(`- outputs: ${g.outputs.map((o) => `${o.code} (${o.status})`).join(', ') || 'none yet'}`, '')
    }
  }
  return out.join('\n')
}
