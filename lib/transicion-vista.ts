import { flushSync } from 'react-dom'

/** Cambia una vista sin animar su geometría ni desplazar el contenido. */
export function transicionarVista(actualizar: () => void) {
  if (typeof document === 'undefined' || !document.startViewTransition || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    actualizar()
    return
  }
  document.documentElement.classList.add('settings-view-changing')
  const transicion = document.startViewTransition(() => flushSync(actualizar))
  void transicion.finished.finally(() => document.documentElement.classList.remove('settings-view-changing'))
}
