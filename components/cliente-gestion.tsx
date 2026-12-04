'use client'

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import Link from 'next/link'
import styles from './cliente-gestion.module.css'
import {
  AlertTriangle, ArrowLeft, CalendarDays, CheckCircle2, ChevronDown, ChevronRight, Clock, FileSpreadsheet, Layers3, Pencil,
  Loader2, Search, UserPlus, UsersRound, X,
} from 'lucide-react'

import {

  Avatar, BarraProgreso, BOTON, CabeceraPanel, colorDeCliente, Estado,

  horas, inicialesDe, Kpi, PANEL, type ClienteCartera,

} from './cartera-ui'

import { palabras } from '@/lib/presupuestos/nombres'

import { useAuth } from '@/lib/auth-context'
import { subscribeClientesChanges } from '@/lib/events'

import { PanelCronogramaCliente, type TareaCronograma } from './cronograma-cliente'



type Tab = 'equipo' | 'servicios' | 'planificacion' | 'desviaciones'

const consultaMovil = '(max-width: 767px)'

function suscribirVistaMovil(actualizar: () => void) {
  const consulta = window.matchMedia(consultaMovil)
  consulta.addEventListener('change', actualizar)
  return () => consulta.removeEventListener('change', actualizar)
}

function esVistaMovil() {
  return window.matchMedia(consultaMovil).matches
}




type FilaServicio = {

  id: number

  origen: 'DETALLADO' | 'CONSOLIDADO' | 'COMPLEMENTARIO'

  nombre: string

  activo: boolean

  horas: number

  asignado: number

  registrado: number

  aprobado: number

  saldo: number | null

  desviacion: number

  consumo: 'medido' | 'sin_imputar'

  pendientePorConfirmar: number

}

type FilaIntegrante = {

  asignacionIds: number[]

  tieneRegistros: boolean

  usuarioId: number

  nombre: string

  cargo: string | null

  area: string | null

  areaId: number | null

  esDelAreaDelCliente: boolean

  rol: string

  asignado: number

  horasPropuestas: number

  registrado: number

  aprobado: number

  disponible: number | null

  desviacion: number

  porcentaje: number

  porServicio: { servicioId: number; servicio: string; horas: number }[]

}

type FilaPlan = {

  subetapa: string

  etapa: string | null

  horas: number

  semanaInicio: number | null

  semanaFin: number | null

  mes: string | null

  servicioId: number | null

}

type Desviacion = {

  usuarioId: number | null

  nombre: string

  asignado: number

  registrado: number

  desviacion: number

  porcentaje: number

  detalle: string

}

type Candidato = { id: number; nombre: string; cargo: string | null; area_id: number | null; area: string | null; esTrainee: boolean; yaAsignado: boolean }

type Gestion = {

  cliente: { id: number; nombre: string; area: string; areaId: number; esOutsourcing?: boolean; encargado?: string | null; asistente?: string | null }

  presupuestos: { id: number; version: number; estado: string; archivoNombre: string }[]

  presupuestoVigente: number | null

  indicadores: {

    horasContratadas: number

    horasPropuestas: number

    horasRegistradas: number

    horasAprobadas: number

    horasPendientesAprobacion: number

    horasDisponibles: number

    desviacionHoras: number | null

    desviacionPorcentaje: number | null

    cronogramaConFechas: boolean

  }

  equipo: FilaIntegrante[]

  equipoOutsourcing: { usuarioId: number | null; nombre: string; cargo: string | null; areaId: number | null; area: string | null; funcion: string; horasBolsa: number; horasRegistradas: number | null }[]

  servicios: FilaServicio[]

  sinResolver: {

    id: number

    servicioId: number

    servicio: string

    etiqueta: string | null

    categoria: string | null

    horas: number

    motivo: string | null

  }[]

  desviaciones: Desviacion[]

  planificacion: FilaPlan[]

  cronograma: TareaCronograma[]
  cronogramaConfig: { fechaInicio: string; meses: number } | null

  candidatos: Candidato[]

  permisos: { puedeGestionar: boolean; motivo: string }

}



