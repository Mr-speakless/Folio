import { useState } from 'react'
import { useParams } from 'react-router'
import { ASSET_STATUSES, STATUS_LABELS, type AssetStatus } from '@folio/shared'
import { Skeleton } from '@/components/ui/skeleton'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { AssetThumb } from '@/components/asset-thumb'
import { STATUS_STYLES } from '@/lib/status'
import { useOpenAsset, useViewerList } from '@/lib/viewer'
import { PageHeader } from '@/components/project-layout'
import { useAssets } from '@/lib/api'
import { cn } from '@/lib/utils'

/**
 * Screening Room: review in a grid. Open any item to grade it (1–5), like it, or leave a
 * revision note; ← / → step through exactly what the filters show.
 */
export function ScreeningRoom() {
  const { slug = '' } = useParams()
  const [kind, setKind] = useState('all')
  const [statuses, setStatuses] = useState<AssetStatus[]>(['pending'])
  const { data, isLoading } = useAssets(slug, {
    kind: kind === 'all' ? undefined : kind,
    status: statuses.length ? statuses.join(',') : undefined,
  })
  const open = useOpenAsset()
  useViewerList(data?.map((a) => a.code) ?? [])

  return (
    <>
      <PageHeader
        title="Screening room"
        description={data ? `${data.length} shown` : undefined}
        actions={
          <ToggleGroup value={[kind]} onValueChange={(v) => v[0] && setKind(v[0])} variant="outline" size="sm">
            <ToggleGroupItem value="all">All</ToggleGroupItem>
            <ToggleGroupItem value="image">Images</ToggleGroupItem>
            <ToggleGroupItem value="video">Videos</ToggleGroupItem>
          </ToggleGroup>
        }
      />
      <div className="grid gap-4 p-4 md:p-6">
        <ToggleGroup multiple value={statuses} onValueChange={(v) => setStatuses(v as AssetStatus[])} variant="outline" size="sm" className="flex-wrap">
          {ASSET_STATUSES.map((s) => (
            <ToggleGroupItem key={s} value={s} className="gap-1.5">
              <span className={cn('size-1.5 rounded-full', STATUS_STYLES[s].dot)} />
              {STATUS_LABELS[s]}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        {isLoading && <Skeleton className="h-64" />}
        <div className="grid grid-cols-[repeat(auto-fill,minmax(14rem,1fr))] gap-3">
          {data?.map((a) => (
            <figure key={a.id} className="grid gap-1">
              <AssetThumb asset={a} onClick={() => open(a.code)} className="h-auto w-full" />
              <figcaption className="flex gap-1.5 truncate text-[11px] text-muted-foreground">
                <span className="font-medium text-foreground tabular-nums">{a.shotCode ?? a.sceneCode ?? '—'}</span>
                <span className="truncate">{a.title}</span>
              </figcaption>
            </figure>
          ))}
        </div>
        {data?.length === 0 && <p className="text-sm text-muted-foreground">Nothing matches these filters.</p>}
      </div>
    </>
  )
}
