import { NextResponse } from 'next/server'
import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise'
import pool from '@/lib/db'
import { getUserFromRequest } from '@/lib/auth'
import { esAdministrador, esJefeDeArea } from '@/lib/permisos'

function fechaValida(valor: unknown): valor is string {
  if (typeof valor !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(valor)) return false
  const fecha = new Date(`${valor}T00:00:00Z`)
  return !Number.isNaN(fecha.getTime()) && fecha.toISOString().slice(0, 10) === valor
}

export async function GET(request: Request) {
  const user = await getUserFromRequest(request)
  if (!user) return NextResponse.json({ error: 'No autorizado.' }, { status: 401 })
  const url = new URL(request.url)
  const verArea = url.searchParams.get('alcance') === 'area' && (esJefeDeArea(user) || esAdministrador(user))
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT p.id, p.usuario_id, u.nombre AS usuario_nombre, p.nombre,
      DATE_FORMAT(p.fecha_inicio, '%Y-%m-%d') AS fecha_inicio,
      DATE_FORMAT(p.fecha_fin, '%Y-%m-%d') AS fecha_fin,
      p.minutos_diarios, p.activo
     FROM permisos_ausencia p JOIN usuarios u ON u.id = p.usuario_id
     WHERE ${verArea ? 'u.area_id = ?' : 'p.usuario_id = ?'}
     ORDER BY p.activo DESC, p.fecha_fin DESC, p.id DESC`,
    [verArea ? user.area_id : user.id],
  )
  return NextResponse.json(rows)
}

export async function POST(request: Request) {
  const user = await getUserFromRequest(request)
  if (!user) return NextResponse.json({ error: 'No autorizado.' }, { status: 401 })
  if (!esJefeDeArea(user) && !esAdministrador(user)) return NextResponse.json({ error: 'Solo un jefe de área o administrador puede habilitar permisos.' }, { status: 403 })
  const body = await request.json().catch(() => null) as Record<string, unknown> | null
  const usuarioId = Number(body?.usuario_id)
  const nombre = typeof body?.nombre === 'string' ? body.nombre.trim() : ''
  const minutos = Number(body?.minutos_diarios)
  if (!Number.isInteger(usuarioId) || usuarioId <= 0 || !nombre || nombre.length > 120 || !fechaValida(body?.fecha_inicio) || !fechaValida(body?.fecha_fin) || body.fecha_fin < body.fecha_inicio || !Number.isInteger(minutos) || minutos < 1 || minutos > 540) {
    return NextResponse.json({ error: 'Indica persona, nombre, vigencia y minutos diarios válidos (máximo 9 horas).' }, { status: 400 })
  }
  const [personas] = await pool.query<RowDataPacket[]>(
    `SELECT u.area_id FROM usuarios u WHERE u.id = ? AND u.activo = TRUE ${esJefeDeArea(user) ? 'AND u.area_id = ?' : ''} LIMIT 1`,
    esJefeDeArea(user) ? [usuarioId, user.area_id] : [usuarioId],
  )
  if (!personas.length || personas[0].area_id == null) return NextResponse.json({ error: 'La persona no pertenece a tu área.' }, { status: 403 })
  const [resultado] = await pool.query<ResultSetHeader>(
    `INSERT INTO permisos_ausencia (usuario_id, area_id, nombre, fecha_inicio, fecha_fin, minutos_diarios, autorizado_por)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [usuarioId, personas[0].area_id, nombre, body.fecha_inicio, body.fecha_fin, minutos, user.id],
  )
  return NextResponse.json({ ok: true, id: resultado.insertId })
}

export async function DELETE(request: Request) {
  const user = await getUserFromRequest(request)
  if (!user) return NextResponse.json({ error: 'No autorizado.' }, { status: 401 })
  if (!esJefeDeArea(user) && !esAdministrador(user)) return NextResponse.json({ error: 'No autorizado.' }, { status: 403 })
  const id = Number(new URL(request.url).searchParams.get('id'))
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: 'Permiso inválido.' }, { status: 400 })
  const [resultado] = await pool.query<ResultSetHeader>(
    `UPDATE permisos_ausencia p JOIN usuarios u ON u.id = p.usuario_id
     SET p.activo = FALSE WHERE p.id = ? ${esJefeDeArea(user) ? 'AND u.area_id = ?' : ''}`,
    esJefeDeArea(user) ? [id, user.area_id] : [id],
  )
  return resultado.affectedRows ? NextResponse.json({ ok: true }) : NextResponse.json({ error: 'Permiso no encontrado.' }, { status: 404 })
}
