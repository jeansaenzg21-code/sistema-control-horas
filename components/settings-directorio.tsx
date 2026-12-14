'use client'

import { useEffect, useState } from 'react'
import { Pencil, Plus, Trash2, Users } from 'lucide-react'
import { opcionesApi } from '@/lib/api-cliente'
import { SettingsSocios } from './settings-socios'

interface PersonaDirectorio { id: number; nombre: string; correo: string | null; cargo: string | null; usuario: string; activo: boolean; rol: string }
type Formulario = { nombre: string; correo: string; usuario: string; cargo: string; password: string }
const vacio: Formulario = { nombre: '', correo: '', usuario: '', cargo: '', password: '' }

export function SettingsDirectorio() {
  const [personas, setPersonas] = useState<PersonaDirectorio[]>([])
  const [error, setError] = useState('')
  const [cargando, setCargando] = useState(true)
  const [guardando, setGuardando] = useState(false)
  const [editando, setEditando] = useState<number | null>(null)
  const [abierto, setAbierto] = useState(false)
  const [formulario, setFormulario] = useState<Formulario>(vacio)
  const [eliminando, setEliminando] = useState<PersonaDirectorio | null>(null)
  const [mostrarSocios, setMostrarSocios] = useState(false)
  const [socioObjetivo, setSocioObjetivo] = useState<{ id: number; accion: 'editar' | 'eliminar' } | null>(null)

  const recargar = async () => {
    const respuesta = await fetch('/api/directorio', opcionesApi())
    const datos = await respuesta.json()
    if (!respuesta.ok) throw new Error(datos.error || 'No se pudo cargar el directorio.')
    setPersonas(datos)
  }

  useEffect(() => {
    let vigente = true
    fetch('/api/directorio', opcionesApi())
      .then(async (respuesta) => {
        const datos = await respuesta.json()
        if (!respuesta.ok) throw new Error(datos.error || 'No se pudo cargar el directorio.')
        if (vigente) setPersonas(datos)
      })
      .catch((fallo) => { if (vigente) setError(fallo instanceof Error ? fallo.message : 'No se pudo cargar el directorio.') })
      .finally(() => { if (vigente) setCargando(false) })
    return () => { vigente = false }
  }, [])

  const guardar = async (event: React.FormEvent) => {
    event.preventDefault()
    setError('')
    setGuardando(true)
    try {
      const respuesta = await fetch('/api/directorio', opcionesApi({ method: editando == null ? 'POST' : 'PUT', body: editando == null ? formulario : { ...formulario, id: editando } }))
      const datos = await respuesta.json()
      if (!respuesta.ok) throw new Error(datos.error || 'No se pudo guardar la persona.')
      await recargar()
      setAbierto(false)
      setEditando(null)
      setFormulario(vacio)
    } catch (fallo) { setError(fallo instanceof Error ? fallo.message : 'No se pudo guardar la persona.') }
    finally { setGuardando(false) }
  }

  const eliminar = async () => {
    if (!eliminando) return
    setError('')
    setGuardando(true)
    try {
      const respuesta = await fetch(`/api/directorio?id=${eliminando.id}`, opcionesApi({ method: 'DELETE' }))
      const datos = await respuesta.json()
      if (!respuesta.ok) throw new Error(datos.error || 'No se pudo eliminar la persona.')
      await recargar()
      setEliminando(null)
    } catch (fallo) { setError(fallo instanceof Error ? fallo.message : 'No se pudo eliminar la persona.') }
    finally { setGuardando(false) }
  }

  return <div className="space-y-4">
    <div className="flex items-center gap-3">
      <Users className="text-purple-400" size={24} />
      <div className="flex-1"><h2 className="text-lg font-semibold">Directorio y socios</h2><p className="text-sm text-muted-foreground">Órgano compartido por todas las empresas. Las cuentas conservan su historial.</p></div>
      <button type="button" onClick={() => { if (mostrarSocios) void recargar(); setSocioObjetivo(null); setMostrarSocios((actual) => !actual) }} className="rounded-lg border border-border px-3 py-2 text-sm">{mostrarSocios ? 'Cerrar gestión de socios' : 'Gestionar socios'}</button>
      <button type="button" onClick={() => { setFormulario(vacio); setEditando(null); setAbierto(true); setError('') }} className="flex items-center gap-2 rounded-lg bg-violet-700 px-3 py-2 text-sm font-medium text-white hover:bg-violet-600"><Plus size={16} /> Agregar al directorio</button>
    </div>
    {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
    {abierto && <form onSubmit={guardar} className="grid gap-3 rounded-xl border border-border bg-card p-4 sm:grid-cols-2">
      <h3 className="sm:col-span-2 font-semibold">{editando == null ? 'Agregar al directorio' : 'Editar persona'}</h3>
      {(['nombre', 'usuario', 'correo', 'cargo', 'password'] as const).map((campo) => <label key={campo} className="space-y-1 text-sm"><span className="capitalize">{campo}{campo === 'password' && editando != null ? ' (vacía para conservarla)' : ''}</span><input className="w-full rounded-lg border border-border bg-background px-3 py-2" type={campo === 'password' ? 'password' : campo === 'correo' ? 'email' : 'text'} value={formulario[campo]} onChange={(e) => setFormulario((actual) => ({ ...actual, [campo]: e.target.value }))} required={campo === 'nombre' || campo === 'usuario' || (campo === 'password' && editando == null)} autoComplete="off" /></label>)}
      <div className="flex gap-2 sm:col-span-2"><button disabled={guardando} className="rounded-lg bg-violet-700 px-4 py-2 text-sm text-white disabled:opacity-50">{guardando ? 'Guardando…' : 'Guardar'}</button><button type="button" onClick={() => setAbierto(false)} className="rounded-lg border border-border px-4 py-2 text-sm">Cancelar</button></div>
    </form>}
    {eliminando && <div role="alertdialog" aria-label="Confirmar eliminación" className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm"><p>¿Eliminar la cuenta de {eliminando.nombre}? Se comprobará que no tenga actividades históricas.</p><div className="mt-3 flex gap-2"><button type="button" disabled={guardando} onClick={eliminar} className="rounded-lg bg-rose-700 px-3 py-2 text-white disabled:opacity-50">Eliminar</button><button type="button" onClick={() => setEliminando(null)} className="rounded-lg border border-border px-3 py-2">Cancelar</button></div></div>}
    {cargando ? <p className="text-sm text-muted-foreground">Cargando personas...</p>
      : personas.length === 0 ? <p className="text-sm text-muted-foreground">No hay integrantes del directorio.</p>
      : <div className="overflow-hidden rounded-xl border border-border">
          {personas.map((persona) => <div key={persona.id} className="flex items-center justify-between gap-4 border-b border-border px-4 py-3 last:border-b-0">
            <div><p className="font-medium">{persona.nombre} {persona.rol === 'SOCIO' && <span className="ml-2 rounded-full bg-violet-500/15 px-2 py-0.5 text-xs text-violet-300">Socio</span>}</p><p className="text-sm text-muted-foreground">{persona.cargo || persona.usuario}</p></div>
            <div className="flex items-center gap-2"><span className={persona.activo ? 'text-sm text-emerald-400' : 'text-sm text-amber-400'}>{persona.activo ? 'Activo' : 'Inactivo'}</span><button type="button" aria-label={`Editar ${persona.nombre}`} onClick={() => { if (persona.rol === 'SOCIO') { setSocioObjetivo({ id: persona.id, accion: 'editar' }); setMostrarSocios(true); return } setEditando(persona.id); setFormulario({ nombre: persona.nombre, usuario: persona.usuario, correo: persona.correo || '', cargo: persona.cargo || '', password: '' }); setAbierto(true); setError('') }} className="rounded-lg border border-border p-2 hover:bg-muted"><Pencil size={15} /></button><button type="button" aria-label={`Eliminar ${persona.nombre}`} onClick={() => { if (persona.rol === 'SOCIO') { setSocioObjetivo({ id: persona.id, accion: 'eliminar' }); setMostrarSocios(true); return } setEliminando(persona) }} className="rounded-lg border border-border p-2 text-rose-400 hover:bg-rose-500/10"><Trash2 size={15} /></button></div>
          </div>)}
        </div>}
    {mostrarSocios && <SettingsSocios objetivo={socioObjetivo} />}
  </div>
}
