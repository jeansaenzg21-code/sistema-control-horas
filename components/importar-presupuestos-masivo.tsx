'use client'

// Importación masiva de presupuestos.
//
// El jefe de área recibe un Excel por cliente y antes tenía que darlos de alta
// uno por uno. Aquí elige varios archivos y, por cada uno, se lee el nombre y la
// división del propio documento, se crea el cliente si no existe y se importa su
// presupuesto. Todo pasa por las mismas rutas que el alta individual, así que los
// permisos y las validaciones siguen siendo los del servidor.
//
// La pantalla tiene tres fases para que la carga se sienta como un proceso y no
// como un formulario que se queda colgado: elegir archivos, ver el avance y,
// cuando termina, un resumen claro de lo registrado. La zona de subida solo se
// muestra en la primera fase; una vez elegidos los archivos desaparece.

import { useCallback, useEffect, useRef, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  FileSpreadsheet,
  Loader2,
  Plus,
  Upload,
  X,
} from 'lucide-react'

import { useAuth } from '@/lib/auth-context'
import { notifyClientesChange } from '@/lib/events'
import { identidadDeHojaSeparada, separarPresupuestosPorCliente } from '@/lib/presupuestos/separar-clientes'
import * as XLSX from 'xlsx'

type Estado = 'pendiente' | 'procesando' | 'ok' | 'error'

type Fila = {
  id: string
  nombre: string
  estado: Estado
  detalle: string
  creado: boolean
}

type Fase = 'seleccion' | 'procesando' | 'completado'

type Previsualizacion = {
  cliente: { nombre: string | null; areaId: number | null }
  clienteYaExiste: { id: number; nombre: string; areaId: number | null } | null
  puedeImportar: boolean
  motivoPermiso: string
}

type CatalogoLote = { areaId: number; areaNombre: string; clientes: Map<string, number> }
const clave = (valor: string) => valor.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('es').replace(/\s+/g, ' ').trim()

function esperaDeLimite(respuesta: Response): number {
  const cabecera = respuesta.headers.get('retry-after')
  const segundos = cabecera ? Number(cabecera) : NaN
  const fecha = cabecera ? Date.parse(cabecera) : NaN
  const espera = Number.isFinite(segundos) ? segundos * 1000 : Number.isFinite(fecha) ? fecha - Date.now() : 30_000
  return Math.max(1_000, Math.min(120_000, espera))
}

const esperar = (milisegundos: number) => new Promise<void>((resolver) => window.setTimeout(resolver, milisegundos))

