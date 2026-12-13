import type { AssetStatus, AssetSummary } from '@folio/shared'
import { STATUS_STYLES } from '@/lib/status'
import { STATUS_LABELS } from '@folio/shared'
import { PlayIcon } from '@phosphor-icons/react'
import { cn } from '@/lib/utils'
import { Badge } from '@/components/ui/badge'

export function StatusBadge({ status, className }: { status: AssetStatus; className?: string }) {
  return (
    <Badge variant="outline" className={cn('gap-1.5 font-normal', className)}>
      <span className={cn('size-1.5 rounded-full', STATUS_STYLES[status].dot)} />
      {STATUS_LABELS[status]}
    </Badge>
  )
}

/** Image or video preview with its code and review status. Videos preview their first frame. */
export function AssetThumb({
  asset,
  onClick,
  size = 'md',
  label = true,
  className,
}: {
  asset: Pick<AssetSummary, 'code' | 'kind' | 'thumbUrl' | 'status' | 'title'>
  onClick?: () => void
  size?: 'sm' | 'md' | 'lg'
  label?: boolean
  className?: string
}) {
  const dims = { sm: 'h-14', md: 'h-28', lg: 'h-44' }[size]
  return (
    <button
      type="button"
      onClick={onClick}
      title={`${asset.code} ${asset.title}`}
      className={cn(
        'group/thumb relative shrink-0 overflow-hidden rounded-md bg-muted ring-2 ring-offset-1 ring-offset-background transition',
        'focus-visible:outline-none focus-visible:ring-ring aspect-video',
        STATUS_STYLES[asset.status].ring,
        (asset.status === 'rejected' || asset.status === 'superseded') && 'opacity-55',
        dims,
        onClick && 'cursor-pointer hover:brightness-110',
        className,
      )}
    >
      <img src={asset.thumbUrl} alt={asset.title} loading="lazy" decoding="async" className="size-full object-cover" />
      {asset.kind === 'video' && <PlayIcon weight="fill" className="absolute top-1.5 right-1.5 size-3.5 text-white drop-shadow" />}
      {label && (
        <span className="absolute bottom-1 left-1 flex items-center gap-1 rounded bg-black/55 px-1 py-px text-[10px] font-medium text-white tabular-nums">
          <span className={cn('size-1.5 rounded-full', STATUS_STYLES[asset.status].dot)} />
          {asset.code}
        </span>
      )}
    </button>
  )
}
