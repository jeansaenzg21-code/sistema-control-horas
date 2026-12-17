'use client'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import Link from 'next/link'
import { MainLayout } from '@/components/main-layout'
import { DateRangeFilter } from '@/components/date-range-filter'
import { DashboardAdminVista } from './dashboard-admin-vista'
import { evaluarBolsaHoras } from '@/lib/bolsa-horas'
import { PANEL } from '@/components/cartera-ui'
import { cn } from '@/lib/utils'
import { formatoHoras } from '@/lib/utils'
import { useCartera } from '@/lib/use-cartera'
import { useAuth } from '@/lib/auth-context'
import { esAreaAnalizable } from '@/lib/areas-analisis'
import { opcionesApi } from '@/lib/api-cliente'
import { useQuery } from '@tanstack/react-query'
import {
  Clock, ShieldCheck, ListChecks, Users, Wallet, UserRound, BarChart3, Info,
  ChevronRight, AlertTriangle, ClipboardCheck, MessageSquareWarning, UserX, TrendingDown, Ban,
} from 'lucide-react'
type Area = { id: number; nombre: string; empresa_id?: number; empresa_nombre?: string }
type Usuario = { id: number; nombre: string; correo?: string | null; rol: string; area_id: number | null; area_nombre: string | null; activo: number | boolean; cargo?: string | null }
type FilaFacturableArea = { area_id?: number | null; area_nombre: string; registros?: number; horas?: number; pendientes?: number; horas_facturadas?: number; horas_no_facturadas?: number; horas_facturables?: number; horas_no_facturables?: number }
type Resumen = { por_area?: FilaFacturableArea[]; totales: { registros: number; horas: number; horas_facturadas: number; horas_no_facturadas: number }; por_usuario: Array<{ usuario_id: number; nombre: string; cargo: string | null; area_nombre: string; registros: number; horas: number; horas_facturadas?: number; horas_no_facturadas?: number; horas_facturables?: number; horas_no_facturables?: number }>; por_estado?: Array<{ estado: string; registros: number; horas: number }> }
type Aprobacion = { id: number; estado: string; usuario_nombre: string; usuario_id: number; revisado_por: number | null; revisado_en: string | null; area_nombre: string; area_id: number }
type Cumplimiento = {
  resumen: { cobertura: number; colaboradores: number; cumplen: number; cumplen_parcial: number; no_cumplen: number; dias_exigibles?: number; dias_reportados?: number }
  colaboradores?: Array<{ id: number; area_nombre: string; estado: string; exigibles: number; reportados: number }>
}
type Severidad = 'rojo' | 'ambar' | 'violeta'

const ROLES_COLABORADOR = ['personal', 'jefe_area']

/**
 * Deja el resumen solo con las áreas que sí se analizan y recalcula sus
 * totales. Los agregados globales del endpoint incluyen Dirección y Gerencia
 * (si tuvieran actividad), así que no sirven tal cual para el panel.
 */
function filtrarResumen(raw: Resumen | null, incluirTodas = false): Resumen | null {
  if (!raw) return null
  const porArea = (raw.por_area ?? []).filter((fila) => incluirTodas || esAreaAnalizable(fila.area_nombre))
  const porUsuario = raw.por_usuario.filter((fila) => incluirTodas || esAreaAnalizable(fila.area_nombre))
  if (!raw.por_area) return { ...raw, por_usuario: porUsuario }
  const numero = (valor: unknown) => Number(valor) || 0
  return {
    ...raw,
    por_area: porArea,
    por_usuario: porUsuario,
    totales: {
      registros: porArea.reduce((total, fila) => total + numero(fila.registros ?? 0), 0),
      horas: porArea.reduce((total, fila) => total + numero(fila.horas), 0),
      horas_facturadas: porArea.reduce((total, fila) => total + numero(fila.horas_facturadas), 0),
      horas_no_facturadas: porArea.reduce((total, fila) => total + numero(fila.horas_no_facturadas), 0),
    },
  }
}

function filtrarCumplimiento(raw: Cumplimiento | null, incluirTodas = false): Cumplimiento | null {
  if (!raw || !Array.isArray(raw.colaboradores)) return raw
  const colaboradores = raw.colaboradores.filter((fila) => incluirTodas || esAreaAnalizable(fila.area_nombre))
  const diasExigibles = colaboradores.reduce((total, fila) => total + Number(fila.exigibles ?? 0), 0)
  const diasReportados = colaboradores.reduce((total, fila) => total + Number(fila.reportados ?? 0), 0)
  return {
    ...raw,
    colaboradores,
    resumen: {
      ...raw.resumen,
      colaboradores: colaboradores.length,
      cumplen: colaboradores.filter((fila) => fila.estado === 'CUMPLE').length,
      cumplen_parcial: colaboradores.filter((fila) => fila.estado !== 'CUMPLE' && fila.estado !== 'NO_CUMPLE').length,
      no_cumplen: colaboradores.filter((fila) => fila.estado === 'NO_CUMPLE').length,
      dias_exigibles: diasExigibles,
      dias_reportados: diasReportados,
      cobertura: diasExigibles === 0 ? 100 : Math.round((diasReportados / diasExigibles) * 1000) / 10,
    },
  }
}

