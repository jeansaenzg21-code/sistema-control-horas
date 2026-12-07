import { NextResponse } from 'next/server'
import pool from '@/lib/db'
import { getUserFromRequest, hashToken, tokenDeRequest } from '@/lib/auth'

export async function POST(request: Request) {
  const user = await getUserFromRequest(request)
  const token = tokenDeRequest(request)
  if (!user || !token || !user.vista_admin_disponible) {
    return NextResponse.json({ error: 'La vista de administrador no está asignada a tu cuenta.' }, { status: 403 })
  }
  const body = await request.json().catch(() => ({})) as { activa?: unknown }
  if (typeof body.activa !== 'boolean') return NextResponse.json({ error: 'Indica la vista que deseas activar.' }, { status: 400 })
  const [result] = await pool.query(
    `UPDATE sesiones SET vista_admin = ? WHERE token = ? AND usuario_id = ?
       AND EXISTS (SELECT 1 FROM usuarios_admin_delegados WHERE usuario_id = ?)`,
    [body.activa ? 1 : 0, hashToken(token), user.id, user.id],
  )
  if ((result as { affectedRows: number }).affectedRows !== 1) return NextResponse.json({ error: 'No se pudo cambiar la vista.' }, { status: 409 })
  return NextResponse.json({ ok: true })
}
