'use client'

import { useEffect, useState } from 'react'
import { useAuth } from '@/lib/auth-context'
import { opcionesApi } from '@/lib/api-cliente'
import { useQueryClient } from '@tanstack/react-query'
import { fechaLocalISO } from '@/lib/utils'

type Permiso = { id: number; nombre: string; fecha_inicio: string; fecha_fin: string; minutos_diarios: number; activo: number }

export function usePermisosAusencia() {
  const { usuario, empresaActiva } = useAuth()
  const [permisos, setPermisos] = useState<Permiso[]>([])
  useEffect(() => {
    if (!usuario?.id || !empresaActiva?.id) return
    fetch('/api/permisos-ausencia', opcionesApi()).then(async (res) => {
      if (res.ok) setPermisos((await res.json() as Permiso[]).filter((p) => Boolean(p.activo)))
    }).catch(() => undefined)
  }, [usuario?.id, empresaActiva?.id])
  return permisos
}

export function RegistrarPermisoAusencia({ permiso, fecha, inicio, fin, onFecha, onInicio, onFin }: {
  permiso: Permiso; fecha: string; inicio: string; fin: string
  onFecha: (valor: string) => void; onInicio: (valor: string) => void; onFin: (valor: string) => void
}) {
  const queryClient = useQueryClient()
  const [mensaje, setMensaje] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const guardar = async (e: React.FormEvent) => {
    e.preventDefault(); setMensaje(''); setOcupado(true)
    try {
      const res = await fetch('/api/permisos-ausencia/registros', opcionesApi({ method: 'POST', body: { permiso_id: permiso.id, inicio: `${fecha}T${inicio}`, fin: `${fecha}T${fin}` } }))
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'No se pudo registrar el permiso.')
      await queryClient.invalidateQueries({ queryKey: ['cronograma-permisos'] })
      await queryClient.invalidateQueries({ queryKey: ['cronograma-permisos-hoy'] })
      setMensaje('Permiso registrado. Ya se refleja en el cronograma.'); onInicio(''); onFin('')
    } catch (e) { setMensaje(e instanceof Error ? e.message : 'No se pudo registrar el permiso.') }
    finally { setOcupado(false) }
  }
  const campo = 'mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm'
  return <div className="space-y-4">
    <p className="text-sm text-muted-foreground">Estas horas se contarán como tiempo justificado, sin facturar a clientes.</p>
    <form onSubmit={guardar} className="grid gap-3 sm:grid-cols-3">
      <label className="text-sm">Fecha<input required type="date" value={fecha} min={permiso.fecha_inicio} max={fechaLocalISO(new Date()) < permiso.fecha_fin ? fechaLocalISO(new Date()) : permiso.fecha_fin} onChange={(e) => onFecha(e.target.value)} className={campo}/></label>
      <label className="text-sm">Desde<input required type="time" value={inicio} onChange={(e) => onInicio(e.target.value)} className={campo}/></label>
      <label className="text-sm">Hasta<input required type="time" value={fin} onChange={(e) => onFin(e.target.value)} className={campo}/></label>
      <button disabled={ocupado} className="rounded-lg bg-sky-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">Registrar permiso</button>
    </form>
    {mensaje && <p role="status" className="mt-3 text-sm text-sky-300">{mensaje}</p>}
  </div>
}
