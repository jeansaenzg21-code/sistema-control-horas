import { NextResponse } from 'next/server'
import pool from '@/lib/db'
import { getEmpresaContext, getUserFromRequest } from '@/lib/auth'
import { esAdmin } from '@/lib/excepciones'
import { columnaExiste } from '@/lib/esquema'
import { NOMBRES_SUBRAMAS, SUBRAMAS_ADMINISTRACION, normalizarNombreActividad } from '@/lib/administracion-subramas'
import type { RowDataPacket } from 'mysql2/promise'

async function subramasDisponibles() {
  const [filas] = await pool.query<RowDataPacket[]>("SELECT COUNT(*) AS total FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'administracion_usuario_subramas'")
  return Number(filas[0]?.total ?? 0) > 0
}

async function columnaExclusionesDisponible() {
  const [filas] = await pool.query<RowDataPacket[]>("SELECT COUNT(*) AS total FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'administracion_usuario_subramas' AND COLUMN_NAME = 'actividades_excluidas'")
  return Number(filas[0]?.total ?? 0) > 0
}

async function prepararSubramas() {
  await pool.query(`CREATE TABLE IF NOT EXISTS administracion_usuario_subramas (
    usuario_id BIGINT UNSIGNED NOT NULL,
    subrama VARCHAR(60) NOT NULL,
    actividades_excluidas TEXT NULL,
    PRIMARY KEY (usuario_id, subrama)
  )`)
  if (!(await columnaExclusionesDisponible())) {
    await pool.query('ALTER TABLE administracion_usuario_subramas ADD COLUMN actividades_excluidas TEXT NULL')
  }
}

/**
 * Resumen del catálogo de actividades por división.
 *
 * Es lo único que permite ver el catálogo desde la aplicación: hasta ahora
 * `tipos_actividad` no se podía ni listar ni editar, y los tipos de una área
 * solo aparecían en el desplegable de "iniciar actividad", ya filtrados por el
 * área del usuario. Sin esto, una importación no tenía forma de verificarse
 * desde la pantalla.
 *
 * Cuenta también las inactivas y las que tienen horas imputadas, que son los
 * dos datos que hacen falta para entender por qué un área no cuadra con el
 * archivo.
 */
export async function GET(request: Request) {
  try {
    const user = await getUserFromRequest(request)
    if (!user || !esAdmin(user)) return NextResponse.json({ error: 'No autorizado.' }, { status: 403 })
    const context = await getEmpresaContext(user)
    if (!context.activa) return NextResponse.json({ error: 'No hay una empresa activa.' }, { status: 409 })

    const hayCodigo = await columnaExiste('tipos_actividad', 'codigo')
    const global = new URL(request.url).searchParams.get('alcance') === 'global'
    const sumaCodigo = hayCodigo ? 'SUM(ta.codigo IS NOT NULL)' : '0'

    const [areasFilas] = await pool.query(
      `SELECT ar.id,
              ar.nombre,
              emp.nombre AS empresa_nombre,
              ar.activo,
              COALESCE(SUM(ta.activo = TRUE), 0) AS activas,
              COALESCE(SUM(ta.activo = FALSE), 0) AS inactivas,
              COALESCE(${sumaCodigo}, 0) AS con_codigo,
              COALESCE(SUM(ta.activo = TRUE), 0) = 0 AS usa_generales,
              COALESCE(SUM(ta.id IS NOT NULL AND ta.id IN (
                SELECT DISTINCT tipo_actividad_id FROM actividades
              )), 0) AS en_uso
         FROM areas ar
         JOIN empresa emp ON emp.id = ar.empresa_id
         LEFT JOIN tipos_actividad ta ON ta.area_id = ar.id AND ta.es_general = FALSE
        WHERE ${global ? '1 = 1' : 'ar.empresa_id = ?'}
        GROUP BY ar.id, ar.nombre, ar.activo, emp.nombre
        ORDER BY emp.nombre, ar.nombre`,
      global ? [] : [context.activa.id]
    )

    const [generalesFilas] = await pool.query(
      'SELECT id, nombre FROM tipos_actividad WHERE es_general = TRUE AND activo = TRUE ORDER BY nombre'
    )

    const [tiposFilas] = await pool.query(
      `SELECT ta.id, ta.area_id, ta.nombre,
              ${hayCodigo ? 'ta.codigo' : 'NULL AS codigo'},
              ta.activo
         FROM tipos_actividad ta
         INNER JOIN areas ar ON ar.id = ta.area_id
        WHERE ${global ? '1 = 1' : 'ar.empresa_id = ?'} AND ta.es_general = FALSE
        ORDER BY ta.nombre`,
      global ? [] : [context.activa.id]
    )

    const actividadesPorArea = new Map<number, Array<Record<string, unknown>>>()
    for (const tipo of tiposFilas as Array<Record<string, unknown>>) {
      const areaId = Number(tipo.area_id)
      const lista = actividadesPorArea.get(areaId) ?? []
      lista.push({
        id: tipo.id,
        nombre: tipo.nombre,
        codigo: tipo.codigo,
        activo: tipo.activo,
      })
      actividadesPorArea.set(areaId, lista)
    }

    const areas = (areasFilas as Array<Record<string, unknown>>).map((area) => ({
      ...area,
      actividades: actividadesPorArea.get(Number(area.id)) ?? [],
    }))

    const [personal] = await pool.query<RowDataPacket[]>(
      `SELECT u.id, u.nombre, u.area_id, a.nombre AS area_nombre, e.nombre AS empresa_nombre
       FROM usuarios u JOIN areas a ON a.id = u.area_id JOIN empresa e ON e.id = a.empresa_id
       WHERE LOWER(REPLACE(a.nombre, 'ó', 'o')) = 'administracion' AND u.activo = TRUE
         AND u.rol IN ('PERSONAL', 'JEFE_AREA') ORDER BY e.nombre, u.nombre`
    )
    const tieneSubramas = await subramasDisponibles()
    const asignaciones = tieneSubramas
      ? (await pool.query<RowDataPacket[]>(`SELECT usuario_id, subrama, ${await columnaExclusionesDisponible() ? 'actividades_excluidas' : 'NULL AS actividades_excluidas'} FROM administracion_usuario_subramas`))[0]
      : []

    return NextResponse.json({
      conCodigo: hayCodigo,
      areas,
      generales: generalesFilas,
      administracion: { personal, asignaciones, disponible: tieneSubramas },
    })
  } catch (error) {
    console.error('Error al obtener el catálogo de actividades:', error)
    return NextResponse.json({ error: 'Error interno del servidor.' }, { status: 500 })
  }
}

