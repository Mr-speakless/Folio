import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { toast } from 'sonner'
import { FilmSlateIcon, PlusIcon } from '@phosphor-icons/react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { useCreateProject, useProjects } from '@/lib/api'

export function ProjectGallery() {
  const { data, isLoading, error } = useProjects()
  const [open, setOpen] = useState(false)

  return (
    <main className="mx-auto max-w-6xl p-6 md:p-10">
      <header className="mb-8 flex items-center gap-3">
        <img src="/favicon.svg" alt="" className="size-7" />
        <div className="flex-1">
          <h1 className="text-xl font-semibold">Folio</h1>
          <p className="text-sm text-muted-foreground">Your AI film projects</p>
        </div>
        <Button onClick={() => setOpen(true)}>
          <PlusIcon /> New project
        </Button>
      </header>

      {error && <p className="text-sm text-destructive">Can’t reach the Folio server: {error.message}</p>}
      {isLoading && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="aspect-[4/3]" />
          ))}
        </div>
      )}
      {data?.length === 0 && (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <FilmSlateIcon />
            </EmptyMedia>
            <EmptyTitle>No projects yet</EmptyTitle>
            <EmptyDescription>Create one here, or ask Claude: “folio init my-film --name "My Film"”.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {data?.map((p) => (
          <Link key={p.id} to={`/p/${p.slug}/shots`} className="group">
            <Card className="h-full overflow-hidden pt-0 transition group-hover:ring-2 group-hover:ring-ring/40">
              <div className="aspect-video bg-muted">
                {p.cover && <img src={p.cover.thumbUrl} alt="" className="size-full object-cover" />}
              </div>
              <CardHeader>
                <CardTitle>{p.name}</CardTitle>
                <CardDescription className="line-clamp-2">{p.description || p.slug}</CardDescription>
              </CardHeader>
              <CardContent className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                <span>{p.counts.scenes} scenes</span>
                <span>{p.counts.shots} shots</span>
                <span>{p.counts.assets} assets</span>
                {p.counts.pending > 0 && <span>{p.counts.pending} to review</span>}
                {p.counts.openRevisions > 0 && <span className="text-amber-600">{p.counts.openRevisions} revisions open</span>}
              </CardContent>
            </Card>
          </Link>
        ))}
      </div>
      <NewProjectDialog open={open} onOpenChange={setOpen} />
    </main>
  )
}

function NewProjectDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const [name, setName] = useState('')
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
  const create = useCreateProject()
  const navigate = useNavigate()
  const submit = () =>
    create.mutate(
      { slug, name },
      { onSuccess: () => (onOpenChange(false), navigate(`/p/${slug}/settings`)), onError: (e) => toast.error(e.message) },
    )
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New project</DialogTitle>
          <DialogDescription>Next you’ll write the project context Claude reads before every task.</DialogDescription>
        </DialogHeader>
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Project name" autoFocus onKeyDown={(e) => e.key === 'Enter' && slug && submit()} />
        {slug && <p className="text-xs text-muted-foreground">Folder and CLI name: {slug}</p>}
        <DialogFooter>
          <Button onClick={submit} disabled={!slug || create.isPending}>
            Create
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
