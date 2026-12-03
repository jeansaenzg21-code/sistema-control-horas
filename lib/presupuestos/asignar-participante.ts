import type { ResultSetHeader, RowDataPacket } from 'mysql2'
import { z } from 'zod'
import pool from '@/lib/db'
import { ErrorPlanificacion } from '@/lib/planificacion/modelo'

export const esquemaAsignarParticipante = z.object({
  presupuestoId: z.number().int().positive(),
  servicioId: z.number().int().positive(),
  usuarioId: z.number().int().positive(),
  horas: z.number().positive().max(100000).refine((valor) => Math.abs(valor * 100 - Math.round(valor * 100)) < 0.000001, 'Usa como máximo dos decimales.'),
})

export async function asignarParticipante(clienteId: number, entrada: z.infer<typeof esquemaAsignarParticipante>, contexto: { empresaId: number; usuarioId: number; ip: string | null }) {
  const datos = esquemaAsignarParticipante.parse(entrada)
  const db = await pool.getConnection()
  try {
    await db.beginTransaction()
    const [cliente] = await db.query<RowDataPacket[]>('SELECT id FROM clientes WHERE id = ? FOR UPDATE', [clienteId])
    if (!cliente.length) throw new ErrorPlanificacion('El cliente ya no existe.', 404)
    const [vigentes] = await db.query<RowDataPacket[]>(`SELECT id FROM presupuestos WHERE cliente_id = ? AND empresa_id = ?
      ORDER BY (estado = 'APROBADO') DESC, (estado = 'EN_REVISION') DESC, version DESC FOR UPDATE`, [clienteId, contexto.empresaId])
    if (Number(vigentes[0]?.id) !== datos.presupuestoId) throw new ErrorPlanificacion('El presupuesto vigente cambió. Actualiza la ficha.', 409)
    const [servicios] = await db.query<RowDataPacket[]>(`SELECT id, nombre, horas, origen FROM presupuesto_servicios
      WHERE id = ? AND presupuesto_id = ? FOR UPDATE`, [datos.servicioId, datos.presupuestoId])
    const servicio = servicios[0]
    if (!servicio || servicio.origen === 'CONSOLIDADO') throw new ErrorPlanificacion('Selecciona un servicio con bolsa de horas del presupuesto vigente.', 400)
    const [personas] = await db.query<RowDataPacket[]>(`SELECT u.id, u.nombre, u.cargo FROM usuarios u
      JOIN areas a ON a.id = u.area_id
      JOIN areas ac ON ac.id = (SELECT area_id FROM clientes WHERE id = ?) AND ac.empresa_id = a.empresa_id
      WHERE u.id = ? AND u.activo = TRUE AND u.rol IN ('PERSONAL','SUPERVISOR','JEFE_AREA')`, [clienteId, datos.usuarioId])
    const persona = personas[0]
    if (!persona) throw new ErrorPlanificacion('Selecciona un colaborador activo de la empresa.', 400)
    const [existentes] = await db.query<RowDataPacket[]>(`SELECT id FROM presupuesto_asignaciones
      WHERE servicio_id = ? AND usuario_id = ? LIMIT 1`, [datos.servicioId, datos.usuarioId])
    if (existentes.length) throw new ErrorPlanificacion('Esta persona ya participa en el servicio. Revisa sus horas actuales.', 409)
    const [totales] = await db.query<RowDataPacket[]>('SELECT COALESCE(SUM(horas), 0) AS total FROM presupuesto_asignaciones WHERE servicio_id = ?', [datos.servicioId])
    const ocupadas = Math.round(Number(totales[0]?.total ?? 0) * 100)
    if (ocupadas + Math.round(datos.horas * 100) > Math.round(Number(servicio.horas) * 100)) {
      throw new ErrorPlanificacion(`La bolsa de «${servicio.nombre}» solo tiene ${Math.max(0, (Math.round(Number(servicio.horas) * 100) - ocupadas) / 100)} h sin distribuir.`, 409)
    }
    const [resultado] = await db.query<ResultSetHeader>(`INSERT INTO presupuesto_asignaciones
      (servicio_id, usuario_id, nombre_texto, categoria, horas, estado)
      VALUES (?, ?, ?, ?, ?, 'CONFIRMADA')`, [datos.servicioId, datos.usuarioId, persona.nombre, persona.cargo, datos.horas])
    await db.query(`INSERT INTO auditoria (empresa_id, usuario_id, accion, entidad, entidad_id, despues, ip)
      VALUES (?, ?, 'PARTICIPANTE_SERVICIO_ASIGNAR', 'clientes', ?, ?, ?)`,
    [contexto.empresaId, contexto.usuarioId, clienteId, JSON.stringify({ ...datos, asignacionId: resultado.insertId, persona: persona.nombre, servicio: servicio.nombre }), contexto.ip])
    await db.commit()
    return { asignacionId: resultado.insertId }
  } catch (error) {
    await db.rollback()
    throw error
  } finally {
    db.release()
  }
}