export function ClienteGestion({

  cliente,
  presupuestoId = null,

  onVolver,

  onImportarPresupuesto,

  onEditar,

}: {

  cliente: ClienteCartera
  presupuestoId?: number | null

  onVolver: () => void

  onImportarPresupuesto: (cliente: ClienteCartera) => void

  onEditar: (cliente: ClienteCartera) => void

}) {

  const [tab, setTab] = useState<Tab>('equipo')
  const [tabMovil, setTabMovil] = useState<Tab>('equipo')
  const [verEquipoCompleto, setVerEquipoCompleto] = useState(false)
  const [carteraMovil, setCarteraMovil] = useState<ClienteCartera['estado'][] | null>(null)
  const [errorCarteraMovil, setErrorCarteraMovil] = useState(false)
  const vistaMovil = useSyncExternalStore(suscribirVistaMovil, esVistaMovil, () => false)

  const { usuario } = useAuth()

  const puedeEditarCliente = usuario?.rol === 'admin' || usuario?.rol === 'jefe_area'

  const [datos, setDatos] = useState<Gestion | null>(null)

  const [cargando, setCargando] = useState(true)

  const [error, setError] = useState<string | null>(null)

  const [asignando, setAsignando] = useState<number[] | null>(null)

  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null)



  const cargar = useCallback(async () => {

    try {

      const r = await fetch(`/api/clientes/${cliente.id}/gestion${presupuestoId === null ? '' : `?presupuesto_id=${presupuestoId}`}`)

      const cuerpo = await r.json()

      if (!r.ok) throw new Error(cuerpo.error ?? 'No se pudo cargar la gestión del cliente.')

      setDatos(cuerpo as Gestion)

      setError(null)

    } catch (e) {

      setError(e instanceof Error ? e.message : 'Error.')

      setDatos(null)

    } finally {

      setCargando(false)

    }

  }, [cliente.id, presupuestoId])



  useEffect(() => {
    void cargar()
    return subscribeClientesChanges(() => { void cargar() })
  }, [cargar])



  /**

   * Reparte las horas sin dueño de una etiqueta a alguien del equipo del área.

   *

   * Recibe TODAS las filas de esa etiqueta, no una: el Excel puede traer la

   * misma persona en varios bloques del mismo servicio y son horas suyas, así

   * que se reparten juntas. Cada fila conserva su bolsa.

   *

   * No es un ajuste local: llama a la acción real del presupuesto, que comprueba

   * el permiso, que no se pase de ninguna bolsa y deja rastro en la auditoría.

   */

  const asignar = async (asignacionIds: number[], usuarioId: number, usuarioAnteriorId?: number) => {

    const presupuestoId = datos?.presupuestoVigente

    if (!presupuestoId) {

      setAviso({ ok: false, texto: 'Este cliente no tiene un presupuesto que repartir todavía.' })

      return

    }

    setAsignando(asignacionIds)

    setAviso(null)

    try {

      const r = await fetch(`/api/presupuestos/${presupuestoId}/accion`, {

        method: 'POST',

        headers: { 'Content-Type': 'application/json' },

        body: JSON.stringify({

          accion: 'CONFIRMAR_ASIGNACION',

          asignacion_ids: asignacionIds,

          usuario_id: usuarioId,
          usuario_anterior_id: usuarioAnteriorId,
          justificacion: usuarioAnteriorId ? 'Reasignación de horas sin registros en el cliente.' : 'Reparto de horas sin persona a un integrante del área.',

        }),

      })

      const cuerpo = await r.json()

      setAviso({ ok: r.ok, texto: cuerpo.mensaje ?? cuerpo.error ?? 'Sin respuesta del servidor.' })

      if (r.ok) await cargar()

    } catch (e) {

      setAviso({ ok: false, texto: e instanceof Error ? e.message : 'No se pudo completar la asignación.' })

    } finally {

      setAsignando(null)

    }

  }



  useEffect(() => {
    if (!vistaMovil) return
    let vigente = true
    const cargarCartera = async () => {
      try {
        const respuesta = await fetch('/api/clientes/cartera')
        if (!respuesta.ok) throw new Error('Cartera no disponible')
        const cartera: { clientes: ClienteCartera[] } = await respuesta.json()
        if (vigente) {
          setCarteraMovil(cartera.clientes.map(({ estado }) => estado))
          setErrorCarteraMovil(false)
        }
      } catch {
        if (vigente) setErrorCarteraMovil(true)
      }
    }
    void cargarCartera()
    const cancelar = subscribeClientesChanges(() => { void cargarCartera() })
    return () => { vigente = false; cancelar() }
  }, [vistaMovil])

  const distribucionMovil = [
    { estado: 'EN_CURSO', titulo: 'En curso', color: '#8d58f5' },
    { estado: 'EN_RIESGO', titulo: 'En riesgo', color: '#f35a86' },
    { estado: 'PENDIENTE', titulo: 'Pendientes', color: '#f8c643' },
    { estado: 'SIN_PRESUPUESTO', titulo: 'Sin bolsa', color: '#77738a' },
  ].map((fila) => ({ ...fila, cantidad: carteraMovil?.filter((estado) => estado === fila.estado).length ?? 0 }))
  let avanceCartera = 0
  const segmentosMoviles = distribucionMovil.filter(({ cantidad }) => cantidad > 0).map(({ cantidad, color }) => {
    const inicio = avanceCartera
    avanceCartera += cantidad / (carteraMovil?.length || 1) * 100
    return color + ' ' + inicio + '% ' + avanceCartera + '%'
  })

  const presupuesto = datos?.presupuestos.find((p) => p.id === datos.presupuestoVigente) ?? null



  // Planificación ya no depende de que el Excel traiga cronograma: es el
  // espacio donde el usuario construye el suyo. La referencia del Excel, si
  // existe, se muestra dentro del mismo panel y no como una pestaña aparte.
  const pestanas: readonly [Tab, string, typeof UsersRound][] = [

    ['equipo', 'Equipo', UsersRound],

    ['servicios', 'Servicios', FileSpreadsheet],

    ['planificacion', 'Planificación', CalendarDays],

    ['desviaciones', 'Desviaciones', AlertTriangle],

  ]

  const tabActiva = vistaMovil ? tabMovil : tab
  const equipoResumen = (datos?.cliente.esOutsourcing
    ? datos.equipoOutsourcing.map((persona) => ({ ...persona, registrado: persona.horasRegistradas, asignado: persona.horasBolsa, horasPropuestas: 0 }))
    : datos?.equipo ?? []).slice(0, 3).map((persona) => {
    const usaPropuesta = persona.asignado <= 0 && persona.horasPropuestas > 0
    const bolsa = usaPropuesta ? persona.horasPropuestas : persona.asignado
    const consumo = bolsa > 0 && persona.registrado != null ? Math.round(persona.registrado / bolsa * 100) : null
    return { ...persona, consumo, usaPropuesta }
  })
  const totalEquipo = datos?.cliente.esOutsourcing ? datos.equipoOutsourcing.length : datos?.equipo.length ?? 0
  const escalaConsumo = Math.ceil(Math.max(100, ...equipoResumen.map(({ consumo }) => consumo ?? 0)) / 100) * 100

  return (

    <div className={styles.management + ' space-y-4' + (vistaMovil && puedeEditarCliente ? ' ' + styles.conAccionesMoviles : '')}>

      {/* El nombre y el área los muestra la cabecera de la página. Aquí queda la

          barra de acciones y de dónde sale el presupuesto. */}

      <div className={styles.accionesEscritorio + " flex flex-wrap items-center justify-between gap-2"}>

        <button type="button" onClick={onVolver} className="flex items-center gap-1.5 rounded-lg border border-border bg-secondary px-2.5 py-1.5 text-xs text-[#e7e9f3] transition hover:border-primary hover:bg-accent/15">

          <ArrowLeft size={14} /> Volver a la cartera

        </button>

        <div className="flex flex-wrap items-center gap-2">

          <Estado valor={cliente.estado} />

          {/* El SOCIO consulta la ficha; importar o editar son escrituras y la

              API las rechaza igual, así que ni se ofrecen. */}

          {!puedeEditarCliente ? null : (

            <>

              {usuario?.rol !== 'admin' && (

                <button

                  type="button"

                  className={BOTON}

                  onClick={() => onImportarPresupuesto(cliente)}

                >

                  <FileSpreadsheet size={15} /> Importar presupuesto

                </button>

              )}

              <button type="button" className={BOTON} onClick={() => onEditar(cliente)}>Editar cliente</button>

            </>

          )}

        </div>

      </div>



      <div className={styles.cabeceraMovil}>
        <Estado valor={cliente.estado} />
      </div>

      {vistaMovil && puedeEditarCliente && <div className={styles.accionesMoviles}>
        {usuario?.rol !== 'admin' && <button type="button" onClick={() => onImportarPresupuesto(cliente)}>
          <FileSpreadsheet size={17} />Importar presupuesto
        </button>}
        <button type="button" onClick={() => onEditar(cliente)}><Pencil size={17} />Editar cliente</button>
      </div>}

      {cargando ? (

        <div className={`${PANEL} flex items-center justify-center gap-2 px-4 py-10 text-sm text-[#a1a8bd]`}>

          <Loader2 size={16} className="animate-spin" /> Cargando el presupuesto del cliente...

        </div>

      ) : error ? (

        <p className="rounded-xl border border-rose-500/25 bg-rose-500/10 px-4 py-3 text-xs text-rose-300">{error}</p>

      ) : datos ? (

        <>

          {vistaMovil && tabMovil !== 'servicios' && <section className={styles.resumenCarteraMovil} aria-label="Resumen de la cartera">
            <h2><Layers3 size={19} aria-hidden="true" />Cartera de clientes</h2>
            {errorCarteraMovil ? <p role="status">Cartera no disponible.</p> : carteraMovil === null ? <p role="status">Cargando cartera…</p> :
              <div className={styles.distribucionMovil}>
                <div className={styles.anilloCarteraMovil} style={{ background: segmentosMoviles.length ? 'conic-gradient(' + segmentosMoviles.join(',') + ')' : 'var(--muted)' }}>
                  <div><strong>{carteraMovil.length}</strong><span>Clientes</span></div>
                </div>
                <ul>{distribucionMovil.map(({ estado, titulo, color, cantidad }) => <li key={estado}>
                  <i style={{ background: color }} aria-hidden="true" /><span>{titulo}</span>
                  <span><strong>{cantidad}</strong> ({carteraMovil.length ? Math.round(cantidad / carteraMovil.length * 100) : 0} %)</span>
                </li>)}</ul>
              </div>}
          </section>}
          {(!vistaMovil || tabMovil !== 'servicios') && <>
          <div className={`${PANEL} ${styles.presupuesto} flex flex-wrap items-center justify-between gap-3 px-4 py-3`}>

            <div className="flex min-w-0 items-center gap-2.5">

              <FileSpreadsheet size={18} className="text-violet-300" />

              <div className="min-w-0">

                <p className="text-[10px] uppercase tracking-wide text-[#9ba5bc]">Presupuesto del cliente</p>

                <p className="truncate text-sm font-semibold text-[#eceaf6]">

                  {presupuesto

                    ? `${presupuesto.archivoNombre}${vistaMovil ? '' : ` · v${presupuesto.version} · ${presupuesto.estado}`}`

                    : 'Sin presupuesto importado'}

                </p>

                {vistaMovil && presupuesto && <p className="mt-1 text-xs text-muted-foreground">v{presupuesto.version} · {presupuesto.estado}</p>}
              </div>
            </div>

            {datos.presupuestos.length > 1 && (

              <span className="rounded-md border border-border px-2 py-1 text-[10px] text-[#9aa2b8]">

                {datos.presupuestos.length} versiones en el historial

              </span>

            )}

          </div>

          <div className={styles.metrics + ' grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-5'}>

            <Kpi

              icono={<FileSpreadsheet size={20} />}

              etiqueta="Horas contratadas"

              valor={horas(datos.indicadores.horasContratadas)}

              nota={datos.indicadores.horasContratadas > 0 ? 'Bolsas activas' : 'Ninguna bolsa activa todavía'}

              tono="azul"

            />

            <Kpi

              icono={<CheckCircle2 size={20} />}

              etiqueta="Horas propuestas"

              valor={horas(datos.indicadores.horasPropuestas)}

              nota="Pendientes de aprobación"

            />

            <Kpi

              icono={<UsersRound size={20} />}

              etiqueta="Horas registradas"

              valor={horas(datos.indicadores.horasRegistradas)}

              nota={`${horas(datos.indicadores.horasAprobadas)} aprobadas`}

              tono="verde"

            />

            <Kpi

              icono={<CalendarDays size={20} />}

              etiqueta="Disponibles"

              valor={datos.indicadores.horasDisponibles > 0 ? horas(datos.indicadores.horasDisponibles) : '—'}

              nota={datos.indicadores.horasDisponibles > 0 ? 'Sobre lo activo' : 'Requiere activar bolsas'}

              tono="ambar"

            />

            <Kpi

              icono={<AlertTriangle size={20} />}

              etiqueta="Exceso"

              valor={datos.indicadores.desviacionHoras === null ? '—' : `+${horas(Math.abs(datos.indicadores.desviacionHoras))}`}

              nota={datos.indicadores.desviacionHoras === null ? 'Sin horas registradas' : 'Sobre lo asignado'}

              tono="rojo"

            />

          </div>



          </>}
          {vistaMovil && <div className={styles.tabsMoviles} role="group" aria-label="Secciones de gestión integral">
            {pestanas.filter(([clave]) => clave !== 'planificacion').map(([clave, texto, Icono]) => (
              <button type="button" key={clave} aria-label={texto} title={texto} aria-pressed={tabMovil === clave} onClick={() => setTabMovil(clave)}><Icono size={20} aria-hidden="true" /></button>
            ))}
          </div>}

          {vistaMovil && tabMovil === 'equipo' && !verEquipoCompleto && <section className={styles.equipoResumen}>
            <div className={styles.tituloEquipo}>
              <UsersRound size={20} aria-hidden="true" />
              <div><h2>Equipo y bolsas de horas</h2><p>Colaboradores del cliente</p></div>
              <button type="button" onClick={() => setVerEquipoCompleto(true)}>Ver todo ({totalEquipo}) <ChevronRight size={15} /></button>
            </div>
            {equipoResumen.length ? <ul>{equipoResumen.map((persona, indice) => (
              <li key={persona.usuarioId ?? persona.nombre + indice}>
                <details>
                  <summary>
                    <Avatar iniciales={inicialesDe(persona.nombre)} color={colorDeCliente(persona.usuarioId ?? indice)} />
                    <div><strong>{persona.nombre}</strong><small>{persona.cargo}</small>
                      {persona.consumo !== null && <div className={styles.progresoResumen}>
                        <span aria-hidden="true"><i style={{ width: persona.consumo / escalaConsumo * 100 + '%' }} /></span>
                        <span>{persona.consumo} %</span>
                        {persona.usaPropuesta && <small title="Consumo sobre las horas propuestas">propuesta</small>}
                      </div>}
                    </div>
                    <b>{persona.registrado == null ? '—' : horas(persona.registrado)}</b>
                    <ChevronRight size={15} aria-hidden="true" />
                  </summary>
                  <dl className={styles.detalleBolsaResumen}>
                    <dt>Horas asignadas</dt><dd>{persona.asignado > 0 ? horas(persona.asignado) : 'Sin bolsa activa'}</dd>
                    {persona.horasPropuestas > 0 && <><dt>Horas propuestas</dt><dd>{horas(persona.horasPropuestas)}</dd></>}
                  </dl>
                </details>
              </li>
            ))}</ul> : <p className={styles.equipoVacio}>Aún no hay colaboradores asignados.</p>}
          </section>}

          {/* Planificación está siempre disponible: el usuario puede crear su
              propio cronograma aunque el Excel no traiga la hoja de Gantt. */}

          {!vistaMovil && <div className={styles.tabs + ' flex flex-wrap gap-1.5 border-b border-border pb-2'} role="tablist" aria-label="Secciones de gestión integral">

            {pestanas.map(([clave, texto, Icono]) => (

              <button

                key={clave}

                type="button"

                role="tab"

                aria-selected={tabActiva === clave}

                onClick={() => setTab(clave)}

                className={`inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold ${tabActiva === clave ? 'bg-violet-500/25 text-foreground ring-1 ring-primary/50' : 'text-muted-foreground hover:bg-muted hover:text-foreground'}`}

              >

                <Icono size={15} />{texto}

              </button>

            ))}

          </div>}

          {vistaMovil && tabMovil === 'equipo' && verEquipoCompleto && <button type="button" className={BOTON} onClick={() => setVerEquipoCompleto(false)}>Volver al resumen del equipo</button>}

          {tabActiva === 'equipo' && (!vistaMovil || verEquipoCompleto) && (datos.cliente.esOutsourcing
            ? <PanelEquipoCliente datos={datos} onActualizado={cargar} />
            : <PanelEquipo datos={datos} asignando={asignando} onAsignar={asignar} />)}



          {tabActiva === 'servicios' && <PanelServicios datos={datos} vistaMovil={vistaMovil} onActualizado={cargar} />}



          {!vistaMovil && tabActiva === 'planificacion' && (
            <PanelCronogramaCliente
              clienteId={datos.cliente.id}
              clienteNombre={datos.cliente.nombre}
              planificacion={datos.planificacion}
              cronograma={datos.cronograma}
              servicios={datos.servicios.filter(s => s.origen !== 'CONSOLIDADO')}
              configuracion={datos.cronogramaConfig}
              presupuestoId={datos.presupuestoVigente}
              responsables={datos.candidatos.map(c => ({ id: c.id, nombre: c.nombre }))}
              participantesServicio={datos.candidatos.filter(c => c.area_id === datos.cliente.areaId).map(c => ({ id: c.id, nombre: c.nombre }))}
              puedeEditar={datos.permisos.puedeGestionar && usuario?.rol !== 'socio'}
              onActualizado={cargar}
            />
          )}



          {tabActiva === 'desviaciones' && <PanelDesviaciones datos={datos} />}



          {aviso && (

            <p

              role="status"

              className={`rounded-lg border px-3 py-2 text-xs ${

                aviso.ok

                  ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-300'

                  : 'border-rose-500/25 bg-rose-500/10 text-rose-300'

              }`}

            >

              {aviso.texto}

            </p>

          )}



          <p className="text-[10px] leading-relaxed text-[#8b93a8]">

            {datos.permisos.motivo} Las bolsas salen del Excel del cliente.

            {datos.planificacion.length > 0 &&

              ' La referencia del Excel usa semanas relativas; tu cronograma usa fechas de calendario.'}

          </p>

        </>

      ) : null}

    </div>

  )

}




