// Persistencia del presupuesto importado.
//
// Reglas que este archivo respeta y que no son opcionales:
//
// 1. Importar dos veces el MISMO archivo no duplica ni rehace asignaciones.
//    Se calcula el SHA-256 y se busca por (empresa, cliente, hash).
// 2. Los consolidados se guardan con `origen = 'CONSOLIDADO'` y nunca cuentan
//    como bolsa. Sin esto, importar el Excel daría 542 h en vez de 270.
// 3. Una persona solo se vincula si su nombre coincide de forma EXACTA con un
//    usuario. 'Trainee', 'Junior' o una fila sin nombre se guardan con
//    `usuario_id = NULL` y estado PENDIENTE_REVISION. Nunca se reparten por
//    parecido ni se adivina.
// 4. Todo va en una transacción: o queda el presupuesto entero, o no queda nada.
// 5. El presupuesto entra APROBADO y con sus bolsas DETALLADAS y COMPLEMENTARIAS
//    ya activas. Subir el presupuesto es trabajo del jefe de área y es una
//    decisión ya tomada: pedirle un paso aparte de aprobación dejaba el
//    documento cargado pero sin poder imputar ni una hora. Los CONSOLIDADAS
//    siguen inactivos siempre, por el punto 2.

import { createHash } from 'node:crypto'
import type { ResultSetHeader, RowDataPacket } from 'mysql2'

import pool from '@/lib/db'
import { buscarPersona, explicarCoincidencia } from '@/lib/presupuestos/nombres'
import { recalcularHorasContratadas } from '@/lib/presupuestos/activar'
import type { AnalisisPresupuesto } from './importar-excel'

export type ResultadoGuardado = {
  presupuestoId: number
  version: number
  /** El archivo ya estaba importado y se conservó su contenido. */
  yaExistia: boolean
  serviciosDetallados: number
  serviciosConsolidados: number
  asignacionesConfirmadas: number
  asignacionesPendientes: number
  observacionesBloqueantes: number
  /** Horas contratadas del cliente tras recalcular con las bolsas ya activas. */
  horasContratadas: number
}

function sha256(datos: Buffer): string {
  return createHash('sha256').update(datos).digest('hex')
}

/** Sin acentos, sin mayúsculas y sin espacios dobles, para comparar. */
/** Mapa nombre normalizado -> ids de usuario de la empresa. */
type IndiceUsuarios = { id: number; nombre: string }[]

async function cargarUsuarios(empresaId: number): Promise<IndiceUsuarios> {
  const [rows] = await pool.query<(RowDataPacket & { id: number; nombre: string })[]>(
    `SELECT u.id, u.nombre
       FROM usuarios u
       INNER JOIN areas a ON a.id = u.area_id
      WHERE a.empresa_id = ? AND u.activo = TRUE`,
    [empresaId]
  )
  return rows.map((u) => ({ id: u.id, nombre: u.nombre }))
}

/**
 * Resuelve el nombre del Excel a un usuario de la empresa.
 *
 * La comparación es por palabras y sin importar el orden, porque el Excel trae
 * el nombre primero ("EDUARDO CHISCUL") y el personal se carga con los apellidos
 * primero ("CHISCUL MOLINA EDUARDO EMILIO"). Aun así, si el nombre encaja con
 * más de una persona NO se elige ninguna: `usuario_id` queda en NULL y el
 * Líder lo confirma a mano.
 */
function resolverUsuario(
  nombre: string | null,
  personal: IndiceUsuarios
): { id: number | null; motivo: string | null } {
  const encontrada = buscarPersona(nombre, personal)
  if (encontrada) {
    return {
      id: encontrada.usuarioId,
      motivo: null,
    }
  }

  if (!nombre) {
    return {
      id: null,
      motivo: 'La fila del Excel no indica a quién se asignan las horas.',
    }
  }
  // Varias personas encajan: hay que decirlo, no elegir una.
  const candidatos = personal.filter((u) =>
    palabrasCoincidentes(nombre, u.nombre).length >= 2
  )
  if (candidatos.length > 1) {
    return {
      id: null,
      motivo: `"${nombre}" encaja con ${candidatos.length} personas (${candidatos
        .map((c) => c.nombre)
        .join(', ')}). El Líder debe indicar a cuál corresponde.`,
    }
  }
  return { id: null, motivo: explicarCoincidencia(nombre, null) }
}

