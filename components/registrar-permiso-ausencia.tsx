'use client'

import { useEffect, useState } from 'react'
import { useAuth } from '@/lib/auth-context'
import { opcionesApi } from '@/lib/api-cliente'
import { useQueryClient } from '@tanstack/react-query'

type Permiso = { id: number; nombre: string; fecha_inicio: string; fecha_fin: string; minutos_diarios: number; activo: number }

export function RegistrarPermisoAusencia() {
  const { usuario, empresaActiva } = useAuth()
  const queryClient = useQueryClient()
  const [permisos, setPermisos] = useState<Permiso[]>([])
  const [permiso, setPermiso] = useState('')
  const [fecha, setFecha] = useState('')
  const [inicio, setInicio] = useState('')
  const [fin, setFin] = useState('')
  const [mensaje, setMensaje] = useState('')
  const [ocupado, setOcupado] = useState(false)
  useEffect(() => {
    if (!usuario?.id || !empresaActiva?.id) return
    fetch('/api/permisos-ausencia', opcionesApi()).then(async (res) => {
      if (res.ok) setPermisos((await res.json() as Permiso[]).filter((p) => Boolean(p.activo)))
    }).catch(() => undefined)
  }, [usuario?.id, empresaActiva?.id])
  if (!permisos.length) return null
  const elegido = permisos.find((p) => p.id === Number(permiso))
  const guardar = async (e: React.FormEvent) => {
    e.preventDefault(); setMensaje(''); setOcupado(true)
    try {
      const res = await fetch('/api/permisos-ausencia/registros', opcionesApi({ method: 'POST', body: { permiso_id: Number(permiso), inicio: `${fecha}T${inicio}`, fin: `${fecha}T${fin}` } }))
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'No se pudo registrar el permiso.')
      await queryClient.invalidateQueries({ queryKey: ['cronograma-permisos'] })
      await queryClient.invalidateQueries({ queryKey: ['cronograma-permisos-hoy'] })
      setMensaje('Permiso registrado. Ya se refleja en el cronograma.'); setInicio(''); setFin('')
    } catch (e) { setMensaje(e instanceof Error ? e.message : 'No se pudo registrar el permiso.') }
    finally { setOcupado(false) }
  }
  const campo = 'mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm'
  return <section className="rounded-xl border border-sky-500/25 bg-card p-5">
    <h2 className="text-lg font-semibold">Registrar permiso de ausencia</h2>
    <p className="mb-4 text-sm text-muted-foreground">Usa solo los permisos habilitados por tu jefe. Se contarán como tiempo justificado, sin facturar a clientes.</p>
    <form onSubmit={guardar} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <label className="text-sm">Permiso<select required value={permiso} onChange={(e) => setPermiso(e.target.value)} className={campo}><option value="">Selecciona un permiso</option>{permisos.map((p) => <option key={p.id} value={p.id}>{p.nombre} · {p.minutos_diarios} min/día</option>)}</select></label>
      <label className="text-sm">Fecha<input required type="date" value={fecha} min={elegido?.fecha_inicio} max={elegido?.fecha_fin} onChange={(e) => setFecha(e.target.value)} className={campo}/></label>
      <label className="text-sm">Desde<input required type="time" value={inicio} onChange={(e) => setInicio(e.target.value)} className={campo}/></label>
      <label className="text-sm">Hasta<input required type="time" value={fin} onChange={(e) => setFin(e.target.value)} className={campo}/></label>
      <button disabled={ocupado} className="rounded-lg bg-sky-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">Registrar permiso</button>
    </form>
    {mensaje && <p role="status" className="mt-3 text-sm text-sky-300">{mensaje}</p>}
  </section>
}
