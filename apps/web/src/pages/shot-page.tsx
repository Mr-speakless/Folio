import { useState } from 'react'
import { useParams } from 'react-router'
import { toast } from 'sonner'
import type { GenerationView } from '@folio/shared'
import { GENERATION_MODES } from '@folio/shared'
import { PlusIcon } from '@phosphor-icons/react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { AssetThumb } from '@/components/asset-thumb'
import { useOpenAsset, useViewerList } from '@/lib/viewer'
import { PageHeader } from '@/components/project-layout'
import { useRequestGeneration, useShot } from '@/lib/api'

type Filter = 'all' | 'image' | 'video'

/**
 * A shot's workspace: what it must achieve, what is pinned, and every run (generation) with
 * its inputs and outputs, newest first. Parallel tries sit together in one run; versions made
 * from an earlier result show it as their input, so the family reads top to bottom.
 */
export function ShotPage() {
  const { slug = '', code = '' } = useParams()
  const { data, isLoading } = useShot(slug, code)
  const open = useOpenAsset()
  const [filter, setFilter] = useState<Filter>('all')
  const [showRejected, setShowRejected] = useState(false)
  const [requestOpen, setRequestOpen] = useState(false)

  const visible = (a: { status: string; kind: string }) =>
    (showRejected || a.status !== 'rejected') && (filter === 'all' || a.kind === filter)

  const inRun = new Set(data?.generations.flatMap((g) => g.outputs.map((o) => o.id)) ?? [])
  const runs = data?.generations.filter((g) => g.status !== 'succeeded' || g.outputs.some(visible)) ?? []
  const loose = data?.assets.filter((a) => !inRun.has(a.id) && visible(a)) ?? []

  useViewerList([...runs.flatMap((g) => g.outputs.filter(visible).map((o) => o.code)), ...loose.map((a) => a.code)])

  if (isLoading || !data) return <Skeleton className="m-6 h-64" />
  const { shot, scene } = data

  return (
    <>
      <PageHeader
        title={`${shot.code} · ${shot.title}`}
        description={scene ? `Scene ${scene.code} · ${scene.title}` : undefined}
        actions={
          <Button size="sm" onClick={() => setRequestOpen(true)}>
            <PlusIcon /> Request generation
          </Button>
        }
      />
      <div className="grid gap-6 p-4 md:p-6">
        <section className="grid gap-4 md:grid-cols-[1fr_auto]">
          <div className="grid content-start gap-3 text-sm">
            <Field label="Intention">{shot.intention || <span className="text-muted-foreground">Not written yet.</span>}</Field>
            {shot.script && <Field label="Script">{shot.script}</Field>}
            {scene?.intention && (
              <details className="text-xs text-muted-foreground">
                <summary className="cursor-pointer">Scene setting</summary>
                <p className="mt-1 whitespace-pre-wrap">{scene.intention}</p>
              </details>
            )}
          </div>
          <div className="flex flex-wrap gap-3">
            {[...shot.slots, ...(scene?.slots ?? [])]
              .filter((s) => s.asset)
              .map((s) => (
                <figure key={s.id} className="grid gap-1">
                  <AssetThumb asset={s.asset!} size="md" onClick={() => open(s.asset!.code)} />
                  <figcaption className="text-[11px] text-muted-foreground">
                    {s.ownerType === 'scene' ? 'Scene · ' : ''}
                    {s.role.replaceAll('_', ' ')}
                  </figcaption>
                </figure>
              ))}
          </div>
        </section>

        <div className="flex flex-wrap items-center gap-2">
          <ToggleGroup value={[filter]} onValueChange={(v) => v[0] && setFilter(v[0] as Filter)} variant="outline" size="sm">
            <ToggleGroupItem value="all">All</ToggleGroupItem>
            <ToggleGroupItem value="image">Images</ToggleGroupItem>
            <ToggleGroupItem value="video">Videos</ToggleGroupItem>
          </ToggleGroup>
          <Button variant="ghost" size="sm" onClick={() => setShowRejected((v) => !v)}>
            {showRejected ? 'Hide rejected' : 'Show rejected'}
          </Button>
          <span className="ml-auto text-xs text-muted-foreground">
            {data.assets.length} files · {data.generations.length} runs
          </span>
        </div>

        <div className="grid gap-3">
          {runs.map((g) => (
            <RunCard key={g.id} g={g} visible={visible} onOpen={open} />
          ))}
          {loose.length > 0 && (
            <div className="rounded-lg border p-3">
              <p className="mb-2 text-xs text-muted-foreground">Imported or edited without a recorded run</p>
              <div className="flex flex-wrap gap-2">
                {loose.map((a) => (
                  <AssetThumb key={a.id} asset={a} onClick={() => open(a.code)} />
                ))}
              </div>
            </div>
          )}
          {!runs.length && !loose.length && <p className="text-sm text-muted-foreground">Nothing here yet.</p>}
        </div>
      </div>
      <RequestDialog slug={slug} shot={shot.code} open={requestOpen} onOpenChange={setRequestOpen} />
    </>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="mb-0.5 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">{label}</div>
      <div className="whitespace-pre-wrap">{children}</div>
    </div>
  )
}

