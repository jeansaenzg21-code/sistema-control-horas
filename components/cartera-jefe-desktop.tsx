'use client'

import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { ChevronLeft, ChevronRight, Clock3, Eye, FileSpreadsheet, FolderOpen, Layers3, MoreHorizontal, Pencil, Search, Trash2, Users, X } from 'lucide-react'
import { Avatar, colorDeCliente, horas, inicialesDe, porcentajeConsumo, type ClienteCartera } from './cartera-ui'
import styles from './cartera-jefe-desktop.module.css'

type Presupuesto = {
  id: number
  version: number
  estado: string
  archivoNombre: string
  totales: { horasDetallado: number }
  servicios: { id: number; nombre: string; origen: string; horas: number }[]
}

type Filtro = 'todos' | 'EN_CURSO' | 'EN_RIESGO' | 'PENDIENTE' | 'SIN_PRESUPUESTO'
type Tab = 'resumen' | 'servicios'
const POR_PAGINA = 5
const filtros: { id: Filtro; titulo: string }[] = [
  { id: 'todos', titulo: 'Todos' }, { id: 'EN_CURSO', titulo: 'En curso' },
  { id: 'EN_RIESGO', titulo: 'En riesgo' }, { id: 'PENDIENTE', titulo: 'Pendientes' },
  { id: 'SIN_PRESUPUESTO', titulo: 'Sin bolsa' },
]
const nombresEstado: Record<Exclude<Filtro, 'todos'>, string> = {
  EN_CURSO: 'En curso', EN_RIESGO: 'En riesgo', PENDIENTE: 'Pendiente', SIN_PRESUPUESTO: 'Sin bolsa',
}