type FilaSinRepartir = Gestion['sinResolver'][number]

type GrupoSinRepartir = {

  /** Clave de agrupación, estable entre renders. */

  clave: string

  etiqueta: string | null

  /** Categorías distintas que el Excel le puso, en el orden en que aparecen. */

  categorias: (string | null)[]

  /** Horas sumadas de todos los bloques en los que aparece. */

  horas: number

  /** Cuántas filas del Excel se han unido. */

  bloques: number

  /** Nombres de servicio, sin repetir, para decir de dónde salen las horas. */

  servicios: string[]

  /** Todas las filas a las que hay que confirmar de una vez. */

  asignacionIds: number[]

  /** Una línea por fila del Excel, para el title cuando no cabe en la celda. */

  detalle: string[]

}



function agruparSinRepartir(filas: FilaSinRepartir[]): GrupoSinRepartir[] {

  const grupos = new Map<string, GrupoSinRepartir>()



  for (const f of filas) {

    // Sin etiqueta no se sabe de quién son: cada fila sin nombre se queda

    // aparte. Juntarlas produciría una persona inventada con la suma de todas.

    const clave = f.etiqueta ? [...palabras(f.etiqueta)].sort().join(' ') : `sin-persona:${f.id}`

    const existente = grupos.get(clave)

    if (!existente) {

      grupos.set(clave, {

        clave,

        etiqueta: f.etiqueta,

        categorias: [f.categoria],

        horas: f.horas,

        bloques: 1,

        servicios: [f.servicio],

        asignacionIds: [f.id],

        detalle: [`${f.categoria ?? 'Sin categoría'} · ${f.servicio}: ${horas(f.horas)}`],

      })

      continue

    }



    existente.horas = Math.round((existente.horas + f.horas) * 100) / 100

    existente.bloques += 1

    if (!existente.servicios.includes(f.servicio)) existente.servicios.push(f.servicio)

    if (!existente.categorias.includes(f.categoria)) existente.categorias.push(f.categoria)

    existente.asignacionIds.push(f.id)

    existente.detalle.push(`${f.categoria ?? 'Sin categoría'} · ${f.servicio}: ${horas(f.horas)}`)

  }



  return [...grupos.values()].sort((a, b) => b.horas - a.horas)

}



