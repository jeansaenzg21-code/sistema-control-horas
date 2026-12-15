'use client'

import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { ArrowLeft, Building2, Check, ChevronRight, Plus, Search, Trash2, X } from 'lucide-react'
import { useAuth } from '@/lib/auth-context'
import { opcionesApi } from '@/lib/api-cliente'
import styles from './settings-companies.module.css'
import { SettingsAreas } from './settings-areas'
import { transicionarVista } from '@/lib/transicion-vista'

type Empresa = { id: number; nombre: string; descripcion: string | null; pais: string; ciudad: string | null; usuarios_count?: number; usuarios_total?: number; areas_count?: number }
type Formulario = { nombre: string; descripcion: string; pais: string; ciudad: string }
const vacio: Formulario = { nombre: '', descripcion: '', pais: 'Perú', ciudad: '' }

function iniciales(nombre: string) {
  return nombre.trim().split(/\s+/).slice(0, 2).map((parte) => parte[0] || '').join('').toUpperCase()
}

export function SettingsCompanies() {
  const { empresaActiva, adminVistaGlobal, recargarContextoEmpresa, entrarEnEmpresa, cargarUsuarios } = useAuth()
  const [empresas, setEmpresas] = useState<Empresa[]>([])
  const [cargando, setCargando] = useState(true)
  const [seleccionada, setSeleccionada] = useState<number | null>(null)
  const [busqueda, setBusqueda] = useState('')
  const [soloSinActivos, setSoloSinActivos] = useState(false)
  const [viendoPersonal, setViendoPersonal] = useState(false)
  const [formularioAbierto, setFormularioAbierto] = useState(false)
  const [formulario, setFormulario] = useState<Formulario>(vacio)
  const [editandoEmpresa, setEditandoEmpresa] = useState(false)
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState('')
  const [mensaje, setMensaje] = useState('')

  useEffect(() => {
    let vigente = true
    fetch('/api/empresa?todas=1', opcionesApi())
      .then(async (res) => {
        const data = await res.json()
        if (!res.ok) throw new Error(data.error || 'No se pudieron cargar las empresas.')
        if (vigente) setEmpresas(data as Empresa[])
      })
      .catch((e) => { if (vigente) setError(e instanceof Error ? e.message : 'No se pudieron cargar las empresas.') })
      .finally(() => { if (vigente) setCargando(false) })
    return () => { vigente = false }
  }, [])

  const empresa = empresas.find((item) => item.id === seleccionada) ?? empresas.find((item) => item.id === empresaActiva?.id) ?? empresas[0]
  const esActiva = empresa?.id === empresaActiva?.id
  const filtradas = useMemo(() => empresas.filter((item) => (!soloSinActivos || Number(item.usuarios_count || 0) === 0) &&
    `${item.nombre} ${item.pais} ${item.ciudad || ''}`.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('es')
      .includes(busqueda.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('es')),
  ), [empresas, busqueda, soloSinActivos])

  const ingresar = async (item: Empresa) => {
    setError(''); setMensaje(''); setOcupado(true)
    try {
      if (adminVistaGlobal || item.id !== empresaActiva?.id) {
        const result = await entrarEnEmpresa(item.id)
        if (!result.ok) throw new Error(result.error || 'No se pudo seleccionar la empresa.')
      } else await cargarUsuarios()
      transicionarVista(() => { setSeleccionada(item.id); setViendoPersonal(true) })
    } catch (e) { setError(e instanceof Error ? e.message : 'No se pudo seleccionar la empresa.') }
    finally { setOcupado(false) }
  }

  const eliminar = async (item: Empresa) => {
    if (!window.confirm(`¿Eliminar definitivamente «${item.nombre}»? Esta acción no se puede deshacer.`)) return
    setError(''); setMensaje(''); setOcupado(true)
    try {
      const res = await fetch(`/api/empresa/${item.id}`, opcionesApi({ method: 'DELETE' }))
      const data = await res.json() as { error?: string }
      if (!res.ok) throw new Error(data.error || 'No se pudo eliminar la empresa.')
      setEmpresas((lista) => lista.filter((empresa) => empresa.id !== item.id))
      if (seleccionada === item.id) setSeleccionada(null)
      setMensaje(`Se eliminó «${item.nombre}».`)
      await recargarContextoEmpresa()
    } catch (e) { setError(e instanceof Error ? e.message : 'No se pudo eliminar la empresa.') }
    finally { setOcupado(false) }
  }

  const crearEmpresa = async (event: FormEvent) => {
    event.preventDefault(); setOcupado(true); setError(''); setMensaje('')
    try {
      const res = await fetch('/api/empresa', opcionesApi({ method: 'POST', body: formulario }))
      const data = await res.json() as { empresa?: Empresa; error?: string }
      if (!res.ok || !data.empresa) throw new Error(data.error || 'No se pudo crear la empresa.')
      setEmpresas((lista) => [...lista, { ...data.empresa!, usuarios_count: 0, usuarios_total: 0 }].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')))
      setSeleccionada(data.empresa.id); setFormulario(vacio); setFormularioAbierto(false)
      setMensaje(`${data.empresa.nombre} fue creada con una división General.`)
      await recargarContextoEmpresa()
    } catch (e) { setError(e instanceof Error ? e.message : 'No se pudo crear la empresa.') }
    finally { setOcupado(false) }
  }

  const guardarEmpresa = async (event: FormEvent) => {
    event.preventDefault()
    if (!empresa || !esActiva) return
    setOcupado(true); setError(''); setMensaje('')
    try {
      const res = await fetch('/api/empresa', opcionesApi({ method: 'PUT', body: formulario }))
      const data = await res.json().catch(() => ({})) as { error?: string }
      if (!res.ok) throw new Error(data.error || 'No se pudo actualizar la empresa.')
      setEmpresas((lista) => lista.map((item) => item.id === empresa.id ? { ...item, ...formulario } : item))
      await recargarContextoEmpresa()
      setEditandoEmpresa(false)
      setMensaje('Datos de la empresa actualizados.')
    } catch (e) { setError(e instanceof Error ? e.message : 'No se pudo actualizar la empresa.') }
    finally { setOcupado(false) }
  }

  if (cargando) return <p className={styles.loading}>Cargando empresas…</p>

  return <div className={styles.page}>
    {error && <p role="alert" className={styles.error}>{error}</p>}
    {mensaje && <p role="status" className={styles.success}><Check size={16} />{mensaje}</p>}
    {viendoPersonal && empresa && <div className="space-y-5 company-view-transition">
      <button type="button" onClick={() => transicionarVista(() => setViendoPersonal(false))} className="flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm"><ArrowLeft size={16} /> Todas las empresas</button>
      <section className="rounded-xl border border-border bg-card p-4">
        <div className="flex items-center justify-between gap-2"><div><h2 className="font-semibold">{empresa.nombre}</h2><p className="text-sm text-muted-foreground">{empresa.areas_count ?? 0} divisiones · {empresa.usuarios_total ?? 0} usuarios</p></div><button type="button" onClick={() => { setFormulario({ nombre: empresa.nombre, descripcion: empresa.descripcion || '', pais: empresa.pais, ciudad: empresa.ciudad || '' }); setEditandoEmpresa(true) }} className="rounded-lg border border-border px-3 py-2 text-sm">Editar empresa</button></div>
        {editandoEmpresa && <form onSubmit={guardarEmpresa} className="mt-4 grid gap-3 sm:grid-cols-2">{(['nombre', 'pais', 'ciudad', 'descripcion'] as const).map((campo) => <label key={campo} className="text-sm capitalize">{campo}<input className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2" value={formulario[campo]} onChange={(event) => setFormulario((actual) => ({ ...actual, [campo]: event.target.value }))} required={campo === 'nombre' || campo === 'pais'} /></label>)}<div className="flex gap-2 sm:col-span-2"><button disabled={ocupado} className="rounded-lg bg-violet-700 px-4 py-2 text-white">Guardar</button><button type="button" onClick={() => setEditandoEmpresa(false)} className="rounded-lg border border-border px-4 py-2">Cancelar</button></div></form>}
      </section>
      <SettingsAreas key={empresa.id} />
    </div>}
    {!viendoPersonal && <section className={`${styles.listPanel} company-view-transition`} aria-label="Empresas registradas">
      <header className={styles.listHeader}><div className={styles.listTitle}><span className={styles.listIcon}><Building2 size={22} /></span><div><h2>Empresas registradas</h2><p>Gestiona las empresas y sus divisiones.</p></div></div><div className={styles.actions}><label className={styles.search}><Search size={17} /><input type="search" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Buscar empresa…" aria-label="Buscar empresa" /></label><button type="button" className={styles.filterButton} aria-pressed={soloSinActivos} onClick={() => setSoloSinActivos((valor) => !valor)}>Sin usuarios activos</button><button type="button" className={styles.createButton} onClick={() => { setError(''); setFormularioAbierto(true) }}><Plus size={18} />Nueva empresa</button></div></header>

      {formularioAbierto && <form className={styles.createForm} onSubmit={crearEmpresa}><div className={styles.formHeading}><h3>Nueva empresa</h3><button type="button" aria-label="Cerrar formulario" onClick={() => setFormularioAbierto(false)}><X size={18} /></button></div><div className={styles.formFields}><label>Nombre<input required maxLength={255} value={formulario.nombre} onChange={(e) => setFormulario((v) => ({ ...v, nombre: e.target.value }))} /></label><label>País<input required maxLength={100} value={formulario.pais} onChange={(e) => setFormulario((v) => ({ ...v, pais: e.target.value }))} /></label><label>Ciudad<input maxLength={100} value={formulario.ciudad} onChange={(e) => setFormulario((v) => ({ ...v, ciudad: e.target.value }))} /></label><label className={styles.formDescription}>Descripción<textarea rows={2} value={formulario.descripcion} onChange={(e) => setFormulario((v) => ({ ...v, descripcion: e.target.value }))} /></label></div><div className={styles.formActions}><button type="button" onClick={() => setFormularioAbierto(false)}>Cancelar</button><button type="submit" disabled={ocupado}>{ocupado ? 'Creando…' : 'Crear empresa'}</button></div></form>}
      {!filtradas.length ? <p className={styles.empty}>No hay empresas que coincidan con el filtro.</p> : <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{filtradas.map((item) => <article key={item.id} className="rounded-xl border border-border bg-card p-4"><div className="flex items-center gap-3"><span className={styles.avatar}>{iniciales(item.nombre)}</span><div><h3 className="font-semibold">{item.nombre}</h3><p className="text-xs text-muted-foreground">{item.pais}{item.ciudad ? ` · ${item.ciudad}` : ''}</p></div></div><div className="mt-4 flex gap-4 text-sm"><span>{item.areas_count ?? 0} divisiones</span><span>{item.usuarios_total ?? 0} usuarios</span></div><div className="mt-4 flex gap-2"><button type="button" className={styles.detailButton} disabled={ocupado} onClick={() => void ingresar(item)}>Ver divisiones <ChevronRight size={15} /></button>{item.id !== empresaActiva?.id && <button type="button" className={styles.deleteButton} disabled={ocupado || Number(item.usuarios_total || 0) > 0} title={Number(item.usuarios_total || 0) > 0 ? 'Tiene usuarios registrados' : 'Eliminar empresa'} aria-label={`Eliminar ${item.nombre}`} onClick={() => void eliminar(item)}><Trash2 size={15} /></button>}</div></article>)}</div>}
    </section>}
  </div>
}
