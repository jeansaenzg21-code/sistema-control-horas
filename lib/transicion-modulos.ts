import type { MouseEvent } from 'react'

type Navegador = { push: (href: string) => void }
let navegando = false
let respaldo: number | null = null

/** Deja que la página actual se desvanezca antes de cambiar de módulo. */
export function navegarModulo(href: string, router: Navegador, evento?: MouseEvent<HTMLAnchorElement>) {
  if (evento && (evento.button !== 0 || evento.metaKey || evento.ctrlKey || evento.shiftKey || evento.altKey)) return
  if (window.location.pathname === href) return
  evento?.preventDefault()
  if (navegando) return
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    router.push(href)
    return
  }
  navegando = true
  document.documentElement.classList.add('module-leaving')
  window.setTimeout(() => router.push(href), 110)
  respaldo = window.setTimeout(limpiarTransicionModulo, 1800)
}

export function limpiarTransicionModulo() {
  document.documentElement.classList.remove('module-leaving')
  navegando = false
  if (respaldo) window.clearTimeout(respaldo)
  respaldo = null
}
