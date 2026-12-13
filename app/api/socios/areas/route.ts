import { NextResponse } from 'next/server'
import type { RowDataPacket } from 'mysql2/promise'
import pool from '@/lib/db'
import { getEmpresaContext, getUserFromRequest } from '@/lib/auth'
import { esAdministrador } from '@/lib/permisos'
import { eliminarUsuarioCompleto } from '@/lib/eliminacion-registros'

async function acceso(request: Request) {
  const usuario = await getUserFromRequest(request)
  if (!usuario || !esAdministrador(usuario)) return null
  const { activa } = await getEmpresaContext(usuario)
  return activa ? { empresaId: activa.id } : null
}

async function tablaDisponible() {
  const [filas] = await pool.query<RowDataPacket[]>(
    "SELECT COUNT(*) AS total FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'socios_areas'"
  )
  return Number(filas[0]?.total ?? 0) > 0
}

export async function GET(request: Request) {
  try {
    const contexto = await acceso(request)
    if (!contexto) return NextResponse.json({ error: 'No autorizado.' }, { status: 403 })
    if (!(await tablaDisponible())) return NextResponse.json({ error: 'Falta aplicar la migración sql/002-socios-areas.sql.' }, { status: 503 })
    const [areas] = await pool.query<RowDataPacket[]>(
      `SELECT a.id, a.empresa_id, a.nombre, a.activo, e.nombre AS empresa_nombre
       FROM areas a JOIN empresa e ON e.id = a.empresa_id
       ORDER BY e.nombre, a.nombre`
    )
    const [socios] = await pool.query<RowDataPacket[]>(
      `SELECT u.id, u.nombre, COALESCE(u.correo, '') AS correo, u.usuario,
              COALESCE(u.cargo, '') AS cargo, u.area_id, u.activo,
              a.nombre AS area_nombre, e.nombre AS empresa_nombre,
              sa.area_id AS area_secundaria_id
       FROM usuarios u
       LEFT JOIN areas a ON a.id = u.area_id
       LEFT JOIN empresa e ON e.id = a.empresa_id
       LEFT JOIN socios_areas sa ON sa.usuario_id = u.id
       WHERE u.rol = 'SOCIO' ORDER BY u.nombre`
    )
    return NextResponse.json({ areas, socios }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (fallo) {
    console.error('Error al listar las áreas de socios:', fallo)
    return NextResponse.json({ error: 'No se pudieron cargar las áreas de socios.' }, { status: 500 })
  }
}

export async function PUT(request: Request) {
  try {
    const contexto = await acceso(request)
    if (!contexto) return NextResponse.json({ error: 'No autorizado.' }, { status: 403 })
    if (!(await tablaDisponible())) return NextResponse.json({ error: 'Falta aplicar la migración sql/002-socios-areas.sql.' }, { status: 503 })
    const cuerpo = await request.json().catch(() => null) as { usuario_id?: unknown; area_secundaria_id?: unknown } | null
    const usuarioId = Number(cuerpo?.usuario_id)
    const secundariaId = cuerpo?.area_secundaria_id == null || cuerpo.area_secundaria_id === '' ? null : Number(cuerpo.area_secundaria_id)
    if (!Number.isInteger(usuarioId) || usuarioId <= 0 || (secundariaId !== null && (!Number.isInteger(secundariaId) || secundariaId <= 0))) {
      return NextResponse.json({ error: 'Selecciona un socio y una división válidos.' }, { status: 400 })
    }
    const db = await pool.getConnection()
    try {
      await db.beginTransaction()
      const [socios] = await db.query<RowDataPacket[]>(
        `SELECT u.area_id FROM usuarios u
         WHERE u.id = ? AND u.rol = 'SOCIO' FOR UPDATE`,
        [usuarioId]
      )
      if (!socios.length) { await db.rollback(); return NextResponse.json({ error: 'Socio no encontrado.' }, { status: 404 }) }
      if (secundariaId !== null) {
        if (Number(socios[0].area_id) === secundariaId) { await db.rollback(); return NextResponse.json({ error: 'La segunda división debe ser distinta de la principal.' }, { status: 400 }) }
        const [areas] = await db.query<RowDataPacket[]>('SELECT id FROM areas WHERE id = ? AND activo = TRUE', [secundariaId])
        if (!areas.length) { await db.rollback(); return NextResponse.json({ error: 'La segunda división no está activa.' }, { status: 400 }) }
      }
      await db.query('DELETE FROM socios_areas WHERE usuario_id = ?', [usuarioId])
      if (secundariaId !== null) await db.query('INSERT INTO socios_areas (usuario_id, area_id) VALUES (?, ?)', [usuarioId, secundariaId])
      await db.commit()
      return NextResponse.json({ ok: true })
    } catch (fallo) {
      await db.rollback()
      throw fallo
    } finally { db.release() }
  } catch (fallo) {
    console.error('Error al guardar las áreas del socio:', fallo)
    return NextResponse.json({ error: 'No se pudieron guardar las áreas del socio.' }, { status: 500 })
  }
}

export async function DELETE(request: Request) {
  const admin = await getUserFromRequest(request)
  if (!admin || !esAdministrador(admin)) return NextResponse.json({ error: 'No autorizado.' }, { status: 403 })
  const id = Number(new URL(request.url).searchParams.get('usuario_id'))
  if (!Number.isInteger(id) || id <= 0 || id === admin.id) return NextResponse.json({ error: 'Socio no válido.' }, { status: 400 })
  const conexion = await pool.getConnection()
  try {
    await conexion.beginTransaction()
    const [socios] = await conexion.query<RowDataPacket[]>("SELECT id FROM usuarios WHERE id = ? AND rol = 'SOCIO' FOR UPDATE", [id])
    if (!socios.length) { await conexion.rollback(); return NextResponse.json({ error: 'Socio no encontrado.' }, { status: 404 }) }
    const [horas] = await conexion.query<RowDataPacket[]>('SELECT id FROM actividades WHERE usuario_id = ? LIMIT 1', [id])
    if (horas.length) { await conexion.rollback(); return NextResponse.json({ error: 'Este socio tiene actividades históricas y no puede eliminarse sin perderlas. Puedes revocar su rol.' }, { status: 409 }) }
    await eliminarUsuarioCompleto(conexion, id, admin.id)
    await conexion.commit()
    return NextResponse.json({ ok: true })
  } catch (fallo) {
    await conexion.rollback()
    console.error('Error al eliminar socio:', fallo)
    return NextResponse.json({ error: 'No se pudo eliminar al socio.' }, { status: 500 })
  } finally { conexion.release() }
}
