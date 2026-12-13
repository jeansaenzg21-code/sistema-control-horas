import { NextResponse } from 'next/server'
import pool from '@/lib/db'
import { getEmpresaContext, getEmpresaDisponible, getUserFromRequest, hashToken, tokenDeRequest } from '@/lib/auth'
import { esAdministrador } from '@/lib/permisos'

export async function GET(request: Request) {
  const user = await getUserFromRequest(request)
  if (!user) {
    return NextResponse.json({ error: 'Sesión inválida o expirada.' }, { status: 401 })
  }

  const context = await getEmpresaContext(user)
  return NextResponse.json({
    ok: true,
    empresa_activa: context.activa,
    empresas: context.disponibles,
    requiere_empresa: !context.activa,
  })
}

export async function PUT(request: Request) {
  const user = await getUserFromRequest(request)
  const token = tokenDeRequest(request)
  if (!user || !token) return NextResponse.json({ error: 'Tu sesión no está disponible. Vuelve a iniciar sesión.' }, { status: 401 })
  if (!esAdministrador(user) && user.rol !== 'SOCIO') return NextResponse.json({ error: 'No tienes acceso para cambiar de empresa.' }, { status: 403 })
  const body = await request.json().catch(() => ({})) as { empresa_id?: unknown }
  const empresaId = Number(body.empresa_id)
  if (!Number.isSafeInteger(empresaId) || empresaId <= 0) return NextResponse.json({ error: 'Selecciona una empresa válida.' }, { status: 400 })
  const empresa = await getEmpresaDisponible(user, empresaId)
  if (!empresa) return NextResponse.json({ error: 'La empresa no existe o no está disponible.' }, { status: 404 })
  const [result] = await pool.query('UPDATE sesiones SET empresa_id = ? WHERE token = ? AND usuario_id = ?', [empresaId, hashToken(token), user.id])
  if (Number((result as { affectedRows: number }).affectedRows) !== 1) return NextResponse.json({ error: 'No se pudo cambiar la empresa de la sesión.' }, { status: 409 })
  return NextResponse.json({ ok: true, empresa_activa: empresa })
}

export async function DELETE(request: Request) {
  return NextResponse.json({ error: 'La salida de empresa está deshabilitada.' }, { status: 403 })
}
