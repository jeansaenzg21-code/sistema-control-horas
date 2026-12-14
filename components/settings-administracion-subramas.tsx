'use client'

import { useEffect, useState } from 'react'
import { NOMBRES_SUBRAMAS, SUBRAMAS_ADMINISTRACION, leerActividadesExcluidas, normalizarNombreActividad, type SubramaAdministracion } from '@/lib/administracion-subramas'
import { opcionesApi } from '@/lib/api-cliente'

type Persona = { id: number; nombre: string; area_id: number; empresa_nombre: string }
type Asignacion = { usuario_id: number; subrama: string; actividades_excluidas: string | string[] | null }
type Area = { id: number; nombre: string; empresa_nombre: string; actividades: Array<{ nombre: string }> }
type Respuesta = { areas: Area[]; administracion: { personal: Persona[]; asignaciones: Asignacion[]; disponible: boolean } }
const normalizar = normalizarNombreActividad

export function SettingsAdministracionSubramas() {
  const [datos, setDatos] = useState<Respuesta | null>(null)
  const [personaId, setPersonaId] = useState<number | null>(null)
  const [seleccion, setSeleccion] = useState<SubramaAdministracion[]>([])
  const [actividadesSeleccionadas, setActividadesSeleccionadas] = useState<Partial<Record<SubramaAdministracion, string[]>>>({})
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState('')
  const [mensaje, setMensaje] = useState('')

  const cargar = async () => {
    const res = await fetch('/api/tipos-actividad/catalogo?alcance=global', opcionesApi())
    const body = await res.json().catch(() => ({})) as Respuesta & { error?: string }
    if (!res.ok) throw new Error(body.error || 'No se pudo cargar Administración.')
    setDatos(body)
    return body
  }
  useEffect(() => { void cargar().catch((fallo) => setError(fallo.message)) }, [])

  const elegir = (id: number) => {
    setPersonaId(id)
    const anteriores = (datos?.administracion.asignaciones ?? []).filter((fila) => Number(fila.usuario_id) === id)
    setSeleccion(anteriores.map((fila) => fila.subrama).filter((rama): rama is SubramaAdministracion => NOMBRES_SUBRAMAS.includes(rama as SubramaAdministracion)))
    const detalle: Partial<Record<SubramaAdministracion, string[]>> = {}
    for (const rama of NOMBRES_SUBRAMAS) {
      const anterior = anteriores.find((fila) => fila.subrama === rama)
      const excluidas = leerActividadesExcluidas(anterior?.actividades_excluidas)
      detalle[rama] = SUBRAMAS_ADMINISTRACION[rama].filter((actividad) => !excluidas.some((excluida) => normalizar(excluida) === normalizar(actividad)))
    }
    setActividadesSeleccionadas(detalle)
    setError(''); setMensaje('')
  }
  const persona = datos?.administracion.personal.find((fila) => fila.id === personaId)
  const area = datos?.areas.find((fila) => fila.id === persona?.area_id)
  const faltantes = area ? NOMBRES_SUBRAMAS.flatMap((rama) => SUBRAMAS_ADMINISTRACION[rama]).filter((nombre) => !area.actividades.some((actividad) => normalizar(actividad.nombre) === normalizar(nombre))) : []

  const guardar = async () => {
    if (!personaId) return
    setOcupado(true); setError(''); setMensaje('')
    try {
      const res = await fetch('/api/tipos-actividad/catalogo', opcionesApi({ method: 'POST', body: { usuario_id: personaId, subramas: seleccion, actividades: actividadesSeleccionadas } }))
      const body = await res.json().catch(() => ({})) as { error?: string }
      if (!res.ok) throw new Error(body.error || 'No se pudieron guardar las subramas.')
      await cargar()
      setMensaje('Subramas guardadas. La persona verá sus actividades al registrar horas.')
    } catch (fallo) { setError(fallo instanceof Error ? fallo.message : 'No se pudieron guardar las subramas.') }
    finally { setOcupado(false) }
  }

  const registrarActividades = async () => {
    if (!area || !faltantes.length) return
    setOcupado(true); setError(''); setMensaje('')
    try {
      for (const nombre of faltantes) {
        const res = await fetch('/api/tipos-actividad', opcionesApi({ method: 'POST', body: { area_id: area.id, nombre } }))
        const body = await res.json().catch(() => ({})) as { error?: string }
        if (!res.ok) throw new Error(`${nombre}: ${body.error || 'No se pudo registrar.'}`)
      }
      await cargar()
      setMensaje(`${faltantes.length} actividades registradas en ${area.empresa_nombre} · ${area.nombre}.`)
    } catch (fallo) { setError(fallo instanceof Error ? fallo.message : 'No se pudieron registrar las actividades.') }
    finally { setOcupado(false) }
  }

  return <section className="rounded-xl border border-violet-500/30 bg-card p-5">
    <h3 className="font-semibold">Administración · actividades por subrama</h3>
    <p className="mt-1 text-sm text-muted-foreground">Una persona puede participar en varias subramas. Las asignaciones se hacen por persona y no cambian su división ni sus registros anteriores.</p>
    {error && <p role="alert" className="mt-3 text-sm text-rose-400">{error}</p>}
    {mensaje && <p role="status" className="mt-3 text-sm text-emerald-400">{mensaje}</p>}
    <label className="mt-4 block max-w-xl text-sm">Colaborador de Administración
      <select className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2" value={personaId ?? ''} onChange={(evento) => elegir(Number(evento.target.value))}>
        <option value="">Seleccionar persona</option>
        {(datos?.administracion.personal ?? []).map((fila) => <option key={fila.id} value={fila.id}>{fila.nombre} · {fila.empresa_nombre}</option>)}
      </select>
    </label>
    {persona && <div className="mt-4 space-y-4">
      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">{NOMBRES_SUBRAMAS.map((rama) => <div key={rama} className="rounded-lg border border-border bg-muted/20 p-3 text-sm"><label className="flex items-center gap-2 font-medium"><input type="checkbox" className="accent-violet-600" checked={seleccion.includes(rama)} onChange={() => setSeleccion((actual) => actual.includes(rama) ? actual.filter((item) => item !== rama) : [...actual, rama])} />{rama}</label><div className="mt-3 space-y-2 border-t border-border pt-3">{SUBRAMAS_ADMINISTRACION[rama].map((actividad) => <label key={actividad} className={`flex items-start gap-2 text-xs ${seleccion.includes(rama) ? 'text-foreground' : 'text-muted-foreground'}`}><input type="checkbox" className="mt-0.5 accent-violet-600" disabled={!seleccion.includes(rama)} checked={(actividadesSeleccionadas[rama] ?? [...SUBRAMAS_ADMINISTRACION[rama]]).includes(actividad)} onChange={() => setActividadesSeleccionadas((actual) => { const previas = actual[rama] ?? [...SUBRAMAS_ADMINISTRACION[rama]]; return { ...actual, [rama]: previas.includes(actividad) ? previas.filter((item) => item !== actividad) : [...previas, actividad] } })} /><span>{actividad}</span></label>)}</div></div>)}</div>
      <div className="flex flex-wrap items-center gap-2"><button type="button" disabled={ocupado} onClick={() => void guardar()} className="rounded-lg bg-violet-700 px-4 py-2 text-sm text-white disabled:opacity-50">Guardar asignación</button>{faltantes.length > 0 && <button type="button" disabled={ocupado} onClick={() => void registrarActividades()} className="rounded-lg border border-violet-500/50 px-4 py-2 text-sm text-violet-300 disabled:opacity-50">Registrar {faltantes.length} actividades faltantes en esta división</button>}</div>
    </div>}
  </section>
}
