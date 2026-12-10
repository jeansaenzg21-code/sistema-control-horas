'use client'

import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Building2, Check, ChevronRight, Globe2, LayoutGrid, List, MapPin, Plus, Search, Users, X } from 'lucide-react'
import { useAuth } from '@/lib/auth-context'
import { opcionesApi } from '@/lib/api-cliente'
import styles from './settings-companies.module.css'

type Empresa = { id: number; nombre: string; descripcion: string | null; pais: string; ciudad: string | null; usuarios_count?: number }
type Formulario = { nombre: string; descripcion: string; pais: string; ciudad: string }
const vacio: Formulario = { nombre: '', descripcion: '', pais: 'Perú', ciudad: '' }

function iniciales(nombre: string) {
  return nombre.trim().split(/\s+/).slice(0, 2).map((parte) => parte[0] || '').join('').toUpperCase()
}

export function SettingsCompanies() {
  const { empresaActiva, recargarContextoEmpresa, entrarEnEmpresa } = useAuth()
  const [empresas, setEmpresas] = useState<Empresa[]>([])
  const [cargando, setCargando] = useState(true)
  const [seleccionada, setSeleccionada] = useState<number | null>(null)
  const [busqueda, setBusqueda] = useState('')
  const [vista, setVista] = useState<'tabla' | 'tarjetas'>('tabla')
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
  const filtradas = useMemo(() => empresas.filter((item) =>
    `${item.nombre} ${item.pais} ${item.ciudad || ''}`.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('es')
      .includes(busqueda.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('es')),
  ), [empresas, busqueda])

  const crearEmpresa = async (event: FormEvent) => {
    event.preventDefault(); setOcupado(true); setError(''); setMensaje('')
    try {
      const res = await fetch('/api/empresa', opcionesApi({ method: 'POST', body: formulario }))
      const data = await res.json() as { empresa?: Empresa; error?: string }
      if (!res.ok || !data.empresa) throw new Error(data.error || 'No se pudo crear la empresa.')
      setEmpresas((lista) => [...lista, { ...data.empresa!, usuarios_count: 0 }].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')))
      setSeleccionada(data.empresa.id); setFormulario(vacio); setFormularioAbierto(false)
      setMensaje(`${data.empresa.nombre} fue creada con una división General.`)
      await recargarContextoEmpresa()
    } catch (e) { setError(e instanceof Error ? e.message : 'No se pudo crear la empresa.') }
    finally { setOcupado(false) }
  }

  if (cargando) return <p className={styles.loading}>Cargando empresas…</p>

  return <div className={styles.page}>
    {empresa && <section className={styles.companyPanel} aria-label="Información de la empresa">
      <header className={styles.banner}><span className={styles.bannerIcon}><Building2 size={27} /></span><div><h2>Información de la empresa</h2><p>Datos generales y configuración de {empresa.nombre}.</p></div>{!esActiva && <button type="button" className={styles.selectCompany} onClick={async () => { const result = await entrarEnEmpresa(empresa.id); if (!result.ok) setError(result.error || 'No se pudo seleccionar la empresa.') }}>Seleccionar empresa</button>}</header>
      <div className={styles.companyBody}>
        <div className={styles.companyFields}>
          <div className={styles.field}><span>Nombre de la empresa</span><strong><Building2 size={16} />{empresa.nombre}</strong></div>
          <div className={styles.field}><span>País</span><strong><Globe2 size={16} />{empresa.pais}</strong></div>
          <div className={styles.field}><span>Ciudad</span><strong><MapPin size={16} />{empresa.ciudad || 'Sin registrar'}</strong></div>
          <div className={`${styles.field} ${styles.description}`}><span>Descripción</span><strong>{empresa.descripcion || 'Sin descripción registrada'}</strong></div>
        </div>
      </div>
    </section>}

    <section className={styles.listPanel} aria-label="Empresas registradas">
      <header className={styles.listHeader}><div className={styles.listTitle}><span className={styles.listIcon}><Building2 size={22} /></span><div><h2>Empresas registradas</h2><p>Gestiona las empresas registradas en el sistema.</p></div></div><div className={styles.actions}><label className={styles.search}><Search size={17} /><input type="search" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Buscar empresa…" aria-label="Buscar empresa" /></label><div className={styles.viewSwitch} aria-label="Vista de empresas"><button type="button" aria-label="Vista de tabla" aria-pressed={vista === 'tabla'} onClick={() => setVista('tabla')}><List size={18} /></button><button type="button" aria-label="Vista de tarjetas" aria-pressed={vista === 'tarjetas'} onClick={() => setVista('tarjetas')}><LayoutGrid size={17} /></button></div><button type="button" className={styles.createButton} onClick={() => { setError(''); setFormularioAbierto(true) }}><Plus size={18} />Nueva empresa</button></div></header>

      {formularioAbierto && <form className={styles.createForm} onSubmit={crearEmpresa}><div className={styles.formHeading}><h3>Nueva empresa</h3><button type="button" aria-label="Cerrar formulario" onClick={() => setFormularioAbierto(false)}><X size={18} /></button></div><div className={styles.formFields}><label>Nombre<input required maxLength={255} value={formulario.nombre} onChange={(e) => setFormulario((v) => ({ ...v, nombre: e.target.value }))} /></label><label>País<input required maxLength={100} value={formulario.pais} onChange={(e) => setFormulario((v) => ({ ...v, pais: e.target.value }))} /></label><label>Ciudad<input maxLength={100} value={formulario.ciudad} onChange={(e) => setFormulario((v) => ({ ...v, ciudad: e.target.value }))} /></label><label className={styles.formDescription}>Descripción<textarea rows={2} value={formulario.descripcion} onChange={(e) => setFormulario((v) => ({ ...v, descripcion: e.target.value }))} /></label></div><div className={styles.formActions}><button type="button" onClick={() => setFormularioAbierto(false)}>Cancelar</button><button type="submit" disabled={ocupado}>{ocupado ? 'Creando…' : 'Crear empresa'}</button></div></form>}
      {error && <p role="alert" className={styles.error}>{error}</p>}
      {mensaje && <p role="status" className={styles.success}><Check size={16} />{mensaje}</p>}
      {!filtradas.length ? <p className={styles.empty}>No hay empresas que coincidan con la búsqueda.</p> : vista === 'tabla' ? <div className={styles.tableScroll}><table className={styles.table}><thead><tr><th>Empresa</th><th>País</th><th>Ciudad</th><th>Usuarios activos</th><th>Acciones</th></tr></thead><tbody>{filtradas.map((item) => <tr key={item.id} data-selected={item.id === empresa?.id}><td><span className={styles.companyName}><span className={styles.avatar}>{iniciales(item.nombre)}</span>{item.nombre}</span></td><td>{item.pais}</td><td>{item.ciudad || '—'}</td><td><Users size={16} /> {item.usuarios_count ?? '—'}</td><td><button type="button" className={styles.detailButton} onClick={() => setSeleccionada(item.id)}>Ver detalle <ChevronRight size={15} /></button>{item.id !== empresaActiva?.id && <button type="button" className={styles.enterButton} onClick={async () => { const result = await entrarEnEmpresa(item.id); if (!result.ok) setError(result.error || 'No se pudo seleccionar la empresa.') }}>Seleccionar</button>}</td></tr>)}</tbody></table></div> : <div className={styles.cards}>{filtradas.map((item) => <button type="button" key={item.id} className={styles.companyCard} onClick={() => setSeleccionada(item.id)} data-selected={item.id === empresa?.id}><span className={styles.avatar}>{iniciales(item.nombre)}</span><strong>{item.nombre}</strong><small>{[item.ciudad, item.pais].filter(Boolean).join(' · ')}</small><span><Users size={15} /> {item.usuarios_count ?? '—'} usuarios activos</span></button>)}</div>}
    </section>
  </div>
}
