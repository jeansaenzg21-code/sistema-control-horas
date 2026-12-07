import { NextResponse } from 'next/server'
import type { RowDataPacket } from 'mysql2/promise'
import pool from '@/lib/db'
import { getEmpresaContext, getUserFromRequest } from '@/lib/auth'
import { esAdministrador } from '@/lib/permisos'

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
    const [filas] = await pool.query<RowDataPacket[]>(
      `SELECT sa.usuario_id, sa.area_id FROM socios_areas sa
       JOIN usuarios u ON u.id = sa.usuario_id
       JOIN areas primaria ON primaria.id = u.area_id
       JOIN areas secundaria ON secundaria.id = sa.area_id
       WHERE u.rol = 'SOCIO' AND primaria.empresa_id = ? AND secundaria.empresa_id = ?`,
      [contexto.empresaId, contexto.empresaId]
    )
    return NextResponse.json(filas, { headers: { 'Cache-Control': 'no-store' } })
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
        `SELECT u.area_id FROM usuarios u JOIN areas a ON a.id = u.area_id
         WHERE u.id = ? AND u.rol = 'SOCIO' AND a.empresa_id = ? FOR UPDATE`,
        [usuarioId, contexto.empresaId]
      )
      if (!socios.length) { await db.rollback(); return NextResponse.json({ error: 'Socio no encontrado en esta empresa.' }, { status: 404 }) }
      if (secundariaId !== null) {
        if (Number(socios[0].area_id) === secundariaId) { await db.rollback(); return NextResponse.json({ error: 'La segunda división debe ser distinta de la principal.' }, { status: 400 }) }
        const [areas] = await db.query<RowDataPacket[]>('SELECT id FROM areas WHERE id = ? AND empresa_id = ? AND activo = TRUE', [secundariaId, contexto.empresaId])
        if (!areas.length) { await db.rollback(); return NextResponse.json({ error: 'La segunda división no está activa en esta empresa.' }, { status: 400 }) }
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