function PanelEquipoCliente({ datos, onActualizado }: { datos: Gestion; onActualizado: () => Promise<void> }) {
  const [asignacionAbierta, setAsignacionAbierta] = useState(false)
  const [seleccionados, setSeleccionados] = useState<number[]>([])
  const [guardando, setGuardando] = useState(false)
  const [aviso, setAviso] = useState('')
  const asistentesExistentes = datos.equipoOutsourcing
    .filter((persona) => persona.funcion === 'ASISTENTE' && persona.usuarioId !== null)
    .map((persona) => persona.usuarioId as number)
  const idsEquipo = new Set(datos.equipoOutsourcing.map((persona) => persona.usuarioId).filter((id): id is number => id !== null))
  const candidatos = datos.candidatos.filter((persona) => !idsEquipo.has(persona.id))

  const guardarAsignacion = async () => {
    if (!seleccionados.length) return
    setGuardando(true)
    setAviso('')
    try {
      const asistentes = [...new Set([...asistentesExistentes, ...seleccionados])]
      const respuesta = await fetch('/api/clientes', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: datos.cliente.id, es_outsourcing: true, asistentes_usuario_ids: asistentes }),
      })
      const resultado = await respuesta.json()
      if (!respuesta.ok) throw new Error(resultado.error ?? 'No se pudo asignar al personal.')
      setAviso('Personal asignado al cliente.')
      setSeleccionados([])
      setAsignacionAbierta(false)
      await onActualizado()
    } catch (error) {
      setAviso(error instanceof Error ? error.message : 'No se pudo asignar al personal.')
    } finally {
      setGuardando(false)
    }
  }

  return (
    <section className={`${PANEL} min-w-0 overflow-hidden`}>
      <CabeceraPanel
        icono={<UsersRound size={19} />}
        titulo="Encargado y asistentes del cliente"
        descripcion="Integrantes asignados y horas registradas en este cliente"
        accion={datos.permisos.puedeGestionar ? <button type="button" onClick={() => { setAsignacionAbierta((abierto) => !abierto); setAviso('') }} aria-expanded={asignacionAbierta} className="rounded-lg border border-violet-500/40 px-2.5 py-1.5 text-[11px] font-semibold text-violet-300 hover:bg-violet-500/10">{asignacionAbierta ? 'Cerrar' : 'Asignar más personal'}</button> : undefined}
      />
      {asignacionAbierta && <div className="border-b border-border bg-muted/10 px-4 py-3">
        <p className="mb-2 text-xs font-medium">Selecciona asistentes del área de este cliente</p>
        {candidatos.length ? <div className="grid gap-1.5 sm:grid-cols-2">{candidatos.map((persona) => <label key={persona.id} className="flex cursor-pointer items-center gap-2 rounded-lg border border-border/70 bg-card px-3 py-2 text-xs"><input type="checkbox" checked={seleccionados.includes(persona.id)} onChange={(e) => setSeleccionados((actuales) => e.target.checked ? [...actuales, persona.id] : actuales.filter((id) => id !== persona.id))} /><span className="min-w-0 flex-1"><span className="block truncate">{persona.nombre}</span>{persona.area && persona.area !== datos.cliente.area && <span className="block truncate text-[10px] text-sky-300">Área: {persona.area}</span>}</span>{persona.cargo && <span className="truncate text-[10px] text-muted-foreground">{persona.cargo}</span>}</label>)}</div> : <p className="text-xs text-muted-foreground">No hay más integrantes activos disponibles en esta empresa.</p>}
        <div className="mt-3 flex items-center gap-2"><button type="button" onClick={() => void guardarAsignacion()} disabled={!seleccionados.length || guardando} className="rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50">{guardando ? 'Asignando…' : 'Asignar asistentes'}</button><button type="button" onClick={() => { setAsignacionAbierta(false); setSeleccionados([]) }} className="rounded-lg border border-border px-3 py-1.5 text-xs">Cancelar</button></div>
      </div>}
      {aviso && <p role="status" className="border-b border-border px-4 py-2 text-xs text-muted-foreground">{aviso}</p>}
      {!datos.presupuestoVigente && <p className="border-b border-amber-500/20 bg-amber-500/5 px-4 py-2.5 text-xs text-amber-200">
        Falta importar el presupuesto de horas. Las horas registradas seguirán acumulándose; la bolsa se mostrará cuando esté disponible.
      </p>}
      {datos.equipoOutsourcing.length ? (
        <div className="overflow-x-auto">
          <table className={styles.teamTable + ' w-full min-w-[500px] text-left text-xs'}>
            <thead className="bg-muted/30 text-[10px] text-muted-foreground">
              <tr><th className="px-4 py-2">Integrante</th><th className="px-3 py-2">Función</th><th className="px-3 py-2 text-right">Bolsa de horas</th><th className="px-4 py-2 text-right">Registradas</th></tr>
            </thead>
            <tbody>{datos.equipoOutsourcing.map((persona) => (
              <tr key={`${persona.usuarioId ?? persona.nombre}-${persona.funcion}`} className="border-t border-border/60">
                <td className="px-4 py-2.5 font-medium">{persona.nombre}{persona.cargo ? <span className="ml-1 text-[10px] text-muted-foreground">· {persona.cargo}</span> : null}{persona.area && persona.area !== datos.cliente.area && <span className="block text-[10px] font-normal text-sky-300">Pertenece a {persona.area}</span>}</td>
                <td data-label="Función" className="px-3 py-2.5">{persona.funcion === 'ENCARGADO' ? 'Encargado' : 'Asistente'}</td>
                <td data-label="Bolsa de horas" className="px-3 py-2.5 text-right tabular-nums">{persona.horasBolsa > 0 ? horas(persona.horasBolsa) : 'Sin bolsa asignada'}</td>
                <td data-label="Registradas" className="px-4 py-2.5 text-right tabular-nums">{persona.horasRegistradas === null ? '—' : horas(persona.horasRegistradas)}</td>
              </tr>
      ))}</tbody>
          </table>
        </div>
      ) : <p className="px-4 py-5 text-center text-xs text-muted-foreground">Aún no hay encargado ni asistentes asignados a este cliente.</p>}
      {datos.equipoOutsourcing.filter((persona) => persona.usuarioId === null).map((persona) => (
        <p key={`sin-usuario-${persona.funcion}-${persona.nombre}`} className="border-t border-amber-500/20 bg-amber-500/5 px-4 py-2.5 text-xs text-amber-200">
          {persona.nombre} no aparece entre los integrantes del área de outsourcing.{' '}
          {datos.permisos.puedeGestionar
            ? <>Puedes registrar a esta persona en <Link href="/configuracion" className="font-semibold underline underline-offset-2 hover:text-amber-100">Configuración</Link>.</>
            : 'Solicita al jefe de área que registre a esta persona en Configuración.'}
        </p>
      ))}
    </section>
  )
}