export function CarteraJefeDesktop({ clientes, onAbrirGestion, onImportarClientes, onEditar, onEliminar, onImportarPresupuesto }: {
  clientes: ClienteCartera[]
  onAbrirGestion: (cliente: ClienteCartera, presupuestoId?: number) => void
  onImportarClientes: () => void
  onEditar: (cliente: ClienteCartera) => void
  onEliminar: (cliente: ClienteCartera) => void
  onImportarPresupuesto: (cliente: ClienteCartera) => void
}) {
  const [busqueda, setBusqueda] = useState('')
  const [filtro, setFiltro] = useState<Filtro>('todos')
  const [pagina, setPagina] = useState(1)
  const [seleccionadoId, setSeleccionadoId] = useState<number | null>(null)
  const [tab, setTab] = useState<Tab>('resumen')
  const [presupuestos, setPresupuestos] = useState<Presupuesto[] | null>(null)
  const [cargando, setCargando] = useState(false)
  const [error, setError] = useState('')

  const seleccionado = clientes.find((cliente) => cliente.id === seleccionadoId) ?? null
  const presupuestosSeleccionados = seleccionado?.presupuestosConteo ?? 0
  const lista = useMemo(() => clientes.filter((cliente) => {
    const coincideEstado = filtro === 'todos' || cliente.estado === filtro
    const texto = busqueda.trim().toLocaleLowerCase('es-PE')
    return coincideEstado && (!texto || [cliente.nombre, cliente.ruc, ...cliente.servicios]
      .some((valor) => (valor ?? '').toLocaleLowerCase('es-PE').includes(texto)))
  }).sort((a, b) => b.horasConsumidas - a.horasConsumidas), [clientes, busqueda, filtro])
  const paginas = Math.max(1, Math.ceil(lista.length / POR_PAGINA))
  const paginaVisible = Math.min(pagina, paginas)
  const visibles = lista.slice((paginaVisible - 1) * POR_PAGINA, paginaVisible * POR_PAGINA)
  const contratadas = clientes.reduce((total, cliente) => total + cliente.horasContratadas, 0)
  const consumidas = clientes.reduce((total, cliente) => total + cliente.horasConsumidas, 0)
  const totalPresupuestos = clientes.reduce((total, cliente) => total + cliente.presupuestosConteo, 0)
  const totalServicios = clientes.reduce((total, cliente) => total + cliente.serviciosConteo, 0)
  const ejecucion = contratadas > 0 ? Math.round(consumidas / contratadas * 100) : null
  const distribucion = filtros.slice(1).map(({ id, titulo }) => ({ id, titulo, cantidad: clientes.filter((c) => c.estado === id).length }))
  const colores = ['#9b4ef6', '#fa587c', '#efb946', '#77738a']
  let avance = 0
  const segmentos = distribucion.map((parte, indice) => {
    const inicio = avance
    avance += clientes.length ? parte.cantidad / clientes.length * 100 : 0
    return `${colores[indice]} ${inicio}% ${avance}%`
  })

  useEffect(() => {
    if (seleccionadoId === null || presupuestosSeleccionados <= 1) return
    const controller = new AbortController()
    setPresupuestos(null)
    setCargando(true)
    setError('')
    fetch(`/api/presupuestos?cliente_id=${seleccionadoId}`, { signal: controller.signal })
      .then(async (respuesta) => {
        if (!respuesta.ok) throw new Error('No se pudieron cargar los presupuestos.')
        return respuesta.json() as Promise<Presupuesto[]>
      })
      .then(setPresupuestos)
      .catch((fallo) => { if (!controller.signal.aborted) setError(fallo instanceof Error ? fallo.message : 'Error de lectura.') })
      .finally(() => { if (!controller.signal.aborted) setCargando(false) })
    return () => controller.abort()
  }, [seleccionadoId, presupuestosSeleccionados])

  function abrirCliente(cliente: ClienteCartera) {
    if (cliente.presupuestosConteo <= 1) { onAbrirGestion(cliente); return }
    setSeleccionadoId(cliente.id)
    setTab('resumen')
  }

  const servicios = presupuestos?.flatMap((p) => p.servicios.filter((s) => s.origen === 'DETALLADO')) ?? []

  return <div className={styles.desktop}>
    <section className={styles.kpis} aria-label="Indicadores de cartera">
      <Kpi icono={<Users />} valor={String(clientes.length)} etiqueta="Clientes" />
      <Kpi icono={<FolderOpen />} valor={String(totalPresupuestos)} etiqueta="Presupuestos" />
      <Kpi icono={<Layers3 />} valor={String(totalServicios)} etiqueta="Servicios" />
      <Kpi icono={<Clock3 />} valor={horas(consumidas)} etiqueta="Horas consumidas" />
      <Kpi icono={<span className={styles.miniGauge} />} valor={ejecucion === null ? '—' : `${ejecucion}%`} etiqueta="Ejecución del área" />
    </section>
    <div className={styles.layout}>
      <div className={styles.left}>
        <div className={styles.filters}>
          <div className={styles.filterButtons}>{filtros.map(({ id, titulo }) => <button type="button" key={id} aria-pressed={filtro === id} onClick={() => { setFiltro(id); setPagina(1) }}>{titulo}<span>{id === 'todos' ? clientes.length : distribucion.find((d) => d.id === id)?.cantidad}</span></button>)}</div>
          <label className={styles.search}><Search size={16} /><input value={busqueda} onChange={(e) => { setBusqueda(e.target.value); setPagina(1) }} placeholder="Buscar cliente..." aria-label="Buscar cliente" /></label>
          <button type="button" className={styles.import} onClick={onImportarClientes}><FileSpreadsheet size={16} /> Importar clientes</button>
        </div>
        <div className={styles.tableCard}>
          <div className={styles.tableScroll}><table className={styles.table}>
            <thead><tr><th>Cliente</th><th>Presupuestos</th><th>Servicios</th><th>Horas contratadas</th><th>Horas consumidas</th><th>Horas disponibles</th><th>Desviación / riesgo</th><th>Consumo</th><th><span className="sr-only">Abrir</span></th></tr></thead>
            <tbody>{visibles.map((cliente) => {
              const consumo = porcentajeConsumo(cliente.horasContratadas, cliente.horasConsumidas)
              return <tr key={cliente.id} className={seleccionadoId === cliente.id ? styles.selected : ''}>
                <td><button type="button" className={styles.clientButton} onClick={() => abrirCliente(cliente)}><Avatar iniciales={inicialesDe(cliente.nombre)} color={colorDeCliente(cliente.id)} /><span><strong>{cliente.nombre}</strong><small>{cliente.ruc ? `RUC ${cliente.ruc}` : 'Sin RUC'}</small></span></button></td>
                <td><span className={styles.budgetCount}>{cliente.presupuestosConteo}</span></td>
                <td>{cliente.serviciosConteo}</td>
                <td>{horas(cliente.horasContratadas)}</td>
                <td><strong>{horas(cliente.horasConsumidas)}</strong><div className={styles.track}><i style={{ width: `${Math.min(consumo, 100)}%` }} /></div><small>{cliente.horasContratadas > 0 ? `${consumo}%` : 'Sin contrato'}</small></td>
                <td>{horas(cliente.horasDisponibles)}</td>
                <td><span className={styles.status} data-estado={cliente.estado}>{nombresEstado[cliente.estado]}</span><small className={cliente.horasExcedidas > 0 ? styles.danger : ''}>{cliente.horasExcedidas > 0 ? `+${horas(cliente.horasExcedidas)}` : 'Sin exceso'}</small></td>
                <td>{cliente.horasContratadas > 0 ? <span className={styles.gauge} style={{ background: `conic-gradient(#9b4ef6 ${Math.min(consumo, 100)}%, #292638 0)` }}><b>{consumo}%</b></span> : '—'}</td>
                <td><div className={styles.actions}><button type="button" aria-label={`Abrir ${cliente.nombre}`} onClick={() => abrirCliente(cliente)} className={styles.open}><Eye size={17} /></button><AccionesClienteDesktop cliente={cliente} onEditar={onEditar} onEliminar={onEliminar} onImportarPresupuesto={onImportarPresupuesto} /></div></td>
              </tr>
            })}</tbody>
          </table></div>
          {visibles.length === 0 && <p className={styles.empty}>No encontramos clientes para esos filtros.</p>}
          <footer className={styles.pagination}><span>Mostrando {visibles.length} de {lista.length} clientes</span><div><button type="button" aria-label="Página anterior" disabled={paginaVisible <= 1} onClick={() => setPagina(paginaVisible - 1)}><ChevronLeft size={17} /></button><span>{paginaVisible} / {paginas}</span><button type="button" aria-label="Página siguiente" disabled={paginaVisible >= paginas} onClick={() => setPagina(paginaVisible + 1)}><ChevronRight size={17} /></button></div></footer>
        </div>
      </div>
      <aside className={styles.aside}>
        {seleccionado ? <section className={styles.detail} aria-label={`Detalle de ${seleccionado.nombre}`}>
          <header className={styles.detailHeader}><Avatar iniciales={inicialesDe(seleccionado.nombre)} color={colorDeCliente(seleccionado.id)} /><span><strong>{seleccionado.nombre}</strong><small>{seleccionado.ruc ? `RUC ${seleccionado.ruc}` : 'Sin RUC'}</small></span><button type="button" onClick={() => setSeleccionadoId(null)} aria-label="Cerrar detalle"><X size={17} /></button></header>
          <nav className={styles.tabs} aria-label="Detalle del cliente">{(['resumen', 'servicios'] as Tab[]).map((id) => <button key={id} type="button" aria-current={tab === id ? 'page' : undefined} onClick={() => setTab(id)}>{id === 'resumen' ? 'Resumen' : `Servicios (${seleccionado.serviciosConteo})`}</button>)}</nav>
          {cargando && <p className={styles.message}>Cargando presupuestos…</p>}
          {error && <p role="alert" className={styles.message}>{error}</p>}
          {!cargando && !error && tab === 'resumen' && <>
            <div className={styles.detailKpis}><Kpi icono={<FolderOpen />} valor={String(seleccionado.presupuestosConteo)} etiqueta="Presupuestos" /><Kpi icono={<Layers3 />} valor={String(seleccionado.serviciosConteo)} etiqueta="Servicios" /><Kpi icono={<Clock3 />} valor={horas(seleccionado.horasConsumidas)} etiqueta="Consumidas" /><Kpi icono={<span className={styles.miniGauge} />} valor={seleccionado.horasContratadas > 0 ? `${porcentajeConsumo(seleccionado.horasContratadas, seleccionado.horasConsumidas)}%` : '—'} etiqueta="Ejecución" /></div>
            <h3>Presupuestos cargados</h3>
            <div className={styles.items}>{presupuestos?.map((p) => <button type="button" key={p.id} onClick={() => setTab('servicios')}><span title={p.archivoNombre}>{p.archivoNombre}</span><small>v{p.version} · {p.estado}</small></button>)}</div>
            <h3>Servicios</h3>
            <div className={styles.items}>{servicios.slice(0, 3).map((s) => <div key={s.id}><span>{s.nombre}</span><strong>{horas(s.horas)}</strong></div>)}</div>
            <button type="button" className={styles.fullDetail} onClick={() => setTab('servicios')}>Ver servicios <ChevronRight size={16} /></button>
          </>}
          {!cargando && !error && tab === 'servicios' && <div className={styles.serviceGroups}>
            {presupuestos?.map((p) => <section key={p.id} className={styles.serviceGroup}>
              <h3 title={p.archivoNombre}>{p.archivoNombre} <small>v{p.version} · {p.estado}</small></h3>
              {p.servicios.filter((s) => s.origen === 'DETALLADO').map((s) => <div key={s.id} className={styles.serviceRow}>
                <span>{s.nombre}<small>{horas(s.horas)} en este presupuesto</small></span>
                <button type="button" onClick={() => onAbrirGestion(seleccionado, p.id)} aria-label={`Ver ${s.nombre} del presupuesto ${p.archivoNombre}`}><Eye size={15} /> Ver</button>
              </div>)}
              {!p.servicios.some((s) => s.origen === 'DETALLADO') && <p className={styles.message}>Sin servicios detallados.</p>}
            </section>)}
            {presupuestos?.length === 0 && <p className={styles.message}>No hay presupuestos cargados.</p>}
          </div>}
        </section> : <><section className={styles.sideCard}><h2><Layers3 size={19} />Distribución de la cartera del área</h2><div className={styles.distribution}><div className={styles.donut} style={{ background: clientes.length ? `conic-gradient(${segmentos.join(',')})` : '#292638' }}><span><strong>{clientes.length}</strong>Clientes</span></div><ul>{distribucion.map((d, i) => <li key={d.id}><i style={{ background: colores[i] }} />{d.titulo}<strong>{d.cantidad} ({clientes.length ? Math.round(d.cantidad / clientes.length * 100) : 0}%)</strong></li>)}</ul></div></section><section className={styles.sideCard}><h2>Resumen del área</h2><div className={styles.sideStats}><Kpi icono={<FolderOpen />} valor={String(totalPresupuestos)} etiqueta="Presupuestos" /><Kpi icono={<Layers3 />} valor={String(totalServicios)} etiqueta="Servicios" /><Kpi icono={<Clock3 />} valor={horas(contratadas)} etiqueta="Contratadas" /><Kpi icono={<span className={styles.miniGauge} />} valor={ejecucion === null ? '—' : `${ejecucion}%`} etiqueta="Ejecución" /></div></section></>}
      </aside>
    </div>
  </div>
}

