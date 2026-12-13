import { useContext, useEffect, useState, type ReactNode } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router'
import { ListContext, useOpenAsset } from '@/lib/viewer'
import { toast } from 'sonner'
import type { AssetDetail, AssetStatus, AssetSummary } from '@folio/shared'
import { ASSET_STATUSES, STATUS_LABELS } from '@folio/shared'
import {
  ArrowsClockwiseIcon,
  CaretLeftIcon,
  CaretRightIcon,
  CopyIcon,
  FolderOpenIcon,
  HeartIcon,
  MagicWandIcon,
  PaintBrushIcon,
} from '@phosphor-icons/react'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Textarea } from '@/components/ui/textarea'
import { Separator } from '@/components/ui/separator'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Kbd } from '@/components/ui/kbd'
import { AssetThumb } from '@/components/asset-thumb'
import { STATUS_STYLES } from '@/lib/status'
import { useAddComment, useAsset, useOpenInApp, useRequestGeneration, useUpdateAsset } from '@/lib/api'
import { cn } from '@/lib/utils'

export function ViewerProvider({ children }: { children: ReactNode }) {
  const [list, setList] = useState<string[]>([])
  return (
    <ListContext value={{ list, setList }}>
      {children}
      <AssetViewer />
    </ListContext>
  )
}

