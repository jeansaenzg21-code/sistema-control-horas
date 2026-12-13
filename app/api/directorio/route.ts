import { NextResponse } from 'next/server'
import pool from '@/lib/db'
import { getUserFromRequest } from '@/lib/auth'
import { esAdministrador } from '@/lib/permisos'

// Dirección es un órgano compartido. Su área de origen se conserva para no
// romper las referencias de usuarios, actividades y sesiones anteriores.
export async function GET(request: Request) {
  try {
    const user = await getUserFromRequest(request)
    if (!user || !esAdministrador(user)) return NextResponse.json({ error: 'No autorizado.' }, { status: 403 })
    const [personas] = await pool.query(
      `SELECT u.id, u.nombre, u.cargo, u.usuario, u.activo, a.nombre AS area_nombre
         FROM usuarios u
         INNER JOIN areas a ON a.id = u.area_id
        WHERE LOWER(REPLACE(REPLACE(a.nombre, 'ó', 'o'), 'í', 'i')) = 'direccion'
        ORDER BY u.activo DESC, u.nombre`
    )
    return NextResponse.json(personas, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    console.error('Error al consultar el directorio:', error)
    return NextResponse.json({ error: 'No se pudo cargar el directorio.' }, { status: 500 })
  }
}
