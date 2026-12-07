import { NextResponse } from 'next/server'
import pool from '@/lib/db'
import { getUserFromRequest } from '@/lib/auth'

export async function GET(request: Request) {
  const actor = await getUserFromRequest(request)
  if (actor?.rol !== 'ADMINISTRACION') return NextResponse.json({ error: 'No autorizado.' }, { status: 403 })
  const [rows] = await pool.query('SELECT usuario_id FROM usuarios_admin_delegados ORDER BY usuario_id')
  return NextResponse.json(rows)
}

export async function POST(request: Request) {
  const actor = await getUserFromRequest(request)
  if (actor?.rol !== 'ADMINISTRACION') return NextResponse.json({ error: 'No autorizado.' }, { status: 403 })
  const body = await request.json().catch(() => ({})) as { usuario_id?: unknown }
  const id = Number(body.usuario_id)
  if (!Number.isSafeInteger(id) || id <= 0) return NextResponse.json({ error: 'Selecciona una persona válida.' }, { status: 400 })
  const [users] = await pool.query('SELECT id, rol, activo, area_id FROM usuarios WHERE id = ?', [id])
  const target = (users as Array<{ rol: string; activo: number; area_id: number | null }>)[0]
  if (!target || !target.activo || target.area_id == null || target.rol === 'ADMINISTRACION') {
    return NextResponse.json({ error: 'Selecciona una persona activa de una división.' }, { status: 400 })
  }
  await pool.query('INSERT IGNORE INTO usuarios_admin_delegados (usuario_id, concedido_por) VALUES (?, ?)', [id, actor.id])
  return NextResponse.json({ ok: true })
}

export async function DELETE(request: Request) {
  const actor = await getUserFromRequest(request)
  if (actor?.rol !== 'ADMINISTRACION') return NextResponse.json({ error: 'No autorizado.' }, { status: 403 })
  const body = await request.json().catch(() => ({})) as { usuario_id?: unknown }
  const id = Number(body.usuario_id)
  if (!Number.isSafeInteger(id) || id <= 0) return NextResponse.json({ error: 'Selecciona una persona válida.' }, { status: 400 })
  await pool.query('DELETE FROM usuarios_admin_delegados WHERE usuario_id = ?', [id])
  await pool.query('UPDATE sesiones SET vista_admin = 0 WHERE usuario_id = ?', [id])
  return NextResponse.json({ ok: true })
}