function RunCard({ g, visible, onOpen }: { g: GenerationView; visible: (a: { status: string; kind: string }) => boolean; onOpen: (c: string) => void }) {
  const outputs = g.outputs.filter(visible)
  return (
    <article className="grid gap-2 rounded-lg border p-3">
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        <Badge variant="secondary">{g.kind}</Badge>
        <Badge variant="outline">{g.model || '—'}</Badge>
        <Badge variant="outline">{g.mode.replaceAll('_', ' ')}</Badge>
        {g.status !== 'succeeded' && <Badge className="bg-amber-500/15 text-amber-700">{g.status}</Badge>}
        {g.rerunOf && <Badge variant="outline">rerun</Badge>}
        <span className="ml-auto text-muted-foreground">{new Date(g.createdAt).toLocaleString()}</span>
      </div>
      {(g.prompt || g.note) && <p className="line-clamp-2 text-xs text-muted-foreground">{g.note ? `Note: ${g.note} · ` : ''}{g.prompt}</p>}
      <div className="flex flex-wrap items-end gap-3">
        {g.inputs.length > 0 && (
          <div className="flex items-end gap-2 border-r pr-3">
            {g.inputs.map((i) => (
              <figure key={i.assetId + i.role} className="grid gap-0.5">
                <AssetThumb asset={i.asset} size="sm" onClick={() => onOpen(i.asset.code)} />
                <figcaption className="text-[10px] text-muted-foreground">{i.role.replaceAll('_', ' ')}</figcaption>
              </figure>
            ))}
          </div>
        )}
        {outputs.map((o) => (
          <AssetThumb key={o.id} asset={o} onClick={() => onOpen(o.code)} />
        ))}
        {g.status === 'requested' && <span className="text-xs text-muted-foreground">Waiting for Claude — “folio queue”</span>}
      </div>
    </article>
  )
}

function RequestDialog({ slug, shot, open, onOpenChange }: { slug: string; shot: string; open: boolean; onOpenChange: (o: boolean) => void }) {
  const [kind, setKind] = useState<'image' | 'video'>('image')
  const [mode, setMode] = useState<string>('text_to_image')
  const [note, setNote] = useState('')
  const [count, setCount] = useState('1')
  const request = useRequestGeneration(slug)
  const submit = () =>
    request.mutate(
      { shot, kind, mode: mode as (typeof GENERATION_MODES)[number], note, count: Number(count) },
      {
        onSuccess: () => (toast.success('Queued for Claude'), onOpenChange(false), setNote('')),
        onError: (e) => toast.error(e.message),
      },
    )
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Request a generation for {shot}</DialogTitle>
          <DialogDescription>Claude picks this up with the shot’s full context (“folio queue”, then “folio context {shot}”).</DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap gap-2">
          <ToggleGroup
            value={[kind]}
            onValueChange={(v) => {
              if (!v[0]) return
              setKind(v[0] as 'image' | 'video')
              setMode(v[0] === 'video' ? 'first_frame' : 'text_to_image')
            }}
            variant="outline"
            size="sm"
          >
            <ToggleGroupItem value="image">Image</ToggleGroupItem>
            <ToggleGroupItem value="video">Video</ToggleGroupItem>
          </ToggleGroup>
          <Select value={mode} onValueChange={(v) => v && setMode(v)}>
            <SelectTrigger size="sm" className="w-44">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {GENERATION_MODES.map((m) => (
                <SelectItem key={m} value={m}>
                  {m.replaceAll('_', ' ')}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={count} onValueChange={(v) => v && setCount(v)}>
            <SelectTrigger size="sm" className="w-24">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {['1', '2', '3', '4'].map((n) => (
                <SelectItem key={n} value={n}>
                  {n} {n === '1' ? 'try' : 'tries'}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <Textarea value={note} onChange={(e) => setNote(e.target.value)} rows={4} placeholder="What should Claude make? e.g. wide establishing frame at dusk, use the approved office master as the scene reference" />
        <DialogFooter>
          <Button onClick={submit} disabled={!note.trim() || request.isPending}>
            Queue request
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
