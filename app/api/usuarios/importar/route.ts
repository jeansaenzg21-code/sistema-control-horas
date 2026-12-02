import { tieneColumnasTrainee } from '@/lib/trainees-esquema'
import { NextResponse } from 'next/server'
import pool from '@/lib/db'
import { getEmpresaContext, getUserFromRequest } from '@/lib/auth'
import { esAdmin } from '@/lib/excepciones'
import { NOMBRES_DIAS } from '@/lib/dias'
import { horarioValido } from '@/lib/horarios'
import { clasificarRolPorCargo, esTraineePorCargo, tipoCargo } from '@/lib/cargos'
import { hashearPassword } from '@/lib/validacion-password'
import { normalizarDni } from '@/lib/dni'

interface FilaImportacion {
  nombre: string
  correo?: string
  usuario: string
  contrasena: string
  dni?: string
  cargo?: string
  especialidad?: string
  area_id?: number
  area_nombre?: string
  horario?: Array<{ dia_semana: number; hora_inicio: string; hora_fin: string }>
  fila_archivo?: number
}

function normalizarArea(valor: string): string {
  const normalizada = valor
    .replace(/\uFFFD/g, 'I')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]/g, '')
    .toUpperCase()
  return normalizada === 'IMPUESTOSYLEGAL' ? 'LEGAL' : normalizada
}

function normalizarNombrePersona(valor: string): string {
  return valor
    .replace(/\uFFFD/g, 'I')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLocaleLowerCase('es-PE')
}

const ACRONIMOS_AREA = new Set(['GTH', 'RRHH', 'TI', 'SST', 'QA', 'CEO'])

function nombreAreaVisible(valor: string): string {
  const limpio = valor.replace(/\s+/g, ' ').trim()
  if (!limpio) return 'Sin división'
  return limpio
    .split(' ')
    .map((palabra) => {
      const mayusculas = palabra.toLocaleUpperCase('es-PE')
      if (ACRONIMOS_AREA.has(mayusculas)) return mayusculas
      return palabra.charAt(0).toLocaleUpperCase('es-PE') + palabra.slice(1).toLocaleLowerCase('es-PE')
    })
    .join(' ')
}

function correoUnico(correoBase: string, usuario: string, usados: Set<string>): string {
  const base = correoBase.trim()
  const candidatoInicial = base || `${usuario}@sin-correo.local`
  if (!usados.has(candidatoInicial.toLowerCase())) return candidatoInicial
  const [local, dominio] = candidatoInicial.split('@')
  const alias = `${local}+${usuario}@${dominio || 'sin-correo.local'}`
  if (!usados.has(alias.toLowerCase())) return alias
  let sufijo = 2
  while (usados.has(`${local}+${usuario}-${sufijo}@${dominio || 'sin-correo.local'}`.toLowerCase())) sufijo++
  return `${local}+${usuario}-${sufijo}@${dominio || 'sin-correo.local'}`
}

function cargoDeFila(fila: FilaImportacion): string {
  return String(fila.cargo ?? fila.especialidad ?? '').trim()
}

async function tieneColumnaCargo(): Promise<boolean> {
  const [rows] = await pool.query(
    `SELECT COUNT(*) AS total FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'usuarios' AND COLUMN_NAME = 'cargo'`
  )
  return Number((rows as Array<{ total: number | string }>)[0]?.total ?? 0) > 0
}

async function tieneColumnaEspecialidad(): Promise<boolean> {
  const [rows] = await pool.query(
    `SELECT COUNT(*) AS total FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'usuarios' AND COLUMN_NAME = 'especialidad'`
  )
  return Number((rows as Array<{ total: number | string }>)[0]?.total ?? 0) > 0
}

async function tieneColumnaJefeArea(): Promise<boolean> {
  const [rows] = await pool.query(
    `SELECT COUNT(*) AS total FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'areas' AND COLUMN_NAME = 'jefe_id'`
  )
  return Number((rows as Array<{ total: number | string }>)[0]?.total ?? 0) > 0
}