function AssetViewer() {
  const { slug } = useParams()
  const [params] = useSearchParams()
  const code = params.get('asset')
  const open = useOpenAsset()
  const { list } = useContext(ListContext)
  const { data } = useAsset(slug ?? '', slug ? code : null)
  const update = useUpdateAsset(slug ?? '')

  const idx = code ? list.indexOf(code) : -1
  const step = (d: number) => idx >= 0 && list[idx + d] && open(list[idx + d])

  useEffect(() => {
    if (!code) return
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLElement && e.target.closest('input, textarea, [contenteditable]')) return
      if (e.key === 'ArrowRight') step(1)
      else if (e.key === 'ArrowLeft') step(-1)
      else if (/^[1-5]$/.test(e.key)) update.mutate({ code, status: ASSET_STATUSES[Number(e.key) - 1] })
      else if (e.key.toLowerCase() === 'l' && data) update.mutate({ code, liked: !data.asset.liked })
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  if (!slug) return null
  return (
    <Sheet open={!!code} onOpenChange={(o) => !o && open(null)}>
      <SheetContent side="right" className="w-full gap-0 overflow-y-auto p-0 data-[side=right]:w-full data-[side=right]:sm:max-w-3xl">
        {data && data.asset.code === code ? (
          <ViewerBody slug={slug} d={data} onOpen={open} onStep={step} hasPrev={idx > 0} hasNext={idx >= 0 && idx < list.length - 1} />
        ) : (
          <SheetHeader>
            <SheetTitle>{code}</SheetTitle>
            <SheetDescription>Loading…</SheetDescription>
          </SheetHeader>
        )}
      </SheetContent>
    </Sheet>
  )
}

function ViewerBody({
  slug,
  d,
  onOpen,
  onStep,
  hasPrev,
  hasNext,
}: {
  slug: string
  d: AssetDetail
  onOpen: (code: string | null) => void
  onStep: (d: number) => void
  hasPrev: boolean
  hasNext: boolean
}) {
  const a = d.asset
  const g = d.generation
  const navigate = useNavigate()
  const update = useUpdateAsset(slug)
  const comment = useAddComment(slug)
  const openIn = useOpenInApp(slug)
  const [note, setNote] = useState('')
  const [rerunOpen, setRerunOpen] = useState(false)
  const request = useRequestGeneration(slug)

  const send = (type: 'note' | 'revise') =>
    note.trim() &&
    comment.mutate({ code: a.code, type, body: note.trim() }, { onSuccess: () => (setNote(''), toast.success(type === 'revise' ? 'Revision request added to the queue' : 'Note added')) })

  const rerun = () =>
    g &&
    request.mutate(
      { rerunOf: g.id },
      { onSuccess: () => toast.success('Rerun queued — ask Claude to run "folio queue"') },
    )

  return (
    <div className="flex flex-col">
      <div className="relative bg-black">
        {a.kind === 'video' ? (
          <video key={a.url} src={a.url} controls autoPlay loop className="max-h-[60vh] w-full object-contain" />
        ) : (
          <img src={a.url} alt={a.title} className="max-h-[60vh] w-full object-contain" />
        )}
        <div className="absolute inset-y-0 left-0 flex items-center">
          {hasPrev && (
            <Button variant="ghost" size="icon-lg" className="text-white hover:bg-white/10" onClick={() => onStep(-1)} aria-label="Previous">
              <CaretLeftIcon />
            </Button>
          )}
        </div>
        <div className="absolute inset-y-0 right-10 flex items-center">
          {hasNext && (
            <Button variant="ghost" size="icon-lg" className="text-white hover:bg-white/10" onClick={() => onStep(1)} aria-label="Next">
              <CaretRightIcon />
            </Button>
          )}
        </div>
      </div>

      <SheetHeader className="gap-1 pb-2">
        <SheetTitle className="flex items-center gap-2">
          <span className="tabular-nums">{a.code}</span>
          <span className="font-normal text-muted-foreground">{a.title}</span>
        </SheetTitle>
        <SheetDescription>
          {[a.shotCode && `Shot ${a.shotCode}`, a.sceneCode && `Scene ${a.sceneCode}`, a.width && `${a.width}×${a.height}`, new Date(a.createdAt).toLocaleString()]
            .filter(Boolean)
            .join(' · ')}
        </SheetDescription>
      </SheetHeader>

      <div className="flex flex-wrap items-center gap-2 px-4">
        <ToggleGroup value={[a.status]} onValueChange={(v) => v[0] && update.mutate({ code: a.code, status: v[0] as AssetStatus })} variant="outline" size="sm">
          {ASSET_STATUSES.slice(0, 5).map((s, i) => (
            <ToggleGroupItem key={s} value={s} className="gap-1.5" title={`${STATUS_LABELS[s]} (${i + 1})`}>
              <span className={cn('size-1.5 rounded-full', STATUS_STYLES[s].dot)} />
              {STATUS_LABELS[s]}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <Button variant="outline" size="sm" onClick={() => update.mutate({ code: a.code, liked: !a.liked })} aria-pressed={a.liked}>
          <HeartIcon weight={a.liked ? 'fill' : 'regular'} className={a.liked ? 'text-rose-500' : ''} /> Like
        </Button>
        {a.status === 'superseded' && <Badge variant="secondary">Superseded by a newer version</Badge>}
      </div>

      <div className="flex flex-wrap gap-2 px-4 pt-3">
        {g && (
          <>
            <Button size="sm" onClick={rerun} disabled={request.isPending}>
              <ArrowsClockwiseIcon /> Rerun
            </Button>
            <Button size="sm" variant="outline" onClick={() => setRerunOpen(true)}>
              <MagicWandIcon /> Rerun with changes
            </Button>
          </>
        )}
        {a.kind === 'image' && (
          <Button size="sm" variant="outline" onClick={() => navigate(`/p/${slug}/edit/${a.code}`)}>
            <PaintBrushIcon /> Edit image
          </Button>
        )}
        <Button
          size="sm"
          variant="ghost"
          onClick={() => openIn.mutate({ code: a.code, app: 'finder' }, { onError: (e) => toast.error(e.message) })}
        >
          <FolderOpenIcon /> Show in Finder
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => navigator.clipboard.writeText(`folio show ${a.code}`).then(() => toast.success('Copied — paste into Claude Code'))}
        >
          <CopyIcon /> Copy for Claude
        </Button>
      </div>

      <div className="grid gap-5 p-4">
        <Section title="Generation">
          {g ? (
            <div className="grid gap-3 text-xs">
              <div className="flex flex-wrap gap-1.5">
                <Badge variant="secondary">{g.provider}</Badge>
                <Badge variant="secondary">{g.model || 'unknown model'}</Badge>
                <Badge variant="secondary">{g.mode.replaceAll('_', ' ')}</Badge>
                {Object.entries(g.params).map(([k, v]) => (
                  <Badge key={k} variant="outline" className="font-normal">
                    {k}: {String(v)}
                  </Badge>
                ))}
                {g.credits != null && <Badge variant="outline">{g.credits} credits</Badge>}
              </div>
              {g.prompt ? (
                <pre className="max-h-64 overflow-auto rounded-md bg-muted p-3 font-sans text-xs/relaxed whitespace-pre-wrap">{g.prompt}</pre>
              ) : (
                <p className="text-muted-foreground">No prompt recorded.</p>
              )}
              {g.inputs.length > 0 && (
                <div className="flex flex-wrap gap-3">
                  {g.inputs.map((i) => (
                    <figure key={i.assetId + i.role} className="grid gap-1">
                      <AssetThumb asset={i.asset} size="sm" onClick={() => onOpen(i.asset.code)} />
                      <figcaption className="text-[10px] text-muted-foreground">
                        {i.role.replaceAll('_', ' ')}
                        {i.label && ` · ${i.label}`}
                      </figcaption>
                    </figure>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">{a.importedFrom ? `Imported from ${a.importedFrom}` : 'No generation recorded for this file.'}</p>
          )}
        </Section>

        <Lineage d={d} onOpen={onOpen} />

        <Section title={`Notes${d.comments.length ? ` (${d.comments.length})` : ''}`}>
          <div className="grid gap-2">
            {d.comments.map((c) => (
              <div key={c.id} className="rounded-md border p-2 text-xs">
                <div className="mb-1 flex items-center gap-2 text-muted-foreground">
                  {c.type === 'revise' && (
                    <Badge variant={c.resolvedBy ? 'secondary' : 'outline'} className="text-amber-600">
                      {c.resolvedBy ? 'Revision · resolved' : 'Revision'}
                    </Badge>
                  )}
                  <span>{c.author}</span>
                  <span>{new Date(c.createdAt).toLocaleString()}</span>
                </div>
                {c.body}
              </div>
            ))}
            <Textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="What should change? A revision request goes to the queue." rows={2} />
            <div className="flex gap-2">
              <Button size="sm" onClick={() => send('revise')} disabled={!note.trim()}>
                Request revision
              </Button>
              <Button size="sm" variant="outline" onClick={() => send('note')} disabled={!note.trim()}>
                Add note
              </Button>
            </div>
          </div>
        </Section>

        <p className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
          <Kbd>←</Kbd>
          <Kbd>→</Kbd> browse · <Kbd>1</Kbd>–<Kbd>5</Kbd> grade · <Kbd>L</Kbd> like · <Kbd>Esc</Kbd> close
        </p>
      </div>

      {g && <RerunDialog slug={slug} d={d} open={rerunOpen} onOpenChange={setRerunOpen} />}
    </div>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="grid gap-2">
      <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{title}</h3>
      {children}
      <Separator className="mt-2" />
    </section>
  )
}

function Strip({ label, items, onOpen }: { label: string; items: AssetSummary[]; onOpen: (c: string) => void }) {
  if (!items.length) return null
  return (
    <div className="grid gap-1.5">
      <span className="text-[11px] text-muted-foreground">{label}</span>
      <div className="flex gap-2 overflow-x-auto pb-1">
        {items.map((x) => (
          <AssetThumb key={x.code} asset={x} size="sm" onClick={() => onOpen(x.code)} />
        ))}
      </div>
    </div>
  )
}

function Lineage({ d, onOpen }: { d: AssetDetail; onOpen: (c: string) => void }) {
  const l = d.lineage
  const used = l.usedIn.flatMap((u) => u.outputs)
  if (!l.ancestors.length && !l.children.length && !l.siblings.length && !used.length) return null
  return (
    <Section title="Lineage">
      <Strip label="Made from (oldest → direct parent)" items={l.ancestors} onOpen={onOpen} />
      <Strip label="Same run (parallel tries)" items={l.siblings} onOpen={onOpen} />
      <Strip label="Newer versions made from this" items={l.children} onOpen={onOpen} />
      <Strip label="Used as input for" items={used} onOpen={onOpen} />
    </Section>
  )
}

function RerunDialog({ slug, d, open, onOpenChange }: { slug: string; d: AssetDetail; open: boolean; onOpenChange: (o: boolean) => void }) {
  const g = d.generation!
  const [prompt, setPrompt] = useState(g.prompt)
  const [note, setNote] = useState('')
  const request = useRequestGeneration(slug)
  const openRevisions = d.comments.filter((c) => c.type === 'revise' && !c.resolvedBy).map((c) => c.id)
  const submit = () =>
    request.mutate(
      { rerunOf: g.id, fromAsset: d.asset.code, prompt: prompt === g.prompt ? undefined : prompt, note, resolves: openRevisions },
      {
        onSuccess: () => {
          toast.success('Queued — ask Claude to run "folio queue"')
          onOpenChange(false)
        },
        onError: (e) => toast.error(e.message),
      },
    )
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Rerun {d.asset.code} with changes</DialogTitle>
          <DialogDescription>
            Same model, mode and inputs. Edit the prompt and/or tell Claude what to change; the result is linked back to {d.asset.code}
            {openRevisions.length ? ` and resolves ${openRevisions.length} open revision note(s)` : ''}.
          </DialogDescription>
        </DialogHeader>
        <Textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} rows={10} className="font-sans text-xs" />
        <Textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} placeholder="Instruction for Claude (optional), e.g. keep the framing, make the window less blown out" />
        <DialogFooter>
          <Button onClick={submit} disabled={request.isPending}>
            Queue rerun
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
