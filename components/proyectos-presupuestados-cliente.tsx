'use client'

import { useEffect, useMemo, useState } from 'react'
import { ChevronRight, FileSpreadsheet, FolderKanban, Layers3, Search, Wallet } from 'lucide-react'
import type { ResumenPresupuesto } from '@/lib/presupuestos/consultar'
import { horas } from './cartera-ui'

const ESTADOS: Record<ResumenPresupuesto['estado'], string> = {
  APROBADO: 'Aprobado', EN_REVISION: 'En revisión', OBSERVADO: 'Observado', BORRADOR: 'Borrador',
}

export function ProyectosPresupuestadosCliente({ clienteId, onAbrirPresupuesto }: {
  clienteId: number
  onAbrirPresupuesto?: (presupuestoId: number) => void
}) {
  const [presupuestos, setPresupuestos] = useState<ResumenPresupuesto[]>([])
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [busqueda, setBusqueda] = useState('')

  useEffect(() => {
    let vigente = true
    fetch(`/api/presupuestos?cliente_id=${clienteId}`)
      .then(async (respuesta) => {
        if (!respuesta.ok) throw new Error('No se pudieron cargar los proyectos del cliente.')
        return await respuesta.json() as ResumenPresupuesto[]
      })
      .then((lista) => { if (vigente) { setPresupuestos(lista); setError(null) } })
      .catch((fallo) => { if (vigente) setError(fallo instanceof Error ? fallo.message : 'No se pudieron cargar los proyectos.') })
      .finally(() => { if (vigente) setCargando(false) })
    return () => { vigente = false }
  }, [clienteId])

  const proyectos = useMemo(() => presupuestos.map((presupuesto) => {
    const servicios = presupuesto.servicios.filter((servicio) => servicio.origen !== 'CONSOLIDADO')
    const asignadas = servicios.reduce((total, servicio) => total + servicio.asignaciones
      .filter((asignacion) => asignacion.estado === 'CONFIRMADA').reduce((suma, asignacion) => suma + asignacion.horas, 0), 0)
    const total = presupuesto.totales.horasPresupuestadas
    return { presupuesto, servicios, asignadas, total, nombre: servicios[0]?.nombre || presupuesto.archivoNombre }
  }), [presupuestos])
  const visibles = proyectos.filter(({ presupuesto, nombre, servicios }) =>
    `${nombre} ${presupuesto.archivoNombre} ${servicios.map((servicio) => servicio.nombre).join(' ')}`
      .toLocaleLowerCase('es-PE').includes(busqueda.trim().toLocaleLowerCase('es-PE')))
  const horasTotales = proyectos.reduce((total, proyecto) => total + proyecto.total, 0)
  const serviciosTotales = proyectos.reduce((total, proyecto) => total + proyecto.servicios.length, 0)

  return <section className="space-y-3" aria-label="Proyectos del cliente">
    <div className="rounded-xl border border-border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5"><FolderKanban size={21} className="text-violet-300" /><div><h2 className="font-semibold">Proyectos del cliente</h2><p className="text-xs text-muted-foreground">Cada presupuesto se consulta por separado con sus servicios y asignaciones.</p></div></div>
        <label className="relative min-w-0 sm:w-64"><Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" /><input type="search" value={busqueda} onChange={(evento) => setBusqueda(evento.target.value)} placeholder="Buscar proyecto…" aria-label="Buscar proyecto" className="h-9 w-full rounded-lg border border-border bg-background pl-9 pr-3 text-sm" /></label>
      </div>
      <div className="mt-4 grid grid-cols-3 gap-2 text-center">
        <div className="rounded-lg border border-border bg-background/40 p-2"><FolderKanban size={17} className="mx-auto mb-1 text-violet-300" /><strong className="block text-lg">{proyectos.length}</strong><span className="text-xs text-muted-foreground">Proyectos</span></div>
        <div className="rounded-lg border border-border bg-background/40 p-2"><Wallet size={17} className="mx-auto mb-1 text-emerald-300" /><strong className="block text-lg">{horas(horasTotales)}</strong><span className="text-xs text-muted-foreground">Presupuestadas</span></div>
        <div className="rounded-lg border border-border bg-background/40 p-2"><Layers3 size={17} className="mx-auto mb-1 text-amber-300" /><strong className="block text-lg">{serviciosTotales}</strong><span className="text-xs text-muted-foreground">Servicios</span></div>
      </div>
    </div>
    {cargando && <p role="status" className="rounded-xl border border-border bg-card p-5 text-sm text-muted-foreground">Cargando proyectos…</p>}
    {error && <p role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-300">{error}</p>}
    {!cargando && !error && visibles.length === 0 && <p className="rounded-xl border border-border bg-card p-5 text-sm text-muted-foreground">{proyectos.length ? 'No hay proyectos para esa búsqueda.' : 'Este cliente aún no tiene proyectos presupuestados.'}</p>}
    {!cargando && !error && visibles.map(({ presupuesto, servicios, asignadas, total, nombre }) => (
      <details key={presupuesto.id} className="group rounded-xl border border-border bg-card open:border-violet-500/40">
        <summary className="flex cursor-pointer list-none flex-wrap items-center gap-3 p-4 [&::-webkit-details-marker]:hidden">
          <span className="rounded-lg bg-violet-500/15 p-2 text-violet-300"><FileSpreadsheet size={19} /></span>
          <span className="min-w-0 flex-1"><strong className="block break-words text-sm">{nombre}</strong><small className="block break-words text-muted-foreground">{presupuesto.archivoNombre}</small></span>
          <span className="text-right"><strong className="block text-sm">{horas(total)}</strong><small className="text-muted-foreground">{ESTADOS[presupuesto.estado]}</small></span>
          <ChevronRight size={18} className="text-muted-foreground transition-transform group-open:rotate-90" />
        </summary>
        <div className="border-t border-border px-4 pb-4 pt-3">
          <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted-foreground"><span>{servicios.length} servicios</span><span>{horas(asignadas)} asignadas a colaboradores</span><span>Versión {presupuesto.version}</span></div>
          <div className="mt-3 space-y-2">{servicios.map((servicio) => <div key={servicio.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-background/40 px-3 py-2 text-sm"><span className="min-w-0 break-words">{servicio.nombre}</span><strong className="whitespace-nowrap">{horas(servicio.horas)}</strong></div>)}</div>
          {onAbrirPresupuesto && <button type="button" onClick={() => onAbrirPresupuesto(presupuesto.id)} className="mt-3 rounded-lg border border-violet-500/40 px-3 py-2 text-xs font-semibold text-violet-300 hover:bg-violet-500/10">Ver presupuesto y asignaciones</button>}
        </div>
      </details>
    ))}
    {!cargando && proyectos.length > 0 && <p className="px-1 text-xs text-muted-foreground">Las horas registradas sin proyecto asociado permanecen en el total del cliente; no se reparten entre proyectos.</p>}
  </section>
}