async function soportaRolJefeArea(): Promise<boolean> {
  const [rows] = await pool.query(
    `SELECT COLUMN_TYPE FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'usuarios' AND COLUMN_NAME = 'rol' LIMIT 1`
  )
  const fila = (rows as Array<Record<string, unknown>>)[0]
  const tipo = String(fila?.COLUMN_TYPE ?? fila?.column_type ?? '')
  return !tipo || !tipo.toUpperCase().startsWith('ENUM(') || tipo.toUpperCase().includes('JEFE_AREA')
}

export async function POST(request: Request) {
  try {
    const user = await getUserFromRequest(request)
    if (!user || !esAdmin(user)) return NextResponse.json({ error: 'No autorizado.' }, { status: 403 })
    const context = await getEmpresaContext(user)
    if (!context.activa) return NextResponse.json({ error: 'No hay una empresa activa.' }, { status: 409 })

    const body = await request.json().catch(() => ({})) as Record<string, unknown>
    const areaIdCrudo = body.area_id
    const areaId = areaIdCrudo === undefined || areaIdCrudo === null || areaIdCrudo === '' ? null : Number(areaIdCrudo)
    if (areaId !== null && (!Number.isInteger(areaId) || areaId <= 0)) {
      return NextResponse.json({ error: 'La división de destino no es válida.' }, { status: 400 })
    }

    const filas = Array.isArray(body.filas) ? body.filas as FilaImportacion[] : []
    if (filas.length === 0) return NextResponse.json({ error: 'El archivo no contiene filas para importar.' }, { status: 400 })
    if (filas.length > 500) return NextResponse.json({ error: 'El archivo supera el máximo de 500 filas por importación.' }, { status: 400 })

    const [areaRows] = await pool.query(
      'SELECT id, nombre FROM areas WHERE empresa_id = ? AND activo = TRUE',
      [context.activa.id]
    )
    let areasBase = areaRows as Array<{ id: number; nombre: string }>
    if (areasBase.length === 0) return NextResponse.json({ error: 'No hay divisiones activas para asignar al personal.' }, { status: 400 })
    const jefeColumn = await tieneColumnaJefeArea()

    const divisionesCreadas: string[] = []
    if (areaId === null) {
      const existentes = new Set(areasBase.map((area) => normalizarArea(area.nombre)))
      const faltantes = new Map<string, string>()
      for (const fila of filas) {
        const areaNombre = String(fila.area_nombre ?? '').trim()
        if (!areaNombre) continue
        const clave = normalizarArea(areaNombre)
        if (!clave || existentes.has(clave) || faltantes.has(clave)) continue
        faltantes.set(clave, nombreAreaVisible(areaNombre))
      }
      for (const nombre of faltantes.values()) {
        await pool.query('INSERT INTO areas (empresa_id, nombre, activo) VALUES (?, ?, TRUE)', [context.activa.id, nombre])
        divisionesCreadas.push(nombre)
      }
      if (divisionesCreadas.length > 0) {
        const [nuevasAreas] = await pool.query(
          'SELECT id, nombre FROM areas WHERE empresa_id = ? AND activo = TRUE',
          [context.activa.id]
        )
        areasBase = nuevasAreas as Array<{ id: number; nombre: string }>
      }
    }

    let areasConJefe: Array<{ id: number; jefe_id: number | null }> = []
    if (jefeColumn) {
      const [rowsJefe] = await pool.query('SELECT id, jefe_id FROM areas WHERE empresa_id = ? AND activo = TRUE', [context.activa.id])
      areasConJefe = rowsJefe as Array<{ id: number; jefe_id: number | null }>
    }
    const jefesPorId = new Map(areasConJefe.map((area) => [area.id, area.jefe_id]))
    const areas = areasBase.map((area) => ({ ...area, jefe_id: jefesPorId.get(area.id) ?? null }))
    const areasPorNombre = new Map(areas.map((area) => [normalizarArea(area.nombre), area.id]))
    const areasPorId = new Map(areas.map((area) => [area.id, area]))
    if (areaId !== null && !areasPorId.has(areaId)) return NextResponse.json({ error: 'La división de destino no existe o está inactiva.' }, { status: 400 })
    if (areaId === null && !filas.some((fila) => fila.area_nombre?.trim())) return NextResponse.json({ error: 'Debes indicar la división de destino o incluir la columna División.' }, { status: 400 })

    const [cargoColumn, especialidadColumn, rolJefe] = await Promise.all([
      tieneColumnaCargo(),
      tieneColumnaEspecialidad(),
      soportaRolJefeArea(),
    ])
    if (!cargoColumn && !especialidadColumn) {
      return NextResponse.json({ error: 'No se puede importar usuarios: la base de datos no está actualizada. Contacta al administrador del sistema.' }, { status: 503 })
    }

    const areaIdDeFila = (fila: FilaImportacion): number | null => {
      if (areaId !== null) return areaId
      if (fila.area_nombre) return areasPorNombre.get(normalizarArea(String(fila.area_nombre))) ?? null
      if (fila.area_id !== undefined && fila.area_id !== null) return Number(fila.area_id)
      return null
    }

    const jefesPorArea = new Map(areas.map((area) => [area.id, area.jefe_id != null]))
    const tiposPorArea = new Map<number, { jefe: boolean; gerente: boolean }>()
    for (const fila of filas) {
      const filaAreaId = areaIdDeFila(fila)
      if (filaAreaId == null || !areasPorId.has(filaAreaId)) continue
      const info = tiposPorArea.get(filaAreaId) || { jefe: false, gerente: false }
      const tipo = tipoCargo(cargoDeFila(fila))
      if (tipo === 'JEFE') info.jefe = true
      if (tipo === 'GERENTE') info.gerente = true
      tiposPorArea.set(filaAreaId, info)
    }

    const traineeHabilitado = await tieneColumnasTrainee()
    const columnaTrainee = traineeHabilitado ? 'u.trainee_inicio' : 'NULL'

    type UsuarioImportado = {
      id: number
      rol: string
      usuario: string
      nombre: string
      correo: string | null
      area_id: number | null
      trainee_inicio: unknown
    }
    const [usuariosEmpresaRows] = await pool.query(
      `SELECT u.id, u.rol, u.usuario, u.nombre, u.correo, u.area_id, ${columnaTrainee} AS trainee_inicio
         FROM usuarios u
         INNER JOIN areas a ON a.id = u.area_id
        WHERE a.empresa_id = ?`,
      [context.activa.id]
    )
    const usuariosEmpresa = usuariosEmpresaRows as UsuarioImportado[]
    // El correo es único en toda la tabla, no solo en la empresa activa. Se
    // reservan todos para no chocar con administradores (que no tienen área).
    const [correosExistentesRows] = await pool.query('SELECT correo FROM usuarios WHERE correo <> ""')
    const correosExistentes = correosExistentesRows as Array<{ correo: string }>
    const indicePorUsuario = new Map<string, UsuarioImportado[]>()
    const indicePorCorreo = new Map<string, UsuarioImportado[]>()
    const indicePorNombre = new Map<string, UsuarioImportado[]>()
    const agregarAlIndice = (indice: Map<string, UsuarioImportado[]>, clave: string, usuario: UsuarioImportado) => {
      if (!clave) return
      const lista = indice.get(clave) ?? []
      if (!lista.some((item) => item.id === usuario.id)) lista.push(usuario)
      indice.set(clave, lista)
    }
    const indexarUsuario = (usuario: UsuarioImportado) => {
      const claveUsuario = usuario.usuario.trim().toLowerCase()
      agregarAlIndice(indicePorUsuario, claveUsuario, usuario)
      const sinCeros = claveUsuario.replace(/^0+(?=\d)/, '')
      if (sinCeros !== claveUsuario) agregarAlIndice(indicePorUsuario, sinCeros, usuario)
      agregarAlIndice(indicePorCorreo, (usuario.correo ?? '').trim().toLowerCase(), usuario)
      agregarAlIndice(indicePorNombre, normalizarNombrePersona(usuario.nombre), usuario)
    }
    for (const usuario of usuariosEmpresa) indexarUsuario(usuario)

    const diaValido = new Set(NOMBRES_DIAS.map((dia) => dia.dia_semana))
    const usuariosVistos = new Set<string>()
    const correosReservados = new Set(
      correosExistentes.map((usuario) => usuario.correo.trim().toLowerCase()).filter(Boolean)
    )
    const creados: number[] = []
    const errores: Array<{ fila: number; error: string }> = []
    let omitidos = 0
    let actualizados = 0
    let jefesAsignados = 0
    let supervisoresAsignados = 0
    let sociosAsignados = 0

    for (let i = 0; i < filas.length; i++) {
      const f = filas[i]
      const numeroFila = Number(f.fila_archivo)
      const numFila = Number.isInteger(numeroFila) && numeroFila > 0 ? numeroFila : i + 1
      try {
        const nombre = String(f.nombre ?? '').trim()
        const dni = normalizarDni(f.dni)
        if (f.dni !== undefined && !dni) {
          errores.push({ fila: numFila, error: 'El documento debe ser un DNI de 8 dígitos o un carnet de extranjería de 9 dígitos.' })
          continue
        }
        const usuario = dni ?? String(f.usuario ?? '').trim()
        const contrasena = dni ?? String(f.contrasena ?? '')
        const correo = String(f.correo ?? '').trim()
        const cargo = cargoDeFila(f)
        const esTrainee = esTraineePorCargo(cargo)

        if (!nombre || !usuario) { errores.push({ fila: numFila, error: 'Falta el nombre o el usuario.' }); continue }
        if (!contrasena) { errores.push({ fila: numFila, error: 'Falta la contraseña inicial.' }); continue }

        const clave = usuario.toLowerCase()
        if (usuariosVistos.has(clave)) { omitidos++; continue }
        usuariosVistos.add(clave)
        const areaIdFila = areaIdDeFila(f)
        if (areaIdFila == null || !areasPorId.has(areaIdFila)) { errores.push({ fila: numFila, error: 'No se pudo determinar una división válida.' }); continue }
        const tipo = tipoCargo(cargo)
        const infoArea = tiposPorArea.get(areaIdFila) || { jefe: false, gerente: false }
        const areaYaTieneJefe = jefesPorArea.get(areaIdFila) === true
        const areaTieneJefeEnImportacion = tipo !== 'JEFE' && infoArea.jefe
        const rol = clasificarRolPorCargo(cargo, { areaYaTieneJefe, areaTieneJefeEnImportacion })
        if (rol === 'JEFE_AREA' && (!jefeColumn || !rolJefe)) { errores.push({ fila: numFila, error: 'No se puede importar un jefe de área: la base de datos no está actualizada.' }); continue }

        const sinCeros = dni?.replace(/^0+(?=\d)/, '') ?? usuario
        const candidatos = new Map<number, UsuarioImportado>()
        const agregarCandidatos = (lista: UsuarioImportado[] | undefined) => {
          for (const candidato of lista ?? []) candidatos.set(candidato.id, candidato)
        }
        agregarCandidatos(indicePorUsuario.get(usuario.toLowerCase()))
        if (sinCeros.toLowerCase() !== usuario.toLowerCase()) agregarCandidatos(indicePorUsuario.get(sinCeros.toLowerCase()))
        let coincidencias = [...candidatos.values()]
        if (coincidencias.length === 0) {
          coincidencias = indicePorNombre.get(normalizarNombrePersona(nombre)) ?? []
        }
        if (coincidencias.length === 0 && correo) {
          // El correo es el último recurso: si pertenece a una cuenta de
          // administración no se reutiliza, porque esa cuenta no representa a
          // la persona que viene en el Excel.
          coincidencias = (indicePorCorreo.get(correo.toLowerCase()) ?? []).filter(
            (usuarioExistente) => !['ADMINISTRACION', 'ADMIN'].includes(String(usuarioExistente.rol))
          )
        }
        if (coincidencias.length > 1) {
          errores.push({ fila: numFila, error: 'El DNI, el correo o el nombre coincide con más de una cuenta. Revisa la fila.' })
          continue
        }
        const existente = coincidencias[0]
        if (existente?.trainee_inicio != null && !esTrainee) {
          errores.push({ fila: numFila, error: 'Convierte esta cuenta desde Trainees de la división.' })
          continue
        }
        if (existente) {
          const rolActual = String(existente.rol)
          // Un administrador no pertenece a ninguna división: la importación de
          // RRHH no debe devolverlo a un área ni cambiar su rol.
          if (rolActual === 'ADMINISTRACION' || rolActual === 'ADMIN') { omitidos++; continue }
          try {
            const correoActual = (existente.correo ?? '').trim()
            const correoDeseado = correo && correo.toLowerCase() !== correoActual.toLowerCase()
              ? correoUnico(correo, usuario, correosReservados)
              : ''
            const nuevoRol = rol === 'SOCIO'
              ? 'SOCIO'
              : rol === 'JEFE_AREA'
                ? 'JEFE_AREA'
                : rol === 'SUPERVISOR' && rolActual === 'PERSONAL'
                  ? 'SUPERVISOR'
                  : rolActual
            const columnasActualizacion: string[] = []
            const valoresActualizacion: Array<string | number | null> = []
            if (nombre && nombre !== existente.nombre) { columnasActualizacion.push('nombre'); valoresActualizacion.push(nombre) }
            if (correoDeseado) { columnasActualizacion.push('correo'); valoresActualizacion.push(correoDeseado) }
            if (dni && existente.usuario !== usuario) { columnasActualizacion.push('usuario'); valoresActualizacion.push(usuario) }
            if (areaIdFila !== existente.area_id) { columnasActualizacion.push('area_id'); valoresActualizacion.push(areaIdFila) }
            if (cargo) { columnasActualizacion.push(cargoColumn ? 'cargo' : 'especialidad'); valoresActualizacion.push(cargo) }
            if (nuevoRol !== rolActual) { columnasActualizacion.push('rol'); valoresActualizacion.push(nuevoRol) }
            if (columnasActualizacion.length > 0 || (esTrainee && traineeHabilitado)) {
              const conn = await pool.getConnection()
              try {
                await conn.beginTransaction()
                if (columnasActualizacion.length > 0) {
                  await conn.query(`UPDATE usuarios SET ${columnasActualizacion.map((columna) => `${columna} = ?`).join(', ')} WHERE id = ?`, [...valoresActualizacion, existente.id])
                }
                if (esTrainee && traineeHabilitado) {
                  await conn.query(
                    `UPDATE usuarios SET cargo = 'TRAINEE',
                       trainee_inicio = COALESCE(trainee_inicio, DATE(UTC_TIMESTAMP() - INTERVAL 5 HOUR)),
                       trainee_vence = COALESCE(trainee_vence, DATE_ADD(COALESCE(trainee_inicio, DATE(UTC_TIMESTAMP() - INTERVAL 5 HOUR)), INTERVAL 3 MONTH))
                     WHERE id = ?`,
                    [existente.id]
                  )
                }
                if (jefeColumn && rolActual === 'JEFE_AREA' && (nuevoRol !== 'JEFE_AREA' || areaIdFila !== existente.area_id)) {
                  await conn.query(
                    'UPDATE areas SET jefe_id = NULL WHERE id = ? AND empresa_id = ? AND jefe_id = ?',
                    [existente.area_id, context.activa.id, existente.id]
                  )
                }
                if (nuevoRol === 'JEFE_AREA' && jefeColumn) await conn.query('UPDATE areas SET jefe_id = ? WHERE id = ? AND empresa_id = ?', [existente.id, areaIdFila, context.activa.id])
                await conn.commit()
              } catch (error) {
                await conn.rollback()
                throw error
              } finally { conn.release() }
            }
            if (correoDeseado) {
              correosReservados.add(correoDeseado.toLowerCase())
              existente.correo = correoDeseado
            }
            existente.nombre = nombre || existente.nombre
            existente.usuario = dni ? usuario : existente.usuario
            existente.area_id = areaIdFila
            existente.rol = nuevoRol
            indexarUsuario(existente)
            actualizados++
            if (nuevoRol === 'JEFE_AREA') { jefesAsignados++; jefesPorArea.set(areaIdFila, true) } else if (nuevoRol === 'SUPERVISOR') supervisoresAsignados++
            else if (nuevoRol === 'SOCIO') sociosAsignados++
          } catch {
            errores.push({ fila: numFila, error: 'El usuario existe, pero no se pudo actualizar su cuenta. Revisa que el DNI y el correo no estén usados por otra cuenta.' })
          }
          continue
        }

        const horario: Array<{ dia_semana: number; hora_inicio: string; hora_fin: string }> = []
        let horarioOk = true
        if (Array.isArray(f.horario)) {
          const vistosDias = new Set<number>()
          for (const h of f.horario) {
            const diaSemana = Number(h.dia_semana)
            const horaInicio = String(h.hora_inicio ?? '')
            const horaFin = String(h.hora_fin ?? '')
            if (!diaValido.has(diaSemana)) { errores.push({ fila: numFila, error: `Día de la semana inválido (${diaSemana}).` }); horarioOk = false; break }
            if (vistosDias.has(diaSemana)) { errores.push({ fila: numFila, error: `Día de la semana repetido (${diaSemana}).` }); horarioOk = false; break }
            vistosDias.add(diaSemana)
            if (!horarioValido(horaInicio, horaFin)) { errores.push({ fila: numFila, error: 'Horario inválido: usa HH:MM y que la salida sea mayor a la entrada.' }); horarioOk = false; break }
            horario.push({ dia_semana: diaSemana, hora_inicio: horaInicio, hora_fin: horaFin })
          }
        }
        if (!horarioOk) continue

        const correoFinal = correoUnico(correo, usuario, correosReservados)
        const hash = await hashearPassword(contrasena)
        const conn = await pool.getConnection()
        try {
          await conn.beginTransaction()
          const columnas = ['nombre', 'correo', 'usuario', 'password_hash', 'rol', 'area_id', cargoColumn ? 'cargo' : 'especialidad']
          const valores: Array<string | number | null> = [nombre, correoFinal, usuario, hash, rol, areaIdFila, cargo || null]
          if (especialidadColumn && cargoColumn) { columnas.push('especialidad'); valores.push(null) }
          const placeholders = columnas.map(() => '?').join(', ')
          const [result] = await conn.query(
            `INSERT INTO usuarios (${columnas.join(', ')}) VALUES (${placeholders})`,
            valores
          )
          const id = Number((result as { insertId: number }).insertId)
          if (esTrainee && traineeHabilitado) {
            await conn.query(
              `UPDATE usuarios SET cargo = 'TRAINEE',
                 trainee_inicio = DATE(UTC_TIMESTAMP() - INTERVAL 5 HOUR),
                 trainee_vence = DATE_ADD(DATE(UTC_TIMESTAMP() - INTERVAL 5 HOUR), INTERVAL 3 MONTH)
               WHERE id = ?`,
              [id]
            )
          }
          if (rol === 'JEFE_AREA' && jefeColumn) await conn.query('UPDATE areas SET jefe_id = ? WHERE id = ? AND empresa_id = ?', [id, areaIdFila, context.activa.id])
          for (const h of horario) await conn.query('INSERT INTO horarios (usuario_id, dia_semana, hora_inicio, hora_fin) VALUES (?, ?, ?, ?)', [id, h.dia_semana, h.hora_inicio, h.hora_fin])
          await conn.commit()
          creados.push(id)
          correosReservados.add(correoFinal.toLowerCase())
          if (rol === 'JEFE_AREA') { jefesAsignados++; jefesPorArea.set(areaIdFila, true) } else if (rol === 'SUPERVISOR') supervisoresAsignados++
          else if (rol === 'SOCIO') sociosAsignados++
        } catch (error) {
          await conn.rollback()
          const code = (error as { code?: string }).code
          if (code === 'ER_DUP_ENTRY') omitidos++
          else errores.push({ fila: numFila, error: 'No se pudo insertar el usuario.' })
        } finally { conn.release() }
      } catch { errores.push({ fila: numFila, error: 'Error inesperado al procesar la fila.' }) }
    }

    return NextResponse.json({
      ok: true,
      creados: creados.length,
      actualizados,
      omitidos,
      jefes: jefesAsignados,
      supervisores: supervisoresAsignados,
      socios: sociosAsignados,
      divisiones_creadas: divisionesCreadas,
      errores,
    })
  } catch (error) {
    console.error('Error en importación de usuarios:', error)
    return NextResponse.json({ error: 'Error interno del servidor.' }, { status: 500 })
  }
}
