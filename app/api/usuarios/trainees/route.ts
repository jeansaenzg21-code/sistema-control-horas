import { tieneColumnasTrainee } from '@/lib/trainees-esquema'
import { NextResponse } from 'next/server'
import type { RowDataPacket, ResultSetHeader } from 'mysql2/promise'
import pool from '@/lib/db'
import { getEmpresaContext, getUserFromRequest } from '@/lib/auth'
import { esAdministrador, esJefeDeArea } from '@/lib/permisos'
import { hashearPassword, validarPassword } from '@/lib/validacion-password'
import { eliminarUsuarioCompleto } from '@/lib/eliminacion-registros'

const HOY = 'DATE(UTC_TIMESTAMP() - INTERVAL 5 HOUR)'
const correoValido = (correo: string) => correo.length <= 150 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo)
const error = (mensaje: string, status: number) => NextResponse.json({ error: mensaje }, { status })

async function contexto(request: Request) {
  const usuario = await getUserFromRequest(request)
  if (!usuario || (!esAdministrador(usuario) && !esJefeDeArea(usuario))) return null
  const { activa } = await getEmpresaContext(usuario)
  return activa ? { usuario, empresaId: activa.id } : null
}

export async function GET(request: Request) {
  const acceso = await contexto(request)
  if (!acceso) return error('No autorizado.', 403)
  if (!(await tieneColumnasTrainee())) return error('Trainees aún no está habilitado en esta base. Falta aplicar la migración 001-trainees.sql.', 503)
  const areaId = Number(new URL(request.url).searchParams.get('area_id'))
  if (!Number.isInteger(areaId) || areaId <= 0) return error('División inválida.', 400)
  if (esJefeDeArea(acceso.usuario) && acceso.usuario.area_id !== areaId) return error('Solo puedes ver trainees de tu división.', 403)
  const [filas] = await pool.query<RowDataPacket[]>(
    `SELECT u.id, u.nombre, u.usuario, u.correo, u.activo, DATE_FORMAT(u.trainee_inicio, '%Y-%m-%d') AS inicio,
            DATE_FORMAT(u.trainee_vence, '%Y-%m-%d') AS vencimiento,
            u.trainee_vence < ${HOY} AS vencido,
            DATE_ADD(u.trainee_inicio, INTERVAL 3 MONTH) <= ${HOY} AS sugerir_conversion
       FROM usuarios u JOIN areas a ON a.id = u.area_id
      WHERE a.empresa_id = ? AND a.id = ? AND u.trainee_inicio IS NOT NULL
      ORDER BY u.trainee_inicio DESC, u.id DESC`,
    [acceso.empresaId, areaId],
  )
  return NextResponse.json(filas, { headers: { 'Cache-Control': 'no-store' } })
}

