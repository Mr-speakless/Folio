import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router'
import { Toaster } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import { ViewerProvider } from '@/components/asset-viewer'
import { ProjectLayout } from '@/components/project-layout'
import { useLiveUpdates } from '@/lib/api'
import { useSystemTheme } from '@/lib/theme'
import { ProjectGallery } from '@/pages/project-gallery'
import { ShotList } from '@/pages/shot-list'
import { ShotPage } from '@/pages/shot-page'
import { LibraryPage } from '@/pages/library'
import { ScreeningRoom } from '@/pages/screening-room'
import { QueuePage } from '@/pages/queue'
import { ProjectSettings } from '@/pages/project-settings'
import { ImageEditor } from '@/pages/image-editor'

const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 30_000, refetchOnWindowFocus: false } },
})

function LiveUpdates() {
  useLiveUpdates()
  useSystemTheme()
  return null
}

/**
 * Routes mirror the sitemap: Project Gallery → (Shot List · Library) → Image Editing →
 * Video Generation → Screening Room. The asset viewer overlays any page (?asset=A0123).
 */
export default function App() {
  return (
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <BrowserRouter>
            <LiveUpdates />
            <Routes>
              <Route path="/" element={<ProjectGallery />} />
              <Route
                path="/p/:slug"
                element={
                  <ViewerProvider>
                    <ProjectLayout />
                  </ViewerProvider>
                }
              >
                <Route index element={<Navigate to="shots" replace />} />
                <Route path="shots" element={<ShotList />} />
                <Route path="shots/:code" element={<ShotPage />} />
                <Route path="library" element={<LibraryPage />} />
                <Route path="screening" element={<ScreeningRoom />} />
                <Route path="queue" element={<QueuePage />} />
                <Route path="settings" element={<ProjectSettings />} />
                <Route path="edit/:code" element={<ImageEditor />} />
              </Route>
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </BrowserRouter>
          <Toaster position="bottom-right" />
        </TooltipProvider>
      </QueryClientProvider>
  )
}