export function DashboardAdministrador() {
  const { usuarios, cargarUsuarios, usuario, empresaActiva, adminVistaGlobal } = useAuth()
  const todasLasAreas = usuario?.rol === 'admin'
  const global = usuario?.rol === 'admin' && adminVistaGlobal
  const carteraQuery = useCartera(global)
  const usuariosGlobales = useQuery<Usuario[]>({
    queryKey: ['dashboard-usuarios-globales', usuario?.id],
    enabled: Boolean(global && usuario),
    queryFn: async () => {
      const respuesta = await fetch('/api/usuarios?alcance=global', opcionesApi())
      if (!respuesta.ok) throw new Error('No se pudo cargar el personal de todas las empresas.')
      const filas = await respuesta.json() as Usuario[]
      return filas.map((fila) => ({ ...fila, rol: fila.rol.toLowerCase() }))
    },
  })
  const cartera = carteraQuery.data
  const [hasta, setHasta] = useState(() => new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Lima' }).format(new Date()))
  const [desde, setDesde] = useState(() => {
    const inicio = new Date(hasta + 'T00:00:00Z')
    inicio.setUTCDate(inicio.getUTCDate() - 29)
    return inicio.toISOString().slice(0, 10)
  })
  const [mostrarAreasSinActividad, setMostrarAreasSinActividad] = useState(false)
  const [ordenFacturacion, setOrdenFacturacion] = useState<'horas' | 'porcentaje'>('horas')
  useEffect(() => {
    if (usuarios.length === 0) void cargarUsuarios()
  }, [usuarios.length, cargarUsuarios])
  const dashboardQuery = useQuery({
    queryKey: ['dashboard-admin', global ? 'global' : empresaActiva?.id, usuario?.id, desde, hasta],
    enabled: Boolean(empresaActiva && usuario),
    queryFn: async () => {
      const qs = new URLSearchParams({ facturabilidad: 'registrada' })
      if (global) qs.set('alcance', 'global')
      if (desde && hasta) {
        qs.set('desde', desde)
        qs.set('hasta', hasta)
      }
      const mesF = (hasta || new Date().toISOString().slice(0, 10)).slice(5, 7)
      const anioF = (hasta || new Date().toISOString().slice(0, 10)).slice(0, 4)
      // El endpoint de cumplimiento trabaja dentro de un solo mes. Si el rango
      // seleccionado cruza de mes, se recorta al mes de la fecha final en lugar
      // de enviar un `desde` que el servidor rechaza.
      const mesCierre = (hasta || new Date().toISOString().slice(0, 10)).slice(0, 7)
      const desdeCumplimiento = desde && desde.slice(0, 7) === mesCierre ? desde : `${mesCierre}-01`
      const [a, r, rp, cu, ap] = await Promise.all([
        fetch(global ? '/api/areas?alcance=global' : '/api/areas', opcionesApi()).then((x) => x.ok ? x.json() : null),
        fetch(`/api/actividades/resumen?${qs}`, opcionesApi()).then((x) => x.ok ? x.json() : null),
        fetchPrevio(desde, hasta, global),
        fetch(`/api/cumplimiento?anio=${anioF}&mes=${mesF}&desde=${desdeCumplimiento}&hasta=${hasta}${global ? '&alcance=global' : ''}`, opcionesApi()).then((x) => x.ok ? x.json() : null),
        fetch(global ? '/api/aprobaciones?alcance=global' : '/api/aprobaciones', opcionesApi()).then((x) => x.ok ? x.json() : null),
      ])
      return { a, r, rp, cu, ap, incompleto: !r || !cu || !Array.isArray(a) || !Array.isArray(ap) }
    },
    staleTime: 60_000,
  })

  const datos = dashboardQuery.data
  const areas = useMemo<Area[]>(() => Array.isArray(datos?.a)
    ? datos.a.filter((area: Area) => todasLasAreas || esAreaAnalizable(area.nombre))
    : [], [datos, todasLasAreas])
  const resumen = useMemo(() => filtrarResumen((datos?.r ?? null) as Resumen | null, todasLasAreas), [datos, todasLasAreas])
  const resumenPrevio = useMemo(() => filtrarResumen((datos?.rp ?? null) as Resumen | null, todasLasAreas), [datos, todasLasAreas])
  const cumplimiento = useMemo(() => filtrarCumplimiento((datos?.cu ?? null) as Cumplimiento | null, todasLasAreas), [datos, todasLasAreas])
  const aprobaciones = useMemo<Aprobacion[]>(() => Array.isArray(datos?.ap)
    ? datos.ap.filter((fila: Aprobacion) => todasLasAreas || esAreaAnalizable(fila.area_nombre))
    : [], [datos, todasLasAreas])
  const cargando = dashboardQuery.isFetching || carteraQuery.isFetching
  const horasActual = resumen?.totales.horas ?? 0
  const horasPrevias = resumenPrevio?.totales.horas ?? 0
  const variacion = horasPrevias > 0 ? Math.round(((horasActual - horasPrevias) / horasPrevias) * 1000) / 10 : null
  const aprobadas = resumen?.por_estado?.find((e) => e.estado === 'APROBADA')?.registros ?? 0
  const pendientes = resumen?.por_estado?.find((e) => e.estado === 'PENDIENTE_APROBACION')?.registros ?? 0
  const observados = resumen?.por_estado?.find((e) => e.estado === 'CORRECCION_SOLICITADA')?.registros ?? 0
  const rechazadas = resumen?.por_estado?.find((e) => e.estado === 'RECHAZADA')?.registros ?? 0
  const enCurso = resumen?.por_estado?.find((e) => e.estado === 'EN_CURSO')?.registros ?? 0
  const totalEstado = aprobadas + pendientes + observados + rechazadas + enCurso
  const listaUsuarios: Usuario[] = (global ? usuariosGlobales.data ?? [] : usuarios)
    .map((persona) => ({ ...persona, area_nombre: persona.area_nombre ?? null }))
    .filter((persona) => todasLasAreas || esAreaAnalizable(persona.area_nombre))
  const idsColaboradores = useMemo(
    () => new Set((global ? usuariosGlobales.data ?? [] : usuarios)
      .filter((persona) => persona.activo
        && ROLES_COLABORADOR.includes(String(persona.rol).toLowerCase())
        && (todasLasAreas || esAreaAnalizable(persona.area_nombre)))
      .map((persona) => persona.id)),
    [usuarios, usuariosGlobales.data, global, todasLasAreas]
  )
  const usuariosUnicos = useMemo(
    () => new Set((resumen?.por_usuario ?? [])
      .filter((fila) => idsColaboradores.has(fila.usuario_id))
      .map((fila) => fila.usuario_id)),
    [resumen, idsColaboradores]
  )
  const totalColaboradores = idsColaboradores.size
  const sinRegistro = Math.max(0, totalColaboradores - usuariosUnicos.size)
  const clientes = useMemo(
    () => (cartera?.clientes ?? []).filter((cliente) => todasLasAreas || esAreaAnalizable(cliente.area_nombre)),
    [cartera, todasLasAreas]
  )
  const clientesActivos = clientes.filter((c) => c.estado !== 'PENDIENTE').length
  const clientesRiesgo = clientes.filter((c) => c.estado === 'EN_RIESGO' || c.horasExcedidas > 0).length
  const clientesSinBolsa = useMemo(
    () => clientes.filter((c) => c.horasContratadas === 0 && c.horasConsumidas > 0).length,
    [clientes]
  )
  const totalContratadas = useMemo(() => [...new Map(clientes.map((c) => [c.id, c.horasContratadas])).values()].reduce((a, b) => a + b, 0), [clientes])
  const totalConsumidas = useMemo(() => [...new Map(clientes.map((c) => [c.id, c.horasConsumidas])).values()].reduce((a, b) => a + b, 0), [clientes])
  const totalDisponibles = useMemo(() => [...new Map(clientes.map((c) => [c.id, c.horasDisponibles])).values()].reduce((a, b) => a + b, 0), [clientes])
  const pendientesTotal = useMemo(() => aprobaciones.filter((a) => a.estado === 'PENDIENTE_APROBACION').length, [aprobaciones])
  const observadosTotal = useMemo(() => aprobaciones.filter((a) => a.estado === 'CORRECCION_SOLICITADA').length, [aprobaciones])
  const bolsaPorArea = useMemo(() => {
    const m = new Map<number, { clientes: number; contratadas: number; consumidas: number; disponibles: number; excedidas: number; riesgo: number; sinBolsa: number }>()
    for (const c of clientes) {
      const actual = m.get(c.area_id) ?? { clientes: 0, contratadas: 0, consumidas: 0, disponibles: 0, excedidas: 0, riesgo: 0, sinBolsa: 0 }
      actual.clientes += 1
      actual.contratadas += c.horasContratadas
      actual.consumidas += c.horasConsumidas
      actual.disponibles += c.horasDisponibles
      actual.excedidas += Math.max(0, Number(c.horasExcedidas) || 0)
      if (c.estado === 'EN_RIESGO' || c.horasExcedidas > 0) actual.riesgo += 1
      if (c.horasContratadas === 0) actual.sinBolsa += 1
      m.set(c.area_id, actual)
    }
    return m
  }, [clientes])
  // Áreas de cartera: las que tienen cartera/riesgo/consumo primero; el resto queda disponible por paginación.
  const areasCartera = useMemo(() => {
    const base = areas.map((a) => {
      const b = bolsaPorArea.get(a.id)
      return { id: a.id, nombre: a.nombre, clientes: b?.clientes ?? 0, contratadas: b?.contratadas ?? 0, consumidas: b?.consumidas ?? 0, disponibles: b?.disponibles ?? 0, excedidas: b?.excedidas ?? 0, riesgo: b?.riesgo ?? 0, sinBolsa: b?.sinBolsa ?? 0 }
    }).concat([...bolsaPorArea].filter(([id]) => !areas.some((a) => a.id === id)).map(([id, b]) => ({ id, nombre: clientes.find((c) => c.area_id === id)?.area_nombre ?? `Área ${id}`, clientes: b.clientes, contratadas: b.contratadas, consumidas: b.consumidas, disponibles: b.disponibles, excedidas: b.excedidas, riesgo: b.riesgo, sinBolsa: b.sinBolsa })))
    return base
      .filter((a) => a.clientes > 0)
      .sort((a, b) =>
        b.excedidas - a.excedidas || b.riesgo - a.riesgo || b.sinBolsa - a.sinBolsa || b.consumidas - a.consumidas || b.clientes - a.clientes || a.nombre.localeCompare(b.nombre))
  }, [areas, bolsaPorArea, clientes])
  const pendientesPorArea = useMemo(() => {
    const m = new Map<number, number>()
    for (const a of resumen?.por_area ?? []) {
      if (a.area_id != null) m.set(a.area_id, Number(a.pendientes) || 0)
    }
    return m
  }, [resumen])
  const horasPorArea = useMemo(() => {
    const m = new Map<string, { horas: number; registros: number; personas: number }>()
    for (const usuario of resumen?.por_usuario ?? []) {
      const nombre = usuario.area_nombre?.trim() || 'Sin área'
      const actual = m.get(nombre) ?? { horas: 0, registros: 0, personas: 0 }
      actual.horas += Number(usuario.horas) || 0
      actual.registros += Number(usuario.registros) || 0
      actual.personas += 1
      m.set(nombre, actual)
    }
    const catalogo = new Map(areas.map((area) => [area.id, area]))
    const agregados = new Map<number, FilaFacturableArea>()
    for (const fila of resumen?.por_area ?? []) {
      if (fila.area_id == null) continue
      agregados.set(fila.area_id, fila)
      if (!catalogo.has(fila.area_id)) catalogo.set(fila.area_id, { id: fila.area_id, nombre: fila.area_nombre })
    }
    const porArea = [...catalogo.values()].map(({ id, nombre }) => {
      const agregado = agregados.get(id)
      const personas = m.get(nombre.trim())?.personas ?? 0
      const horas = Number(agregado?.horas ?? (resumen?.por_area ? 0 : m.get(nombre.trim())?.horas)) || 0
      const registros = Number(agregado?.registros ?? (resumen?.por_area ? 0 : m.get(nombre.trim())?.registros)) || 0
      return { id, nombre, horas, registros, personas }
    })
    const total = porArea.reduce((suma, area) => suma + area.horas, 0)
    return porArea.map((area) => ({
      ...area,
      porcentaje: total > 0 ? Math.round(area.horas / total * 100) : 0,
    })).sort((a, b) => b.horas - a.horas || a.nombre.localeCompare(b.nombre, 'es'))
  }, [resumen, areas])
  const horasPorAreaRelevantes = mostrarAreasSinActividad ? horasPorArea : horasPorArea.filter((area) =>
    area.horas > 0 || area.registros > 0 ||
    (area.id !== null && ((pendientesPorArea.get(area.id) ?? 0) > 0 || bolsaPorArea.has(area.id)))
  )
  // Totales empresariales: sobre TODAS las áreas del listado, no solo la página visible.
  const totalHorasAreas = horasActual
  const totalFacturables = Number(resumen?.totales.horas_facturadas ?? 0)
  const totalNoFacturables = Number(resumen?.totales.horas_no_facturadas ?? 0)
  const horasClasificadas = totalFacturables + totalNoFacturables
  const facturablePct = horasClasificadas > 0 ? 100 * totalFacturables / horasClasificadas : 0
  const horasDiferencia = Math.max(0, horasActual - horasClasificadas)
  const diferenciaClasificacion = Math.abs(horasActual - horasClasificadas) > 0.05
  // El desglose se obtiene exclusivamente de cifras clasificadas que realmente entregue el endpoint.
  // Nunca se prorratea el dato global entre las áreas por su participación horaria.
  const facturacionAreas = useMemo(() => {
    type Fila = { id: number | null; nombre: string; facturables: number; noFacturables: number; total: number; disponible: boolean }
    const mapa = new Map<string, Fila>()
    const key = (nombre: string) => nombre.trim().toLocaleLowerCase('es')
    for (const area of areas) mapa.set(key(area.nombre), { id: area.id, nombre: area.nombre, facturables: 0, noFacturables: 0, total: 0, disponible: false })
    const entradas = resumen?.por_area?.length ? resumen.por_area : resumen?.por_usuario ?? []
    for (const entry of entradas) {
      const nombre = entry.area_nombre?.trim() || 'Sin área'
      const clave = key(nombre)
      const actual = mapa.get(clave) ?? { id: null, nombre, facturables: 0, noFacturables: 0, total: 0, disponible: false }
      const f = entry.horas_facturadas ?? entry.horas_facturables
      const n = entry.horas_no_facturadas ?? entry.horas_no_facturables
      if (f !== undefined && n !== undefined && Number.isFinite(Number(f)) && Number.isFinite(Number(n))) {
        actual.facturables += Math.max(0, Number(f))
        actual.noFacturables += Math.max(0, Number(n))
        actual.disponible = true
      }
      actual.total += Math.max(0, Number(entry.horas ?? 0))
      mapa.set(clave, actual)
    }
    // El total visible procede del resumen horario real; nunca se convierte
    // automáticamente en facturable o no facturable.
    for (const area of horasPorArea) {
      const clave = key(area.nombre)
      const fila = mapa.get(clave) ?? { id: area.id, nombre: area.nombre, facturables: 0, noFacturables: 0, total: 0, disponible: false }
      fila.total = area.horas
      mapa.set(clave, fila)
    }
    const filas = [...mapa.values()]
    filas.sort((a,b) => {
      if (a.disponible !== b.disponible) return a.disponible ? -1 : 1
      if (!a.disponible && !b.disponible) return b.total - a.total || a.nombre.localeCompare(b.nombre)
      if (ordenFacturacion === 'porcentaje') {
        const pa = a.facturables + a.noFacturables ? a.facturables / (a.facturables + a.noFacturables) : 0
        const pb = b.facturables + b.noFacturables ? b.facturables / (b.facturables + b.noFacturables) : 0
        return pb - pa || b.facturables - a.facturables
      }
      return b.facturables - a.facturables || a.nombre.localeCompare(b.nombre)
    })
    return filas
  }, [areas, resumen, ordenFacturacion, horasPorArea])
  const detalleDisponible = facturacionAreas.some(a => a.disponible)
  const alertas = useMemo(() => {
    const list: Array<{ titulo: string; cantidad: number; severidad: Severidad; enlace: string; icono: ReactNode }> = []
    if (clientesRiesgo > 0) list.push({ titulo: 'Clientes en riesgo o excedidos', cantidad: clientesRiesgo, severidad: 'rojo', enlace: '/clientes', icono: <TrendingDown size={15} /> })
    if (clientesSinBolsa > 0) list.push({ titulo: 'Clientes gastando sin bolsa', cantidad: clientesSinBolsa, severidad: 'rojo', enlace: '/clientes', icono: <Ban size={15} /> })
    if (pendientesTotal > 0) list.push({ titulo: 'Aprobaciones pendientes', cantidad: pendientesTotal, severidad: 'ambar', enlace: '/aprobaciones', icono: <ClipboardCheck size={15} /> })
    if (observadosTotal > 0) list.push({ titulo: 'Registros con observaciones', cantidad: observadosTotal, severidad: 'ambar', enlace: '/aprobaciones', icono: <MessageSquareWarning size={15} /> })
    if (cumplimiento && cumplimiento.resumen.no_cumplen > 0) list.push({ titulo: 'Colaboradores que no cumplen la meta', cantidad: cumplimiento.resumen.no_cumplen, severidad: 'ambar', enlace: '/cumplimiento', icono: <AlertTriangle size={15} /> })
    if (sinRegistro > 0) list.push({ titulo: 'Colaboradores sin registros', cantidad: sinRegistro, severidad: 'violeta', enlace: '/cumplimiento', icono: <UserX size={15} /> })
    return list
  }, [clientesRiesgo, clientesSinBolsa, pendientesTotal, observadosTotal, cumplimiento, sinRegistro])
  const estadosRegistros = [
    { nombre: 'Aprobados', valor: aprobadas, color: '#34d399' },
    { nombre: 'Pendientes', valor: pendientes, color: '#fbbf24' },
    { nombre: 'Observados', valor: observados, color: '#38bdf8' },
    { nombre: 'Rechazados', valor: rechazadas, color: '#fb7185' },
    { nombre: 'En curso', valor: enCurso, color: '#a78bfa' },
  ]
  const pct = (v: number) => (totalEstado ? Math.round((v / totalEstado) * 100) : 0)
  const metricas = [
    { titulo: 'Horas registradas', valor: formatoHoras(horasActual), detalle: variacion === null ? `${resumen?.totales.registros ?? 0} registros` : `${variacion > 0 ? '+' : ''}${variacion}% vs. período anterior`, icono: Clock, tono: 'sky' },
    { titulo: 'Cobertura de cumplimiento', valor: cumplimiento ? `${cumplimiento.resumen.cobertura}%` : '—', detalle: cumplimiento ? `${cumplimiento.resumen.cumplen} de ${cumplimiento.resumen.colaboradores} cumplen` : 'Sin datos', icono: ShieldCheck, tono: 'emerald' },
    { titulo: 'Por aprobar', valor: String(pendientesTotal), detalle: 'Registros pendientes', icono: ListChecks, tono: 'amber' },
    { titulo: 'Clientes en cartera', valor: String(clientesActivos), detalle: `${clientesRiesgo} en riesgo`, icono: Users, tono: 'violet' },
    { titulo: 'Saldo de bolsas', valor: formatoHoras(totalDisponibles), detalle: `${formatoHoras(totalContratadas)} contratadas · ${formatoHoras(totalConsumidas)} consumidas`, icono: Wallet, tono: 'teal' },
    { titulo: 'Personal que registró', valor: `${usuariosUnicos.size}/${totalColaboradores}`, detalle: `${sinRegistro} sin registros`, icono: UserRound, tono: 'blue' },
  ] as const
  const gradientes: Record<string, string> = {
    sky: 'bg-sky-500/12 text-sky-400', emerald: 'bg-emerald-500/12 text-emerald-400',
    amber: 'bg-amber-500/12 text-amber-400', violet: 'bg-violet-500/12 text-violet-400',
    teal: 'bg-teal-500/12 text-teal-400', blue: 'bg-blue-500/12 text-blue-400',
  }
  if (usuario?.rol === 'admin' || usuario?.rol === 'socio') {
    const estados = [
      { nombre: 'En curso', valor: 0, color: '#61de90' },
      { nombre: 'Bolsa próxima a agotarse', valor: 0, color: '#fbbf24' },
      { nombre: 'En riesgo (exceso)', valor: 0, color: '#f83272' },
      { nombre: 'Sin presupuesto', valor: 0, color: '#aa77fa' },
    ]
    let presupuestos = 0
    for (const cliente of clientes) {
      if (cliente.estado === 'PENDIENTE') presupuestos += 1
      else if (cliente.estado === 'SIN_PRESUPUESTO') estados[3].valor += 1
      else if (cliente.estado === 'EN_RIESGO') estados[2].valor += 1
      else if (evaluarBolsaHoras(cliente.horasContratadas, cliente.horasConsumidas).estado !== 'normal') estados[1].valor += 1
      else estados[0].valor += 1
    }
    if (presupuestos) estados.push({ nombre: 'Por revisar', valor: presupuestos, color: '#7c6db1' })
    const divisiones = horasPorArea
    const horasPorEmpresa = [...new Map(areas.filter((area) => area.empresa_id != null).map((area) => [area.empresa_id!, area.empresa_nombre || `Empresa ${area.empresa_id}`])).entries()]
      .map(([id, nombre]) => ({ id, nombre, horas: horasPorArea.filter((area) => areas.some((division) => division.id === area.id && division.empresa_id === id)).reduce((total, area) => total + area.horas, 0) }))
      .sort((a, b) => b.horas - a.horas || a.nombre.localeCompare(b.nombre, 'es'))
    const usuariosConRegistro = listaUsuarios.filter((persona) => persona.activo &&
      ROLES_COLABORADOR.includes(persona.rol) && usuariosUnicos.has(persona.id)).length

    return <DashboardAdminVista
      desde={desde} hasta={hasta} onChange={(inicio, fin) => { setDesde(inicio); setHasta(fin) }}
      reintentar={() => { void dashboardQuery.refetch(); void carteraQuery.refetch(); if (global) void usuariosGlobales.refetch() }}
      cargando={cargando || (global && usuariosGlobales.isFetching)} listo={Boolean(datos && !datos.incompleto && cartera && (!global || usuariosGlobales.data))} error={carteraQuery.isError || dashboardQuery.isError || (global && usuariosGlobales.isError) || Boolean(dashboardQuery.data?.incompleto)}
      metricas={metricas.slice(0, 5).map((metrica, indice) => ({
        ...metrica,
        titulo: indice === 1 ? 'Cumplimiento' : metrica.titulo,
        valor: indice === 3 ? String(clientes.length) : metrica.valor,
        detalle: indice === 4 ? formatoHoras(totalContratadas) + ' contratadas' : metrica.detalle,
      }))}
      divisiones={divisiones.map((fila) => ({ ...fila, empresa_id: areas.find((area) => area.id === fila.id)?.empresa_id ?? null }))}
      empresas={horasPorEmpresa}
      integrantes={listaUsuarios.filter((persona) => persona.activo && ROLES_COLABORADOR.includes(persona.rol))}
      cartera={areasCartera} estados={estados}
      facturables={totalFacturables} noFacturables={totalNoFacturables}
      pendientes={pendientesTotal} sinRegistro={Math.max(0, totalColaboradores - usuariosConRegistro)}
      riesgo={clientesRiesgo} presupuestos={presupuestos}
    />
  }
  const superficie = `${PANEL} min-w-0 overflow-hidden`
  return (
    <MainLayout title="Panel de Administración" subtitle="Vista consolidada de toda la empresa: horas, cumplimiento, aprobaciones y cartera de clientes.">
      <main className={cn('space-y-2 pb-5 transition-opacity', cargando && 'opacity-65')} aria-busy={cargando}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] text-muted-foreground">{cargando ? 'Actualizando indicadores…' : 'Supervisión empresarial'}</span>
          <DateRangeFilter desde={desde} hasta={hasta} onChange={(d, h) => { setDesde(d); setHasta(h) }} />
        </div>
        <div className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-6">
          {metricas.map((m) => {
            const Icono = m.icono
            return <div key={m.titulo} className="min-w-0 rounded-xl border border-border/70 bg-card/70 px-3 py-2.5">
              <div className="mb-1.5 flex items-center gap-2">
                <span className={cn('flex size-7 shrink-0 items-center justify-center rounded-lg',gradientes[m.tono])}><Icono size={15}/></span>
                <span className="min-w-0 text-[10px] font-medium leading-tight text-muted-foreground">{m.titulo}</span>
              </div>
              <p className="truncate text-lg font-semibold tracking-tight tabular-nums" title={m.valor}>{m.valor}</p>
              <p className="mt-0.5 truncate text-[10px] text-muted-foreground" title={m.detalle}>{m.detalle}</p>
            </div>
          })}
        </div>
        {/* Dos prioridades empresariales, accesibles sin atravesar todo el dashboard. */}
        <div className="grid items-stretch gap-3 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.08fr)]">
          <section className={`${superficie} flex min-h-0 flex-col`}>
            <div className="flex items-center justify-between gap-2 border-b border-border/50 px-3 py-2.5">
              <div className="min-w-0">
                <h2 className="flex items-center gap-2 text-[13px] font-semibold"><Wallet size={16} className="text-violet-400"/> Cartera por división</h2>
                <p className="text-[10px] text-muted-foreground">Contratos, consumo, saldo y desvíos · {areasCartera.length} áreas</p>
              </div>
              <Link href="/clientes" className="shrink-0 rounded-md border border-border px-2 py-1 text-[10px] text-violet-300 hover:bg-muted/30">Ver cartera <ChevronRight size={12} className="inline"/></Link>
            </div>
              <div className="grid grid-cols-[minmax(0,1.45fr)_4.2rem_4.4rem_4.3rem_4.2rem] items-center gap-2 border-b border-border/40 bg-muted/15 px-3 py-2 text-[10px] font-medium text-muted-foreground">
                <span>División / clientes</span><span className="text-center">Contrato</span><span className="text-center">Consumo</span><span className="text-center">Saldo</span><span className="text-center">Desvío</span>
              </div>
                  <div className="max-h-[224px] min-h-0 flex-1 overflow-y-auto overscroll-contain [scrollbar-color:rgba(139,92,246,.35)_transparent] [scrollbar-width:thin]" role="region" aria-label="Cartera completa por división" tabIndex={0}>
                {areasCartera.map(a => {
                  const hayExceso = a.excedidas > 0
                  return <div key={a.id} className="grid min-h-[44px] grid-cols-[minmax(0,1.45fr)_4.2rem_4.4rem_4.3rem_4.2rem] items-center gap-2 border-b border-border/30 px-3 py-1.5 text-[10px] last:border-0 hover:bg-muted/20">
                    <div className="min-w-0"><div className="truncate font-semibold text-[11px]" title={a.nombre}>{a.nombre}</div><div className="mt-0.5 truncate text-[9px] text-muted-foreground">{a.clientes} clientes · <span className={a.riesgo?'text-rose-300':''}>{a.riesgo} en riesgo</span>{a.sinBolsa ? ` · ${a.sinBolsa} sin bolsa` : ''}</div></div>
                    <span className="text-center tabular-nums" title="Horas contratadas">{a.clientes ? formatoHoras(a.contratadas) : '—'}</span>
                    <span className="text-center tabular-nums" title="Horas consumidas">{a.clientes ? formatoHoras(a.consumidas) : '—'}</span>
                    <span className="text-center tabular-nums text-emerald-300" title="Saldo disponible">{a.clientes ? formatoHoras(a.disponibles) : '—'}</span>
                    <span className={cn('text-center font-semibold tabular-nums', hayExceso?'text-rose-300':'text-muted-foreground')} title="Horas excedidas acumuladas por registros de cartera">{hayExceso ? `+${formatoHoras(a.excedidas)}` : '—'}</span>
                  </div>
                })}
                {areasCartera.length === 0 && <p className="px-3 py-6 text-center text-xs text-muted-foreground">Sin cartera registrada.</p>}
              </div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/50 px-3 py-2 text-[10px]">
              <span className="text-muted-foreground">{clientes.length} clientes · {clientesRiesgo} en riesgo · {clientesSinBolsa} sin bolsa</span>
              <span className="font-medium tabular-nums text-foreground">Saldo: {formatoHoras(totalDisponibles)}</span>
            </div>
          </section>
          <section className={`${superficie} flex min-h-0 flex-col`}>
            <div className="flex items-center justify-between gap-2 border-b border-border/50 px-3 py-2.5">
              <div className="min-w-0">
                <h2 className="flex items-center gap-2 text-[13px] font-semibold"><BarChart3 size={16} className="text-violet-400"/> Facturabilidad por división</h2>
                <p className="text-[10px] text-muted-foreground">Clasificación del tiempo · {facturacionAreas.length} divisiones</p>
              </div>
              <div className="flex shrink-0 rounded-lg bg-muted/40 p-0.5 text-[10px]" aria-label="Ordenar facturabilidad">
                <button type="button" onClick={() => setOrdenFacturacion('horas')} aria-pressed={ordenFacturacion==='horas'} className={cn('rounded-md px-2 py-1 transition-colors', ordenFacturacion==='horas'?'bg-violet-500/20 text-violet-200':'text-muted-foreground hover:text-foreground')}>Horas</button>
                <button type="button" disabled={!detalleDisponible} onClick={() => setOrdenFacturacion('porcentaje')} aria-pressed={ordenFacturacion==='porcentaje'} className={cn('rounded-md px-2 py-1 transition-colors disabled:opacity-40', ordenFacturacion==='porcentaje'?'bg-violet-500/20 text-violet-200':'text-muted-foreground hover:text-foreground')}>%</button>
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 border-b border-border/40 px-3 py-2">
              <div className="flex items-baseline gap-2"><strong className="text-lg tabular-nums">{horasClasificadas > 0 ? `${facturablePct.toFixed(1)}%` : '—'}</strong><span className="text-[10px] text-muted-foreground">facturable de {formatoHoras(horasClasificadas)} clasificadas</span></div>
              <div className="flex items-center gap-2 text-[10px] text-muted-foreground"><span><b className="text-emerald-400">●</b> Facturables</span><span><b className="text-amber-400">●</b> No facturables</span></div>
            </div>
              {!detalleDisponible && <div className="flex items-center gap-1.5 border-b border-amber-400/15 bg-amber-500/5 px-3 py-1.5 text-[10px] text-amber-200"><Info size={12} className="shrink-0"/> La API no proporciona el desglose facturable por división. Se muestran las divisiones sin estimar porcentajes.</div>}
              <div className="grid grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_4rem] gap-2 border-b border-border/40 bg-muted/15 px-3 py-1.5 text-[10px] text-muted-foreground">
                <span>División</span><span>Facturable / no facturable</span><span className="text-right">% fact.</span>
              </div>
              <div className="max-h-[224px] min-h-0 flex-1 overflow-y-auto overscroll-contain [scrollbar-color:rgba(139,92,246,.35)_transparent] [scrollbar-width:thin]" role="region" aria-label="Facturabilidad de todas las divisiones" tabIndex={0}>
                {facturacionAreas.map(a => {
                  const clasificadas = a.facturables + a.noFacturables
                  const porcentaje = clasificadas > 0 ? a.facturables / clasificadas * 100 : 0
                  return <div key={a.id ?? a.nombre} className="grid min-h-[42px] grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_4rem] items-center gap-2 border-b border-border/30 px-3 py-1.5 text-[11px] last:border-0 hover:bg-muted/20">
                    <div className="min-w-0"><div className="truncate font-medium" title={a.nombre}>{a.nombre}</div><div className="mt-0.5 text-[9px] text-muted-foreground">{a.disponible ? `${formatoHoras(a.facturables)} / ${formatoHoras(a.noFacturables)}` : `${formatoHoras(a.total)} registradas`}</div></div>
                    {a.disponible && clasificadas > 0 ? <div className="flex h-2 overflow-hidden rounded-full bg-muted" title={`${formatoHoras(a.facturables)} facturables / ${formatoHoras(a.noFacturables)} no facturables`}><div className="bg-emerald-500" style={{width:`${porcentaje}%`}}/><div className="flex-1 bg-amber-500"/></div> : <span className="text-[10px] text-muted-foreground">Sin desglose</span>}
                    <span className="text-right font-semibold tabular-nums">{a.disponible && clasificadas > 0 ? `${porcentaje.toFixed(0)}%` : '—'}</span>
                  </div>
                })}
              </div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/50 px-3 py-2 text-[10px]">
              <span className="text-muted-foreground">{formatoHoras(totalFacturables)} fact. · {formatoHoras(totalNoFacturables)} no fact.</span>
              {diferenciaClasificacion && <span className="text-amber-300" title="Horas de registros con facturación por definir">{formatoHoras(horasDiferencia)} por conciliar</span>}
            </div>
          </section>
        </div>
        {/* Supervisión secundaria: volumen operativo y situaciones por resolver. */}
        <div className="grid items-stretch gap-2 xl:grid-cols-[minmax(0,1.45fr)_minmax(310px,1fr)]">
          <section className={`${superficie} flex min-h-0 flex-col`}>
            <div className="flex items-center justify-between gap-2 border-b border-border/50 px-3 py-2.5">
              <div><h2 className="flex items-center gap-2 text-[13px] font-semibold"><BarChart3 size={15} className="text-violet-400"/> Actividad por áreas</h2><p className="text-[10px] text-muted-foreground">Participación en el tiempo registrado y pendientes de aprobación del período</p></div>
              <button type="button" onClick={() => setMostrarAreasSinActividad(v=>!v)} className="shrink-0 rounded-md border border-border px-2 py-1 text-[10px] text-muted-foreground hover:text-foreground">{mostrarAreasSinActividad ? 'Solo relevantes' : 'Todas las áreas'}</button>
            </div>
            <div className="grid grid-cols-[minmax(0,1.4fr)_5.7rem_minmax(0,1fr)_3rem] gap-2 border-b border-border/40 bg-muted/15 px-3 py-2 text-[10px] text-muted-foreground"><span>Área</span><span className="text-right">Horas</span><span>Participación</span><span className="text-right">Pend.</span></div>
            <div className="min-h-0 flex-1 max-h-[220px] overflow-y-auto overscroll-contain [scrollbar-color:rgba(139,92,246,.35)_transparent] [scrollbar-width:thin]" role="region" aria-label="Actividad en todas las áreas">
              {horasPorAreaRelevantes.map(a => {
                const pendientes = a.id == null ? 0 : pendientesPorArea.get(a.id) ?? 0
                return <div key={a.id ?? a.nombre} className="grid min-h-[35px] grid-cols-[minmax(0,1.4fr)_5.7rem_minmax(0,1fr)_3rem] items-center gap-2 border-b border-border/30 px-3 py-1.5 text-[11px] last:border-0 hover:bg-muted/20">
                  <span className="truncate font-medium" title={a.nombre}>{a.nombre}</span><span className="text-right tabular-nums">{formatoHoras(a.horas)}</span>
                  <div className="flex min-w-0 items-center gap-1.5"><div className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-violet-500" style={{width:`${Math.max(0,Math.min(100,a.porcentaje))}%`}}/></div><span className="w-6 text-right text-[10px] text-muted-foreground">{a.porcentaje}%</span></div>
                  <span className={cn('text-right font-medium tabular-nums',pendientes>0?'text-amber-300':'text-muted-foreground')}>{pendientes}</span>
                </div>
              })}
              {!horasPorArea.length && <p className="px-3 py-6 text-center text-xs text-muted-foreground">Sin actividad para el período.</p>}
            </div>
            <div className="flex justify-between border-t border-border/50 px-3 py-2 text-[11px] font-semibold"><span>Total empresa</span><span className="tabular-nums">{formatoHoras(totalHorasAreas)} · {pendientes} pendientes</span></div>
          </section>
          <section className={`${superficie} flex min-h-0 flex-col`}>
            <div className="border-b border-border/50 px-3 py-2.5"><h2 className="flex items-center gap-2 text-[13px] font-semibold"><AlertTriangle size={15} className="text-amber-400"/> Alertas prioritarias</h2><p className="text-[10px] text-muted-foreground">Situaciones que requieren atención</p></div>
            <div className="min-h-0 flex-1 overflow-y-auto px-3 py-1">{alertas.length ? alertas.map(a => <Link href={a.enlace} key={a.titulo} className="flex min-h-[35px] items-center gap-2 border-b border-border/35 py-1 text-[11px] last:border-0 hover:bg-muted/20"><span className={cn('size-1.5 shrink-0 rounded-full',a.severidad==='rojo'?'bg-rose-400':a.severidad==='ambar'?'bg-amber-400':'bg-violet-400')}/><span className="min-w-0 flex-1">{a.titulo}</span><strong className="tabular-nums">{a.cantidad}</strong><ChevronRight size={12} className="text-muted-foreground"/></Link>) : <p className="py-5 text-center text-xs text-muted-foreground">Sin alertas pendientes.</p>}</div>
          </section>
        </div>
        <section className={superficie}>
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/50 px-3 py-2.5"><h2 className="flex items-center gap-2 text-[13px] font-semibold"><ListChecks size={15} className="text-violet-400"/> Estado de registros</h2><span className="text-[10px] text-muted-foreground">{totalEstado} registros · período seleccionado</span></div>
          <div className="grid gap-3 px-3 py-3 sm:grid-cols-2 xl:grid-cols-5">{estadosRegistros.map(e => <div key={e.nombre} className="min-w-0"><div className="mb-1.5 flex justify-between gap-2 text-[11px]"><span className="text-muted-foreground">{e.nombre}</span><span className="tabular-nums">{e.valor} · {pct(e.valor)}%</span></div><div className="h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full" style={{width:`${pct(e.valor)}%`,backgroundColor:e.color}}/></div></div>)}</div>
        </section>
      </main>
    </MainLayout>
  )
}
async function fetchPrevio(desde: string, hasta: string, global = false) {
  if (!desde || !hasta) return null
  const d = new Date(`${desde}T00:00:00`)
  const hh = new Date(`${hasta}T00:00:00`)
  if (Number.isNaN(d.getTime()) || Number.isNaN(hh.getTime()) || hh < d) return null
  const dias = Math.round((hh.getTime() - d.getTime()) / 86_400_000) + 1
  const fin = new Date(d); fin.setDate(fin.getDate() - 1)
  const ini = new Date(fin); ini.setDate(ini.getDate() - (dias - 1))
  const iso = (x: Date) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`
  const r = await fetch(`/api/actividades/resumen?desde=${iso(ini)}&hasta=${iso(fin)}${global ? '&alcance=global' : ''}`, opcionesApi())
  return r.ok ? r.json() : null
}
