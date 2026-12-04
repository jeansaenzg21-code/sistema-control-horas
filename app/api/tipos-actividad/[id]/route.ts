import { NextResponse } from 'next/server'
import pool from '@/lib/db'
import { getEmpresaContext, getUserFromRequest } from '@/lib/auth'
import { esAdmin } from '@/lib/excepciones'
import { columnaExiste } from '@/lib/esquema'
import { claveTexto } from '@/lib/actividades/catalogo-excel'

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await getUserFromRequest(request)
    if (!user || !esAdmin(user)) return NextResponse.json({ error: 'No autorizado.' }, { status: 403 })
    const context = await getEmpresaContext(user)
    if (!context.activa) return NextResponse.json({ error: 'No hay una empresa activa.' }, { status: 409 })

    const id = Number((await params).id)
    if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: 'Actividad no válida.' }, { status: 400 })
    const body = await request.json().catch(() => ({})) as { nombre?: unknown; codigo?: unknown }
    const nombre = String(body.nombre ?? '').trim()
    const codigo = String(body.codigo ?? '').trim().toUpperCase() || null
    if (!nombre || nombre.length > 255) return NextResponse.json({ error: 'Escribe un nombre de hasta 255 caracteres.' }, { status: 400 })
    if (codigo && codigo.length > 32) return NextResponse.json({ error: 'El código no puede superar 32 caracteres.' }, { status: 400 })

    const hayCodigo = await columnaExiste('tipos_actividad', 'codigo')
    if (codigo && !hayCodigo) return NextResponse.json({ error: 'La base de datos aún no admite códigos de actividad.' }, { status: 503 })
    const [filas] = await pool.query(
      `SELECT ta.id, ta.area_id, ta.es_general, ar.empresa_id
         FROM tipos_actividad ta JOIN areas ar ON ar.id = ta.area_id
        WHERE ta.id = ? LIMIT 1`, [id]
    )
    const actividad = (filas as Array<{ id: number; area_id: number; es_general: number; empresa_id: number }>)[0]
    if (!actividad || Number(actividad.empresa_id) !== context.activa.id) return NextResponse.json({ error: 'Actividad no encontrada.' }, { status: 404 })
    if (Number(actividad.es_general)) return NextResponse.json({ error: 'Las actividades generales no se editan desde una división.' }, { status: 400 })

    const [otrasFilas] = await pool.query(
      `SELECT id, nombre, ${hayCodigo ? 'codigo' : 'NULL AS codigo'} FROM tipos_actividad WHERE area_id = ? AND id <> ?`,
      [actividad.area_id, id]
    )
    const duplicada = (otrasFilas as Array<{ nombre: string; codigo: string | null }>).some((otra) =>
      claveTexto(otra.nombre) === claveTexto(nombre) || (codigo && otra.codigo && claveTexto(otra.codigo) === claveTexto(codigo))
    )
    if (duplicada) return NextResponse.json({ error: 'Ya existe una actividad con ese nombre o código en la división.' }, { status: 409 })

    if (hayCodigo) await pool.query('UPDATE tipos_actividad SET nombre = ?, codigo = ? WHERE id = ?', [nombre, codigo, id])
    else await pool.query('UPDATE tipos_actividad SET nombre = ? WHERE id = ?', [nombre, id])
    return NextResponse.json({ ok: true })
  } catch (error) {
    console.error('Error al editar tipo de actividad:', error)
    return NextResponse.json({ error: 'Error interno del servidor.' }, { status: 500 })
  }
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getUserFromRequest(request)
    if (!user || !esAdmin(user)) return NextResponse.json({ error: 'No autorizado.' }, { status: 403 })
    const context = await getEmpresaContext(user)
    if (!context.activa) return NextResponse.json({ error: 'No hay una empresa activa.' }, { status: 409 })

    const { id: idParam } = await params
    const id = Number(idParam)
    if (!Number.isInteger(id) || id <= 0) {
      return NextResponse.json({ error: 'Actividad no válida.' }, { status: 400 })
    }

    const [filas] = await pool.query(
      `SELECT ta.id, ta.nombre, ta.es_general, ar.empresa_id
         FROM tipos_actividad ta
         LEFT JOIN areas ar ON ar.id = ta.area_id
        WHERE ta.id = ?
        LIMIT 1`,
      [id]
    )
    const tipo = (filas as Array<Record<string, unknown>>)[0]
    if (!tipo) {
      return NextResponse.json({ error: 'Actividad no encontrada.' }, { status: 404 })
    }
    if (Number(tipo.es_general)) {
      return NextResponse.json(
        { error: 'Las actividades generales no se pueden eliminar.' },
        { status: 400 }
      )
    }
    if (Number(tipo.empresa_id) !== context.activa.id) {
      return NextResponse.json({ error: 'Actividad no encontrada.' }, { status: 404 })
    }

    const [usoFilas] = await pool.query(
      'SELECT COUNT(*) AS total FROM actividades WHERE tipo_actividad_id = ?',
      [id]
    )
    const enUso = Number((usoFilas as Array<{ total: number | string }>)[0]?.total ?? 0)
    if (enUso > 0) {
      await pool.query('UPDATE tipos_actividad SET activo = FALSE WHERE id = ?', [id])
      return NextResponse.json({ ok: true, desactivada: true, enUso })
    }

    try {
      await pool.query('DELETE FROM tipos_actividad WHERE id = ?', [id])
      return NextResponse.json({ ok: true, eliminada: true })
    } catch (error) {
      const err = error as { code?: string; errno?: number }
      if (err.code === 'ER_ROW_IS_REFERENCED_2' || err.errno === 1451) {
        await pool.query('UPDATE tipos_actividad SET activo = FALSE WHERE id = ?', [id])
        return NextResponse.json({ ok: true, desactivada: true })
      }
      throw error
    }
  } catch (error) {
    console.error('Error al eliminar tipo de actividad:', error)
    return NextResponse.json({ error: 'Error interno del servidor.' }, { status: 500 })
  }
}
