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
  empresa_nombre?: string
  empresa_origen?: string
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

function normalizarEmpresa(valor: string): string {
  return valor.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase()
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

function correoParaGuardar(correo: string, usuario: string): string {
  return correo.trim() || `${usuario}@sin-correo.local`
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

    const conEmpresa = filas.some((fila) => fila.empresa_nombre !== undefined)
    if (conEmpresa && areaId !== null) return NextResponse.json({ error: 'Elige la empresa y división desde las columnas del Excel, sin división de destino.' }, { status: 400 })
    if (conEmpresa && filas.some((fila) => !String(fila.empresa_nombre ?? '').trim())) {
      return NextResponse.json({ error: 'Todas las filas del Excel deben indicar Empresa.' }, { status: 400 })
    }

    const empresasCreadas: string[] = []
    const [empresaRows] = await pool.query('SELECT id, nombre FROM empresa')
    const empresasPorNombre = new Map<string, { id: number; nombre: string }>()
    for (const empresa of empresaRows as Array<{ id: number; nombre: string }>) {
      const clave = normalizarEmpresa(empresa.nombre)
      if (empresasPorNombre.has(clave)) return NextResponse.json({ error: `Hay empresas duplicadas con el nombre ${empresa.nombre}. Revisa la configuración antes de importar.` }, { status: 409 })
      empresasPorNombre.set(clave, empresa)
    }
    if (conEmpresa) {
      for (const fila of filas) {
        const nombre = String(fila.empresa_nombre ?? '').replace(/\s+/g, ' ').trim()
        const clave = normalizarEmpresa(nombre)
        if (!clave) return NextResponse.json({ error: 'Una empresa del Excel no tiene un nombre válido.' }, { status: 400 })
        if (empresasPorNombre.has(clave)) continue
        const [result] = await pool.query('INSERT INTO empresa (nombre, pais) VALUES (?, ?)', [nombre, 'Perú'])
        const id = Number((result as { insertId: number }).insertId)
        empresasPorNombre.set(clave, { id, nombre })
        empresasCreadas.push(nombre)
      }
    }

    let direccionCompartida: { id: number; empresa_id: number } | null = null
    const empresaIdDeFila = (fila: FilaImportacion): number | null => {
      if (normalizarArea(String(fila.area_nombre ?? '')) === 'DIRECCION' && direccionCompartida) {
        return direccionCompartida.empresa_id
      }
      return conEmpresa
        ? empresasPorNombre.get(normalizarEmpresa(String(fila.empresa_nombre ?? '')))?.id ?? null
        : context.activa!.id
    }

    const [areaRows] = await pool.query(
      'SELECT id, nombre, empresa_id FROM areas WHERE activo = TRUE'
    )
    const areasBase = areaRows as Array<{ id: number; nombre: string; empresa_id: number }>
    direccionCompartida = areasBase.find((area) => normalizarArea(area.nombre) === 'DIRECCION') ?? null
    if (!conEmpresa && !areasBase.some((area) => area.empresa_id === context.activa!.id)) return NextResponse.json({ error: 'No hay divisiones activas para asignar al personal.' }, { status: 400 })
    const jefeColumn = await tieneColumnaJefeArea()

    const divisionesCreadas: string[] = []
    if (areaId === null) {
      const existentes = new Set(areasBase.map((area) => `${area.empresa_id}:${normalizarArea(area.nombre)}`))
      const faltantes = new Map<string, { nombre: string; empresaId: number }>()
      for (const fila of filas) {
        const areaNombre = String(fila.area_nombre ?? '').trim()
        const empresaId = empresaIdDeFila(fila)
        if (!areaNombre) continue
        if (empresaId === null) continue
        const clave = `${empresaId}:${normalizarArea(areaNombre)}`
        if (!clave || existentes.has(clave) || faltantes.has(clave)) continue
        faltantes.set(clave, { nombre: nombreAreaVisible(areaNombre), empresaId })
      }
      for (const { nombre, empresaId } of faltantes.values()) {
        const [result] = await pool.query('INSERT INTO areas (empresa_id, nombre, activo) VALUES (?, ?, TRUE)', [empresaId, nombre])
        areasBase.push({ id: Number((result as { insertId: number }).insertId), nombre, empresa_id: empresaId })
        const empresaNombre = [...empresasPorNombre.values()].find((empresa) => empresa.id === empresaId)?.nombre
        divisionesCreadas.push(conEmpresa ? `${empresaNombre} · ${nombre}` : nombre)
      }
    }

    let areasConJefe: Array<{ id: number; jefe_id: number | null }> = []
    if (jefeColumn) {
      const [rowsJefe] = await pool.query('SELECT id, jefe_id FROM areas WHERE activo = TRUE')
      areasConJefe = rowsJefe as Array<{ id: number; jefe_id: number | null }>
    }
    const jefesPorId = new Map(areasConJefe.map((area) => [area.id, area.jefe_id]))
    const areas = areasBase.map((area) => ({ ...area, jefe_id: jefesPorId.get(area.id) ?? null }))
    const areasPorNombre = new Map(areas.map((area) => [`${area.empresa_id}:${normalizarArea(area.nombre)}`, area.id]))
    const areasPorId = new Map(areas.map((area) => [area.id, area]))
    if (areaId !== null && areasPorId.get(areaId)?.empresa_id !== context.activa.id) return NextResponse.json({ error: 'La división de destino no existe o está inactiva.' }, { status: 400 })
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
      if (normalizarArea(String(fila.area_nombre ?? '')) === 'DIRECCION' && direccionCompartida) return direccionCompartida.id
      const empresaId = empresaIdDeFila(fila)
      if (fila.area_nombre && empresaId !== null) return areasPorNombre.get(`${empresaId}:${normalizarArea(String(fila.area_nombre))}`) ?? null
      if (fila.area_id !== undefined && fila.area_id !== null && areasPorId.get(Number(fila.area_id))?.empresa_id === empresaId) return Number(fila.area_id)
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
    if (!traineeHabilitado && filas.some((fila) => esTraineePorCargo(cargoDeFila(fila)))) {
      return NextResponse.json({ error: 'La base de datos aún no admite cuentas trainee. Aplica la migración pendiente antes de importar.' }, { status: 503 })
    }
    if (filas.some((fila) => esTraineePorCargo(cargoDeFila(fila)))) {
      const [indices] = await pool.query(
        `SELECT INDEX_NAME, COLUMN_NAME FROM information_schema.STATISTICS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'usuarios' AND NON_UNIQUE = 0`
      )
      const correoUnicoDirecto = (indices as Array<{ INDEX_NAME: string; COLUMN_NAME: string }>).some(
        (indice) => indice.COLUMN_NAME === 'correo'
      )
      if (correoUnicoDirecto) {
        return NextResponse.json({ error: 'La base de datos todavía exige correos únicos para todos. Aplica la migración de correos compartidos antes de importar trainees.' }, { status: 503 })
      }
    }
    const columnaTrainee = traineeHabilitado ? 'u.trainee_inicio' : 'NULL'

    type UsuarioImportado = {
      id: number
      rol: string
      usuario: string
      nombre: string
      correo: string | null
      area_id: number | null
      empresa_id: number | null
      trainee_inicio: unknown
    }
    const [usuariosEmpresaRows] = await pool.query(
      `SELECT u.id, u.rol, u.usuario, u.nombre, u.correo, u.area_id, a.empresa_id, ${columnaTrainee} AS trainee_inicio
         FROM usuarios u
         LEFT JOIN areas a ON a.id = u.area_id`
    )
    const usuariosEmpresa = usuariosEmpresaRows as UsuarioImportado[]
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
    const creados: number[] = []
    const errores: Array<{ fila: number; error: string }> = []
    const revision: Array<{ fila: number; nombre: string; motivo: string }> = []
    let omitidos = 0
    let actualizados = 0
    let trasladados = 0
    let jefesAsignados = 0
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
          coincidencias = (indicePorNombre.get(normalizarNombrePersona(nombre)) ?? [])
            .filter((candidato) => candidato.empresa_id === empresaIdDeFila(f))
        }
        // Un correo compartido nunca identifica a una persona. Solo el DNI o
        // un nombre inequívoco pueden vincular una fila con una cuenta previa.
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
          if (rolActual === 'ADMINISTRACION' || rolActual === 'ADMIN') {
            revision.push({ fila: numFila, nombre, motivo: 'Coincide con una cuenta administradora. Se conservó su perfil y su división anterior.' })
            continue
          }
          const cambioDeUbicacion = existente.area_id !== areaIdFila
          const identificadoPorDni = Boolean(dni && (existente.usuario === dni || existente.usuario.replace(/^0+(?=\d)/, '') === dni.replace(/^0+(?=\d)/, '')))
          if (cambioDeUbicacion && identificadoPorDni && conEmpresa) {
            const dirigeAreaOrigen = areasPorId.get(existente.area_id ?? -1)?.jefe_id === existente.id
            const esJefeActual = rolActual === 'JEFE_AREA' || dirigeAreaOrigen
            const debeSerJefe = esJefeActual || rol === 'JEFE_AREA' || tipo === 'GERENTE'
            const rolDestino = debeSerJefe ? 'JEFE_AREA' : rolActual
            const empresaAnterior = existente.empresa_id
            const areaAnterior = existente.area_id
            const conn = await pool.getConnection()
            try {
              await conn.beginTransaction()
              if (dirigeAreaOrigen && empresaAnterior !== empresaIdDeFila(f)) {
                if (areaAnterior == null) throw new Error('El jefe no tiene una división de origen válida.')
                // La cartera pertenece a la jefatura de la división. Preservamos
                // los IDs y todas las relaciones de cada cliente y presupuesto.
                const [cartera] = await conn.query(
                  'SELECT id FROM clientes WHERE area_id = ? FOR UPDATE',
                  [areaAnterior]
                )
                const clientesIds = (cartera as Array<{ id: number }>).map((cliente) => Number(cliente.id))
                const proyectosDeClientes = clientesIds.length > 0
                  ? `cliente_id IN (${clientesIds.map(() => '?').join(', ')}) OR `
                  : ''
                const [proyectos] = await conn.query(
                  `SELECT id FROM proyectos WHERE ${proyectosDeClientes}
                   (cliente_id IS NULL AND jefe_id = ? AND empresa_id = ?) FOR UPDATE`,
                  [...clientesIds, existente.id, empresaAnterior]
                )
                const proyectoIds = (proyectos as Array<{ id: number }>).map((proyecto) => Number(proyecto.id))
                if (clientesIds.length > 0) {
                  const marcadores = clientesIds.map(() => '?').join(', ')
                  await conn.query(
                    `UPDATE presupuestos SET empresa_id = ? WHERE cliente_id IN (${marcadores})`,
                    [empresaIdDeFila(f), ...clientesIds]
                  )
                  await conn.query(
                    `UPDATE proyectos SET empresa_id = ? WHERE cliente_id IN (${marcadores})`,
                    [empresaIdDeFila(f), ...clientesIds]
                  )
                  await conn.query(
                    `UPDATE clientes SET area_id = ? WHERE id IN (${marcadores}) AND area_id = ?`,
                    [areaIdFila, ...clientesIds, areaAnterior]
                  )
                }
                // Los tipos propios del área conservan sus IDs para que las
                // actividades históricas sigan apuntando al mismo registro.
                await conn.query(
                  'UPDATE tipos_actividad SET area_id = ? WHERE area_id = ? AND es_general = FALSE',
                  [areaIdFila, areaAnterior]
                )
                await conn.query(
                  'UPDATE proyectos SET empresa_id = ? WHERE cliente_id IS NULL AND jefe_id = ? AND empresa_id = ?',
                  [empresaIdDeFila(f), existente.id, empresaAnterior]
                )
                if (proyectoIds.length > 0) {
                  const proyectosMarcadores = proyectoIds.map(() => '?').join(', ')
                  await conn.query(
                    `INSERT IGNORE INTO proyecto_areas (proyecto_id, area_id)
                     SELECT proyecto_id, ? FROM proyecto_areas
                     WHERE area_id = ? AND proyecto_id IN (${proyectosMarcadores})`,
                    [areaIdFila, areaAnterior, ...proyectoIds]
                  )
                  const [faltantes] = await conn.query(
                    `SELECT COUNT(*) AS total FROM proyecto_areas origen
                     WHERE origen.area_id = ? AND origen.proyecto_id IN (${proyectosMarcadores})
                       AND NOT EXISTS (SELECT 1 FROM proyecto_areas destino
                                       WHERE destino.proyecto_id = origen.proyecto_id AND destino.area_id = ?)`,
                    [areaAnterior, ...proyectoIds, areaIdFila]
                  )
                  if (Number((faltantes as Array<{ total: number }>)[0]?.total) > 0) {
                    throw new Error('No se pudieron conservar todas las asociaciones de proyectos.')
                  }
                  await conn.query(
                    `DELETE FROM proyecto_areas WHERE area_id = ? AND proyecto_id IN (${proyectosMarcadores})`,
                    [areaAnterior, ...proyectoIds]
                  )
                }
              }
              if (debeSerJefe) {
                const [jefaturas] = await conn.query(
                  'SELECT id, jefe_id FROM areas WHERE id IN (?, ?) FOR UPDATE',
                  [areaAnterior, areaIdFila]
                )
                const destino = (jefaturas as Array<{ id: number; jefe_id: number | null }>).find((area) => area.id === areaIdFila)
                if (!destino || (destino.jefe_id != null && Number(destino.jefe_id) !== existente.id)) {
                  throw new Error('La división de destino ya tiene otro jefe de área. Revisa esa jefatura antes de trasladar esta cuenta.')
                }
              }
              const [resultado] = await conn.query(
                'UPDATE usuarios SET area_id = ?, rol = ? WHERE id = ? AND area_id = ?',
                [areaIdFila, rolDestino, existente.id, areaAnterior]
              )
              if (Number((resultado as { affectedRows: number }).affectedRows) !== 1) throw new Error('La asignación cambió durante la importación.')
              if (debeSerJefe) {
                await conn.query('UPDATE areas SET jefe_id = NULL WHERE jefe_id = ?', [existente.id])
                await conn.query('UPDATE areas SET jefe_id = ? WHERE id = ?', [existente.id, areaIdFila])
              }
              if (empresaAnterior != null) {
                await conn.query('UPDATE sesiones SET empresa_id = ? WHERE usuario_id = ? AND empresa_id = ?', [empresaIdDeFila(f), existente.id, empresaAnterior])
              }
              await conn.commit()
              existente.area_id = areaIdFila
              existente.empresa_id = empresaIdDeFila(f)
              existente.rol = rolDestino
              if (debeSerJefe) {
                if (areaAnterior != null) {
                  jefesPorArea.set(areaAnterior, false)
                  const anterior = areasPorId.get(areaAnterior)
                  if (anterior?.jefe_id === existente.id) anterior.jefe_id = null
                }
                jefesPorArea.set(areaIdFila, true)
                const destino = areasPorId.get(areaIdFila)
                if (destino) destino.jefe_id = existente.id
                jefesAsignados++
              }
              trasladados++
              const otrosCambios = [
                existente.nombre !== nombre && 'nombre',
                correo && correo.toLowerCase() !== (existente.correo ?? '').trim().toLowerCase() && 'correo',
                rolDestino !== rol && 'rol o cargo',
              ].filter(Boolean)
              if (debeSerJefe || otrosCambios.length) revision.push({
                fila: numFila,
                nombre,
                motivo: `Se trasladó a ${String(f.empresa_nombre)} · ${areasPorId.get(areaIdFila)?.nombre}${debeSerJefe ? ' como jefe de área' : ''}. Se conservó la cuenta y sus registros${otrosCambios.length ? `; revisar ${otrosCambios.join(', ')}` : ''}.`,
              })
              continue
            } catch (error) {
              await conn.rollback()
              errores.push({ fila: numFila, error: error instanceof Error && (error.message.startsWith('La división de destino ya tiene') || error.message.startsWith('El jefe no tiene')) ? error.message : 'No se pudo trasladar la cuenta, su cartera y sus presupuestos. No se aplicaron cambios a esta fila.' })
              continue
            } finally { conn.release() }
          }
          const cambios = [
            existente.nombre !== nombre && 'nombre',
            correo && correo.toLowerCase() !== (existente.correo ?? '').trim().toLowerCase() && 'correo',
            existente.empresa_id !== empresaIdDeFila(f) && 'empresa',
            existente.area_id !== areaIdFila && 'división',
            rolActual !== rol && 'rol o jefatura',
          ].filter(Boolean)
          if (cambios.length) {
            revision.push({ fila: numFila, nombre, motivo: `Ya existe una cuenta con ese DNI o nombre. Revisar cambios de ${cambios.join(', ')}. Se conservó el registro anterior.` })
            continue
          }
          omitidos++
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

        if ((tipo === 'JEFE' || tipo === 'GERENTE') && areaYaTieneJefe) {
          revision.push({ fila: numFila, nombre, motivo: 'La división ya tiene un responsable asignado. Se conservó la jefatura existente. Revisa la asignación antes de crear esta cuenta.' })
          continue
        }

        const correoFinal = correoParaGuardar(correo, usuario)
        const hash = await hashearPassword(contrasena)
        const conn = await pool.getConnection()
        try {
          await conn.beginTransaction()
          const columnas = ['nombre', 'correo', 'usuario', 'password_hash', 'rol', 'area_id', cargoColumn ? 'cargo' : 'especialidad']
          const valores: Array<string | number | null> = [nombre, correoFinal, usuario, hash, rol, areaIdFila, cargo || null]
          if (especialidadColumn && cargoColumn) { columnas.push('especialidad'); valores.push(null) }
          if (esTrainee) {
            columnas.push('trainee_inicio', 'trainee_vence')
          }
          const placeholders = [...valores.map(() => '?'), ...(esTrainee
            ? ['DATE(UTC_TIMESTAMP() - INTERVAL 5 HOUR)', 'DATE_ADD(DATE(UTC_TIMESTAMP() - INTERVAL 5 HOUR), INTERVAL 3 MONTH)']
            : [])].join(', ')
          const [result] = await conn.query(
            `INSERT INTO usuarios (${columnas.join(', ')}) VALUES (${placeholders})`,
            valores
          )
          const id = Number((result as { insertId: number }).insertId)
          if (rol === 'JEFE_AREA' && jefeColumn) await conn.query('UPDATE areas SET jefe_id = ? WHERE id = ? AND empresa_id = ?', [id, areaIdFila, empresaIdDeFila(f)])
          for (const h of horario) await conn.query('INSERT INTO horarios (usuario_id, dia_semana, hora_inicio, hora_fin) VALUES (?, ?, ?, ?)', [id, h.dia_semana, h.hora_inicio, h.hora_fin])
          await conn.commit()
          creados.push(id)
          if (rol === 'JEFE_AREA') { jefesAsignados++; jefesPorArea.set(areaIdFila, true) }
          else if (rol === 'SOCIO') sociosAsignados++
        } catch (error) {
          await conn.rollback()
          const code = (error as { code?: string }).code
          if (code === 'ER_DUP_ENTRY') errores.push({ fila: numFila, error: 'El correo ya está asociado a una cuenta que no es trainee.' })
          else errores.push({ fila: numFila, error: 'No se pudo insertar el usuario.' })
        } finally { conn.release() }
      } catch { errores.push({ fila: numFila, error: 'Error inesperado al procesar la fila.' }) }
    }

    return NextResponse.json({
      ok: true,
      creados: creados.length,
      actualizados,
      trasladados,
      omitidos,
      jefes: jefesAsignados,
      socios: sociosAsignados,
      divisiones_creadas: divisionesCreadas,
      empresas_creadas: empresasCreadas,
      errores,
      revision,
    })
  } catch (error) {
    console.error('Error en importación de usuarios:', error)
    return NextResponse.json({ error: 'Error interno del servidor.' }, { status: 500 })
  }
}
