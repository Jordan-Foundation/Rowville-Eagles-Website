'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { PlayerDrawer, type DrawerState } from './PlayerDrawer'

/** For list pages: any button with data-open-player="<entry id>" opens the player drawer (Next / Previous follow the list). */
export function DrawerHost() {
  const [state, setState] = useState<DrawerState>(null)
  const router = useRouter()
  useEffect(() => {
    const click = (e: MouseEvent) => {
      const el = (e.target as HTMLElement).closest('[data-open-player]') as HTMLElement | null
      if (!el) return
      e.preventDefault()
      const order = [...document.querySelectorAll<HTMLElement>('[data-open-player]')].map((x) => Number(x.dataset.openPlayer))
      setState({ id: Number(el.dataset.openPlayer), order })
    }
    document.addEventListener('click', click)
    return () => document.removeEventListener('click', click)
  }, [])
  return <PlayerDrawer state={state} onClose={() => setState(null)} onNavigate={(id) => setState((s) => (s ? { ...s, id } : s))} onOutcome={() => router.refresh()} />
}
