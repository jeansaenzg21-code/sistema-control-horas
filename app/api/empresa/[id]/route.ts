import { NextResponse } from 'next/server'
import pool from '@/lib/db'
import { getEmpresaContext, getUserFromRequest } from '@/lib/auth'
import { esAdmin } from '@/lib/excepciones'

type Params = { params: Promise<{ id: string }> }

export async function DELETE(request: Request, { params }: Params) {
  const user = await getUserFromRequest(request)
  if (!user || !esAdmin(user)) return NextResponse.json({ error: 'Solo un administrador puede eliminar empresas.' }, { status: 403 })
  const id = Number((await params).id)
  if (!Number.isSafeInteger(id) || id <= 0) return NextResponse.json({ error: 'Empresa inválida.' }, { status: 400 })
  const context = await getEmpresaContext(user)
  if (context.activa?.id === id) return NextResponse.json({ error: 'Ingresa primero a otra empresa para eliminar esta.' }, { status: 409 })

  const connection = await pool.getConnection()
  try {
    await connection.beginTransaction()
    const [empresa] = await connection.query('SELECT id FROM empresa WHERE id = ? FOR UPDATE', [id])
    if (!(empresa as unknown[]).length) {
      await connection.rollback()
      return NextResponse.json({ error: 'La empresa ya no existe.' }, { status: 404 })
    }
    const [areas] = await connection.query('SELECT id FROM areas WHERE empresa_id = ? FOR UPDATE', [id])
    const areaIds = (areas as Array<{ id: number }>).map((a) => a.id)
    // Comprobar también columnas sin FK: algunas instalaciones conservan datos
    // históricos sin restricciones declaradas en MySQL.
    const [columns] = await connection.query(`
      SELECT c.TABLE_NAME AS tabla, c.COLUMN_NAME AS columna
      FROM information_schema.COLUMNS c
      JOIN information_schema.TABLES t ON t.TABLE_SCHEMA = c.TABLE_SCHEMA AND t.TABLE_NAME = c.TABLE_NAME
      WHERE c.TABLE_SCHEMA = DATABASE() AND t.TABLE_TYPE = 'BASE TABLE'
        AND c.COLUMN_NAME IN ('empresa_id', 'area_id')
        AND c.TABLE_NAME NOT IN ('empresa', 'areas')
    `)
    const relaciones: Array<{ tabla: string; total: number }> = []
    for (const { tabla, columna } of columns as Array<{ tabla: string; columna: string }>) {
      if (columna === 'area_id' && !areaIds.length) continue
      const table = `\`${tabla.replaceAll('`', '``')}\``
      const field = `\`${columna.replaceAll('`', '``')}\``
      const placeholders = areaIds.map(() => '?').join(', ')
      const [rows] = await connection.query(
        columna === 'empresa_id'
          ? `SELECT COUNT(*) AS total FROM ${table} WHERE ${field} = ?`
          : `SELECT COUNT(*) AS total FROM ${table} WHERE ${field} IN (${placeholders})`,
        columna === 'empresa_id' ? [id] : areaIds
      )
      const total = Number((rows as Array<{ total: number }>)[0]?.total)
      if (total > 0) relaciones.push({ tabla, total })
    }
    if (relaciones.length > 0) {
      await connection.rollback()
      return NextResponse.json({
        error: `No se eliminó la empresa porque conserva registros relacionados: ${relaciones.map(({ tabla, total }) => `${tabla} (${total})`).join(', ')}.`,
        relaciones,
      }, { status: 409 })
    }
    await connection.query('DELETE FROM areas WHERE empresa_id = ?', [id])
    await connection.query('DELETE FROM empresa WHERE id = ?', [id])
    await connection.commit()
    return NextResponse.json({ ok: true })
  } catch (error) {
    await connection.rollback()
    console.error('Error al eliminar empresa:', error)
    return NextResponse.json({ error: 'No se pudo eliminar la empresa por un error de base de datos. No se aplicaron cambios.' }, { status: 500 })
  } finally {
    connection.release()
  }
}