function PanelEquipo({

  datos,

  asignando,

  onAsignar,

}: {

  datos: Gestion

  asignando: number[] | null

  onAsignar: (asignacionIds: number[], usuarioId: number, usuarioAnteriorId?: number) => void

}) {

  const sinResolver = useMemo(() => agruparSinRepartir(datos.sinResolver), [datos.sinResolver])

  const puedeRepartir = datos.permisos.puedeGestionar && datos.presupuestoVigente !== null
  const mostrarAcciones = puedeRepartir && (sinResolver.length > 0 || datos.equipo.some((persona) => !persona.tieneRegistros && persona.asignacionIds.length > 0))

  const totalSinRepartir = Math.round(sinResolver.reduce((t, a) => t + a.horas, 0) * 100) / 100

  const vacio = datos.equipo.length === 0 && sinResolver.length === 0



  return (

    <section className={`${PANEL} min-w-0 overflow-hidden`}>

      <CabeceraPanel

        icono={<UsersRound size={19} />}

        titulo="Equipo y bolsas de horas"

        descripcion="Las personas que nombra el Excel del cliente"

      />

      {vacio ? (

        <p className="px-4 py-8 text-center text-xs text-[#9aa2b8]">

          Este presupuesto todavía no tiene horas repartidas. Importa el Excel del cliente y aquí

          aparecerán las personas y sus categorías.

        </p>

      ) : (

        <div className="min-w-0">

          {/* Sin min-w ni overflow-x: la tabla es table-fixed con anchos en

              porcentaje, igual que la de la cartera. Con un ancho mínimo

              aparecía la barra horizontal y había que arrastrarla para ver

              las columnas de la derecha. */}

          <table className={styles.teamTable + ' w-full table-fixed border-collapse text-left text-[13px]'}>

            <colgroup>

              <col style={{ width: '30%' }} />

              <col style={{ width: '13%' }} />

              <col style={{ width: '13%' }} />

              <col style={{ width: '12%' }} />

              <col style={{ width: '19%' }} />

              {mostrarAcciones && <col style={{ width: '13%' }} />}

            </colgroup>

            <thead className="bg-muted text-[#aab2c4]">

              <tr>

                <th className="py-3 pl-4 pr-2 font-medium leading-tight">Colaborador</th>

                <th className="px-2 py-3 font-medium leading-tight">Asignadas</th>

                <th className="px-2 py-3 font-medium leading-tight">Registradas</th>

                <th className="px-2 py-3 font-medium leading-tight">Saldo</th>

                <th className="px-2 py-3 font-medium leading-tight">Consumo</th>

                {mostrarAcciones && (

                  <th className="py-3 pl-2 pr-3 text-right font-medium leading-tight">Repartir</th>

                )}

              </tr>

            </thead>

            <tbody>

              {datos.equipo.map((persona) => {

                const color = colorDeCliente(persona.usuarioId)

                const sinBolsa = persona.disponible === null

                return (

                  <tr key={persona.usuarioId} className="border-t border-border hover:bg-white/[0.025]">

                    <td className="py-3 pl-4 pr-2">

                      <div className="flex min-w-0 items-center gap-2.5">

                        <Avatar iniciales={inicialesDe(persona.nombre)} color={color} />

                        <div className="min-w-0">

                          <p className="truncate text-[13px] font-semibold text-[#e8e9f3]" title={persona.nombre}>{persona.nombre}</p>

                          <p className={`mt-0.5 truncate text-xs ${sinBolsa ? 'text-amber-300' : 'text-[#9ba4b8]'}`}>

                            {persona.rol}

                            {sinBolsa && ' · sin bolsa activa'}

                          </p>

                          {/* En un servicio multidisciplinario entra gente de

                              otras áreas. Saying which one avoids that a name

                              out of nowhere appears charged to this client. */}

                          {!persona.esDelAreaDelCliente && persona.area && (

                            <span className="mt-0.5 block truncate text-[11px] text-sky-300/80" title={`Área: ${persona.area}`}>

                              de {persona.area}

                            </span>

                          )}

                        </div>

                      </div>

                    </td>

                    <td data-label="Asignadas" className="px-2 py-3 font-semibold tabular-nums">

                      {persona.asignado > 0 ? (

                        horas(persona.asignado)

                      ) : (

                        <span className="text-amber-300">{horas(persona.horasPropuestas)}</span>

                      )}

                      {persona.asignado === 0 && (

                        <span className="block text-xs font-medium text-[#8a93a8]">propuestas</span>

                      )}

                    </td>

                    <td data-label="Registradas" className="px-2 py-3 tabular-nums">{horas(persona.registrado)}</td>

                    <td data-label="Saldo" className={`px-2 py-3 font-semibold tabular-nums ${sinBolsa ? 'text-amber-300' : 'text-[#d8e0ef]'}`}>

                      {persona.disponible === null ? '—' : horas(persona.disponible)}

                    </td>

                    <td data-label="Consumo" className="px-2 py-3">

                      {persona.asignado > 0

                        ? <BarraProgreso total={persona.asignado} consumidas={persona.registrado} />

                        : <span className="text-xs text-[#8a93a8]">sin consumo</span>}

                    </td>

                    {mostrarAcciones && <td data-actions className="py-3 pl-2 pr-3 text-right">
                      {!persona.tieneRegistros && persona.asignacionIds.length > 0 && <SelectorArea
                        etiqueta="Cambiar persona"
                        candidatos={datos.candidatos.filter((candidato) => candidato.id !== persona.usuarioId)}
                        disabled={asignando !== null}
                        onElegir={(usuarioId) => onAsignar(persona.asignacionIds, usuarioId, persona.usuarioId)}
                      />}
                    </td>}

                  </tr>

                )

              })}



              {/* Las horas sin dueño salen como filas, igual que en el Excel, y

                  no como un bloque de texto aparte que no deja hacer nada. Una

                  fila por persona aunque el Excel la reparta en varios bloques:

                  son sus mismas horas, sumadas. */}

              {sinResolver.map((a) => (

                <tr key={a.clave} className="border-t border-amber-500/20 bg-amber-500/[0.05] hover:bg-amber-500/[0.08]">

                  <td className="py-3 pl-4 pr-2">

                    <div className="flex min-w-0 items-center gap-2.5">

                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-dashed border-amber-500/40 text-xs font-bold text-amber-300">

                        {inicialesDe(a.etiqueta ?? '—')}

                      </span>

                      <div className="min-w-0">

                        <p className="truncate text-[13px] font-semibold text-amber-200" title={a.etiqueta ?? 'Sin persona en el Excel'}>

                          {a.etiqueta ?? 'Sin persona en el Excel'}

                        </p>

                        <p className="mt-0.5 truncate text-xs text-[#b9a98a]" title={a.detalle.join('\n')}>

                          {a.categorias.filter(Boolean).join(' / ') || 'Sin categoría'} ·{' '}

                          {a.servicios.length === 1 ? a.servicios[0] : `${a.servicios.length} servicios`}

                        </p>

                      </div>

                    </div>

                  </td>

                  <td data-label="Asignadas" className="px-2 py-3 font-semibold tabular-nums text-amber-200">

                    {horas(a.horas)}

                    {a.bloques > 1 && (

                      <span className="block text-xs font-medium text-amber-300/80">

                        {a.bloques} bloques del Excel

                      </span>

                    )}

                  </td>

                  <td data-label="Registradas" className="px-2 py-3 tabular-nums text-[#8a93a8]">—</td>

                  <td data-label="Saldo" className="px-2 py-3 tabular-nums text-[#8a93a8]">—</td>

                  <td data-label="Consumo" className="px-2 py-3">

                    <span className="text-xs text-amber-300/80">sin repartir</span>

                  </td>

                  {puedeRepartir && (

                    <td data-actions className="py-3 pl-2 pr-3 text-right">

                      <SelectorArea

                        candidatos={datos.candidatos}

                        disabled={asignando !== null && a.asignacionIds.some((id) => asignando.includes(id))}

                        onElegir={(usuarioId) => onAsignar(a.asignacionIds, usuarioId)}

                      />

                    </td>

                  )}

                </tr>

              ))}

            </tbody>

            {sinResolver.length > 0 && (

              <tfoot>

                <tr className="border-t border-amber-500/25 bg-amber-500/[0.08]">

                  <td className="px-4 py-2.5 text-[13px] font-semibold text-amber-200">Pendiente de repartir</td>

                  <td className="px-2 py-2.5 text-[13px] font-bold text-amber-200">{horas(totalSinRepartir)}</td>

                  <td colSpan={mostrarAcciones ? 4 : 3} className="px-2 py-2.5 text-xs text-amber-200/80">

                    No se imputan a nadie hasta que se repartan.

                  </td>

                </tr>

              </tfoot>

            )}

          </table>

        </div>

      )}

    </section>

  )

}


