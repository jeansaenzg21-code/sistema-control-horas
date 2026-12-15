import { NextResponse } from 'next/server'
import pool from '@/lib/db'
import { esSocio } from '@/lib/permisos'
import { getEmpresaContext, getUserFromRequest } from '@/lib/auth'
import {
  TIPOS_EXCEPCION,
  alcanceExcepciones,
  puedeGestionarExcepciones,
  validarDestinatarioExcepcion,
  validarDatosExcepcion,
  existeDuplicadoExcepcion,
} from '@/lib/excepciones'

export async function GET(request: Request) {
  try {
    const user = await getUserFromRequest(request)
    if (!user || (!puedeGestionarExcepciones(user) && !esSocio(user))) {
      return NextResponse.json({ error: 'No autorizado.' }, { status: 403 })
    }
    const context = await getEmpresaContext(user)
    if (!context.activa) return NextResponse.json({ error: 'No hay una empresa activa.' }, { status: 409 })

    const { searchParams } = new URL(request.url)
    const alcance = alcanceExcepciones(user, context.activa.id, searchParams.get('alcance') === 'global')
    const anio = searchParams.get('anio')
    const mes = searchParams.get('mes')
    const usuarioId = searchParams.get('usuario_id')
    const tipo = searchParams.get('tipo')

    let query = `SELECT e.id, DATE_FORMAT(e.fecha, '%Y-%m-%d') AS fecha, DATE_FORMAT(e.fecha_fin, '%Y-%m-%d') AS fecha_fin, e.tipo, e.usuario_id,
      e.descripcion, e.created_at, e.updated_at,
      u.nombre AS usuario_nombre,
      CASE WHEN e.usuario_id IS NULL THEN 'todos' ELSE 'colaborador' END AS ambito
      FROM excepciones e
      LEFT JOIN usuarios u ON u.id = e.usuario_id
      LEFT JOIN areas ar ON ar.id = u.area_id
      WHERE (${alcance.sql})`
    const params: (string | number | null)[] = [...alcance.valores]

    if (anio) {
      query += ' AND e.fecha <= ? AND e.fecha_fin >= ?'
      params.push(`${anio}-12-31`, `${anio}-01-01`)
    }
    if (mes) {
      if (!anio) {
        return NextResponse.json({ error: 'El filtro mes requiere también el año.' }, { status: 400 })
      }
      const mesNumero = Number(mes)
      if (!Number.isInteger(mesNumero) || mesNumero < 1 || mesNumero > 12) return NextResponse.json({ error: 'Mes no válido.' }, { status: 400 })
      const inicioMes = `${anio}-${String(mesNumero).padStart(2, '0')}-01`
      const finMes = new Date(Date.UTC(Number(anio), mesNumero, 0)).toISOString().slice(0, 10)
      query += ' AND e.fecha <= ? AND e.fecha_fin >= ?'
      params.push(finMes, inicioMes)
    }
    if (usuarioId) {
      query += ' AND e.usuario_id = ?'
      params.push(Number(usuarioId))
    }
    if (tipo) {
      if (!TIPOS_EXCEPCION.includes(tipo as (typeof TIPOS_EXCEPCION)[number])) {
        return NextResponse.json({ error: 'El filtro tipo debe ser FERIADO o VACACIONES.' }, { status: 400 })
      }
      query += ' AND e.tipo = ?'
      params.push(tipo)
    }

    query += ' ORDER BY e.fecha DESC, e.tipo, u.nombre'

    const [rows] = await pool.query(query, params)
    return NextResponse.json(rows)
  } catch (error) {
    console.error('Error al obtener excepciones:', error)
    return NextResponse.json({ error: 'Error interno del servidor.' }, { status: 500 })
  }
}

export async function POST(request: Request) {
  try {
    const user = await getUserFromRequest(request)
    if (!user || !puedeGestionarExcepciones(user)) {
      return NextResponse.json({ error: 'No autorizado.' }, { status: 403 })
    }
    const context = await getEmpresaContext(user)
    if (!context.activa) return NextResponse.json({ error: 'No hay una empresa activa.' }, { status: 409 })

    const body = await request.json().catch(() => ({}))
    const validado = await validarDatosExcepcion(body)
    if (!validado.ok) {
      return NextResponse.json({ error: validado.error }, { status: validado.status })
    }
    const global = new URL(request.url).searchParams.get('alcance') === 'global'
    const destinatario = await validarDestinatarioExcepcion(validado.datos.usuario_id, user, context.activa.id, global)
    if (destinatario) {
      return NextResponse.json({ error: destinatario.error }, { status: destinatario.status })
    }

    const duplicado = await existeDuplicadoExcepcion(validado.datos)
    if (duplicado) {
      return NextResponse.json(
        { error: 'Ya existe una excepción para esa fecha, tipo y colaborador (o general).' },
        { status: 409 }
      )
    }

    const [result] = await pool.query(
      `INSERT INTO excepciones (fecha, fecha_fin, tipo, usuario_id, descripcion)
       VALUES (?, ?, ?, ?, ?)`,
      [validado.datos.fecha, validado.datos.fecha_fin, validado.datos.tipo, validado.datos.usuario_id, validado.datos.descripcion]
    )
    const insertId = (result as { insertId: number }).insertId

    return NextResponse.json({ ok: true, id: insertId })
  } catch (error) {
    if ((error as { code?: string }).code === 'ER_DUP_ENTRY') {
      return NextResponse.json(
        { error: 'Ya existe una excepción para esa fecha, tipo y colaborador (o general).' },
        { status: 409 }
      )
    }
    console.error('Error al crear excepción:', error)
    return NextResponse.json({ error: 'Error interno del servidor.' }, { status: 500 })
  }
}
