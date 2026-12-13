import type { AssetStatus } from '@folio/shared'

/** Colors for review status, shared by thumbnails, badges and filters. */
export const STATUS_STYLES: Record<AssetStatus, { dot: string; ring: string }> = {
  pending: { dot: 'bg-muted-foreground/60', ring: 'ring-transparent' },
  approved: { dot: 'bg-emerald-500', ring: 'ring-emerald-500/70' },
  alternate: { dot: 'bg-sky-500', ring: 'ring-sky-500/50' },
  revise: { dot: 'bg-amber-500', ring: 'ring-amber-500/70' },
  rejected: { dot: 'bg-red-500', ring: 'ring-red-500/40' },
  superseded: { dot: 'bg-zinc-400', ring: 'ring-transparent' },
}