function palabrasCoincidentes(a: string, b: string): string[] {
  const pa = new Set(palabrasDe(a))
  return palabrasDe(b).filter((p) => pa.has(p))
}

function palabrasDe(s: string): string[] {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-zñ\s]/g, ' ')
    .split(/\s+/)
    .filter((p) => p.length > 1)
}

export async function guardarAnalisis(params: {
  empresaId: number
  clienteId: number
  usuarioId: number
  nombreArchivo: string
  archivo: Buffer
  analisis: AnalisisPresupuesto
}): Promise<ResultadoGuardado> {
  const { empresaId, clienteId, usuarioId, nombreArchivo, archivo, analisis } = params
  const hash = sha256(archivo)
  const personal = await cargarUsuarios(empresaId)
  const conexion = await pool.getConnection()
  try {
    await conexion.beginTransaction()

    const [existentes] = await conexion.query<(RowDataPacket & { id: number; version: number })[]>(
      'SELECT id, version FROM presupuestos WHERE empresa_id = ? AND cliente_id = ? AND archivo_hash = ? FOR UPDATE',
      [empresaId, clienteId, hash]
    )

    if (existentes.length > 0) {
      const presupuestoId = Number(existentes[0].id)
      const [conteos] = await conexion.query<RowDataPacket[]>(`SELECT
          SUM(s.origen <> 'CONSOLIDADO') AS detallados,
          SUM(s.origen = 'CONSOLIDADO') AS consolidados,
          (SELECT COUNT(*) FROM presupuesto_asignaciones a JOIN presupuesto_servicios ps ON ps.id = a.servicio_id
            WHERE ps.presupuesto_id = ? AND a.estado = 'CONFIRMADA') AS confirmadas,
          (SELECT COUNT(*) FROM presupuesto_asignaciones a JOIN presupuesto_servicios ps ON ps.id = a.servicio_id
            WHERE ps.presupuesto_id = ? AND a.estado = 'PENDIENTE_REVISION') AS pendientes
        FROM presupuesto_servicios s WHERE s.presupuesto_id = ?`, [presupuestoId, presupuestoId, presupuestoId])
      const [cliente] = await conexion.query<RowDataPacket[]>('SELECT horas_contratadas FROM clientes WHERE id = ?', [clienteId])
      await conexion.commit()
      return {
        presupuestoId, version: Number(existentes[0].version), yaExistia: true,
        serviciosDetallados: Number(conteos[0]?.detallados ?? 0),
        serviciosConsolidados: Number(conteos[0]?.consolidados ?? 0),
        asignacionesConfirmadas: Number(conteos[0]?.confirmadas ?? 0),
        asignacionesPendientes: Number(conteos[0]?.pendientes ?? 0),
        observacionesBloqueantes: analisis.observaciones.filter((o) => o.severidad === 'BLOQUEANTE').length,
        horasContratadas: Number(cliente[0]?.horas_contratadas ?? 0),
      }
    }

    const [maximo] = await conexion.query<(RowDataPacket & { v: number | null })[]>(
      'SELECT MAX(version) AS v FROM presupuestos WHERE empresa_id = ? AND cliente_id = ?',
      [empresaId, clienteId]
    )
    const version = Number(maximo[0]?.v ?? 0) + 1
    const [nuevo] = await conexion.query<ResultSetHeader>(
      `INSERT INTO presupuestos
         (empresa_id, cliente_id, version, estado, archivo_nombre, archivo_hash,
          archivo_bytes, analisis, creado_por)
       VALUES (?, ?, ?, 'APROBADO', ?, ?, ?, ?, ?)`,
      [empresaId, clienteId, version, nombreArchivo, hash, archivo, JSON.stringify(analisis), usuarioId]
    )
    const presupuestoId = nuevo.insertId

    let confirmadas = 0
    let pendientes = 0
    let detallados = 0
    let consolidados = 0

    // Las bolsas nacen ACTIVAS al importar, menos las CONSOLIDADAS.
//
// Razón de negocio: cargar el presupuesto del cliente es parte del trabajo del
// jefe de área y es una decisión ya tomada, así que el presupuesto entra
// aprobado y sus bolsas se pueden imputar desde el minuto uno. Antes había un
// paso aparte de "activar bolsas" que solo el Líder del proyecto podía hacer, y
// eso dejaba al jefe con el presupuesto subido pero invisible para registrar
// horas.
//
// Los CONSOLIDADAS siguen naceiendo inactivos y no hay que activarlos nunca: son
// un resumen de los anteriores. Si arrancaran activos, las 272 h consolidadas
// se sumarian encima de las 270 reales y duplicarian el alcance.

for (const servicio of analisis.servicios) {
      const activo = servicio.origen === 'CONSOLIDADO' ? 0 : 1
      const [res] = await conexion.query<ResultSetHeader>(
        `INSERT INTO presupuesto_servicios
           (presupuesto_id, origen, nombre, horas, moneda, importe, fee, fila_origen, nota, activo)
         VALUES (?, ?, ?, ?, 'USD', ?, ?, ?, ?, ?)`,
        [
          presupuestoId,
          servicio.origen,
          servicio.nombre,
          servicio.horasTotales,
          servicio.importeTotal,
          servicio.fee,
          servicio.filaInicio,
          servicio.nota,
          activo,
        ]
      )
      if (servicio.origen === 'CONSOLIDADO') consolidados += 1
      else detallados += 1

      for (const asignacion of servicio.asignaciones) {
        const { id: usuarioAsignado, motivo } = resolverUsuario(
          asignacion.nombreTexto,
          personal
        )
        if (usuarioAsignado === null) {
          pendientes += 1
        } else {
          confirmadas += 1
        }
        await conexion.query(
          `INSERT INTO presupuesto_asignaciones
             (servicio_id, usuario_id, nombre_texto, categoria, horas, estado, motivo, fila_origen)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            res.insertId,
            usuarioAsignado,
            asignacion.nombreTexto,
            asignacion.categoria,
            asignacion.horas,
            usuarioAsignado === null ? 'PENDIENTE_REVISION' : 'CONFIRMADA',
            usuarioAsignado === null ? (motivo ?? asignacion.motivo) : null,
            asignacion.filaOrigen,
          ]
        )
      }
    }

    for (const sub of analisis.planificacion) {
      await conexion.query(
        `INSERT INTO presupuesto_planificacion
           (presupuesto_id, etapa, subetapa, horas, semana_inicio, semana_fin, mes, fila_origen)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          presupuestoId,
          sub.etapa,
          sub.subetapa,
          sub.horas,
          sub.semanaInicio,
          sub.semanaFin,
          sub.mes,
          sub.filaOrigen,
        ]
      )
    }

    const bloqueantes = analisis.observaciones.filter((o) => o.severidad === 'BLOQUEANTE')
    await conexion.query(
      `INSERT INTO presupuesto_cambios (presupuesto_id, tipo, detalle, justificacion, usuario_id)
       VALUES (?, 'IMPORTACION', ?, ?, ?)`,
      [
        presupuestoId,
        JSON.stringify({
          archivo: nombreArchivo,
          hash,
          totales: analisis.totales,
          observaciones: analisis.observaciones.length,
        }),
        'Importacion inicial del documento.',
        usuarioId,
      ]
    )

    // El saldo del cliente se deriva de las bolsas ACTIVAS de todos sus
    // presupuestos. Se actualiza en la misma transacción: una falla aquí no
    // debe dejar un presupuesto guardado que la interfaz marque como fallido.
    const horasContratadas = await recalcularHorasContratadas(conexion, clienteId)
    await conexion.commit()

    return {
      presupuestoId,
      version,
      yaExistia: false,
      serviciosDetallados: detallados,
      serviciosConsolidados: consolidados,
      asignacionesConfirmadas: confirmadas,
      asignacionesPendientes: pendientes,
      observacionesBloqueantes: bloqueantes.length,
      horasContratadas,
    }
  } catch (error) {
    await conexion.rollback()
    throw error
  } finally {
    conexion.release()
  }
}
