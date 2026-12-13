import { Link, useParams } from 'react-router'
import { toast } from 'sonner'
import { CopyIcon } from '@phosphor-icons/react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { AssetThumb } from '@/components/asset-thumb'
import { useOpenAsset } from '@/lib/viewer'
import { PageHeader } from '@/components/project-layout'
import { useQueue } from '@/lib/api'

/** Work waiting for Claude: generation requests from the UI, then open revision notes. */
export function QueuePage() {
  const { slug = '' } = useParams()
  const { data, isLoading } = useQueue(slug)
  const open = useOpenAsset()
  const copy = () =>
    navigator.clipboard
      .writeText(`Work through the Folio queue for project ${slug}: run "folio queue -p ${slug}", then handle each item.`)
      .then(() => toast.success('Copied — paste into Claude Code'))

  return (
    <>
      <PageHeader
        title="Queue"
        description="Requests and revision notes waiting for Claude"
        actions={
          <Button size="sm" variant="outline" onClick={copy} disabled={!data?.length}>
            <CopyIcon /> Copy instruction for Claude
          </Button>
        }
      />
      <div className="grid gap-2 p-4 md:p-6">
        {isLoading && <Skeleton className="h-40" />}
        {data?.length === 0 && <p className="text-sm text-muted-foreground">Nothing waiting.</p>}
        {data?.map((item) =>
          item.kind === 'request' ? (
            <div key={item.generation!.id} className="flex items-center gap-3 rounded-lg border p-3">
              <Badge>{item.generation!.status}</Badge>
              <div className="grid min-w-0 flex-1 gap-0.5 text-sm">
                <span>
                  {item.generation!.rerunOf ? 'Rerun' : 'New'} {item.generation!.kind} · {item.generation!.mode.replaceAll('_', ' ')}
                </span>
                <span className="truncate text-xs text-muted-foreground">{item.generation!.note || item.generation!.prompt || '—'}</span>
              </div>
              <code className="hidden text-[11px] text-muted-foreground md:block">{item.generation!.id.slice(0, 8)}</code>
            </div>
          ) : (
            <div key={item.comment!.id} className="flex items-center gap-3 rounded-lg border p-3">
              <AssetThumb asset={item.comment!.asset} size="sm" onClick={() => open(item.comment!.asset.code)} />
              <div className="grid min-w-0 flex-1 gap-0.5 text-sm">
                <span className="truncate">“{item.comment!.body}”</span>
                <span className="text-xs text-muted-foreground">
                  Revision on {item.comment!.asset.code}
                  {item.comment!.asset.shotCode && (
                    <>
                      {' · '}
                      <Link className="underline" to={`/p/${slug}/shots/${encodeURIComponent(item.comment!.asset.shotCode)}`}>
                        {item.comment!.asset.shotCode}
                      </Link>
                    </>
                  )}
                </span>
              </div>
            </div>
          ),
        )}
      </div>
    </>
  )
}
