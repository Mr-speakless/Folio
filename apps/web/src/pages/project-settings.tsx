import { useState } from 'react'
import type { Project } from '@folio/shared'
import { useParams } from 'react-router'
import { toast } from 'sonner'
import { useQueryClient, useMutation } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { PageHeader } from '@/components/project-layout'
import { api, useProject } from '@/lib/api'

/**
 * Project context: the world, style rules and constraints Claude reads before every task
 * (`folio context`). Written once here instead of re-explained in every conversation.
 */
export function ProjectSettings() {
  const { slug = '' } = useParams()
  const { data } = useProject(slug)
  return data ? <ContextForm key={data.project.id} slug={slug} project={data.project} /> : null
}

function ContextForm({ slug, project }: { slug: string; project: Project }) {
  const qc = useQueryClient()
  const [name, setName] = useState(project.name)
  const [description, setDescription] = useState(project.description)
  const [context, setContext] = useState(project.context)

  const save = useMutation({
    mutationFn: () => api(`/projects/${slug}`, { method: 'PATCH', json: { name, description, context } }),
    onSuccess: () => (toast.success('Saved'), qc.invalidateQueries()),
    onError: (e) => toast.error(e.message),
  })

  return (
    <>
      <PageHeader
        title="Project context"
        description={`What Claude reads first — "folio context -p ${slug}"`}
        actions={
          <Button size="sm" onClick={() => save.mutate()} disabled={save.isPending}>
            Save
          </Button>
        }
      />
      <div className="mx-auto grid w-full max-w-3xl gap-4 p-4 md:p-6">
        <label className="grid gap-1 text-xs font-medium">
          Name
          <Input value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="grid gap-1 text-xs font-medium">
          Description
          <Input value={description} onChange={(e) => setDescription(e.target.value)} />
        </label>
        <label className="grid gap-1 text-xs font-medium">
          Context (Markdown): world, look, rules every prompt must follow
          <Textarea value={context} onChange={(e) => setContext(e.target.value)} rows={24} className="font-mono text-xs" />
        </label>
      </div>
    </>
  )
}