function PanelServicios({ datos, vistaMovil, onActualizado }: { datos: Gestion; vistaMovil: boolean; onActualizado: () => Promise<void> }) {
  const [mostrarConsolidados, setMostrarConsolidados] = useState(false)
  const [mostrarAsignacion, setMostrarAsignacion] = useState(false)
  const [comboAbierto, setComboAbierto] = useState(false)
  const [servicioId, setServicioId] = useState('')
  const [usuarioId, setUsuarioId] = useState('')
  const [buscarColaborador, setBuscarColaborador] = useState('')
  const [horasNuevas, setHorasNuevas] = useState('')
  const [guardandoAsignacion, setGuardandoAsignacion] = useState(false)
  const [errorAsignacion, setErrorAsignacion] = useState('')

  useEffect(() => {
    if (!mostrarAsignacion) return
    const cerrar = (evento: KeyboardEvent) => { if (evento.key === 'Escape') { setComboAbierto(false); setMostrarAsignacion(false) } }
    const previo = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    document.addEventListener('keydown', cerrar)
    return () => { document.body.style.overflow = previo; document.removeEventListener('keydown', cerrar) }
  }, [mostrarAsignacion])

  // Se usan las filas que entrega gestion: cada ID es una bolsa del Excel.
  // Nunca fusionar dos servicios solo porque tengan el mismo nombre.
  const porServicio = useMemo(() => {
    const mapa = new Map<number, { nombre: string; horas: number; sinRepartir: boolean; clave: string }[]>()
    for (const persona of datos.equipo) {
      for (const ps of persona.porServicio) {
        const lista = mapa.get(ps.servicioId) ?? []
        const clave = `usuario-${persona.usuarioId}`
        const existente = lista.find(x => x.clave === clave)
        if (existente) existente.horas += ps.horas
        else lista.push({ nombre: persona.nombre, horas: ps.horas, sinRepartir: false, clave })
        mapa.set(ps.servicioId, lista)
      }
    }
    for (const pendiente of datos.sinResolver) {
      const lista = mapa.get(pendiente.servicioId) ?? []
      // No fusionar filas sin nombre: pueden representar personas diferentes.
      const clave = pendiente.etiqueta ? `pendiente-${[...palabras(pendiente.etiqueta)].sort().join('-')}` : `sin-persona-${pendiente.id}`
      const existente = lista.find(x => x.clave === clave)
      if (existente) existente.horas += pendiente.horas
      else lista.push({ nombre: pendiente.etiqueta ?? 'Sin persona en el Excel', horas: pendiente.horas, sinRepartir: true, clave })
      mapa.set(pendiente.servicioId, lista)
    }
    for (const lista of mapa.values()) lista.sort((a, b) => b.horas - a.horas)
    return mapa
  }, [datos.equipo, datos.sinResolver])

  if (datos.servicios.length === 0) {
    return <section className={`${PANEL} min-w-0 overflow-hidden`}>
      <CabeceraPanel icono={<FileSpreadsheet size={19}/>} titulo="Servicios y bolsas de horas" descripcion="Servicios declarados en el presupuesto del cliente" />
      <p className="px-4 py-8 text-center text-xs text-[#9aa2b8]">Este cliente no tiene servicios cargados.</p>
    </section>
  }

  const servicios = datos.servicios.filter(s => s.origen !== 'CONSOLIDADO')
  const servicioIdEfectivo = servicios.length === 1 ? String(servicios[0].id) : servicioId
  const total = (s: FilaServicio) => (porServicio.get(s.id) ?? []).reduce((n, persona) => n + persona.horas, 0)
  // Las referencias consolidadas se comparan, nunca se suman a las bolsas.
  const consolidados = datos.servicios.filter(s => s.origen === 'CONSOLIDADO')
  const totalConsolidado = consolidados.reduce((n, s) => n + s.horas, 0)
  const totalBolsas = servicios.reduce((n, s) => n + s.horas, 0)
  const diferenciaConsolidacion = totalConsolidado - totalBolsas
  const servicioElegido = servicios.find((servicio) => servicio.id === Number(servicioIdEfectivo))
  const disponibles = servicioElegido ? Math.max(0, Math.round((servicioElegido.horas - total(servicioElegido)) * 100) / 100) : 0
  const candidatos = datos.candidatos.filter((persona) => !datos.equipo.some((integrante) =>
    integrante.usuarioId === persona.id && integrante.porServicio.some((asignacion) => asignacion.servicioId === Number(servicioIdEfectivo))
  ))
  const consultaColaborador = buscarColaborador.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()
  const candidatosVisibles = consultaColaborador
    ? candidatos.filter((persona) => `${persona.nombre} ${persona.area ?? ''} ${persona.cargo ?? ''} ${persona.esTrainee ? 'trainee traine' : ''}`.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().includes(consultaColaborador))
    : candidatos
  const colaboradorElegido = candidatos.find((persona) => persona.id === Number(usuarioId))
  const cerrarAsignacion = () => { setMostrarAsignacion(false); setComboAbierto(false); setErrorAsignacion('') }
  const abrirAsignacion = () => { setMostrarAsignacion(true); setServicioId(servicios.length === 1 ? String(servicios[0].id) : ''); setUsuarioId(''); setBuscarColaborador(''); setComboAbierto(false); setHorasNuevas(''); setErrorAsignacion('') }
  const formularioAsignacion = mostrarAsignacion && createPortal(<div className={styles.asignacionOverlay} onMouseDown={(evento) => { if (evento.target === evento.currentTarget) cerrarAsignacion() }}>
    <form role="dialog" aria-modal="true" aria-labelledby="titulo-asignacion-servicio" className={styles.asignacionModal} onSubmit={async (evento) => {
    evento.preventDefault()
    setErrorAsignacion('')
    setGuardandoAsignacion(true)
    try {
      const respuesta = await fetch(`/api/clientes/${datos.cliente.id}/servicios`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ presupuestoId: datos.presupuestoVigente, servicioId: Number(servicioIdEfectivo), usuarioId: Number(usuarioId), horas: Number(horasNuevas) }),
      })
      const resultado = await respuesta.json()
      if (!respuesta.ok) throw new Error(resultado.error ?? 'No se pudo asignar al participante.')
      await onActualizado()
      cerrarAsignacion()
      setUsuarioId('')
      setHorasNuevas('')
    } catch (error) {
      setErrorAsignacion(error instanceof Error ? error.message : 'No se pudo guardar la asignación.')
    } finally { setGuardandoAsignacion(false) }
  }}>
    <header className={styles.asignacionHeader}><span className={styles.asignacionIcono}><UserPlus size={21} /></span><span><h2 id="titulo-asignacion-servicio">Añadir colaborador</h2><p>Asigna una persona y sus horas a la bolsa del servicio.</p></span><button type="button" onClick={cerrarAsignacion} aria-label="Cerrar"><X size={19} /></button></header>
    <div className={styles.asignacionContenido}>
      {servicios.length === 1 ? <div className={styles.servicioAutomatico}><span>Servicio</span><strong>{servicios[0].nombre}</strong><small>Seleccionado automáticamente porque este presupuesto tiene un solo servicio.</small></div> : <label className={styles.asignacionCampo}>Servicio<select required value={servicioId} onChange={(evento) => { setServicioId(evento.target.value); setUsuarioId(''); setBuscarColaborador('') }}><option value="">Selecciona un servicio</option>{servicios.map((servicio) => <option key={servicio.id} value={servicio.id}>{servicio.nombre}</option>)}</select></label>}
      <div className={styles.asignacionCampo}><label htmlFor="buscar-colaborador-servicio">Colaborador</label><div className={styles.colaboradorCombo}>
        <div className={styles.colaboradorEntrada}><Search size={18} aria-hidden="true" /><input id="buscar-colaborador-servicio" type="text" role="combobox" aria-expanded={comboAbierto} aria-controls="opciones-colaboradores-servicio" aria-autocomplete="list" value={comboAbierto ? buscarColaborador : colaboradorElegido?.nombre ?? ''} onFocus={() => { setComboAbierto(true); setBuscarColaborador('') }} onChange={(evento) => { setBuscarColaborador(evento.target.value); setUsuarioId(''); setComboAbierto(true) }} onKeyDown={(evento) => { if (evento.key === 'Escape') { evento.stopPropagation(); setComboAbierto(false) } else if (evento.key === 'Enter' && comboAbierto && candidatosVisibles[0]) { evento.preventDefault(); setUsuarioId(String(candidatosVisibles[0].id)); setComboAbierto(false); setBuscarColaborador('') } }} placeholder="Buscar por nombre, área, cargo o trainee…" /><button type="button" aria-label="Mostrar colaboradores" onClick={() => { setComboAbierto((valor) => !valor); setBuscarColaborador('') }}><ChevronDown size={18} /></button></div>
        {comboAbierto && <div id="opciones-colaboradores-servicio" role="listbox" className={styles.colaboradorOpciones}>{candidatosVisibles.length ? candidatosVisibles.map((persona) => <button type="button" role="option" aria-selected={usuarioId === String(persona.id)} key={persona.id} onClick={() => { setUsuarioId(String(persona.id)); setComboAbierto(false); setBuscarColaborador('') }}><strong>{persona.nombre}</strong><small>{[persona.area, persona.cargo, persona.esTrainee ? 'Trainee' : null].filter(Boolean).join(' · ')}</small></button>) : <p>No se encontraron colaboradores.</p>}</div>}
      </div></div>
      <label className={styles.asignacionCampo}>Horas a desempeñar<input required type="number" min="0.01" max={disponibles || undefined} step="0.01" value={horasNuevas} onChange={(evento) => setHorasNuevas(evento.target.value)} placeholder="Ej. 8" /></label>
      <p className={styles.asignacionDisponibles}>{servicioElegido ? `${horas(disponibles)} disponibles en esta bolsa` : 'Elige un servicio para ver sus horas disponibles.'}</p>
      {errorAsignacion && <p role="alert" className="text-sm text-rose-300">{errorAsignacion}</p>}
    </div>
    <footer className={styles.asignacionFooter}><button type="button" onClick={cerrarAsignacion}>Cancelar</button><button type="submit" disabled={guardandoAsignacion || !servicioElegido || !usuarioId || disponibles <= 0 || !candidatos.length}>{guardandoAsignacion ? 'Guardando…' : 'Asignar colaborador'}</button></footer>
  </form></div>, document.body)

  if (vistaMovil) {
    const integrantes = new Set(servicios.flatMap((servicio) =>
      (porServicio.get(servicio.id) ?? []).filter((persona) => !persona.sinRepartir).map((persona) => persona.clave)
    )).size
    return <div className={styles.serviciosMoviles}>
      <section className={styles.tarjetaServicio}>
        <CabeceraPanel icono={<Layers3 size={22} />} titulo="Servicios y bolsas de horas"
          descripcion={servicios.length + ' servicios · bolsas, integrantes y consumo'} />
        <dl className={styles.indicadoresServicios}>
          <div><Layers3 size={18} /><dt>Servicios</dt><dd>{servicios.length}</dd></div>
          <div><UsersRound size={18} /><dt>Integrantes</dt><dd>{integrantes}</dd></div>
          <div><Clock size={18} /><dt>Horas propuestas</dt><dd>{horas(datos.indicadores.horasPropuestas)}</dd></div>
        </dl>
        {datos.permisos.puedeGestionar && datos.presupuestoVigente && <button type="button" onClick={abrirAsignacion} className="m-3 rounded-lg border border-violet-500/40 px-3 py-2 text-xs font-semibold text-violet-300">+ Añadir participante</button>}
        {formularioAsignacion}
      </section>
      {!servicios.length && <p className="text-sm text-muted-foreground">Este presupuesto no contiene bolsas individuales.</p>}
      {servicios.map((servicio, indice) => {
        const personas = porServicio.get(servicio.id) ?? []
        const repartidas = total(servicio)
        const diferencia = servicio.horas - repartidas
        return <details className={styles.tarjetaServicio} key={servicio.id} open={indice === 0}>
          <summary>
            <span className={styles.iconoServicio} data-color={indice % 3}><FileSpreadsheet size={20} /></span>
            <span><strong>{servicio.nombre}</strong><small>{servicio.activo ? 'Bolsa activa' : 'Sin bolsa activa'}</small></span>
            <ChevronDown className={styles.flechaServicio} size={17} aria-hidden="true" />
          </summary>
          <div className={styles.cuerpoServicio}>
            <div className={styles.detalleServicio}>
              <div>
                <h4><UsersRound size={15} /> Integrantes ({personas.filter((persona) => !persona.sinRepartir).length})</h4>
                {personas.length ? <ul>{personas.map((persona) => (
                  <li key={persona.clave} data-pendiente={persona.sinRepartir}>
                    <i aria-hidden="true" /><span>{persona.nombre}{persona.sinRepartir ? ' · sin identificar' : ''}</span><strong>{horas(persona.horas)}</strong>
                  </li>
                ))}</ul> : <p>Sin integrantes declarados.</p>}
              </div>
              <dl>
                <dt>Bolsa</dt><dd>{horas(servicio.horas)}</dd>
                <dt>Repartidas</dt><dd>{horas(repartidas)}</dd>
                <dt>Registradas</dt><dd>{servicio.consumo === 'sin_imputar' ? '—' : horas(servicio.registrado)}</dd>
                {servicio.saldo !== null && <><dt>Saldo</dt><dd>{horas(servicio.saldo)}</dd></>}
              </dl>
            </div>
            {(!servicio.activo || Math.abs(diferencia) > 0.01) && <div className={styles.avisoServicio}>
              {!servicio.activo && <p>Bolsa no activa. Sus horas aún no cuentan como contratadas.</p>}
              {diferencia > 0.01 && <p>{horas(diferencia)} aún sin distribuir.</p>}
              {diferencia < -0.01 && <p>{horas(-diferencia)} distribuidas por encima de la bolsa.</p>}
            </div>}
          </div>
        </details>
      })}
      {consolidados.length > 0 && <details className={styles.tarjetaServicio}>
        <summary>
          <span className={styles.iconoServicio}><FileSpreadsheet size={19} /></span>
          <span><strong>Consolidados de referencia</strong><small>No generan bolsas adicionales</small></span>
          <span className={styles.totalServicio}>{horas(totalConsolidado)} <ChevronDown className={styles.flechaServicio} size={15} /></span>
        </summary>
        <ul className={styles.consolidadosMoviles}>{consolidados.map((servicio) => (
          <li key={servicio.id}><span>{servicio.nombre}</span><strong>{horas(servicio.horas)}</strong></li>
        ))}</ul>
      </details>}
    </div>
  }

  return <div className="space-y-3">
    <section className={`${PANEL} min-w-0 overflow-hidden`}>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
        <div className="flex items-center gap-2.5">
          <UsersRound size={19} className="text-violet-300" />
          <div>
            <h3 className="text-[13px] font-semibold text-[#e8e9f3]">Servicios y bolsas de horas</h3>
            <p className="text-[10px] text-[#9aa2b8]">{servicios.length} {servicios.length === 1 ? 'bolsa' : 'bolsas'} · integrantes, horas distribuidas y consumo</p>
          </div>
        </div>
        {datos.permisos.puedeGestionar && datos.presupuestoVigente && <button type="button" onClick={abrirAsignacion} className="rounded-lg border border-violet-500/40 px-3 py-2 text-xs font-semibold text-violet-300 hover:bg-violet-500/10">+ Añadir participante</button>}
      </div>
      {formularioAsignacion}
      {/* Todo el detalle relevante se muestra sin clics adicionales. */}
      <div className="space-y-2 p-3">
        {servicios.length === 0 && <p className="px-2 py-5 text-xs text-[#9aa2b8]">Este presupuesto no contiene servicios con bolsas individuales.</p>}
        {servicios.map((servicio, index) => {
          const personas = porServicio.get(servicio.id) ?? []
          const repartidas = total(servicio)
          const sinResolver = personas.filter(p => p.sinRepartir).reduce((n, p) => n + p.horas, 0)
          const diferencia = servicio.horas - repartidas
          const tono = index % 3 === 0 ? 'bg-violet-500/20 text-violet-300' : index % 3 === 1 ? 'bg-blue-500/20 text-blue-300' : 'bg-emerald-500/20 text-emerald-300'
          return (
            <article key={servicio.id} className="overflow-hidden rounded-xl border border-border/80 bg-secondary/25">
              <div className="grid grid-cols-1 items-center gap-3 px-3 py-3 lg:grid-cols-[minmax(180px,1.05fr)_minmax(215px,1.35fr)_minmax(270px,1fr)] lg:gap-4">
                {/* Nombre completo con espacio suficiente, sin ocultar a los integrantes. */}
                <div className="flex min-w-0 items-center gap-3">
                  <span className={`flex size-10 shrink-0 items-center justify-center rounded-xl ${tono}`}><FileSpreadsheet size={19} /></span>
                  <div className="min-w-0">
                    <h4 className="line-clamp-2 text-[11px] font-semibold leading-snug text-[#e8e9f3]" title={servicio.nombre}>{servicio.nombre}</h4>
                    <p className="mt-1 text-[10px] text-muted-foreground">{servicio.activo ? 'Bolsa activa' : 'Bolsa no activa'}</p>
                    <span className="mt-1 inline-flex rounded-md border border-border/70 bg-muted/30 px-2 py-0.5 text-[9px] text-[#aeb7cb]">{personas.length} {personas.length === 1 ? 'integrante/asignación' : 'integrantes/asignaciones'}</span>
                  </div>
                </div>
                {/* Estilo del importador: nombres y asignaciones VISIBLE en la tarjeta. */}
                <div className="min-w-0 border-t border-border/50 pt-2 lg:border-l lg:border-t-0 lg:py-0 lg:pl-4">
                  <p className="mb-1.5 text-[9px] font-medium text-[#98a2b9]">Integrantes y horas repartidas</p>
                  {personas.length === 0 ? (
                    <p className="text-[10px] text-amber-300">Sin integrantes declarados en el Excel</p>
                  ) : (
                    <ul className="space-y-1">
                      {personas.map(persona => (
                        <li key={persona.clave} className="flex min-w-0 items-start justify-between gap-2 text-[10px] leading-snug" title={persona.nombre}>
                          <span className={`flex min-w-0 items-start gap-1.5 ${persona.sinRepartir ? 'text-amber-300' : 'text-[#cbd2e0]'}`}>
                            <span className={`mt-1 size-1.5 shrink-0 rounded-full ${persona.sinRepartir ? 'bg-amber-400' : 'bg-emerald-400'}`} />
                            <span className="min-w-0 break-words">{persona.nombre}{persona.sinRepartir ? ' · sin identificar' : ''}</span>
                          </span>
                          <strong className={`shrink-0 whitespace-nowrap font-semibold tabular-nums ${persona.sinRepartir ? 'text-amber-300' : 'text-[#ebedf7]'}`}>{horas(persona.horas)}</strong>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <div className="min-w-0 border-t border-border/50 pt-2 lg:border-l lg:border-t-0 lg:py-0 lg:pl-4">
                  <div className="grid grid-cols-2 gap-2 text-[11px] sm:grid-cols-4">
                    <div><span className="block text-muted-foreground">Bolsa</span><strong className="mt-1 block whitespace-nowrap text-[11px] tabular-nums">{horas(servicio.horas)}</strong></div>
                    <div><span className="block text-muted-foreground">Repartidas</span><strong className="mt-1 block whitespace-nowrap text-[11px] tabular-nums">{horas(repartidas)}</strong></div>
                    <div><span className="block text-muted-foreground">Registradas</span><strong className="mt-1 block whitespace-nowrap text-[11px] tabular-nums">{servicio.consumo === 'sin_imputar' ? '—' : horas(servicio.registrado)}</strong></div>
                    <div><span className="block text-muted-foreground">Saldo</span><strong className={`mt-1 block whitespace-nowrap text-[11px] tabular-nums ${servicio.saldo === null ? 'text-amber-300' : servicio.saldo < 0 ? 'text-rose-300' : 'text-emerald-300'}`}>{servicio.saldo === null ? '—' : horas(servicio.saldo)}</strong></div>
                  </div>
                  <div className="mt-2">
                    {servicio.consumo === 'sin_imputar' ? <span className="text-[9px] text-muted-foreground">Consumo sin imputación por servicio</span> : <BarraProgreso total={servicio.horas} consumidas={servicio.registrado} />}
                  </div>
                </div>
              </div>
              {(!servicio.activo || sinResolver > 0 || Math.abs(diferencia) > 0.01) && (
                <div className="flex flex-wrap gap-x-4 gap-y-1 border-t border-border/60 bg-amber-500/[0.035] px-4 py-2 text-[10px]">
                  {!servicio.activo && <span className="text-amber-300">Bolsa no activa; no cuenta como horas contratadas.</span>}
                  {sinResolver > 0 && <span className="text-amber-300">{horas(sinResolver)} pendientes de identificar o asignar.</span>}
                  {diferencia > 0.01 && <span className="text-amber-300">{horas(diferencia)} de bolsa aún sin distribuir.</span>}
                  {diferencia < -0.01 && <span className="text-rose-300">{horas(-diferencia)} distribuidas por encima de la bolsa.</span>}
                </div>
              )}
            </article>
          )
        })}
      </div>
    </section>

    {datos.servicios.some(s => s.origen === 'CONSOLIDADO') && <section className={`${PANEL} min-w-0 overflow-hidden`}>
      <button type="button" onClick={() => setMostrarConsolidados(valor => !valor)} aria-expanded={mostrarConsolidados}
        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-white/[0.025]">
        <span className="flex items-center gap-2 text-xs font-semibold text-[#e8e9f3]">
          <FileSpreadsheet size={17} className="text-violet-300" /> Consolidados de referencia
          <span className="hidden font-normal text-[10px] text-muted-foreground sm:inline">· no generan bolsas adicionales</span>
        </span>
        <span className="ml-auto shrink-0 text-[11px] font-semibold tabular-nums text-[#e9e6f5]">Total: {horas(totalConsolidado)}</span>
        <span className="shrink-0 text-[11px] text-violet-300">{mostrarConsolidados ? 'Ocultar ▴' : 'Mostrar ▾'}</span>
      </button>
      {mostrarConsolidados && <ul className="divide-y divide-border border-t border-border">
        {datos.servicios.filter(s => s.origen === 'CONSOLIDADO').map(s =>
          <li key={s.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-[11px]">
            <span className="min-w-0 truncate" title={s.nombre}>{s.nombre}</span>
            <strong className="shrink-0 tabular-nums">{horas(s.horas)}</strong>
          </li>
        )}
        <li className="flex items-center justify-between gap-3 border-t border-violet-500/25 bg-violet-500/[0.06] px-4 py-3 text-[11px]">
          <span className="font-semibold text-[#e8e9f3]">Total consolidado de referencia</span>
          <strong className="tabular-nums text-[#e8e9f3]">{horas(totalConsolidado)}</strong>
        </li>
        <li className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-[10px] text-[#aab2c4]">
          <span>Total de bolsas individuales: <strong className="text-[#e5e7ef]">{horas(totalBolsas)}</strong></span>
          {Math.abs(diferenciaConsolidacion) <= 0.01
            ? <span className="text-emerald-300">Los totales coinciden.</span>
            : <span className="text-amber-300">Diferencia de referencia: {horas(Math.abs(diferenciaConsolidacion))}. Revisar el alcance de los consolidados en el Excel.</span>}
        </li>
      </ul>}
    </section>}
  </div>
}


function SelectorArea({

  candidatos,
  etiqueta = 'Asignar',

  disabled,

  onElegir,

}: {

  candidatos: Candidato[]
  etiqueta?: string

  disabled: boolean

  onElegir: (usuarioId: number) => void

}) {

  const [abierto, setAbierto] = useState(false)

  const [filtro, setFiltro] = useState('')

  const [pos, setPos] = useState<{ arriba: boolean; top: number; bottom: number; left: number }>({

    arriba: false,

    top: 0,

    bottom: 0,

    left: 0,

  })

  const boton = useRef<HTMLButtonElement>(null)

  const menu = useRef<HTMLDivElement>(null)



  const ALTO = 320

  const ANCHO = 288



  const calcular = useCallback(() => {

    const r = boton.current?.getBoundingClientRect()

    if (!r) return

    const espacioAbajo = window.innerHeight - r.bottom

    // Si no cabe abajo pero sí arriba, se abre arriba.

    const arriba = espacioAbajo < ALTO && r.top > espacioAbajo

    const left = Math.min(

      Math.max(8, r.left + r.width - Math.min(ANCHO, window.innerWidth - 16)),

      Math.max(8, window.innerWidth - ANCHO - 8)

    )

    setPos({ arriba, top: r.top, bottom: r.bottom, left })

  }, [])



  useEffect(() => {

    if (!abierto) return

    calcular()

    const cerrar = (e: PointerEvent) => {

      if (!boton.current?.contains(e.target as Node) && !menu.current?.contains(e.target as Node)) {

        setAbierto(false)

      }

    }

    const tecla = (e: KeyboardEvent) => {

      if (e.key === 'Escape') {

        setAbierto(false)

        boton.current?.focus()

      }

    }

    // Con scroll o cambio de tamaño la posición fija quedaría desfasada.

    const ocultar = (evento: Event) => {
      if (evento.target instanceof Node && menu.current?.contains(evento.target)) return
      setAbierto(false)
    }

    document.addEventListener('pointerdown', cerrar)

    document.addEventListener('keydown', tecla)

    window.addEventListener('scroll', ocultar, true)

    window.addEventListener('resize', ocultar)

    return () => {

      document.removeEventListener('pointerdown', cerrar)

      document.removeEventListener('keydown', tecla)

      window.removeEventListener('scroll', ocultar, true)

      window.removeEventListener('resize', ocultar)

    }

  }, [abierto, calcular])



  const q = filtro.trim().toLocaleLowerCase('es-PE')

  const lista = candidatos.filter((c) => !q || c.nombre.toLocaleLowerCase('es-PE').includes(q))



  if (disabled) {

    return (

      <span className="inline-flex items-center gap-1.5 text-[10px] text-amber-200/70">

        <Loader2 size={12} className="animate-spin" /> Asignando...

      </span>

    )

  }

  if (candidatos.length === 0) {

    return (

      <span className="text-[10px] text-amber-200/70" title="No hay personal activo en el área de este cliente.">

        Área vacía

      </span>

    )

  }



  return (

    <>

      <button

        ref={boton}

        type="button"

        aria-expanded={abierto}

        aria-haspopup="listbox"

        onClick={() => setAbierto((v) => !v)}

        className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-amber-200 transition hover:bg-amber-500/20"

      >

        <UserPlus size={13} /> {etiqueta}

      </button>

      {abierto &&

        createPortal(

          <div

            ref={menu}

            role="listbox"

            style={

              // Arriba: `bottom` a la altura del botón, para que el menú crezca

              // hacia arriba desde su borde. Abajo: `top` desde su borde inferior.

              pos.arriba

                ? { bottom: window.innerHeight - pos.top + 6, left: pos.left }

                : { top: pos.bottom + 6, left: pos.left }

            }

            className="fixed z-[100] w-[288px] max-w-[calc(100vw-16px)] rounded-xl border border-border bg-popover p-1.5 shadow-[0_16px_40px_#0009]"

          >

            <input

              autoFocus

              value={filtro}

              onChange={(e) => setFiltro(e.target.value)}

              placeholder="Buscar en el área..."

              className="mb-1 h-8 w-full rounded-lg border border-border bg-input px-2.5 text-xs text-[#e9e6f2] outline-none placeholder:text-[#7c7791] focus:border-primary"

            />

            <ul className="max-h-64 overflow-auto overscroll-contain">

              {lista.map((c) => (

                <li key={c.id}>

                  <button

                    type="button"

                    role="option"

                    aria-selected={false}

                    onClick={() => {

                      setAbierto(false)

                      setFiltro('')

                      onElegir(c.id)

                    }}

                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-[#ece9f5] hover:bg-secondary"

                  >

                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-secondary text-[10px] font-bold text-[#c4b5fd]">

                      {inicialesDe(c.nombre)}

                    </span>

                    <span className="min-w-0 flex-1">

                      <span className="block truncate">{c.nombre}</span>

                      <span className="block truncate text-[10px] text-[#8f8aa3]">

                        {c.cargo ?? 'Sin cargo'}

                        {c.yaAsignado ? ' · ya tiene horas' : ''}

                      </span>

                    </span>

                  </button>

                </li>

              ))}

              {lista.length === 0 && (

                <li className="px-2.5 py-3 text-center text-[10px] text-[#8f8aa3]">

                  Nadie del área coincide con «{filtro}».

                </li>

              )}

            </ul>

          </div>,

          document.body

        )}

    </>

  )

}



function PanelDesviaciones({ datos }: { datos: Gestion }) {

  if (datos.desviaciones.length === 0) {

    return (

      <section className={PANEL}>

        <CabeceraPanel icono={<AlertTriangle size={19} className="text-rose-400" />} titulo="Desviaciones y alertas" descripcion="Excesos reales por persona" />

        <div className="px-4 py-8 text-center">

          <CheckCircle2 size={20} className="mx-auto mb-1.5 text-emerald-500" />

          <p className="text-xs text-[#9aa2b8]">

            {datos.indicadores.horasRegistradas === 0

              ? 'Todavía no hay horas registradas que comparar con las asignadas.'

              : 'Sin desviaciones de horas registradas.'}

          </p>

        </div>

      </section>

    )

  }

  return (

    <section className={PANEL}>

      <CabeceraPanel icono={<AlertTriangle size={19} className="text-rose-400" />} titulo="Desviaciones y alertas" descripcion="Excesos reales por persona" />

      <div className="grid gap-2 p-3 sm:grid-cols-2">

        {datos.desviaciones.map((d) => (

          <div key={d.usuarioId ?? d.nombre} className="flex items-start gap-3 rounded-xl border border-border bg-secondary p-3">

            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-rose-500/15 text-rose-300"><AlertTriangle size={18} /></span>

            <div className="min-w-0 flex-1">

              <p className="text-xs font-semibold text-[#e8e8f2]">{d.nombre}</p>

              <p className="mt-1 text-[11px] text-[#a5aec2]">{d.detalle}</p>

              <p className="mt-2 text-xs font-semibold text-[#e5b8c7]">+{horas(d.desviacion)} · {Math.round(d.porcentaje)}%</p>

            </div>

          </div>

        ))}

      </div>

    </section>

  )

}