export async function POST(request: Request) {
  const user = await getUserFromRequest(request)
  if (!user || !esAdmin(user)) return NextResponse.json({ error: 'No autorizado.' }, { status: 403 })
  try { await prepararSubramas() }
  catch { return NextResponse.json({ error: 'No se pudo preparar la tabla de subramas. Aplica administracion-subramas.sql.' }, { status: 503 }) }
  const body = await request.json().catch(() => ({})) as { usuario_id?: unknown; subramas?: unknown; actividades?: unknown }
  const usuarioId = Number(body.usuario_id)
  const subramas = Array.isArray(body.subramas) ? body.subramas : []
  if (!Number.isInteger(usuarioId) || usuarioId <= 0 || !subramas.every((rama) => typeof rama === 'string' && NOMBRES_SUBRAMAS.includes(rama as typeof NOMBRES_SUBRAMAS[number]))) {
    return NextResponse.json({ error: 'Selecciona una persona y subramas válidas.' }, { status: 400 })
  }
  const actividades = body.actividades && typeof body.actividades === 'object' && !Array.isArray(body.actividades)
    ? body.actividades as Record<string, unknown> : {}
  for (const rama of subramas as Array<keyof typeof SUBRAMAS_ADMINISTRACION>) {
    const elegidas = actividades[rama] ?? SUBRAMAS_ADMINISTRACION[rama]
    if (!Array.isArray(elegidas) || !elegidas.every((nombre) => typeof nombre === 'string' && SUBRAMAS_ADMINISTRACION[rama].some((opcion) => normalizarNombreActividad(opcion) === normalizarNombreActividad(nombre)))) {
      return NextResponse.json({ error: `Las actividades de ${rama} no son válidas.` }, { status: 400 })
    }
  }
  const [personas] = await pool.query<RowDataPacket[]>(
    `SELECT u.id FROM usuarios u JOIN areas a ON a.id = u.area_id
     WHERE u.id = ? AND u.activo = TRUE AND LOWER(REPLACE(a.nombre, 'ó', 'o')) = 'administracion' LIMIT 1`, [usuarioId]
  )
  if (!personas.length) return NextResponse.json({ error: 'La persona no pertenece a Administración.' }, { status: 404 })
  const db = await pool.getConnection()
  try {
    await db.beginTransaction()
    await db.query('DELETE FROM administracion_usuario_subramas WHERE usuario_id = ?', [usuarioId])
    for (const rama of [...new Set(subramas)] as Array<keyof typeof SUBRAMAS_ADMINISTRACION>) {
      const elegidas = (actividades[rama] ?? SUBRAMAS_ADMINISTRACION[rama]) as string[]
      const excluidas = SUBRAMAS_ADMINISTRACION[rama].filter((nombre) => !elegidas.some((elegida) => normalizarNombreActividad(elegida) === normalizarNombreActividad(nombre)))
      await db.query('INSERT INTO administracion_usuario_subramas (usuario_id, subrama, actividades_excluidas) VALUES (?, ?, ?)', [usuarioId, rama, JSON.stringify(excluidas)])
    }
    await db.commit()
    return NextResponse.json({ ok: true })
  } catch (error) {
    await db.rollback()
    console.error('Error al asignar subramas de Administración:', error)
    return NextResponse.json({ error: 'No se pudieron guardar las asignaciones.' }, { status: 500 })
  } finally { db.release() }
}
