'use client'

import { useMemo, useState } from 'react'
import { ChevronDown, ChevronLeft, ChevronRight, Inbox, Pencil, X } from 'lucide-react'
import { StatusBadge } from './status-badge'
import { useRegistros } from '@/lib/use-registros'
import { useActividad } from '@/lib/actividad-context'
import type { Actividad } from '@/lib/types'
import { esFacturable, esNoFacturable, fechaLocalISO, formatHora } from '@/lib/utils'
import { bloqueDeActividadOutsourcing, esFacturableOutsourcing, etiquetaActividadOutsourcing } from '@/lib/outsourcing-actividades'
import { useAuth } from '@/lib/auth-context'
import { useCatalogosActividad } from '@/lib/use-catalogos-actividad'
import { opcionesApi } from '@/lib/api-cliente'
import { veTodaLaEmpresa } from '@/lib/permisos'
import { useQuery, useQueryClient } from '@tanstack/react-query'

const POR_PAGINA = 40

function mesKeyActual(): string {
  const ahora = new Date()
  return `${ahora.getFullYear()}-${String(ahora.getMonth() + 1).padStart(2, '0')}`
}

function etiquetaMes(mesKey: string): string {
  const [anio, mes] = mesKey.split('-').map(Number)
  return new Date(anio, mes - 1, 1).toLocaleDateString('es-PE', {
    month: 'long',
    year: 'numeric',
  })
}

function mesKeyDeFecha(fecha: string): string | null {
  if (!fecha) return null
  return fecha.slice(0, 7)
}

function etiquetaDia(fecha: string): string {
  if (!fecha) return ''
  const [anio, mes, dia] = fecha.split('-').map(Number)
  return new Date(anio, mes - 1, dia).toLocaleDateString('es-PE', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  })
}

function moverMes(mesKey: string, delta: number): string {
  const [anio, mes] = mesKey.split('-').map(Number)
  const fecha = new Date(anio, mes - 1 + delta, 1)
  return `${fecha.getFullYear()}-${String(fecha.getMonth() + 1).padStart(2, '0')}`
}

function hoyKey(): string {
  const ahora = new Date()
  return `${ahora.getFullYear()}-${String(ahora.getMonth() + 1).padStart(2, '0')}-${String(ahora.getDate()).padStart(2, '0')}`
}

function fechaDeInicio(inicio: string): string {
  return fechaLocalISO(inicio)
}

function horaDeInicio(inicio: string): string {
  return formatHora(inicio)
}

type Fila =
  | { key: string; tipo: 'encabezado'; fecha: string; totalHoras: number }
  | { key: string; tipo: 'registro'; registro: Actividad }