function Kpi({ icono, valor, etiqueta }: { icono: ReactNode; valor: string; etiqueta: string }) {
  return <div className={styles.kpi}><span className={styles.kpiIcon}>{icono}</span><span><strong>{valor}</strong><small>{etiqueta}</small></span></div>
}

function AccionesClienteDesktop({ cliente, onEditar, onEliminar, onImportarPresupuesto }: {
  cliente: ClienteCartera
  onEditar: (cliente: ClienteCartera) => void
  onEliminar: (cliente: ClienteCartera) => void
  onImportarPresupuesto: (cliente: ClienteCartera) => void
}) {
  const [abierto, setAbierto] = useState(false)
  const [posicion, setPosicion] = useState({ top: 0, right: 0 })
  useEffect(() => {
    if (!abierto) return
    const cerrar = (evento: KeyboardEvent) => { if (evento.key === 'Escape') setAbierto(false) }
    const ocultar = () => setAbierto(false)
    document.addEventListener('keydown', cerrar)
    window.addEventListener('scroll', ocultar, true)
    window.addEventListener('resize', ocultar)
    return () => { document.removeEventListener('keydown', cerrar); window.removeEventListener('scroll', ocultar, true); window.removeEventListener('resize', ocultar) }
  }, [abierto])
  return <>
    <button type="button" className={styles.open} aria-label={`Más acciones para ${cliente.nombre}`} aria-expanded={abierto} onClick={(evento) => { const rect = evento.currentTarget.getBoundingClientRect(); setPosicion({ top: Math.min(rect.bottom + 5, window.innerHeight - 145), right: Math.max(8, window.innerWidth - rect.right) }); setAbierto(!abierto) }}><MoreHorizontal size={17} /></button>
    {abierto && createPortal(<><div className={styles.menuBackdrop} onClick={() => setAbierto(false)} /><div className={styles.menu} style={posicion}>
      {cliente.servicios.length === 0 && <button type="button" onClick={() => { setAbierto(false); onImportarPresupuesto(cliente) }}><FileSpreadsheet size={15} /> Presupuestos / Excel</button>}
      <button type="button" onClick={() => { setAbierto(false); onEditar(cliente) }}><Pencil size={15} /> Editar cliente</button>
      <button type="button" className={styles.delete} onClick={() => { setAbierto(false); onEliminar(cliente) }}><Trash2 size={15} /> Eliminar cliente</button>
    </div></>, document.body)}
  </>
}
