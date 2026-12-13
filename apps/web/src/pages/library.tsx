import { useParams } from 'react-router'
import { LIBRARY_KINDS, type LibraryKind } from '@folio/shared'
import { Skeleton } from '@/components/ui/skeleton'
import { AssetThumb } from '@/components/asset-thumb'
import { useOpenAsset, useViewerList } from '@/lib/viewer'
import { PageHeader } from '@/components/project-layout'
import { useProject } from '@/lib/api'

const KIND_LABELS: Record<LibraryKind, string> = { character: 'Casting', prop: 'Props & design', location: 'Locations', style: 'Style references' }

/** Assets List: everything reused across shots — casting, props, locations, style. */
export function LibraryPage() {
  const { slug = '' } = useParams()
  const { data } = useProject(slug)
  const open = useOpenAsset()
  const items = data?.library ?? []
  useViewerList(items.flatMap((i) => i.assets.map((a) => a.code)))
  if (!data) return <Skeleton className="m-6 h-64" />

  return (
    <>
      <PageHeader title="Library" description="Reusable casting, props, locations and style references" />
      <div className="grid gap-10 p-4 md:p-6">
        {LIBRARY_KINDS.filter((k) => items.some((i) => i.kind === k)).map((kind) => (
          <section key={kind} className="grid gap-4">
            <h2 className="text-sm font-semibold">{KIND_LABELS[kind]}</h2>
            {items
              .filter((i) => i.kind === kind)
              .map((item) => {
                const pinned = item.slots.find((s) => s.asset)?.asset
                const rest = item.assets.filter((a) => a.code !== pinned?.code && a.status !== 'superseded')
                return (
                  <div key={item.id} className="grid gap-2 border-b pb-4 md:grid-cols-[14rem_1fr]">
                    <div className="grid content-start gap-1">
                      <span className="text-sm font-medium">
                        {item.name} <span className="font-normal text-muted-foreground tabular-nums">{item.code}</span>
                      </span>
                      <p className="line-clamp-4 text-xs text-muted-foreground">{item.description}</p>
                    </div>
                    <div className="flex gap-2 overflow-x-auto pb-1">
                      {pinned && <AssetThumb asset={pinned} size="lg" onClick={() => open(pinned.code)} />}
                      {rest.map((a) => (
                        <AssetThumb key={a.code} asset={a} size="md" onClick={() => open(a.code)} />
                      ))}
                      {!pinned && !rest.length && <span className="text-xs text-muted-foreground">No images yet.</span>}
                    </div>
                  </div>
                )
              })}
          </section>
        ))}
        {!items.length && <p className="text-sm text-muted-foreground">Nothing in the library yet.</p>}
      </div>
    </>
  )
}
