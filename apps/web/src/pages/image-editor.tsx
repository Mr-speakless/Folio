import { useParams } from 'react-router'
import { toast } from 'sonner'
import { ArrowSquareOutIcon, SelectionPlusIcon } from '@phosphor-icons/react'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { PageHeader } from '@/components/project-layout'
import { useAsset, useOpenInApp } from '@/lib/api'

/**
 * Image editing. Planned (next milestone): AI inpainting in the Render App style — select a
 * region, describe the change, generate candidates, paint the chosen one in with a mask;
 * pixels outside the mask never change. Photoshop-style work goes to Compositor and comes
 * back as a child version via `folio register <file> --parent <code>`.
 */
export function ImageEditor() {
  const { slug = '', code = '' } = useParams()
  const { data } = useAsset(slug, code)
  const openIn = useOpenInApp(slug)

  return (
    <>
      <PageHeader
        title={`Edit ${code}`}
        description={data?.asset.title}
        actions={
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              openIn.mutate(
                { code, app: 'compositor' },
                { onSuccess: () => toast.success('Opened in Compositor. Register the result with --parent ' + code), onError: (e) => toast.error(e.message) },
              )
            }
          >
            <ArrowSquareOutIcon /> Open in Compositor
          </Button>
        }
      />
      <div className="grid gap-4 p-4 md:grid-cols-[1fr_18rem] md:p-6">
        <div className="flex min-h-[50vh] items-center justify-center rounded-lg bg-muted">
          {data ? <img src={data.asset.url} alt="" className="max-h-[75vh] object-contain" /> : <Skeleton className="size-full" />}
        </div>
        <aside className="grid content-start gap-3 text-sm">
          <div className="flex items-center gap-2 font-medium">
            <SelectionPlusIcon /> AI inpainting
          </div>
          <p className="text-xs text-muted-foreground">
            Coming next: select an area, describe the change, pick from generated candidates and paint it in with a mask. Untouched pixels stay
            exactly as they are, and every edit is saved as a new version linked to {code}.
          </p>
          <p className="text-xs text-muted-foreground">
            For layer work, retouching or filters, use <b>Open in Compositor</b>. When you’re done, export and ask Claude to register the file with
            <code className="mx-1 rounded bg-muted px-1">--parent {code}</code>.
          </p>
        </aside>
      </div>
    </>
  )
}