export function MisRegistros() {
  const registros = useRegistros()
  const { hayMasHistorial, cargarMasHistorial, cargarHistorial } = useActividad()
  const { usuario } = useAuth()
  const [editando, setEditando] = useState<Actividad | null>(null)
  const [mes, setMes] = useState(mesKeyActual)
  const [visibles, setVisibles] = useState(POR_PAGINA)
  const [sobrescrito, setSobrescrito] = useState<Record<string, boolean>>({})

  const esColapsado = (fecha: string) => {
    if (fecha in sobrescrito) return sobrescrito[fecha]
    return fecha !== hoyKey()
  }

  const toggleDia = (fecha: string) => {
    setSobrescrito((prev) => ({ ...prev, [fecha]: !esColapsado(fecha) }))
  }

  const delMes = useMemo(() => {
    return registros
      .filter((r) => mesKeyDeFecha(fechaDeInicio(r.inicio)) === mes)
      .sort((a, b) => fechaDeInicio(b.inicio).localeCompare(fechaDeInicio(a.inicio)) || horaDeInicio(b.inicio).localeCompare(horaDeInicio(a.inicio)))
  }, [registros, mes])

  const filas = useMemo(() => {
    const out: Fila[] = []
    let fechaActual = ''
    let totalDia = 0
    const itemsDia: Actividad[] = []
    const cerrarDia = () => {
      if (itemsDia.length === 0) return
      out.push({ key: `d-${fechaActual}`, tipo: 'encabezado', fecha: fechaActual, totalHoras: totalDia })
      for (const r of itemsDia) out.push({ key: String(r.id), tipo: 'registro', registro: r })
    }
    for (const r of delMes) {
      const fechaReg = fechaDeInicio(r.inicio)
      if (fechaReg !== fechaActual) {
        cerrarDia()
        fechaActual = fechaReg
        totalDia = 0
        itemsDia.length = 0
      }
      totalDia += calcularHoras(r)
      itemsDia.push(r)
    }
    cerrarDia()
    return out
  }, [delMes])

  const totalMes = useMemo(
    () => delMes.reduce((acc, r) => acc + calcularHoras(r), 0),
    [delMes],
  )

  const visiblesAhora = filas.slice(0, visibles)
  const cambiarMes = (nuevo: string) => {
    setMes(nuevo)
    setVisibles(POR_PAGINA)
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3">
        <div>
          <p className="text-xs text-muted-foreground">
            {delMes.length}{' '}
            {delMes.length === 1 ? 'registro en' : 'registros en'} ·{' '}
            <span className="font-semibold text-foreground">{totalMes.toFixed(1)}h</span>
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            onClick={() => cambiarMes(moverMes(mes, -1))}
            className="rounded-lg border border-border p-1.5 text-muted-foreground transition-colors hover:border-[#7c3aed]/40 hover:text-foreground"
            aria-label="Mes anterior"
          >
            <ChevronLeft size={16} />
          </button>
          <span className="min-w-32 text-center text-sm font-semibold capitalize text-foreground">
            {etiquetaMes(mes)}
          </span>
          <button
            onClick={() => cambiarMes(moverMes(mes, 1))}
            className="rounded-lg border border-border p-1.5 text-muted-foreground transition-colors hover:border-[#7c3aed]/40 hover:text-foreground"
            aria-label="Mes siguiente"
          >
            <ChevronRight size={16} />
          </button>
          {mes !== mesKeyActual() && (
            <button
              onClick={() => cambiarMes(mesKeyActual())}
              className="ml-1 rounded-lg border border-[#7c3aed]/40 bg-[#7c3aed]/10 px-3 py-1.5 text-sm font-medium text-[#c4b5fd] transition-colors hover:bg-[#7c3aed]/20"
            >
              Mes actual
            </button>
          )}
        </div>
      </div>

      {delMes.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-card/50 px-5 py-10 text-center">
          <Inbox size={28} className="mx-auto mb-2 text-muted-foreground" />
          <p className="text-sm text-muted-foreground">
            No tienes registros en {etiquetaMes(mes)}.
          </p>
          <p className="mt-1 text-xs text-muted-foreground/70">
            Inicia una actividad para comenzar a registrar tu tiempo.
          </p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-border bg-card">
          <table className="w-full text-sm">
            <tbody>
              {visiblesAhora.map((fila) => {
                if (fila.tipo === 'encabezado') {
                  const abierto = !esColapsado(fila.fecha)
                  return (
                    <tr key={fila.key} className="border-b border-border bg-muted/40">
                      <td colSpan={6} className="px-2 py-1">
                        <button
                          onClick={() => toggleDia(fila.fecha)}
                          className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-muted/60"
                        >
                          <span className="flex items-center gap-2">
                            {abierto ? (
                              <ChevronDown size={15} className="text-muted-foreground" />
                            ) : (
                              <ChevronRight size={15} className="text-muted-foreground" />
                            )}
                            <span className="text-xs font-semibold capitalize text-foreground">
                              {etiquetaDia(fila.fecha)}
                            </span>
                          </span>
                          <span className="text-xs text-muted-foreground">
                            {fila.totalHoras.toFixed(1)}h
                          </span>
                        </button>
                      </td>
                    </tr>
                  )
                }
                const fechaReg = fechaDeInicio(fila.registro.inicio)
                if (esColapsado(fechaReg)) return null
                return (
                  <tr
                    key={fila.key}
                    className="border-b border-border/60 transition-colors hover:bg-muted/30"
                  >
                    <td className="px-4 py-2.5">
                      <p className="flex items-center gap-2 font-medium text-foreground">
                        <span>{fila.registro.descripcion}</span>
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {etiquetaActividadOutsourcing(fila.registro.tipo_actividad_nombre, fila.registro.area_nombre)}
                        {fila.registro.proyecto_nombre ? ` · ${fila.registro.proyecto_nombre}` : ''}
                        {esFacturable(fila.registro.facturable)
                          ? ' · Facturable'
                          : esNoFacturable(fila.registro.facturable)
                            ? ' · No facturable'
                            : ''}
                      </p>
                    </td>
                    <td className="px-4 py-2.5 text-muted-foreground">
                      {horaDeInicio(fila.registro.inicio)}
                    </td>
                    <td className="hidden px-4 py-2.5 text-muted-foreground sm:table-cell">
                      {fila.registro.fin ? formatHora(fila.registro.fin) : '—'}
                    </td>
                    <td className="px-4 py-2.5 font-medium text-foreground">
                      {formatDuracion(fila.registro)}
                    </td>
                    <td className="px-4 py-2.5">
                      <StatusBadge estado={fila.registro.estado} />
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      {fila.registro.estado === 'PENDIENTE_APROBACION' && fila.registro.usuario_id === usuario?.id && (
                        <button type="button" onClick={() => setEditando(fila.registro)} className="inline-flex items-center gap-1 rounded-lg border border-border px-2.5 py-1.5 text-xs font-medium text-foreground transition-colors hover:border-violet-500 hover:text-violet-300">
                          <Pencil size={13} /> Editar
                        </button>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          {(visibles < filas.length || hayMasHistorial) && (
            <div className="border-t border-border p-3 text-center">
              <button
                onClick={() => {
                  // Antes solo revelaba filas que YA estaban descargadas: el
                  // historial completo se habia pedido entero al montar. Ahora,
                  // si el servidor tiene mas paginas, se piden de verdad.
                  setVisibles((v) => v + POR_PAGINA)
                  if (visibles >= filas.length) void cargarMasHistorial()
                }}
                className="rounded-lg border border-border px-4 py-2 text-sm font-medium text-foreground transition-colors hover:border-[#7c3aed]/40 hover:text-[#7c3aed]"
              >
                {hayMasHistorial && visibles >= filas.length
                  ? 'Cargar más registros del servidor'
                  : 'Cargar más registros'}
              </button>
            </div>
          )}
        </div>
      )}
      <PermisosDelMes mes={mes} />
      {editando && (
        <EditarRegistro registro={editando} onCerrar={() => setEditando(null)} onGuardado={async () => {
          setEditando(null)
          if (usuario) await cargarHistorial(usuario.id, !veTodaLaEmpresa(usuario))
        }} />
      )}
    </div>
  )
}

function PermisosDelMes({ mes }: { mes: string }) {
  const queryClient = useQueryClient()
  const [error, setError] = useState('')
  const { data = [], refetch } = useQuery({
    queryKey: ['mis-permisos-registrados', mes],
    queryFn: async () => {
      const [anio, numeroMes] = mes.split('-').map(Number)
      const ultimoDia = new Date(anio, numeroMes, 0).getDate()
      const res = await fetch(`/api/permisos-ausencia/registros?desde=${mes}-01&hasta=${mes}-${String(ultimoDia).padStart(2, '0')}`, opcionesApi())
      return res.ok ? await res.json() as Array<{ id: number; nombre: string; inicio: string; fin: string; duracion_segundos: number }> : []
    },
  })
  if (!data.length) return null
  const eliminar = async (id: number) => {
    setError('')
    const res = await fetch(`/api/permisos-ausencia/registros?id=${id}`, opcionesApi({ method: 'DELETE' }))
    if (!res.ok) { setError((await res.json()).error || 'No se pudo eliminar.'); return }
    await refetch()
    await queryClient.invalidateQueries({ queryKey: ['cronograma-permisos'] })
    await queryClient.invalidateQueries({ queryKey: ['cronograma-permisos-hoy'] })
  }
  return <section className="rounded-xl border border-sky-500/25 bg-card p-4">
    <h3 className="font-semibold">Permisos de ausencia registrados</h3>
    {data.map((p) => <div key={p.id} className="mt-2 flex items-center justify-between gap-3 rounded-lg border border-border px-3 py-2 text-sm"><div><strong>{p.nombre}</strong><p className="text-xs text-muted-foreground">{new Date(p.inicio).toLocaleDateString('es-PE')} · {formatHora(p.inicio)}–{formatHora(p.fin)} · {Math.round(p.duracion_segundos / 60)} min justificados</p></div><button type="button" onClick={() => void eliminar(p.id)} className="rounded-lg border border-border px-2 py-1 text-xs">Eliminar</button></div>)}
    {error && <p role="alert" className="mt-2 text-xs text-red-400">{error}</p>}
  </section>
}

function EditarRegistro({ registro, onCerrar, onGuardado }: { registro: Actividad; onCerrar: () => void; onGuardado: () => Promise<void> }) {
  const { tiposDisponibles } = useCatalogosActividad('')
  const [descripcion, setDescripcion] = useState(registro.descripcion ?? '')
  const [tipoId, setTipoId] = useState(registro.tipo_actividad_id)
  const [fecha, setFecha] = useState(fechaLocalISO(registro.inicio))
  const [inicio, setInicio] = useState(formatHora(registro.inicio))
  const [fin, setFin] = useState(registro.fin ? formatHora(registro.fin) : '')
  const [facturable, setFacturable] = useState<boolean | null>(registro.facturable == null ? null : Boolean(registro.facturable))
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState('')
  const outsourcing = (registro.area_nombre ?? '').toLocaleLowerCase().trim() === 'outsourcing'
  const bloque = outsourcing ? bloqueDeActividadOutsourcing(tiposDisponibles.find((tipo) => tipo.id === tipoId) ?? { nombre: registro.tipo_actividad_nombre ?? '' }) : null
  const guardar = async (event: React.FormEvent) => {
    event.preventDefault()
    setError('')
    setOcupado(true)
    try {
      const res = await fetch(`/api/actividades/${registro.id}`, opcionesApi({ method: 'PATCH', body: {
        descripcion, tipo_actividad_id: tipoId, facturable: outsourcing ? esFacturableOutsourcing(bloque) : facturable,
        inicio: new Date(`${fecha}T${inicio}:00`).toISOString(),
        fin: new Date(`${fecha}T${fin}:00`).toISOString(),
      } }))
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'No se pudo guardar el registro.')
      await onGuardado()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo guardar el registro.')
    } finally {
      setOcupado(false)
    }
  }
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" onMouseDown={(e) => { if (e.target === e.currentTarget) onCerrar() }}>
      <form onSubmit={guardar} className="w-full max-w-xl space-y-4 rounded-2xl border border-border bg-card p-6 shadow-2xl" aria-label="Editar registro pendiente">
        <div className="flex items-center justify-between"><div><h2 className="text-lg font-semibold">Editar actividad pendiente</h2><p className="text-xs text-muted-foreground">Los cambios quedarán sujetos a aprobación.</p></div><button type="button" onClick={onCerrar} aria-label="Cerrar"><X size={20}/></button></div>
        <label className="block text-sm">Actividad<select value={tipoId} onChange={(e) => setTipoId(Number(e.target.value))} className="mt-1 w-full rounded-lg border border-border bg-background p-2" required>{!tiposDisponibles.some((t) => t.id === tipoId) && <option value={tipoId}>{registro.tipo_actividad_nombre || 'Actividad actual'}</option>}{tiposDisponibles.map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>)}</select></label>
        <label className="block text-sm">Descripción<textarea value={descripcion} onChange={(e) => setDescripcion(e.target.value)} maxLength={2000} rows={3} className="mt-1 w-full rounded-lg border border-border bg-background p-2" /></label>
        <div className="grid grid-cols-3 gap-3"><label className="text-sm">Fecha<input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} required className="mt-1 w-full rounded-lg border border-border bg-background p-2" /></label><label className="text-sm">Inicio<input type="time" value={inicio} onChange={(e) => setInicio(e.target.value)} required className="mt-1 w-full rounded-lg border border-border bg-background p-2" /></label><label className="text-sm">Fin<input type="time" value={fin} onChange={(e) => setFin(e.target.value)} required className="mt-1 w-full rounded-lg border border-border bg-background p-2" /></label></div>
        {!outsourcing && <label className="block text-sm">Facturabilidad<select value={facturable === null ? '' : facturable ? '1' : '0'} onChange={(e) => setFacturable(e.target.value === '' ? null : e.target.value === '1')} className="mt-1 w-full rounded-lg border border-border bg-background p-2"><option value="">Por definir</option><option value="1">Facturable</option><option value="0">No facturable</option></select></label>}
        {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
        <div className="flex justify-end gap-2"><button type="button" onClick={onCerrar} className="rounded-lg border border-border px-4 py-2 text-sm">Cancelar</button><button disabled={ocupado} className="rounded-lg bg-violet-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50">{ocupado ? 'Guardando…' : 'Guardar cambios'}</button></div>
      </form>
    </div>
  )
}

function calcularHoras(r: Actividad): number {
  if (!r.fin || !r.inicio) return 0
  const diff = (new Date(r.fin).getTime() - new Date(r.inicio).getTime()) / 1000
  return Math.max(0, (diff - (r.pausa_acumulada_segundos || 0)) / 3600)
}

function formatDuracion(r: Actividad): string {
  if (!r.fin || !r.inicio) return '—'
  const segs = Math.max(0, (new Date(r.fin).getTime() - new Date(r.inicio).getTime()) / 1000 - (r.pausa_acumulada_segundos || 0))
  const h = Math.floor(segs / 3600)
  const m = Math.floor((segs % 3600) / 60)
  if (h === 0) return `${m}min`
  if (m === 0) return `${h}h`
  return `${h}h ${m}min`
}
