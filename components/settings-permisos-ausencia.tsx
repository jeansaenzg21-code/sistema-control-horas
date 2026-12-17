'use client'

import { useEffect, useState } from 'react'
import { useAuth } from '@/lib/auth-context'
import { opcionesApi } from '@/lib/api-cliente'

type Permiso = { id: number; usuario_id: number; usuario_nombre: string; nombre: string; fecha_inicio: string; fecha_fin: string; minutos_diarios: number; activo: number }

export function SettingsPermisosAusencia() {
  const { usuarios, usuario, empresaActiva, cargarUsuarios } = useAuth()
  const [permisos, setPermisos] = useState<Permiso[]>([])
  const [persona, setPersona] = useState('')
  const [nombre, setNombre] = useState('')
  const [desde, setDesde] = useState('')
  const [hasta, setHasta] = useState('')
  const [minutos, setMinutos] = useState('60')
  const [error, setError] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const personas = usuarios.filter((u) => u.activo && u.area_id === usuario?.area_id)
  const cargar = async () => {
    const res = await fetch('/api/permisos-ausencia?alcance=area', opcionesApi())
    if (res.ok) setPermisos(await res.json())
    else setError((await res.json().catch(() => ({}))).error || 'No se pudieron cargar los permisos.')
  }
  useEffect(() => { void cargarUsuarios(); void cargar() }, [empresaActiva?.id, usuario?.area_id]) // eslint-disable-line react-hooks/exhaustive-deps
  const guardar = async (e: React.FormEvent) => {
    e.preventDefault(); setError(''); setOcupado(true)
    try {
      const res = await fetch('/api/permisos-ausencia', opcionesApi({ method: 'POST', body: { usuario_id: Number(persona), nombre, fecha_inicio: desde, fecha_fin: hasta, minutos_diarios: Number(minutos) } }))
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'No se pudo habilitar el permiso.')
      setNombre(''); await cargar()
    } catch (e) { setError(e instanceof Error ? e.message : 'No se pudo habilitar el permiso.') }
    finally { setOcupado(false) }
  }
  const revocar = async (id: number) => {
    const res = await fetch(`/api/permisos-ausencia?id=${id}`, opcionesApi({ method: 'DELETE' }))
    if (!res.ok) { setError((await res.json()).error || 'No se pudo deshabilitar.'); return }
    await cargar()
  }
  const campo = 'w-full rounded-lg border border-border bg-background px-3 py-2 text-sm'
  return <section className="space-y-5 rounded-xl border border-border bg-card p-5">
    <div><h2 className="text-lg font-semibold">Permisos de ausencia</h2><p className="text-sm text-muted-foreground">Habilita un motivo para una persona, con vigencia y tiempo máximo por día. Sus horas se mostrarán como justificadas en el cronograma.</p></div>
    <form onSubmit={guardar} className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
      <label className="text-sm">Colaborador<select required value={persona} onChange={(e) => setPersona(e.target.value)} className={campo}><option value="">Seleccionar persona</option>{personas.map((u) => <option key={u.id} value={u.id}>{u.nombre}</option>)}</select></label>
      <label className="text-sm">Motivo del permiso<input required maxLength={120} placeholder="Ej. Lactancia" value={nombre} onChange={(e) => setNombre(e.target.value)} className={campo}/></label>
      <label className="text-sm">Minutos máximos por día<input required type="number" min={1} max={540} value={minutos} onChange={(e) => setMinutos(e.target.value)} className={campo}/></label>
      <label className="text-sm">Desde<input required type="date" value={desde} onChange={(e) => setDesde(e.target.value)} className={campo}/></label>
      <label className="text-sm">Hasta<input required type="date" min={desde} value={hasta} onChange={(e) => setHasta(e.target.value)} className={campo}/></label>
      <button disabled={ocupado} className="self-end rounded-lg bg-violet-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">Habilitar permiso</button>
    </form>
    {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
    <div className="space-y-2">{permisos.map((p) => <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3 text-sm"><div><strong>{p.nombre}</strong> · {p.usuario_nombre}<p className="text-xs text-muted-foreground">{p.fecha_inicio} al {p.fecha_fin} · {p.minutos_diarios} min por día · {p.activo ? 'Activo' : 'Deshabilitado'}</p></div>{Boolean(p.activo) && <button type="button" onClick={() => void revocar(p.id)} className="rounded-lg border border-border px-3 py-1.5 text-xs">Deshabilitar</button>}</div>)}</div>
  </section>
}
