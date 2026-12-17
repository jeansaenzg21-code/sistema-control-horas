import { NextResponse } from 'next/server'
import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise'
import pool from '@/lib/db'
import { getUserFromRequest } from '@/lib/auth'
import { notifyActivityChange } from '@/lib/events'

const patron = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/

export async function GET(request: Request) {
  const user = await getUserFromRequest(request)
  if (!user) return NextResponse.json({ error: 'No autorizado.' }, { status: 401 })
  const url = new URL(request.url)
  const desde = url.searchParams.get('desde')
  const hasta = url.searchParams.get('hasta')
  if (!desde || !hasta || !/^\d{4}-\d{2}-\d{2}$/.test(desde) || !/^\d{4}-\d{2}-\d{2}$/.test(hasta)) return NextResponse.json({ error: 'Período inválido.' }, { status: 400 })
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT r.id, r.permiso_id, p.nombre,
       CONCAT(DATE_FORMAT(r.inicio, '%Y-%m-%dT%H:%i:%s'), '-05:00') AS inicio,
       CONCAT(DATE_FORMAT(r.fin, '%Y-%m-%dT%H:%i:%s'), '-05:00') AS fin,
       TIMESTAMPDIFF(SECOND, r.inicio, r.fin) AS duracion_segundos
     FROM registros_permiso_ausencia r JOIN permisos_ausencia p ON p.id = r.permiso_id
     WHERE r.usuario_id = ? AND r.inicio >= ? AND r.inicio < DATE_ADD(?, INTERVAL 1 DAY)
     ORDER BY r.inicio`, [user.id, desde, hasta],
  )
  return NextResponse.json(rows)
}

export async function POST(request: Request) {
  const user = await getUserFromRequest(request)
  if (!user) return NextResponse.json({ error: 'No autorizado.' }, { status: 401 })
  const body = await request.json().catch(() => null) as Record<string, unknown> | null
  const permisoId = Number(body?.permiso_id)
  const inicio = body?.inicio
  const fin = body?.fin
  if (!Number.isInteger(permisoId) || permisoId <= 0 || typeof inicio !== 'string' || typeof fin !== 'string' || !patron.test(inicio) || !patron.test(fin) || inicio.slice(0, 10) !== fin.slice(0, 10) || fin <= inicio) {
    return NextResponse.json({ error: 'Selecciona un permiso y un horario válido del mismo día.' }, { status: 400 })
  }
  const inicioDb = inicio.replace('T', ' ') + ':00'
  const finDb = fin.replace('T', ' ') + ':00'
  const inicioActividad = new Date(inicio + ':00-05:00')
  const finActividad = new Date(fin + ':00-05:00')
  const duracion = (Date.parse(fin + ':00-05:00') - Date.parse(inicio + ':00-05:00')) / 60000
  if (duracion <= 0 || duracion > 540 || Date.parse(fin + ':00-05:00') > Date.now()) return NextResponse.json({ error: 'El horario no puede estar en el futuro ni superar 9 horas.' }, { status: 400 })
  const conexion = await pool.getConnection()
  try {
    await conexion.beginTransaction()
    // La fila del usuario serializa registros simultáneos con permisos distintos.
    await conexion.query('SELECT id FROM usuarios WHERE id = ? FOR UPDATE', [user.id])
    const [permisos] = await conexion.query<RowDataPacket[]>(
      `SELECT id, minutos_diarios FROM permisos_ausencia WHERE id = ? AND usuario_id = ? AND activo = TRUE
       AND fecha_inicio <= ? AND fecha_fin >= ? FOR UPDATE`, [permisoId, user.id, inicio.slice(0, 10), inicio.slice(0, 10)],
    )
    if (!permisos.length) return NextResponse.json({ error: 'El permiso no está habilitado para esa fecha.' }, { status: 403 })
    const [totales] = await conexion.query<RowDataPacket[]>(
      `SELECT COALESCE(SUM(TIMESTAMPDIFF(MINUTE, inicio, fin)), 0) AS minutos
       FROM registros_permiso_ausencia WHERE permiso_id = ? AND DATE(inicio) = ?`, [permisoId, inicio.slice(0, 10)],
    )
    if (Number(totales[0].minutos) + duracion > Number(permisos[0].minutos_diarios)) return NextResponse.json({ error: 'Las horas superan lo autorizado para ese día.' }, { status: 409 })
    const [cruces] = await conexion.query<RowDataPacket[]>(
      `SELECT id FROM registros_permiso_ausencia WHERE usuario_id = ? AND inicio < ? AND fin > ? LIMIT 1`, [user.id, finDb, inicioDb],
    )
    if (cruces.length) return NextResponse.json({ error: 'Ese horario se cruza con otro permiso registrado.' }, { status: 409 })
    const [actividades] = await conexion.query<RowDataPacket[]>(
      `SELECT id FROM actividades WHERE usuario_id = ? AND inicio < ? AND COALESCE(fin, NOW()) > ? LIMIT 1`, [user.id, finActividad, inicioActividad],
    )
    if (actividades.length) return NextResponse.json({ error: 'Ese horario se cruza con una actividad registrada.' }, { status: 409 })
    const [resultado] = await conexion.query<ResultSetHeader>(
      `INSERT INTO registros_permiso_ausencia (permiso_id, usuario_id, inicio, fin) VALUES (?, ?, ?, ?)`,
      [permisoId, user.id, inicioDb, finDb],
    )
    await conexion.commit()
    notifyActivityChange(user.id)
    return NextResponse.json({ ok: true, id: resultado.insertId })
  } catch (error) {
    console.error('Error al registrar permiso de ausencia:', error)
    return NextResponse.json({ error: 'No se pudo registrar el permiso.' }, { status: 500 })
  } finally {
    await conexion.rollback().catch(() => undefined)
    conexion.release()
  }
}

export async function DELETE(request: Request) {
  const user = await getUserFromRequest(request)
  if (!user) return NextResponse.json({ error: 'No autorizado.' }, { status: 401 })
  const id = Number(new URL(request.url).searchParams.get('id'))
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: 'Registro inválido.' }, { status: 400 })
  const [resultado] = await pool.query<ResultSetHeader>(
    'DELETE FROM registros_permiso_ausencia WHERE id = ? AND usuario_id = ?', [id, user.id],
  )
  if (!resultado.affectedRows) return NextResponse.json({ error: 'Registro no encontrado.' }, { status: 404 })
  notifyActivityChange(user.id)
  return NextResponse.json({ ok: true })
}
