import type { RowDataPacket } from 'mysql2/promise'
import pool from '@/lib/db'
import { esAdministrador, type UsuarioConPermisos } from '@/lib/permisos'

export async function empresaDeActividadParaAdmin(usuario: UsuarioConPermisos, actividadId: number, empresaActivaId: number): Promise<number> {
  if (!esAdministrador(usuario)) return empresaActivaId
  const [filas] = await pool.query<RowDataPacket[]>(
    'SELECT ar.empresa_id FROM actividades a JOIN usuarios u ON u.id = a.usuario_id JOIN areas ar ON ar.id = u.area_id WHERE a.id = ? LIMIT 1',
    [actividadId]
  )
  return filas.length ? Number(filas[0].empresa_id) : empresaActivaId
}
