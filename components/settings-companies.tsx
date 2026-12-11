'use client'

import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { ArrowLeft, Building2, Check, ChevronRight, Globe2, LayoutGrid, List, MapPin, Plus, Search, Trash2, Users, X } from 'lucide-react'
import { useAuth } from '@/lib/auth-context'
import { useAreas } from '@/lib/areas-context'
import { opcionesApi } from '@/lib/api-cliente'
import styles from './settings-companies.module.css'

type Empresa = { id: number; nombre: string; descripcion: string | null; pais: string; ciudad: string | null; usuarios_count?: number; usuarios_total?: number }
type Formulario = { nombre: string; descripcion: string; pais: string; ciudad: string }
const vacio: Formulario = { nombre: '', descripcion: '', pais: 'Perú', ciudad: '' }

function iniciales(nombre: string) {
  return nombre.trim().split(/\s+/).slice(0, 2).map((parte) => parte[0] || '').join('').toUpperCase()
}

export function SettingsCompanies() {
  const { empresaActiva, recargarContextoEmpresa, entrarEnEmpresa, usuarios, cargarUsuarios } = useAuth()
  const { areas, cargando: cargandoAreas } = useAreas()
  const [empresas, setEmpresas] = useState<Empresa[]>([])
  const [cargando, setCargando] = useState(true)
  const [seleccionada, setSeleccionada] = useState<number | null>(null)
  const [busqueda, setBusqueda] = useState('')
  const [vista, setVista] = useState<'tabla' | 'tarjetas'>('tabla')
  const [soloSinActivos, setSoloSinActivos] = useState(false)
  const [viendoPersonal, setViendoPersonal] = useState(false)
  const [formularioAbierto, setFormularioAbierto] = useState(false)
  const [formulario, setFormulario] = useState<Formulario>(vacio)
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
      if (item.id !== empresaActiva?.id) {
        const result = await entrarEnEmpresa(item.id)
        if (!result.ok) throw new Error(result.error || 'No se pudo ingresar a la empresa.')
      } else await cargarUsuarios()
      setSeleccionada(item.id)
      setViendoPersonal(true)
    } catch (e) { setError(e instanceof Error ? e.message : 'No se pudo ingresar a la empresa.') }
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

  if (cargando) return <p className={styles.loading}>Cargando empresas…</p>

  const areasEmpresa = areas.filter((area) => area.empresa_id === empresaActiva?.id)
  const personal = usuarios.filter((usuario) => areasEmpresa.some((area) => area.id === usuario.area_id))

  return <div className={styles.page}>
    {error && <p role="alert" className={styles.error}>{error}</p>}
    {mensaje && <p role="status" className={styles.success}><Check size={16} />{mensaje}</p>}
    {empresa && <section className={styles.companyPanel} aria-label="Información de la empresa">
      <header className={styles.banner}>
        {viendoPersonal && <button type="button" className={styles.backButton} onClick={() => setViendoPersonal(false)} aria-label="Volver a empresas"><ArrowLeft size={19} /></button>}
        <span className={styles.bannerIcon}><Building2 size={27} /></span>
        <div><h2>{viendoPersonal ? empresa.nombre : 'Información de la empresa'}</h2><p>{viendoPersonal ? 'Personal de la empresa por división' : `Datos generales y configuración de ${empresa.nombre}.`}</p></div>
        {!esActiva && <button type="button" className={styles.selectCompany} disabled={ocupado} onClick={() => void ingresar(empresa)}>Ingresar a empresa</button>}
      </header>
      <div className={styles.companyBody}>
        <div className={styles.companyFields}>
          <div className={styles.field}><span>Nombre de la empresa</span><strong><Building2 size={16} />{empresa.nombre}</strong></div>
          <div className={styles.field}><span>País</span><strong><Globe2 size={16} />{empresa.pais}</strong></div>
          <div className={styles.field}><span>Ciudad</span><strong><MapPin size={16} />{empresa.ciudad || 'Sin registrar'}</strong></div>
          <div className={`${styles.field} ${styles.description}`}><span>Descripción</span><strong>{empresa.descripcion || 'Sin descripción registrada'}</strong></div>
        </div>
        {viendoPersonal && esActiva && <div className={styles.personnel}>
          <h3>Personal de {empresa.nombre} <span>{personal.length}</span></h3>
          {cargandoAreas ? <p className={styles.empty}>Cargando personal…</p> : !personal.length ? <p className={styles.empty}>No hay personal registrado en esta empresa.</p> : areasEmpresa.map((area) => {
            const integrantes = personal.filter((usuario) => usuario.area_id === area.id).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))
            if (!integrantes.length) return null
            return <section key={area.id} className={styles.personnelArea}>
              <h4>{area.nombre} <span>{integrantes.length}</span></h4>
              <div className={styles.personnelGrid}>{integrantes.map((usuario) => <div key={usuario.id} className={styles.personnelItem}>
                <span className={styles.avatar}>{iniciales(usuario.nombre)}</span>
                <div><strong>{usuario.nombre}</strong><small>{usuario.cargo || usuario.rol.replaceAll('_', ' ')} · {usuario.activo ? 'Activo' : 'Inactivo'}</small></div>
              </div>)}</div>
            </section>
          })}
        </div>}
      </div>
    </section>}

    {!viendoPersonal && <section className={styles.listPanel} aria-label="Empresas registradas">
      <header className={styles.listHeader}><div className={styles.listTitle}><span className={styles.listIcon}><Building2 size={22} /></span><div><h2>Empresas registradas</h2><p>Gestiona las empresas registradas en el sistema.</p></div></div><div className={styles.actions}><label className={styles.search}><Search size={17} /><input type="search" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Buscar empresa…" aria-label="Buscar empresa" /></label><button type="button" className={styles.filterButton} aria-pressed={soloSinActivos} onClick={() => setSoloSinActivos((valor) => !valor)}>Sin usuarios activos</button><div className={styles.viewSwitch} aria-label="Vista de empresas"><button type="button" aria-label="Vista de tabla" aria-pressed={vista === 'tabla'} onClick={() => setVista('tabla')}><List size={18} /></button><button type="button" aria-label="Vista de tarjetas" aria-pressed={vista === 'tarjetas'} onClick={() => setVista('tarjetas')}><LayoutGrid size={17} /></button></div><button type="button" className={styles.createButton} onClick={() => { setError(''); setFormularioAbierto(true) }}><Plus size={18} />Nueva empresa</button></div></header>

      {formularioAbierto && <form className={styles.createForm} onSubmit={crearEmpresa}><div className={styles.formHeading}><h3>Nueva empresa</h3><button type="button" aria-label="Cerrar formulario" onClick={() => setFormularioAbierto(false)}><X size={18} /></button></div><div className={styles.formFields}><label>Nombre<input required maxLength={255} value={formulario.nombre} onChange={(e) => setFormulario((v) => ({ ...v, nombre: e.target.value }))} /></label><label>País<input required maxLength={100} value={formulario.pais} onChange={(e) => setFormulario((v) => ({ ...v, pais: e.target.value }))} /></label><label>Ciudad<input maxLength={100} value={formulario.ciudad} onChange={(e) => setFormulario((v) => ({ ...v, ciudad: e.target.value }))} /></label><label className={styles.formDescription}>Descripción<textarea rows={2} value={formulario.descripcion} onChange={(e) => setFormulario((v) => ({ ...v, descripcion: e.target.value }))} /></label></div><div className={styles.formActions}><button type="button" onClick={() => setFormularioAbierto(false)}>Cancelar</button><button type="submit" disabled={ocupado}>{ocupado ? 'Creando…' : 'Crear empresa'}</button></div></form>}
      {!filtradas.length ? <p className={styles.empty}>No hay empresas que coincidan con el filtro.</p> : vista === 'tabla' ? <div className={styles.tableScroll}><table className={styles.table}><thead><tr><th>Empresa</th><th>País</th><th>Ciudad</th><th>Usuarios activos</th><th>Acciones</th></tr></thead><tbody>{filtradas.map((item) => <tr key={item.id} data-selected={item.id === empresa?.id}><td><span className={styles.companyName}><span className={styles.avatar}>{iniciales(item.nombre)}</span>{item.nombre}</span></td><td>{item.pais}</td><td>{item.ciudad || '—'}</td><td><Users size={16} /> {item.usuarios_count ?? '—'}{Number(item.usuarios_total || 0) > Number(item.usuarios_count || 0) && <small className={styles.inactiveCount}> · {Number(item.usuarios_total) - Number(item.usuarios_count || 0)} inactivos</small>}</td><td><button type="button" className={styles.detailButton} disabled={ocupado} onClick={() => void ingresar(item)}>Ingresar <ChevronRight size={15} /></button>{item.id !== empresaActiva?.id && <button type="button" className={styles.deleteButton} disabled={ocupado || Number(item.usuarios_total || 0) > 0} title={Number(item.usuarios_total || 0) > 0 ? 'Tiene usuarios registrados' : 'Eliminar empresa'} aria-label={`Eliminar ${item.nombre}`} onClick={() => void eliminar(item)}><Trash2 size={15} /></button>}</td></tr>)}</tbody></table></div> : <div className={styles.cards}>{filtradas.map((item) => <div key={item.id} className={styles.companyCard} data-selected={item.id === empresa?.id}><span className={styles.avatar}>{iniciales(item.nombre)}</span><strong>{item.nombre}</strong><small>{[item.ciudad, item.pais].filter(Boolean).join(' · ')}</small><span><Users size={15} /> {item.usuarios_count ?? '—'} activos · {item.usuarios_total ?? '—'} registrados</span><div className={styles.cardActions}><button type="button" className={styles.detailButton} disabled={ocupado} onClick={() => void ingresar(item)}>Ingresar <ChevronRight size={15} /></button>{item.id !== empresaActiva?.id && <button type="button" className={styles.deleteButton} disabled={ocupado || Number(item.usuarios_total || 0) > 0} title={Number(item.usuarios_total || 0) > 0 ? 'Tiene usuarios registrados' : 'Eliminar empresa'} aria-label={`Eliminar ${item.nombre}`} onClick={() => void eliminar(item)}><Trash2 size={15} /></button>}</div></div>)}</div>}
    </section>}
  </div>
}
