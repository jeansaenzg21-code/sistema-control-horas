import { NextResponse } from 'next/server'
import pool from '@/lib/db'
import { getUserFromRequest } from '@/lib/auth'
import { esAdministrador } from '@/lib/permisos'
import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise'
import { hashearPassword, validarPassword } from '@/lib/validacion-password'
import { eliminarUsuarioCompleto } from '@/lib/eliminacion-registros'

const DIRECCION = "LOWER(REPLACE(REPLACE(a.nombre, 'ó', 'o'), 'í', 'i')) = 'direccion'"

async function autorizado(request: Request) {
  const user = await getUserFromRequest(request)
  return user && esAdministrador(user) ? user : null
}

// Dirección es un órgano compartido. Su área de origen se conserva para no
// romper las referencias de usuarios, actividades y sesiones anteriores.
export async function GET(request: Request) {
  try {
    const user = await autorizado(request)
    if (!user) return NextResponse.json({ error: 'No autorizado.' }, { status: 403 })
    const [personas] = await pool.query(
      `SELECT u.id, u.nombre, u.correo, u.cargo, u.usuario, u.activo, u.rol, a.nombre AS area_nombre
         FROM usuarios u
         LEFT JOIN areas a ON a.id = u.area_id
        WHERE ${DIRECCION} OR u.rol = 'SOCIO'
        ORDER BY u.activo DESC, u.nombre`
    )
    return NextResponse.json(personas, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    console.error('Error al consultar el directorio:', error)
    return NextResponse.json({ error: 'No se pudo cargar el directorio.' }, { status: 500 })
  }
}

export async function POST(request: Request) {
  try {
    if (!(await autorizado(request))) return NextResponse.json({ error: 'No autorizado.' }, { status: 403 })
    const body = await request.json() as Record<string, unknown>
    const nombre = String(body.nombre ?? '').trim()
    const usuario = String(body.usuario ?? '').trim()
    const correo = String(body.correo ?? '').trim()
    const cargo = String(body.cargo ?? '').trim() || null
    const password = String(body.password ?? '')
    if (!nombre || !usuario) return NextResponse.json({ error: 'Nombre y usuario son obligatorios.' }, { status: 400 })
    const validacion = validarPassword(password)
    if (!validacion.ok) return NextResponse.json({ error: validacion.error }, { status: 400 })
    const [areas] = await pool.query<RowDataPacket[]>(`SELECT a.id FROM areas a WHERE ${DIRECCION} AND a.activo = TRUE ORDER BY a.id LIMIT 1`)
    if (!areas.length) return NextResponse.json({ error: 'No existe una división Dirección activa para asignar esta cuenta.' }, { status: 409 })
    const [result] = await pool.query<ResultSetHeader>(
      `INSERT INTO usuarios (nombre, correo, usuario, password_hash, rol, area_id, cargo)
       VALUES (?, ?, ?, ?, 'PERSONAL', ?, ?)`,
      [nombre, correo, usuario, await hashearPassword(password), Number(areas[0].id), cargo]
    )
    return NextResponse.json({ id: result.insertId }, { status: 201 })
  } catch (error) {
    if ((error as { code?: string }).code === 'ER_DUP_ENTRY') return NextResponse.json({ error: 'El usuario o correo ya existe.' }, { status: 409 })
    console.error('Error al crear miembro del directorio:', error)
    return NextResponse.json({ error: 'No se pudo crear la cuenta.' }, { status: 500 })
  }
}

export async function PUT(request: Request) {
  try {
    if (!(await autorizado(request))) return NextResponse.json({ error: 'No autorizado.' }, { status: 403 })
    const body = await request.json() as Record<string, unknown>
    const id = Number(body.id)
    if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: 'Persona no válida.' }, { status: 400 })
    const nombre = String(body.nombre ?? '').trim()
    const usuario = String(body.usuario ?? '').trim()
    if (!nombre || !usuario) return NextResponse.json({ error: 'Nombre y usuario son obligatorios.' }, { status: 400 })
    const campos = ['u.nombre = ?', 'u.usuario = ?', 'u.correo = ?', 'u.cargo = ?']
    const valores: unknown[] = [nombre, usuario, String(body.correo ?? '').trim(), String(body.cargo ?? '').trim() || null]
    if (body.password) {
      const validacion = validarPassword(String(body.password))
      if (!validacion.ok) return NextResponse.json({ error: validacion.error }, { status: 400 })
      campos.push('u.password_hash = ?')
      valores.push(await hashearPassword(String(body.password)))
    }
    valores.push(id)
    const [result] = await pool.query<ResultSetHeader>(
      `UPDATE usuarios u JOIN areas a ON a.id = u.area_id SET ${campos.join(', ')} WHERE u.id = ? AND ${DIRECCION}`,
      valores
    )
    if (!result.affectedRows) return NextResponse.json({ error: 'Persona no encontrada en el directorio.' }, { status: 404 })
    return NextResponse.json({ ok: true })
  } catch (error) {
    if ((error as { code?: string }).code === 'ER_DUP_ENTRY') return NextResponse.json({ error: 'El usuario o correo ya existe.' }, { status: 409 })
    console.error('Error al editar miembro del directorio:', error)
    return NextResponse.json({ error: 'No se pudo actualizar la cuenta.' }, { status: 500 })
  }
}

export async function DELETE(request: Request) {
  const admin = await autorizado(request)
  if (!admin) return NextResponse.json({ error: 'No autorizado.' }, { status: 403 })
  const id = Number(new URL(request.url).searchParams.get('id'))
  if (!Number.isInteger(id) || id <= 0 || id === admin.id) return NextResponse.json({ error: 'Persona no válida.' }, { status: 400 })
  const conexion = await pool.getConnection()
  try {
    await conexion.beginTransaction()
    const [personas] = await conexion.query<RowDataPacket[]>(`SELECT u.id FROM usuarios u JOIN areas a ON a.id = u.area_id WHERE u.id = ? AND ${DIRECCION} FOR UPDATE`, [id])
    if (!personas.length) { await conexion.rollback(); return NextResponse.json({ error: 'Persona no encontrada en el directorio.' }, { status: 404 }) }
    const [horas] = await conexion.query<RowDataPacket[]>('SELECT id FROM actividades WHERE usuario_id = ? LIMIT 1', [id])
    if (horas.length) { await conexion.rollback(); return NextResponse.json({ error: 'Esta cuenta tiene actividades históricas y no puede eliminarse sin perderlas.' }, { status: 409 }) }
    await eliminarUsuarioCompleto(conexion, id, admin.id)
    await conexion.commit()
    return NextResponse.json({ ok: true })
  } catch (error) {
    await conexion.rollback()
    console.error('Error al eliminar miembro del directorio:', error)
    return NextResponse.json({ error: 'No se pudo eliminar la cuenta.' }, { status: 500 })
  } finally { conexion.release() }
}
