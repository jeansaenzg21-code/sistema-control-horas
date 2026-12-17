'use client'

import { useState, type CSSProperties } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Ban, BarChart3, BriefcaseBusiness, CalendarDays, CalendarRange, ChevronLeft, ChevronRight, Clock3, FileText, Hourglass, Layers3, List, Target, TriangleAlert, X } from 'lucide-react'
import { useAuth } from '@/lib/auth-context'
import { opcionesApi } from '@/lib/api-cliente'
import { segundosReporte } from '@/lib/reporte-horas'
import type { Actividad } from '@/lib/types'
import { esFacturable, esNoFacturable, fechaLocalISO } from '@/lib/utils'
import { StatusBadge } from './status-badge'
import styles from './cronograma-actividades.module.css'

type PermisoRegistrado = { id: number; nombre: string; inicio: string; fin: string; duracion_segundos: number }
type Evento = Actividad & { permiso_ausencia?: boolean }

type Vista = 'semana' | 'dia' | 'lista'
const PERU = 'America/Lima'
const JORNADA_OBJETIVO_SEGUNDOS = 9 * 60 * 60
const horaLocal = new Intl.DateTimeFormat('es-PE', { timeZone: PERU, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
const diaCorto = new Intl.DateTimeFormat('es-PE', { weekday: 'short', day: 'numeric' })
const diaCompleto = new Intl.DateTimeFormat('es-PE', { day: 'numeric', month: 'long', year: 'numeric' })
const hoyLima = new Intl.DateTimeFormat('en-CA', { timeZone: PERU, year: 'numeric', month: '2-digit', day: '2-digit' })
const modos = [{ id: 'semana', texto: 'Semana', Icono: CalendarRange }, { id: 'dia', texto: 'Día', Icono: CalendarDays }, { id: 'lista', texto: 'Lista', Icono: List }] as const

function fecha(dia: string) { return new Date(dia + 'T12:00:00') }
function sumarDias(dia: string, cantidad: number) {
  const valor = fecha(dia)
  valor.setDate(valor.getDate() + cantidad)
  return fechaLocalISO(valor)
}
function lunesDe(dia: string) { return sumarDias(dia, -((fecha(dia).getDay() + 6) % 7)) }
function etiquetaHora(minutos: number) {
  return String(Math.floor(minutos / 60)).padStart(2, '0') + ':' + String(minutos % 60).padStart(2, '0')
}
function minutosDe(valor: string) {
  const [horas, minutos] = horaLocal.format(new Date(valor)).split(':').map(Number)
  return horas * 60 + minutos
}
function horas(segundos: number) {
  const minutos = Math.floor(segundos / 60)
  const h = Math.floor(minutos / 60)
  return [h ? h + ' h' : '', minutos % 60 ? minutos % 60 + ' min' : ''].filter(Boolean).join(' ') || '0 min'
}
function titulo(registro: Evento) { return registro.permiso_ausencia ? `Permiso · ${registro.tipo_actividad_nombre}` : registro.tipo_actividad_nombre || registro.descripcion || 'Registro de horas' }
function tramo(registro: Actividad) {
  return horaLocal.format(new Date(registro.inicio)) + ' – ' + (registro.fin ? horaLocal.format(new Date(registro.fin)) : 'En curso')
}
function distribuir(registros: Evento[]) {
  const finales: number[] = []
  const bloques = registros.map((registro) => {
    const inicio = minutosDe(registro.inicio)
    const finalReal = registro.fin ? minutosDe(registro.fin) : inicio + 40
    const fin = finalReal < inicio ? 1440 : Math.min(1440, Math.max(inicio + 20, finalReal))
    const disponible = finales.findIndex((valor) => valor <= inicio)
    const carril = disponible < 0 ? finales.length : disponible
    finales[carril] = fin
    return { registro, inicio, fin, carril }
  })
  return { bloques, carriles: Math.max(1, finales.length) }
}

export function CronogramaActividades() {
  const { usuario, empresaActiva } = useAuth()
  const hoy = hoyLima.format(new Date())
  const [dia, setDia] = useState(hoy)
  const [vista, setVista] = useState<Vista>('semana')
  const [detalle, setDetalle] = useState<Actividad | null>(null)
  const lunes = lunesDe(dia)
  const domingo = sumarDias(lunes, 6)
  const { data, isError, refetch } = useQuery({
    queryKey: ['cronograma-actividades', empresaActiva?.id, usuario?.id, lunes],
    enabled: Boolean(usuario && empresaActiva),
    staleTime: 30_000,
    queryFn: async ({ signal }) => {
      const filas: Actividad[] = []
      const limite = 1000
      const params = new URLSearchParams({ usuario_id: String(usuario?.id), desde: lunes, hasta: domingo, limite: String(limite) })
      for (let offset = 0; ; offset += limite) {
        params.set('offset', String(offset))
        const res = await fetch('/api/actividades?' + params, opcionesApi({ signal }))
        const cuerpo = await res.json()
        if (!res.ok || !Array.isArray(cuerpo)) throw new Error('No se pudo cargar el cronograma.')
        filas.push(...cuerpo.filter((fila: Actividad) => Number(fila.usuario_id) === usuario?.id))
        if (cuerpo.length < limite || offset + cuerpo.length >= Number(res.headers.get('X-Total') || Infinity)) break
      }
      return filas.sort((a, b) => new Date(a.inicio).getTime() - new Date(b.inicio).getTime())
    },
  })

  const { data: registrosHoyFueraDeSemana } = useQuery({
    queryKey: ['cronograma-actividades-hoy', empresaActiva?.id, usuario?.id, hoy],
    enabled: Boolean(usuario && empresaActiva && lunes !== lunesDe(hoy)),
    staleTime: 30_000,
    queryFn: async ({ signal }) => {
      const res = await fetch(`/api/actividades?${new URLSearchParams({ usuario_id: String(usuario?.id), desde: hoy, hasta: hoy, limite: '1000' })}`, opcionesApi({ signal }))
      if (!res.ok) throw new Error('No se pudo cargar la jornada.')
      return (await res.json() as Actividad[]).filter((fila) => Number(fila.usuario_id) === usuario?.id)
    },
  })

  const { data: permisosRegistrados = [] } = useQuery({
    queryKey: ['cronograma-permisos', usuario?.id, lunes],
    enabled: Boolean(usuario),
    staleTime: 10_000,
    queryFn: async ({ signal }) => {
      const params = new URLSearchParams({ desde: lunes, hasta: domingo })
      const res = await fetch(`/api/permisos-ausencia/registros?${params}`, opcionesApi({ signal }))
      if (!res.ok) return [] as PermisoRegistrado[]
      return await res.json() as PermisoRegistrado[]
    },
  })
  const { data: permisosHoyFueraDeSemana = [] } = useQuery({
    queryKey: ['cronograma-permisos-hoy', usuario?.id, hoy],
    enabled: Boolean(usuario && lunes !== lunesDe(hoy)),
    staleTime: 10_000,
    queryFn: async ({ signal }) => {
      const params = new URLSearchParams({ desde: hoy, hasta: hoy })
      const res = await fetch(`/api/permisos-ausencia/registros?${params}`, opcionesApi({ signal }))
      return res.ok ? await res.json() as PermisoRegistrado[] : [] as PermisoRegistrado[]
    },
  })

  const registros = data ?? []
  const eventos: Evento[] = [...registros, ...permisosRegistrados.map((p): Evento => ({
    id: -p.id, usuario_id: usuario?.id ?? 0, cliente_id: null, tipo_actividad_id: 0,
    tipo_actividad_nombre: p.nombre, descripcion: null, facturable: null,
    inicio: p.inicio, fin: p.fin, duracion_segundos: p.duracion_segundos,
    pausa_acumulada_segundos: 0, estado: 'APROBADA', revisado_por: null,
    revisado_en: null, observacion_revision: null, created_at: p.inicio,
    permiso_ausencia: true,
  }))].sort((a, b) => a.inicio.localeCompare(b.inicio))
  const porDia = Array.from({ length: 7 }, (_, indice) => {
    const fechaDia = sumarDias(lunes, indice)
    return { fechaDia, registros: eventos.filter((registro) => hoyLima.format(new Date(registro.inicio)) === fechaDia) }
  })
  const columnas = porDia.filter(({ fechaDia, registros: filas }, indice) =>
    vista === 'dia' ? fechaDia === dia : indice < 5 || filas.length > 0 || fechaDia === dia,
  )
  const agenda = columnas.map(({ fechaDia, registros: filas }) => ({ fechaDia, filas, ...distribuir(filas) }))
  const bloques = agenda.flatMap((columna) => columna.bloques)
  const primeraHora = Math.floor(Math.min(480, ...bloques.map((bloque) => bloque.inicio)) / 60)
  const minutoFinal = Math.ceil(Math.max(1140, ...bloques.map((bloque) => bloque.fin)) / 60) * 60
  const horasVisibles = minutoFinal / 60 - primeraHora
  const totalActividades = registros.reduce((suma, registro) => suma + segundosReporte(registro), 0)
  const totalPermisos = permisosRegistrados.reduce((suma, permiso) => suma + Number(permiso.duracion_segundos), 0)
  const total = totalActividades + totalPermisos
  const facturables = registros.filter((registro) => esFacturable(registro.facturable)).reduce((suma, registro) => suma + segundosReporte(registro), 0)
  const noFacturables = registros.filter((registro) => esNoFacturable(registro.facturable)).reduce((suma, registro) => suma + segundosReporte(registro), 0)
  const porDefinir = Math.max(0, totalActividades - facturables - noFacturables)
  const pendientes = registros.filter((registro) => registro.estado === 'PENDIENTE_APROBACION')
  const registrosHoy = lunes === lunesDe(hoy) ? registros.filter((registro) => hoyLima.format(new Date(registro.inicio)) === hoy) : registrosHoyFueraDeSemana ?? []
  const segundosHoy = registrosHoy.reduce((suma, registro) => suma + segundosReporte(registro), 0)
    + (lunes === lunesDe(hoy) ? permisosRegistrados : permisosHoyFueraDeSemana).filter((p) => hoyLima.format(new Date(p.inicio)) === hoy).reduce((suma, p) => suma + Number(p.duracion_segundos), 0)
  const faltanteSegundos = Math.max(0, JORNADA_OBJETIVO_SEGUNDOS - segundosHoy)
  const progresoHoy = Math.min(100, Math.round(segundosHoy / JORNADA_OBJETIVO_SEGUNDOS * 100))
  const porcentaje = (valor: number) => total ? Math.round(valor / total * 100) : 0
  const mover = (cantidad: number) => { setDetalle(null); setDia(sumarDias(vista === 'dia' ? dia : lunes, cantidad * (vista === 'dia' ? 1 : 7))) }

  return (
    <div className={styles.layout}>
      <div className={styles.main}>
        <header className={styles.hero}>
          <span className={styles.icon}><CalendarRange size={26} /></span>
          <div><h2>Mi cronograma semanal</h2><p>Consulta tus actividades por día y hora.</p></div>
        </header>
        <div className={styles.toolbar}>
          <button type="button" onClick={() => mover(-1)} aria-label="Período anterior"><ChevronLeft size={18} /></button>
          <button type="button" onClick={() => mover(1)} aria-label="Período siguiente"><ChevronRight size={18} /></button>
          <strong>{vista === 'dia' ? diaCompleto.format(fecha(dia)) : diaCompleto.formatRange(fecha(lunes), fecha(domingo))}</strong>
          <button type="button" onClick={() => { setDia(hoy); setDetalle(null) }}>{vista === 'dia' ? 'Hoy' : 'Semana actual'}</button>
          <div className={styles.modes} role="group" aria-label="Vista del cronograma">
            {modos.map(({ id, texto, Icono }) => <button key={id} type="button" aria-pressed={vista === id} onClick={() => setVista(id)}><Icono size={16} />{texto}</button>)}
          </div>
        </div>
        {isError && !data ? <p role="alert" className={styles.message}>No se pudo cargar el cronograma. <button type="button" onClick={() => void refetch()}>Reintentar</button></p>
          : !data ? <p role="status" className={styles.message}>Cargando actividades…</p>
            : <section className={styles.panel} aria-label="Actividades del período">
              {!eventos.length && <p className={styles.message + (vista === 'lista' ? '' : ' ' + styles.emptyCalendar)}>No hay actividades ni permisos registrados esta semana.</p>}
              {vista === 'lista' ? <div className={styles.list}>
                {porDia.filter(({ registros: filas }) => filas.length > 0).map(({ fechaDia, registros: filas }) =>
                  <section key={fechaDia}><h3>{diaCorto.format(fecha(fechaDia))}</h3>{filas.map((registro) => <button type="button" key={registro.id} onClick={() => setDetalle(registro)}><span><strong>{titulo(registro)}</strong><small>{registro.permiso_ausencia ? 'Ausencia justificada' : registro.cliente_nombre || 'Sin cliente'} · {tramo(registro)}</small></span>{registro.permiso_ausencia ? <small>Permiso</small> : <StatusBadge estado={registro.estado} />}</button>)}</section>,
                )}
              </div> : <div className={styles.scroll}>
                <div className={styles.calendar} data-week={vista === 'semana'} style={{ '--day-width': vista === 'dia' ? '0px' : undefined, gridTemplateColumns: 'var(--axis-width, 53px) repeat(' + agenda.length + ', minmax(var(--day-width, 120px), 1fr))' } as CSSProperties}>
                  <div className={styles.dayHeading} aria-hidden="true" />
                  {agenda.map(({ fechaDia, filas }) => <div className={styles.dayHeading} key={fechaDia} data-today={fechaDia === hoy}><strong>{diaCorto.format(fecha(fechaDia))}</strong><small>{horas(filas.reduce((suma, fila) => suma + segundosReporte(fila), 0))}</small></div>)}
                  <div className={styles.axis} aria-hidden="true">
                    {Array.from({ length: horasVisibles + 1 }, (_, indice) => <span key={indice}>{etiquetaHora((primeraHora + indice) * 60)}</span>)}
                  </div>
                  {agenda.map(({ fechaDia, bloques: eventos, carriles }) => <div key={fechaDia} className={styles.track} data-today={fechaDia === hoy}>
                    {eventos.map(({ registro, inicio, fin, carril }) => <button key={registro.id} type="button" className={styles.event} data-status={registro.permiso_ausencia ? 'PERMISO' : registro.estado} aria-label={titulo(registro) + ', ' + tramo(registro)} title={titulo(registro) + ' · ' + tramo(registro)} onClick={() => setDetalle(registro)} style={{
                      top: 'calc(var(--hour) * ' + (inicio / 60 - primeraHora) + ')',
                      height: 'calc(var(--hour) * ' + ((fin - inicio) / 60) + ' - 2px)',
                      left: 'calc(' + (carril / carriles * 100) + '% + 3px)',
                      width: 'calc(' + (100 / carriles) + '% - 6px)',
                    }}><strong>{titulo(registro)}</strong><small>{registro.permiso_ausencia ? 'Ausencia justificada' : registro.cliente_nombre || 'Sin cliente'}</small><small>{tramo(registro)}</small></button>)}
                  </div>)}
                </div>
              </div>}
              <footer className={styles.legend}>
                <span data-status="APROBADA">Aprobada</span><span data-status="PENDIENTE_APROBACION">Pendiente</span><span data-status="CORRECCION_SOLICITADA">En corrección</span><span data-status="RECHAZADA">Rechazada</span><span data-status="PERMISO">Permiso</span>
                <strong>Jornada cubierta · {horas(total)}</strong>
              </footer>
            </section>}
      </div>
      <aside className={styles.aside} aria-label="Resumen del cronograma">
        {detalle && <section className={styles.panel + ' ' + styles.wideMobile}>
          <h3><CalendarDays size={17} />Detalle de actividad <button type="button" onClick={() => setDetalle(null)} aria-label="Cerrar detalle"><X size={17} /></button></h3>
          <div className={styles.detail}><strong>{titulo(detalle)}</strong>{(detalle as Evento).permiso_ausencia ? <span>Permiso justificado</span> : <StatusBadge estado={detalle.estado} />}<p>{(detalle as Evento).permiso_ausencia ? 'Ausencia justificada' : detalle.cliente_nombre || 'Sin cliente'} · {tramo(detalle)}</p>{detalle.descripcion && detalle.descripcion !== titulo(detalle) && <p>{detalle.descripcion}</p>}</div>
        </section>}
        <section className={styles.jornada + ' ' + styles.panel}>
          <div className={styles.asideHeading}><span className={styles.asideIcon}><BriefcaseBusiness size={18} /></span><div><h3>Mi jornada laboral</h3><p>Progreso de hoy · {diaCorto.format(fecha(hoy))}</p></div><span className={styles.jornadaMeta}>Jornada: 9 h</span></div>
          <div className={styles.jornadaBody}><div className={styles.jornadaRing} style={{ background: `conic-gradient(#a855f7 ${progresoHoy}%, #3b304a 0)` }}><div><strong>{horas(segundosHoy)}</strong><small>de 9 h</small></div></div><dl><div><dt><Clock3 size={15} />Cubiertas</dt><dd>{horas(segundosHoy)}</dd></div><div><dt><Hourglass size={15} />Por registrar</dt><dd>{horas(faltanteSegundos)}</dd></div><div><dt><List size={15} />Progreso</dt><dd className={styles.positive}>{progresoHoy}%</dd></div></dl></div>
          <p className={styles.jornadaNote}><Target size={16} />{faltanteSegundos ? <>Te faltan <strong>{horas(faltanteSegundos)}</strong> para completar tu jornada.</> : 'Completaste tu jornada de hoy.'}</p>
        </section>
        <section className={styles.panel + ' ' + styles.wideMobile}>
          <h3><BarChart3 size={18} />Resumen de la semana</h3>
          <div className={styles.metrics}>
            {[
              { etiqueta: 'Jornada cubierta', valor: total, Icono: CalendarRange },
              { etiqueta: 'Facturables', valor: facturables, Icono: FileText },
              { etiqueta: 'No facturables', valor: noFacturables, Icono: Layers3 },
              { etiqueta: 'Permisos', valor: totalPermisos, Icono: Ban },
            ].map(({ etiqueta, valor, Icono }) =>
              <div key={etiqueta}><Icono size={16} /><span><strong>{data ? horas(valor) : '—'}</strong><small>{etiqueta}</small></span></div>,
            )}
          </div>
        </section>
        {data && <>
          <section className={styles.panel}>
            <h3><Layers3 size={18} />Distribución de horas</h3>
            <div className={styles.distribution}>
              <div className={styles.ring} style={{ background: total ? 'conic-gradient(#b02cf2 0 ' + porcentaje(facturables) + '%, #22a9f2 0 ' + porcentaje(facturables + noFacturables) + '%, #f5bb35 0 ' + porcentaje(totalActividades) + '%, #38bdf8 0)' : '#514b60' }}><strong>{horas(total)}<small>cubiertas</small></strong></div>
              <ul className={styles.distributionBreakdown}>
                {[
                  { etiqueta: 'Facturables', valor: facturables, tono: 'facturable' },
                  { etiqueta: 'No facturables', valor: noFacturables, tono: 'no-facturable' },
                  { etiqueta: 'Sin clasificar', valor: porDefinir, tono: 'por-definir' },
                  { etiqueta: 'Permisos justificados', valor: totalPermisos, tono: 'permiso' },
                ].filter(({ tono, valor }) => (tono !== 'por-definir' && tono !== 'permiso') || valor > 0).map(({ etiqueta, valor, tono }) => <li key={tono} className={styles.distributionRow} data-tone={tono}>
                  <span className={styles.distributionLabel}>{etiqueta}</span>
                  <strong>{horas(valor)}</strong>
                  <span className={styles.distributionPercent}>({porcentaje(valor)}%)</span>
                </li>)}
              </ul>
            </div>
            <p className="px-5 pb-4 text-xs text-muted-foreground">Por registrar hoy: <strong>{horas(faltanteSegundos)}</strong>. «Sin clasificar» solo incluye horas ya registradas sin facturabilidad definida.</p>
          </section>
          <section className={styles.panel}>
            <h3><TriangleAlert size={18} />Pendientes de aprobación ({pendientes.length})</h3>
            <div className={styles.entries}>{pendientes.length ? pendientes.map((registro) =>
              <button type="button" key={registro.id} onClick={() => setDetalle(registro)}><span><strong>{titulo(registro)}</strong><small>{registro.cliente_nombre || 'Sin cliente'} · {horas(segundosReporte(registro))}</small></span><ChevronRight size={16} /></button>,
            ) : <p>No hay registros pendientes esta semana.</p>}</div>
          </section>
        </>}
      </aside>
    </div>
  )
}
