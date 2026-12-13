import { Link, useParams } from 'react-router'
import type { SceneRow, ShotRow } from '@folio/shared'
import { ImageIcon } from '@phosphor-icons/react'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { AssetThumb } from '@/components/asset-thumb'
import { useOpenAsset } from '@/lib/viewer'
import { PageHeader } from '@/components/project-layout'
import { useProject } from '@/lib/api'

/** Shot List Form: scenes in script order, each with its shots and their chosen keyframes. */
export function ShotList() {
  const { slug = '' } = useParams()
  const { data, isLoading } = useProject(slug)
  if (isLoading || !data) return <Skeleton className="m-6 h-64" />

  const groups: { scene: SceneRow | null; shots: ShotRow[] }[] = data.scenes.map((scene) => ({
    scene,
    shots: data.shots.filter((s) => s.sceneId === scene.id),
  }))
  const loose = data.shots.filter((s) => !s.sceneId)
  if (loose.length) groups.push({ scene: null, shots: loose })

  return (
    <>
      <PageHeader title="Shot list" description={`${data.scenes.length} scenes · ${data.shots.length} shots`} />
      <div className="grid gap-8 p-4 md:p-6">
        {groups
          .filter((g) => g.shots.length || g.scene?.slots.some((s) => s.asset))
          .map((g) => (
            <SceneGroup key={g.scene?.id ?? 'none'} slug={slug} scene={g.scene} shots={g.shots} />
          ))}
        {groups.every((g) => !g.shots.length) && (
          <p className="text-sm text-muted-foreground">No shots yet. Ask Claude to break the art treatment into scenes and shots with “folio scene” / “folio shot”.</p>
        )}
      </div>
    </>
  )
}

function SceneGroup({ slug, scene, shots }: { slug: string; scene: SceneRow | null; shots: ShotRow[] }) {
  const open = useOpenAsset()
  return (
    <section className="grid gap-3">
      <div className="flex items-baseline gap-2">
        <h2 className="text-sm font-semibold">{scene ? `${scene.code} · ${scene.title}` : 'Not in a scene'}</h2>
        {typeof scene?.meta.zh === 'string' && <span className="text-xs text-muted-foreground">{scene.meta.zh}</span>}
      </div>
      <div className="grid gap-2">
        {shots.map((s) => {
          const frame = s.slots.find((x) => x.role === 'start_frame' && x.asset)?.asset ?? s.latest
          return (
            <div key={s.id} className="flex items-center gap-3 rounded-lg border p-2 transition hover:bg-muted/40">
              {frame ? (
                <AssetThumb asset={frame} size="sm" onClick={() => open(frame.code)} />
              ) : (
                <div className="flex aspect-video h-14 items-center justify-center rounded-md bg-muted text-muted-foreground">
                  <ImageIcon />
                </div>
              )}
              <Link to={`/p/${slug}/shots/${encodeURIComponent(s.code)}`} className="grid min-w-0 flex-1 gap-0.5">
                <span className="flex items-center gap-2 text-sm">
                  <span className="font-semibold tabular-nums">{s.code}</span>
                  <span className="truncate">{s.title}</span>
                </span>
                <span className="truncate text-xs text-muted-foreground">{s.intention || s.script || '—'}</span>
              </Link>
              <div className="hidden shrink-0 gap-1.5 sm:flex">
                {s.counts.approved > 0 && <Badge variant="outline">{s.counts.approved} approved</Badge>}
                {s.counts.pending > 0 && <Badge variant="secondary">{s.counts.pending} to review</Badge>}
                {s.counts.openRevisions > 0 && (
                  <Badge variant="outline" className="text-amber-600">
                    {s.counts.openRevisions} revision
                  </Badge>
                )}
              </div>
            </div>
          )
        })}
      </div>
    </section>
  )
}