async function huellaArchivo(archivo: File): Promise<string> {
  const resumen = await crypto.subtle.digest('SHA-256', await archivo.arrayBuffer())
  return Array.from(new Uint8Array(resumen), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

async function respuestaJson<T extends { error?: string }>(respuesta: Response, etapa: string): Promise<T> {
  const tipo = respuesta.headers.get('content-type') ?? ''
  if (!tipo.includes('application/json')) {
    throw new Error(`${etapa}: el servidor devolvió un error (${respuesta.status}). Este presupuesto puede haber quedado guardado; comprueba su estado antes de reintentar.`)
  }
  try {
    return await respuesta.json() as T
  } catch {
    throw new Error(`${etapa}: la respuesta del servidor está incompleta (${respuesta.status}). Comprueba el presupuesto antes de reintentar.`)
  }
}

export function ImportarPresupuestosMasivo({
  onCerrar,
  onCompletado,
}: {
  onCerrar: () => void
  onCompletado?: () => void
}) {
  const { usuario } = useAuth()
  const esJefeArea = usuario?.rol === 'jefe_area'
  const [filas, setFilas] = useState<Fila[]>([])
  const [fase, setFase] = useState<Fase>('seleccion')
  const [arrastrando, setArrastrando] = useState(false)
  const [resumenAbierto, setResumenAbierto] = useState(true)
  const inputArchivo = useRef<HTMLInputElement>(null)
  const procesando = fase === 'procesando'

  useEffect(() => {
    const alPresionar = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !procesando) onCerrar()
    }
    document.addEventListener('keydown', alPresionar)
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', alPresionar)
      document.body.style.overflow = overflow
    }
  }, [onCerrar, procesando])

  const actualizar = useCallback((id: string, cambios: Partial<Fila>) => {
    setFilas((anteriores) => anteriores.map((fila) => (fila.id === id ? { ...fila, ...cambios } : fila)))
  }, [])

  const procesarArchivo = useCallback(
    async (archivo: File, fila: Fila, catalogo?: CatalogoLote) => {
      const identidad = identidadDeHojaSeparada(archivo)
      let nombre: string
      let areaId: number | null
      let existente: Previsualizacion['clienteYaExiste']
      if (identidad && catalogo) {
        // La hoja ya fue separada y validada en el navegador. Se consulta la lista
        // del área una sola vez para todo el lote, evitando nueve lecturas previas
        // del mismo libro en el servidor.
        if (clave(identidad.area) !== clave(catalogo.areaNombre)) throw new Error('El presupuesto pertenece a otra división.')
        nombre = identidad.cliente
        areaId = catalogo.areaId
        const id = catalogo.clientes.get(clave(nombre))
        existente = id ? { id, nombre, areaId } : null
      } else {
        const previo = new FormData()
        previo.append('archivo', archivo)
        previo.append('sinArchivoBase64', '1')
        previo.append('soloIdentidad', '1')
        const respuestaPrevia = await fetch('/api/presupuestos/previsualizar', { method: 'POST', body: previo })
        const previa = await respuestaJson<Previsualizacion & { error?: string }>(respuestaPrevia, 'Lectura del Excel')
        if (!respuestaPrevia.ok) throw new Error(previa.error ?? 'No se pudo leer el Excel.')
        if (!previa.puedeImportar && !esJefeArea) throw new Error(previa.motivoPermiso || 'No tienes permiso para importar este presupuesto.')
        nombre = String(previa.cliente?.nombre ?? '').trim()
        areaId = Number(previa.cliente?.areaId ?? 0) || (esJefeArea ? usuario?.area_id ?? null : null)
        existente = previa.clienteYaExiste
      }
      if (!nombre) throw new Error('El Excel no indica el nombre del cliente.')

      // Si el documento trae la división se respeta. Si no, el jefe de área solo
      // puede dar de alta en la suya; un administrador tendría que corregir el
      // Excel porque no hay forma de adivinar la división.
      if (!areaId) throw new Error('No se pudo detectar la división. Corrige el Excel o usa el alta manual.')
      if (esJefeArea && areaId !== usuario?.area_id) {
        throw new Error('El cliente pertenece a otra división.')
      }

      // El nombre puede existir en otra división: ahí no sirve reutilizarlo, hay
      // que crear el cliente en la división del Excel.
      const usarExistente = existente != null && (existente.areaId == null || existente.areaId === areaId)
      let clienteId = usarExistente ? existente?.id ?? null : null
      let creado = false

      if (clienteId == null) {
        const alta = await fetch('/api/clientes', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            nombre,
            area_id: areaId,
            horas_contratadas: 0,
            ruc: null,
            correo: null,
            telefono: null,
            direccion: null,
          }),
        })
        const cuerpo = await respuestaJson<{ id?: number; error?: string }>(alta, 'Creación del cliente')
        if (!alta.ok || !cuerpo.id) {
          throw new Error(cuerpo.error ?? 'No se pudo crear el cliente.')
        }
        clienteId = Number(cuerpo.id)
        creado = true
        catalogo?.clientes.set(clave(nombre), clienteId)
      }

      const importacion = new FormData()
      importacion.append('archivo', archivo)
      importacion.append('cliente_id', String(clienteId))
      let respuestaImportacion: Response
      let yaExistiaTrasLimite = false
      for (let intento = 0; ; intento++) {
        respuestaImportacion = await fetch('/api/presupuestos', { method: 'POST', body: importacion })
        if (respuestaImportacion.status !== 429) break
        actualizar(fila.id, { detalle: 'El servidor limitó las solicitudes. Esperando y comprobando si el presupuesto ya se guardó…' })
        await esperar(esperaDeLimite(respuestaImportacion))
        const hash = await huellaArchivo(archivo)
        let comprobado = false
        for (let revision = 0; revision < 3; revision++) {
          const historial = await fetch(`/api/presupuestos?cliente_id=${clienteId}`)
          if (historial.ok) {
            const lista = await historial.json() as Array<{ archivoHash: string; version: number; servicios: unknown[] }>
            const guardado = lista.find((presupuesto) => presupuesto.archivoHash === hash)
            if (guardado) {
              actualizar(fila.id, { estado: 'ok', creado, detalle: `Presupuesto guardado · versión ${guardado.version} · ${guardado.servicios.length} servicios` })
              yaExistiaTrasLimite = true
            }
            comprobado = true
            break
          }
          if (historial.status !== 429) break
          await esperar(esperaDeLimite(historial))
        }
        if (yaExistiaTrasLimite) return
        if (!comprobado || intento >= 2) throw new Error('El servidor sigue limitando la carga (429). No se pudo confirmar si quedó guardado; revisa el historial antes de volver a subirlo.')
        actualizar(fila.id, { detalle: 'El historial confirma que aún no está guardado. Reintentando…' })
      }
      const resultado = await respuestaJson<{
        error?: string
        version?: number
        serviciosDetallados?: number
        yaExistia?: boolean
      }>(respuestaImportacion, 'Importación del presupuesto')
      if (!respuestaImportacion.ok) {
        throw new Error(resultado.error ?? 'No se pudo importar el presupuesto.')
      }

      actualizar(fila.id, {
        estado: 'ok',
        creado,
        detalle: `${resultado.yaExistia ? 'Presupuesto ya importado' : creado ? 'Cliente creado' : 'Cliente existente'} · versión ${
          resultado.version ?? '—'
        } · ${resultado.serviciosDetallados ?? 0} servicios`,
      })
    },
    [actualizar, esJefeArea, usuario?.area_id],
  )

  const analizar = useCallback(
    async (archivos: File[]) => {
      if (!usuario || archivos.length === 0 || procesando) return
      if (archivos.length === 1 && /\.xls$/i.test(archivos[0].name)) {
        const libro = XLSX.read(await archivos[0].arrayBuffer(), { type: 'array' })
        const matriz = XLSX.utils.sheet_to_json<unknown[]>(libro.Sheets[libro.SheetNames[0]], { header: 1, defval: '' })
        const indice = matriz.findIndex((fila) => fila.some((v) => String(v).trim().toLocaleLowerCase('es') === 'outsourcing'))
        if (indice < 0) throw new Error('No se encontró la columna OUTSOURCING en el archivo.')
        const encabezados = matriz[indice].map((v) => String(v).trim().toLocaleLowerCase('es'))
        const col = (nombre: string) => encabezados.indexOf(nombre)
        const clientes = matriz.slice(indice + 1).map((fila) => ({ nombre: String(fila[col('outsourcing')] ?? '').trim(), encargado: String(fila[col('encargado')] ?? '').trim(), asistente: String(fila[col('asistente')] ?? '').trim() })).filter((c) => c.nombre)
        const respuestaUsuarios = await fetch('/api/usuarios?buscar_personal_entre_areas=1')
        const usuarios = respuestaUsuarios.ok ? await respuestaUsuarios.json() as Array<{ id: number; nombre: string; usuario?: string; correo?: string; area_id?: number; area_nombre?: string; activo: boolean }> : []
        const tokens = (texto: string) => texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('es').replace(/[^a-z0-9]+/g, ' ').trim().split(/\s+/).filter(Boolean)
        const separarAsistentes = (texto: string) => texto.split(/[,;\/|\n\r]+|\s+&\s+|\s+y\s+/i).map((nombre) => nombre.trim()).filter(Boolean)
        const buscarUsuario = (nombre: string, entreAreas = false) => {
          const buscados = tokens(nombre)
          if (!buscados.length) return null
          const candidatos = usuarios.filter((u) => u.activo && (entreAreas || Number(u.area_id) === usuario.area_id)).map((u) => {
            const nombreTokens = tokens(u.nombre)
            const otros = tokens(`${u.usuario ?? ''} ${u.correo ?? ''}`)
            const coincidencias = buscados.filter((t) => nombreTokens.some((token) => token === t || (t.length === 1 && token.startsWith(t)))).length
            const exacto = nombreTokens.join(' ') === buscados.join(' ') || otros.join(' ') === buscados.join(' ')
            return { id: u.id, exacto, puntaje: coincidencias / buscados.length }
          }).sort((a, b) => Number(b.exacto) - Number(a.exacto) || b.puntaje - a.puntaje)
          if (candidatos[0]?.exacto) return candidatos[0].id
          if (buscados.length === 1) {
            const coincidenciasUnicas = usuarios.filter((u) => u.activo && (entreAreas || Number(u.area_id) === usuario.area_id) && tokens(u.nombre).includes(buscados[0]))
            return coincidenciasUnicas.length === 1 ? coincidenciasUnicas[0].id : null
          }
          // Acepta nombres con segundos apellidos o diferencias de formato, pero
          // evita asignar un homónimo si la mejor coincidencia es ambigua.
          if (candidatos[0]?.puntaje >= 0.75 && candidatos[0].puntaje - (candidatos[1]?.puntaje ?? 0) >= 0.2) return candidatos[0].id
          return null
        }
        const existentesRespuesta = await fetch(`/api/clientes?area_id=${usuario.area_id}`)
        const existentes = existentesRespuesta.ok ? await existentesRespuesta.json() as Array<{ id: number; nombre: string }> : []
        const claveCliente = (nombre: string) => tokens(nombre).join(' ')
        const clientesExistentes = new Map(existentes.map((c) => [claveCliente(c.nombre), c.id]))
        const nuevas: Fila[] = clientes.map((c, i) => ({ id: `${Date.now()}-${i}`, nombre: c.nombre, estado: 'pendiente', detalle: 'En cola', creado: false }))
        setFilas(nuevas); setResumenAbierto(true); setFase('procesando')
        for (let i = 0; i < clientes.length; i++) {
          const cliente = clientes[i], fila = nuevas[i]
          actualizar(fila.id, { estado: 'procesando', detalle: 'Registrando cliente...' })
          try {
            const encargadoUsuarioId = buscarUsuario(cliente.encargado)
            const nombresAsistentes = separarAsistentes(cliente.asistente)
            const asistentesEncontrados = [...new Set(nombresAsistentes.map((nombre) => buscarUsuario(nombre, true)).filter((id): id is number => id !== null))]
            const existenteId = clientesExistentes.get(claveCliente(cliente.nombre))
            const metodo = existenteId ? 'PUT' : 'POST'
            const datosCliente = { ...(existenteId ? { id: existenteId } : {}), nombre: cliente.nombre, area_id: usuario.area_id, es_outsourcing: true, encargado: cliente.encargado || null, asistente: cliente.asistente || null, ...(encargadoUsuarioId ? { encargado_usuario_id: encargadoUsuarioId } : {}), ...(asistentesEncontrados.length ? { asistentes_usuario_ids: asistentesEncontrados } : {}), horas_contratadas: 0 }
            const respuesta = await fetch('/api/clientes', { method: metodo, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(datosCliente) })
            const resultado = await respuesta.json()
            if (!respuesta.ok) throw new Error(resultado.error ?? 'No se pudo registrar.')
            const asistentesSinVincular = nombresAsistentes.filter((nombre) => buscarUsuario(nombre, true) == null)
            const areasAsistentes = asistentesEncontrados.map((id) => usuarios.find((persona) => persona.id === id)).filter((persona) => persona && Number(persona.area_id) !== usuario.area_id).map((persona) => `${persona!.nombre} · ${persona!.area_nombre ?? 'otra área'}`)
            actualizar(fila.id, { estado: 'ok', creado: !existenteId, detalle: `${existenteId ? 'Actualizado' : 'Registrado'}${cliente.encargado ? ` · Encargado: ${cliente.encargado}${encargadoUsuarioId ? '' : ' (sin coincidencia de usuario en el área)'}` : ''}${nombresAsistentes.length ? ` · Asistentes vinculados: ${asistentesEncontrados.length}/${nombresAsistentes.length}${areasAsistentes.length ? ` · Otras áreas: ${areasAsistentes.join(', ')}` : ''}${asistentesSinVincular.length ? ` (sin coincidencia: ${asistentesSinVincular.join(', ')})` : ''}` : ''}` })
          } catch (error) { actualizar(fila.id, { estado: 'error', detalle: error instanceof Error ? error.message : 'No se pudo registrar.' }) }
        }
        setFase('completado'); notifyClientesChange(); onCompletado?.()
        if (inputArchivo.current) inputArchivo.current.value = ''
        return
      }
      let archivosPorCliente: File[]
      try {
        const grupos = await Promise.all(archivos.map(separarPresupuestosPorCliente))
        archivosPorCliente = grupos.flat()
      } catch (error) {
        setFilas([{
          id: `${Date.now()}-error`, nombre: archivos.map((archivo) => archivo.name).join(', '),
          estado: 'error', detalle: error instanceof Error ? error.message : 'No se pudo analizar el Excel.', creado: false,
        }])
        setFase('completado')
        return
      }

      const nuevas: Fila[] = archivosPorCliente.map((archivo, indice) => ({
        id: `${Date.now()}-${indice}-${Math.random().toString(36).slice(2, 8)}`,
        nombre: archivo.name,
        estado: 'pendiente',
        detalle: 'En cola',
        creado: false,
      }))
      setFilas(nuevas)
      setResumenAbierto(true)
      setFase('procesando')
      let catalogo: CatalogoLote | undefined
      if (esJefeArea && archivosPorCliente.some((archivo) => identidadDeHojaSeparada(archivo))) {
        try {
          const [respuestaClientes, respuestaAreas] = await Promise.all([
            fetch(`/api/clientes?area_id=${usuario.area_id}`), fetch('/api/areas'),
          ])
          if (respuestaClientes.ok && respuestaAreas.ok) {
            const clientes = await respuestaClientes.json() as Array<{ id: number; nombre: string }>
            const areas = await respuestaAreas.json() as Array<{ id: number; nombre: string }>
            const area = areas.find((item) => item.id === usuario.area_id)
            if (area) catalogo = { areaId: area.id, areaNombre: area.nombre, clientes: new Map(clientes.map((cliente) => [clave(cliente.nombre), cliente.id])) }
          }
        } catch { /* Si el catálogo falla, cada archivo usa la lectura previa existente. */ }
      }
      const procesarIndice = async (indice: number) => {
        const fila = nuevas[indice]
        actualizar(fila.id, { estado: 'procesando', detalle: 'Leyendo y guardando...' })
        try {
          await procesarArchivo(archivosPorCliente[indice], fila, catalogo)
        } catch (error) {
          actualizar(fila.id, {
            estado: 'error',
            detalle: error instanceof Error ? error.message : 'No se pudo importar.',
          })
        }
      }
      // El servidor analiza y guarda un Excel completo por solicitud. Hacerlo
      // en paralelo agota recursos en producción y puede devolver HTML/502.
      for (let indice = 0; indice < archivosPorCliente.length; indice++) {
        if (indice > 0) await esperar(2_000)
        await procesarIndice(indice)
      }
      setFase('completado')
      notifyClientesChange()
      onCompletado?.()
      if (inputArchivo.current) inputArchivo.current.value = ''
    },
    [actualizar, esJefeArea, onCompletado, procesando, procesarArchivo, usuario],
  )

  const reiniciar = useCallback(() => {
    setFilas([])
    setFase('seleccion')
    setResumenAbierto(true)
    if (inputArchivo.current) inputArchivo.current.value = ''
  }, [])

  const correctos = filas.filter((fila) => fila.estado === 'ok').length
  const fallidos = filas.filter((fila) => fila.estado === 'error').length
  const creados = filas.filter((fila) => fila.estado === 'ok' && fila.creado).length
  const procesados = correctos + fallidos
  const total = filas.length
  const avance = total > 0 ? Math.round((procesados / total) * 100) : 0
  const actual = filas.find((fila) => fila.estado === 'procesando') ?? null

  const tituloExito = correctos === 0
    ? 'No se pudo importar ningún presupuesto'
    : `${correctos} ${correctos === 1 ? 'presupuesto importado' : 'presupuestos importados'}${creados > 0 ? ` · ${creados} ${creados === 1 ? 'cliente nuevo' : 'clientes nuevos'}` : ''}`

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      onClick={() => {
        if (!procesando) onCerrar()
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Importar clientes"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-[0_24px_70px_rgba(0,0,0,0.6)]"
      >
        <div className="flex shrink-0 items-center justify-between border-b border-border px-5 py-3.5">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <FileSpreadsheet size={16} className="text-[#ab83fb]" />
            {fase === 'completado' ? 'Resumen de la importación' : 'Importar clientes'}
          </h2>
          <button
            type="button"
            onClick={onCerrar}
            disabled={procesando}
            className="rounded-md p-1.5 text-muted-foreground transition hover:bg-muted hover:text-foreground disabled:opacity-40"
            aria-label="Cerrar"
          >
            <X size={16} />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-5">
          {fase === 'seleccion' && (
            <div
              onDragOver={(e) => {
                e.preventDefault()
                setArrastrando(true)
              }}
              onDragLeave={() => setArrastrando(false)}
              onDrop={(e) => {
                e.preventDefault()
                setArrastrando(false)
                const archivos = Array.from(e.dataTransfer.files ?? []).filter((archivo) =>
                  /\.(xlsx|xlsm|xls)$/i.test(archivo.name),
                )
                if (archivos.length > 0) void analizar(archivos)
              }}
              className={`rounded-xl border-2 border-dashed px-4 py-10 text-center transition-colors ${
                arrastrando ? 'border-primary bg-primary/5' : 'border-border'
              }`}
            >
              <input
                ref={inputArchivo}
                type="file"
                accept=".xlsx,.xlsm,.xls"
                multiple
                className="hidden"
                onChange={(e) => {
                  const archivos = Array.from(e.target.files ?? [])
                  if (archivos.length > 0) void analizar(archivos)
                }}
              />
              <Upload size={24} className="mx-auto mb-2 text-muted-foreground" />
              <p className="text-sm font-medium text-foreground">Sube uno o varios Excel de clientes</p>
              <p className="mx-auto mt-1 max-w-md text-xs text-muted-foreground">
                Acepta .xls, .xlsx y .xlsm. Cada hoja de presupuesto se importa por separado, incluso si varias pertenecen al mismo cliente. Para el padrón de outsourcing usa las columnas OUTSOURCING, Encargado y Asistente.
              </p>
              <button
                type="button"
                onClick={() => inputArchivo.current?.click()}
                className="mt-4 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-primary/90"
              >
                Seleccionar archivos
              </button>
              <p className="mt-2 text-[11px] text-muted-foreground">También puedes arrastrarlos aquí.</p>
            </div>
          )}

          {fase === 'procesando' && (
            <div className="animate-in space-y-4">
              <div className="flex items-center gap-3 rounded-xl border border-border bg-background/60 px-4 py-3">
                <Loader2 size={22} className="shrink-0 animate-spin text-[#ab83fb]" />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-foreground">Importando presupuestos...</p>
                  <p className="truncate text-xs text-muted-foreground">
                    {actual ? actual.nombre : 'Preparando archivos'}
                  </p>
                </div>
                <span className="shrink-0 text-xs font-semibold tabular-nums text-muted-foreground">
                  {procesados}/{total}
                </span>
              </div>

              <div
                className="h-2 overflow-hidden rounded-full bg-muted"
                role="progressbar"
                aria-valuenow={avance}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label="Avance de la importación"
              >
                <div
                  className="h-full rounded-full bg-[#7c3aed] transition-all duration-300"
                  style={{ width: `${avance}%` }}
                />
              </div>

              <ListaResultados filas={filas} />
            </div>
          )}

          {fase === 'completado' && (
            <div className="animate-in space-y-4">
              <div
                className={`slide-in-from-bottom-4 flex items-start gap-3 rounded-xl border px-4 py-4 ${
                  correctos > 0
                    ? 'border-emerald-500/30 bg-emerald-500/10'
                    : 'border-rose-500/30 bg-rose-500/10'
                }`}
                role="status"
              >
                <span
                  className={`success-pop flex size-11 shrink-0 items-center justify-center rounded-full ${
                    correctos > 0 ? 'bg-emerald-500/15 text-emerald-400' : 'bg-rose-500/15 text-rose-400'
                  }`}
                >
                  {correctos > 0 ? <CheckCircle2 size={24} /> : <AlertTriangle size={24} />}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-base font-semibold text-foreground">{tituloExito}</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {correctos} de {total} {total === 1 ? 'presupuesto procesado' : 'presupuestos procesados'}
                    {fallidos > 0 && (
                      <>
                        {' '}
                        · <span className="font-medium text-rose-300">{fallidos} con error</span>
                      </>
                    )}
                    {creados > 0 && correctos > 0 && (
                      <span className="block text-emerald-300">
                        {correctos - creados} se importaron sobre clientes que ya existían.
                      </span>
                    )}
                  </p>
                </div>
              </div>

              <div>
                <button
                  type="button"
                  onClick={() => setResumenAbierto((valor) => !valor)}
                  className="mb-2 text-xs font-medium text-violet-300 hover:text-violet-200"
                  aria-expanded={resumenAbierto}
                >
                  {resumenAbierto ? 'Ocultar detalle' : 'Ver detalle por archivo'}
                </button>
                {resumenAbierto && <ListaResultados filas={filas} />}
              </div>
            </div>
          )}
        </div>

        <div className="flex shrink-0 justify-end gap-2 border-t border-border px-5 py-3">
          {fase === 'seleccion' && (
            <button
              type="button"
              onClick={onCerrar}
              className="rounded-lg border border-border px-3.5 py-2 text-sm font-medium text-foreground transition-colors hover:bg-muted"
            >
              Cancelar
            </button>
          )}
          {fase === 'procesando' && (
            <span className="px-1 text-xs text-muted-foreground">
              Espera a que terminen los archivos para cerrar.
            </span>
          )}
          {fase === 'completado' && (
            <>
              <button
                type="button"
                onClick={onCerrar}
                className="rounded-lg border border-border px-3.5 py-2 text-sm font-medium text-foreground transition-colors hover:bg-muted"
              >
                Cerrar
              </button>
              <button
                type="button"
                onClick={reiniciar}
                className="flex items-center gap-2 rounded-lg bg-primary px-3.5 py-2 text-sm font-semibold text-white transition-colors hover:bg-primary/90"
              >
                <Plus size={15} />
                Importar más
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

function ListaResultados({ filas }: { filas: Fila[] }) {
  if (filas.length === 0) return null
  return (
    <ul className="space-y-1.5" aria-live="polite">
      {filas.map((fila) => (
        <li
          key={fila.id}
          className="flex items-start gap-2.5 rounded-lg border border-border bg-background/60 px-3 py-2"
        >
          <span className="mt-0.5 flex-none">
            {fila.estado === 'procesando' ? (
              <Loader2 size={15} className="animate-spin text-[#ab83fb]" />
            ) : fila.estado === 'ok' ? (
              <CheckCircle2 size={15} className="text-emerald-400" />
            ) : fila.estado === 'error' ? (
              <AlertTriangle size={15} className="text-rose-400" />
            ) : (
              <FileSpreadsheet size={15} className="text-muted-foreground" />
            )}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-xs font-medium text-foreground" title={fila.nombre}>
              {fila.nombre}
            </span>
            <span
              className={`mt-0.5 block text-[11px] ${
                fila.estado === 'error'
                  ? 'text-rose-300'
                  : fila.estado === 'ok'
                    ? 'text-emerald-300'
                    : 'text-muted-foreground'
              }`}
            >
              {fila.detalle}
            </span>
          </span>
        </li>
      ))}
    </ul>
  )
}
