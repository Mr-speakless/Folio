import { createContext, useContext, useEffect } from 'react'
import { useSearchParams } from 'react-router'

/**
 * The asset viewer opens from anywhere via ?asset=A0123, so links are shareable and the
 * browser back button closes it. Pages register the list being shown so ← / → step through it.
 */
export const ListContext = createContext<{ list: string[]; setList: (l: string[]) => void }>({ list: [], setList: () => {} })

/** Call from a page with the asset codes it currently shows, in display order. */
export function useViewerList(codes: string[]) {
  const { setList } = useContext(ListContext)
  const key = codes.join(',')
  useEffect(() => setList(key ? key.split(',') : []), [key, setList])
}

export function useOpenAsset() {
  const [params, setParams] = useSearchParams()
  return (code: string | null) => {
    const next = new URLSearchParams(params)
    if (code) next.set('asset', code)
    else next.delete('asset')
    setParams(next, { replace: !!params.get('asset') && !!code })
  }
}