export async function POST(request: Request) {
  const acceso = await contexto(request)
  if (!acceso) return error('No autorizado.', 403)
  if (!(await tieneColumnasTrainee())) return error('Trainees aún no está habilitado en esta base. Falta aplicar la migración 001-trainees.sql.', 503)
  const cuerpo = await request.json().catch(() => null)
  if (!cuerpo || typeof cuerpo !== 'object') return error('Solicitud inválida.', 400)
  const { accion } = cuerpo
  const areaId = Number(cuerpo.area_id)
  const usuarioId = Number(cuerpo.usuario_id)
  if (!Number.isInteger(areaId) || areaId <= 0) return error('División inválida.', 400)
  if (esJefeDeArea(acceso.usuario) && acceso.usuario.area_id !== areaId) return error('Solo puedes gestionar trainees de tu división.', 403)
  if (accion !== 'alta' && accion !== 'editar' && accion !== 'convertir' && accion !== 'eliminar') return error('Acción inválida.', 400)
  if ((accion === 'convertir' || accion === 'eliminar') && !esAdministrador(acceso.usuario)) return error('Esta acción requiere un administrador.', 403)
  if (accion !== 'alta' && (!Number.isInteger(usuarioId) || usuarioId <= 0)) return error('Cuenta inválida.', 400)

  const texto = (valor: unknown) => typeof valor === 'string' ? valor.trim() : ''
  const correo = texto(cuerpo.correo).toLowerCase()
  const nombre = texto(cuerpo.nombre)
  const usuario = texto(cuerpo.usuario)
  const dni = texto(cuerpo.dni)
  const password = typeof cuerpo.password === 'string' ? cuerpo.password : ''
  const inicio = texto(cuerpo.trainee_inicio)
  const vencimiento = texto(cuerpo.trainee_vence)
  const fechaValida = (valor: string) => /^\d{4}-\d{2}-\d{2}$/.test(valor) && !Number.isNaN(Date.parse(`${valor}T00:00:00Z`))
  if (accion !== 'eliminar' && !correoValido(correo)) return error('Ingresa un correo válido.', 400)
  if (accion === 'alta' && (!nombre || nombre.length > 150)) {
    return error('Ingresa el nombre completo del trainee.', 400)
  }
  if (accion === 'alta' && (!usuario || usuario.length > 50)) {
    return error('Ingresa un usuario de hasta 50 caracteres.', 400)
  }
  if (accion === 'alta' && !/^\d{8,9}$/.test(password)) {
    return error('La contraseña debe ser el DNI de 8 dígitos o el carnet de extranjería de 9 dígitos.', 400)
  }
  if (accion === 'alta' && Buffer.byteLength(password) > 72) {
    return error('La contraseña no puede superar los 72 bytes.', 400)
  }
  if (accion === 'convertir' && (!nombre || nombre.length > 150 || !/^\d{8,9}$/.test(dni))) {
    return error('Ingresa el nombre completo y un DNI de 8 dígitos o carnet de extranjería de 9 dígitos.', 400)
  }
  if (accion === 'editar' && (!nombre || nombre.length > 150)) {
    return error('Ingresa el nombre completo del trainee.', 400)
  }
  if (accion === 'editar' && (!usuario || usuario.length > 50)) {
    return error('Ingresa un usuario de hasta 50 caracteres.', 400)
  }
  if (accion === 'editar' && (inicio || vencimiento)) {
    if (!fechaValida(inicio) || !fechaValida(vencimiento)) return error('Ingresa fechas válidas de inicio y vencimiento.', 400)
    if (vencimiento < inicio) return error('El vencimiento no puede ser anterior al inicio.', 400)
  }
  if (accion === 'editar' && password) {
    const validacion = validarPassword(password)
    if (!validacion.ok) return error(validacion.error || 'La contraseña no es válida.', 400)
    if (Buffer.byteLength(password) > 72) return error('La contraseña no puede superar los 72 bytes.', 400)
  }
  const passwordParaHash = accion === 'alta' ? password : accion === 'editar' ? password : dni
  const hash = accion === 'eliminar' || (accion === 'editar' && !password)
    ? null
    : await hashearPassword(passwordParaHash)
  if (accion === 'eliminar') {
    const [historico] = await pool.query<RowDataPacket[]>(
      'SELECT COUNT(*) AS total FROM actividades WHERE usuario_id = ?', [usuarioId]
    )
    if (Number(historico[0]?.total ?? 0) > 0) {
      return error('Este trainee tiene actividades registradas. Desactiva la cuenta para conservar su historial.', 409)
    }
  }
  const db = await pool.getConnection()
  let confirmada = false
  try {
    await db.beginTransaction()
    const [areas] = await db.query<RowDataPacket[]>(
      `SELECT id, activo, DATE_FORMAT(${HOY}, '%Y-%m-%d') AS hoy, DATE_FORMAT(DATE_ADD(${HOY}, INTERVAL 3 MONTH), '%Y-%m-%d') AS vencimiento
         FROM areas WHERE id = ? AND empresa_id = ? FOR UPDATE`,
      [areaId, acceso.empresaId],
    )
    const area = areas[0]
    if (!area) return error('La división no pertenece a la empresa activa.', 404)
    if (accion !== 'eliminar' && !area.activo) return error('La división está inactiva.', 409)
    let cuentaId = usuarioId
    let antes: Record<string, unknown> | null = null
    if (accion !== 'alta') {
      const [filas] = await db.query<RowDataPacket[]>(
        `SELECT nombre, correo, usuario, activo,
                DATE_FORMAT(trainee_inicio, '%Y-%m-%d') AS inicio,
                DATE_FORMAT(trainee_vence, '%Y-%m-%d') AS vencimiento,
                DATE_ADD(trainee_inicio, INTERVAL 3 MONTH) <= ${HOY} AS puede_convertir
           FROM usuarios WHERE id = ? AND area_id = ? AND trainee_inicio IS NOT NULL FOR UPDATE`,
        [usuarioId, areaId],
      )
      const cuenta = filas[0]
      if (!cuenta) return error('La cuenta trainee no está en esta división.', 404)
      antes = {
        nombre: cuenta.nombre,
        correo: cuenta.correo,
        usuario: cuenta.usuario,
        inicio: cuenta.inicio,
        vencimiento: cuenta.vencimiento,
        activo: Boolean(cuenta.activo),
      }
      if (accion === 'convertir' && (!cuenta.puede_convertir || !cuenta.activo)) return error('La cuenta debe seguir habilitada y haber cumplido tres meses.', 409)
      if (accion === 'convertir' && correo === cuenta.correo) return error('Ingresa el nuevo correo oficial del practicante.', 400)
    }
    if (accion !== 'eliminar') {
      const [duplicados] = accion === 'convertir'
        ? await db.query<RowDataPacket[]>(
            'SELECT id FROM usuarios WHERE (usuario = ? OR correo = ?) AND id <> ? LIMIT 1',
            [correo, correo, usuarioId],
          )
        : await db.query<RowDataPacket[]>(
            'SELECT id FROM usuarios WHERE usuario = ? AND id <> ? LIMIT 1',
            [usuario, accion === 'alta' ? 0 : usuarioId],
          )
      if (duplicados.length) {
        return error(accion === 'convertir' ? 'Ese usuario o correo ya está asociado a una cuenta.' : 'Ese usuario ya está asociado a una cuenta.', 409)
      }
    }
    if (accion === 'alta') {
      const [creado] = await db.query<ResultSetHeader>(
        `INSERT INTO usuarios (nombre, correo, usuario, password_hash, rol, area_id, cargo, activo, trainee_inicio, trainee_vence)
         VALUES (?, ?, ?, ?, 'PERSONAL', ?, 'TRAINEE', TRUE, ?, ?)`,
        [nombre, correo, usuario, hash, areaId, area.hoy, area.vencimiento],
      )
      cuentaId = creado.insertId
    } else if (accion === 'editar') {
      const campos = ['nombre = ?', 'correo = ?', 'usuario = ?']
      const valores: Array<string | null> = [nombre, correo, usuario]
      if (hash) { campos.push('password_hash = ?'); valores.push(hash) }
      if (inicio && vencimiento) { campos.push('trainee_inicio = ?', 'trainee_vence = ?'); valores.push(inicio, vencimiento) }
      await db.query(`UPDATE usuarios SET ${campos.join(', ')} WHERE id = ?`, [...valores, usuarioId])
      if (hash) await db.query('DELETE FROM sesiones WHERE usuario_id = ?', [usuarioId])
    } else if (accion === 'convertir') {
      await db.query(
        `UPDATE usuarios SET nombre = ?, correo = ?, usuario = ?, password_hash = ?,
           cargo = 'PRACTICANTE', trainee_inicio = NULL, trainee_vence = NULL
         WHERE id = ?`,
        [nombre, correo, correo, hash, usuarioId],
      )
    } else {
      await db.query('DELETE FROM sesiones WHERE usuario_id = ?', [usuarioId])
      await eliminarUsuarioCompleto(db, usuarioId, acceso.usuario.id)
    }
    if (accion === 'convertir') await db.query('DELETE FROM sesiones WHERE usuario_id = ?', [usuarioId])
    const despues = accion === 'eliminar'
      ? { eliminado: true }
      : accion === 'alta'
        ? { nombre, correo, usuario, vencimiento: area.vencimiento }
        : accion === 'editar'
          ? { nombre, correo, usuario, inicio: inicio || antes?.inicio || null, vencimiento: vencimiento || antes?.vencimiento || null }
          : { correo, cargo: 'PRACTICANTE' }
    await db.query(
      'INSERT INTO auditoria (empresa_id, usuario_id, accion, entidad, entidad_id, antes, despues) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [acceso.empresaId, acceso.usuario.id, 'TRAINEE_' + accion.toUpperCase(), 'usuario', cuentaId, antes ? JSON.stringify(antes) : null, JSON.stringify(despues)],
    )
    await db.commit()
    confirmada = true
    return NextResponse.json({ ok: true, id: cuentaId })
  } catch (fallo) {
    if ((fallo as { code?: string }).code === 'ER_DUP_ENTRY') {
      return error(accion === 'convertir' ? 'Ese usuario o correo ya está asociado a una cuenta.' : 'Ese usuario ya está asociado a una cuenta.', 409)
    }
    console.error('Error al gestionar trainee:', fallo)
    return error('No se pudo guardar el cambio.', 500)
  } finally {
    try { if (!confirmada) await db.rollback() } finally { db.release() }
  }
}
