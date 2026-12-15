import { tieneColumnasTrainee, CONDICION_TRAINEE } from '@/lib/trainees-esquema'
import { randomBytes, createHash } from 'crypto'
import { RowDataPacket } from 'mysql2'
import pool from './db'
import { esAdministrador } from './permisos'

const SESSION_DURATION_HOURS = 72

/**
 * Hash SHA-256 de una credencial de sesion.
 *
 * Lo que se guarda en `sesiones` NO es el token, sino este hash. El token
 * original solo sale al cliente (cookie HttpOnly en la web, almacenamiento
 * seguro en el movil). Asi, quien lea la tabla de sesiones no puede
 * suplantar a nadie: tiene un hash, no la llave.
 *
 * Es un hash rapido y no un bcrypt porque el token ya es un secreto aleatorio
 * de 64 caracteres: no hay diccionario que atacar y no hace falta el costo
 * de bcrypt. Lo que importa es que sea irreversible.
 */
export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

export interface EmpresaSesion {
  id: number
  nombre: string
  descripcion: string | null
  pais: string
  ciudad: string | null
  logo: string | null
  permite_salir_empresa: boolean
}

export interface SessionUser {
  id: number
  nombre: string
  correo: string
  usuario: string
  rol: string
  area_id: number | null
  area_nombre?: string | null
  cargo: string | null
  especialidad: string | null
  activo: boolean
  es_trainee?: boolean
  empresa_id: number | null
  rol_base?: string
  vista_admin_disponible?: boolean
  vista_admin_activa?: boolean
}

export interface EmpresaContext {
  activa: EmpresaSesion | null
  disponibles: EmpresaSesion[]
}

export function generateToken(): string {
  return randomBytes(32).toString('hex')
}

function mapEmpresa(row: Record<string, unknown>): EmpresaSesion {
  return {
    id: Number(row.id),
    nombre: String(row.nombre),
    descripcion: row.descripcion == null ? null : String(row.descripcion),
    pais: String(row.pais || 'Perú'),
    ciudad: row.ciudad == null ? null : String(row.ciudad),
    logo: row.logo == null ? null : String(row.logo),
    permite_salir_empresa: row.permite_salir_empresa == null
      ? true
      : Boolean(Number(row.permite_salir_empresa)),
  }
}

/**
 * Rutas que un SOCIO sí puede usar aunque el método sea de escritura.
 *
 * No son datos del negocio: son las que hacen que la sesión funcione. Sin esto el
 * socio se echaría de la aplicación a las 12 horas por no poder renovar su token,
 * y no podría moverse entre empresas.
 *
 * OJO con `/api/notificaciones`: solo el PUT (marcar leídas) se deja pasar. Su
 * POST CREA notificaciones, y eso es escribir en el sistema. Por eso la
 * excepción nombra el método, no la ruta entera.
 *
 * Todo lo demás que modifique algo queda cerrado. La lista es explícita a
 * propósito: lo que no está aquí, está bloqueado.
 */
const ESCRITURA_PERMITIDA_A_SOLO_LECTURA: { metodo: string; ruta: RegExp }[] = [
  { metodo: 'POST', ruta: /^\/api\/auth\// },
  { metodo: 'PUT', ruta: /^\/api\/auth\/empresa$/ },
  { metodo: 'PUT', ruta: /^\/api\/notificaciones$/ },
]

function rutaPermiteEscrituraAModoLectura(metodo: string, url: string): boolean {
  if (metodo === 'GET' || metodo === 'HEAD' || metodo === 'OPTIONS') return true
  const ruta = url.split('?')[0]
  return ESCRITURA_PERMITIDA_A_SOLO_LECTURA.some(
    (e) => e.metodo === metodo && e.ruta.test(ruta),
  )
}

/**
 * Comprueba, tras autenticar, si este usuario puede modificar algo.
 *
 * Devuelve `null` cuando puede, y el motivo cuando no. No devuelve un
 * `NextResponse` a propósito: `lib/auth.ts` no depende de `next/server`, y así el
 * mismo dato sirve tanto para responder a la API como paralo que necesite el
 * cliente.
 */
export function motivoEscrituraBloqueada(user: SessionUser | null): string | null {
  if (!user) return null
  if (user.rol === 'SOCIO') {
    return 'Tu perfil es de solo lectura: puedes revisar los datos, pero no modificarlos.'
  }
  return null
}

export async function getUserFromRequest(request: Request): Promise<SessionUser | null> {
  // Dos vias de autenticacion, en este orden:
  //   1. Cabecera Authorization: Bearer. La usa la app movil y cualquier
  //      cliente que no pueda tener cookies.
  //   2. Cookie HttpOnly `pc_token`. La usa la web, que ya no necesita guardar
  //      el token en localStorage: el navegador la envia solo en cada peticion
  //      al mismo origen, tambien al abrir un EventSource.
  // Asi la sesion sobrevive a cerrar y reabrir el navegador, que es justamente
  // de lo que se trata: que el trabajador no escriba su clave cada vez.
  const authHeader = request.headers.get('Authorization')
  let token: string | null = null
  if (authHeader && authHeader.startsWith('Bearer ')) {
    token = authHeader.slice(7)
  } else {
    token = leerCookieAcceso(request)
  }
  if (!token || token.length < 10) return null

  const trainees = await tieneColumnasTrainee()
  const [rows] = await pool.query(
    `SELECT s.usuario_id, s.empresa_id, s.vista_admin, u.nombre, u.correo, u.usuario, u.rol, u.area_id, ar.nombre AS area_nombre, u.cargo, u.especialidad, u.activo, ${trainees ? '(u.trainee_inicio IS NOT NULL)' : '0'} AS es_trainee,
            (SELECT COUNT(*) FROM usuarios_admin_delegados d WHERE d.usuario_id = u.id) AS tiene_vista_admin
     FROM sesiones s
     INNER JOIN usuarios u ON u.id = s.usuario_id
     LEFT JOIN areas ar ON ar.id = u.area_id
     WHERE s.token = ? AND s.expira_en > NOW()
       ${trainees ? CONDICION_TRAINEE : ''}`,
    [hashToken(token)]
  )

  const sesiones = rows as Array<Record<string, unknown>>
  if (sesiones.length === 0) return null

  const s = sesiones[0]
  if (!s.activo) return null
  const vistaAdminDisponible = Number(s.tiene_vista_admin) > 0 && String(s.rol) !== 'ADMINISTRACION'
  const vistaAdminActiva = vistaAdminDisponible && Number(s.vista_admin) === 1

  // Sesiones emitidas antes de deshabilitar el hub pueden seguir sin empresa
  // activa. Completarla aquí persiste la empresa predeterminada para toda la
  // sesión (incluidas las comprobaciones que leen `user.empresa_id`).
  let empresaSesion = s.empresa_id == null ? null : Number(s.empresa_id)
  if (empresaSesion == null) {
    empresaSesion = await getDefaultEmpresaId(Number(s.usuario_id))
    if (empresaSesion != null) {
      await pool.query('UPDATE sesiones SET empresa_id = ? WHERE token = ?', [empresaSesion, hashToken(token)])
    }
  }

  const usuario: SessionUser = {
    id: Number(s.usuario_id),
    nombre: String(s.nombre || s.correo || ''),
    es_trainee: Boolean(Number(s.es_trainee)),
    correo: String(s.correo),
    usuario: String(s.usuario),
    rol: vistaAdminActiva ? 'ADMINISTRACION' : String(s.rol),
    rol_base: String(s.rol),
    vista_admin_disponible: vistaAdminDisponible,
    vista_admin_activa: vistaAdminActiva,
    area_id: s.area_id == null ? null : Number(s.area_id),
    area_nombre: s.area_nombre == null ? null : String(s.area_nombre),
    cargo: s.cargo == null ? null : String(s.cargo),
    especialidad: s.especialidad == null ? null : String(s.especialidad),
    activo: Boolean(s.activo),
    empresa_id: empresaSesion,
  }

  // El bloqueo va AQUÍ y no en cada ruta: es el único punto por el que pasan las
  // 47 rutas de la API, así que una ruta nueva nace bloqueada. Si se hiciera ruta
  // por ruta, bastaría olvidar una para que el "fantasma" pudiera escribir.
  if (!rutaPermiteEscrituraAModoLectura(request.method, request.url)) {
    if (motivoEscrituraBloqueada(usuario)) return null
  }

  return usuario
}

export async function getEmpresasDisponibles(user: SessionUser): Promise<EmpresaSesion[]> {
  if (esAdministrador(user)) {
    const [rows] = await pool.query(
      'SELECT id, nombre, descripcion, pais, ciudad, logo, permite_salir_empresa FROM empresa ORDER BY id'
    )
    return (rows as Array<Record<string, unknown>>).map(mapEmpresa)
  }

  if (user.rol === 'SOCIO') {
    const [rows] = await pool.query(
      `SELECT DISTINCT e.id, e.nombre, e.descripcion, e.pais, e.ciudad, e.logo, e.permite_salir_empresa
       FROM empresa e
       WHERE ? IS NULL OR EXISTS (
         SELECT 1 FROM areas a WHERE a.empresa_id = e.id
           AND (a.id = ? OR a.id IN (SELECT sa.area_id FROM socios_areas sa WHERE sa.usuario_id = ?))
       )`,
      [user.area_id, user.area_id, user.id]
    )
    return (rows as Array<Record<string, unknown>>).map(mapEmpresa)
  }
  if (!user.area_id) return []
  const [rows] = await pool.query(
    `SELECT DISTINCT e.id, e.nombre, e.descripcion, e.pais, e.ciudad, e.logo, e.permite_salir_empresa
     FROM empresa e
     INNER JOIN areas a ON a.empresa_id = e.id
     WHERE a.id = ?`,
    [user.area_id]
  )
  return (rows as Array<Record<string, unknown>>).map(mapEmpresa)
}

export async function getEmpresaContext(user: SessionUser): Promise<EmpresaContext> {
  const disponibles = await getEmpresasDisponibles(user)
  // La aplicación ya no requiere que el usuario elija empresa en un hub. Se
  // conserva su empresa de sesión cuando es válida y, para sesiones antiguas
  // sin empresa activa, se asigna automáticamente la primera disponible.
  const activa = (user.empresa_id
    ? disponibles.find((empresa) => empresa.id === user.empresa_id)
    : null) || disponibles[0] || null
  return { activa, disponibles }
}

export async function getEmpresaDisponible(user: SessionUser, empresaId: number): Promise<EmpresaSesion | null> {
  const empresas = await getEmpresasDisponibles(user)
  return empresas.find((empresa) => empresa.id === empresaId) || null
}

async function getDefaultEmpresaId(usuarioId: number): Promise<number | null> {
  const [userRows] = await pool.query(
    `SELECT u.rol, a.empresa_id
     FROM usuarios u
     LEFT JOIN areas a ON a.id = u.area_id
     WHERE u.id = ?`,
    [usuarioId]
  )
  const user = userRows as Array<{ rol: string; empresa_id: number | null }>
  if (user.length === 0) return null

  if (esAdministrador({ id: usuarioId, rol: user[0].rol, area_id: null })) {
    const [empresaRows] = await pool.query('SELECT id FROM empresa ORDER BY id LIMIT 1')
    const empresas = empresaRows as Array<{ id: number }>
    return empresas.length > 0 ? Number(empresas[0].id) : null
  }

  return user[0].empresa_id == null ? null : Number(user[0].empresa_id)
}

// El token de acceso es corto a propósito: si se filtra, deja de servir en
//Hours. La permanencia la da el token de renovación, que vive en una cookie
// HttpOnly o en el almacenamiento seguro del móvil y no viaja en las peticiones
// de datos. El efecto para el usuario es el de cualquier app: entra una vez y no
// vuelve a escribir su contraseña mientras el dispositivo siga siendo suyo.
const ACCESS_TOKEN_HOURS = 12
const REFRESH_TOKEN_DAYS = 30
// Ventana de gracia tras rotar el token de renovacion. Sin esto, dos pestanas
// abiertas que renueven en el mismo instante se invalidarian entre ellas y el
// usuario veria un cierre de sesion espurio.
const REFRESH_GRACIA_MINUTES = 5
// Dispersion a la hora de caducidad del token de acceso.
//
// Sin esto, los 200 usuarios que inician sesion a las 8:00 reciben tokens que
// caducan EXACTAMENTE 12 horas despues, tambien a las 20:00. Si esaRenewal fuera
// al fallar, a las 20:00 los 200 intenta renovar en el mismo segundo. Con esta
// dispersion, las caducidades quedan repartidas en una ventana de 20 minutos.
const ACCESS_JITTER_MINUTES = 20
const COOKIE_REFRESH = 'pc_refresh'
const COOKIE_ACCESO = 'pc_token'

export const SESSION_DURATIONS = {
  accessHoras: ACCESS_TOKEN_HOURS,
  refreshDias: REFRESH_TOKEN_DAYS,
  cookie: COOKIE_REFRESH,
}

export interface SesionEmitida {
  token: string
  refreshToken: string
  expiraAcceso: Date
  expiraRenovacion: Date
}

function masHoras(horas: number): Date {
  const d = new Date()
  d.setHours(d.getHours() + horas)
  return d
}

function masDias(dias: number): Date {
  const d = new Date()
  d.setDate(d.getDate() + dias)
  return d
}

/**
 * Calcula la caducidad del token de acceso con un Retardo aleatorio por
 * dispositivo. Sirve para que una avalancha de-principio de jornada no se
 * convierta en una avalancha de renovaciones 12 horas despues.
 */
function caducidadTokenAcceso(): Date {
  const d = masHoras(ACCESS_TOKEN_HOURS)
  d.setMinutes(d.getMinutes() + Math.floor(Math.random() * ACCESS_JITTER_MINUTES))
  return d
}


export async function createSession(usuarioId: number, dispositivo?: string | null): Promise<SesionEmitida> {
  const token = generateToken()
  const refreshToken = generateToken()
  // En la base se guardan los HASHES. El cliente recibe siempre el token
  // original; guardar el original seria exactamente el problema que esta
  // migracion viene a quitar.
  const tokenHash = hashToken(token)
  const refreshHash = hashToken(refreshToken)
  const trainees = await tieneColumnasTrainee()
  const expiraAcceso = caducidadTokenAcceso()
  const expiraRenovacion = masDias(REFRESH_TOKEN_DAYS)
  const empresaId = await getDefaultEmpresaId(usuarioId)

  if (true) {
    await pool.query(
      `INSERT INTO sesiones
         (usuario_id, empresa_id, token, expira_en, refresh_token, refresh_expira_en, dispositivo, ultimo_uso)
       VALUES (?, ?, ?, ?, ?, ?, ?, NOW())`,
      [usuarioId, empresaId, tokenHash, expiraAcceso, refreshHash, expiraRenovacion, dispositivo ?? null]
    )
    return { token, refreshToken, expiraAcceso, expiraRenovacion }
  }

  // La migración todavía no está aplicada: sesión antigua, sin renovación.
  await pool.query(
    `INSERT INTO sesiones (usuario_id, empresa_id, token, expira_en) VALUES (?, ?, ?, ?)`,
    [usuarioId, empresaId, tokenHash, expiraAcceso]
  )
  return { token, refreshToken, expiraAcceso, expiraRenovacion }
}

export async function deleteSession(token: string): Promise<void> {
  await pool.query(`DELETE FROM sesiones WHERE token = ?`, [hashToken(token)])
}

/**
 * Renueva una sesión sin pedir credenciales.
 *
 * La rotación y el bloqueo van en la MISMA transacción: se bloquea la fila con
 * `FOR UPDATE`, de modo que dos renovaciones simultáneas del mismo token se
 * serializan. La primera rota el token; la segunda, al desbloquear, ya no lo
 * encuentra vigente y usa el token anterior dentro de la ventana de gracia, que
 * sigue siendo válido. Así ninguna de las dos invalida a la otra.
 */
export async function renovarSession(
  refreshToken: string
): Promise<{ token: string; refreshToken: string; expiraAcceso: Date; expiraRenovacion: Date; usuarioId: number } | null> {
  if (!refreshToken || refreshToken.length < 10) return null
  // Sin la migración aplicada no hay token de renovación que renovar. Se
  // responde "no hay sesión" en lugar de reventar con un error de columna.
  
  // Lo que se busca en la base es el HASH del token de renovacion.
  const refreshHash = hashToken(refreshToken)
  const trainees = await tieneColumnasTrainee()

  const conexion = await pool.getConnection()
  try {
    await conexion.beginTransaction()

    // `activo` vive en `usuarios`, no en `sesiones`: hay que unir para poder
    // comprobarlo. Sirve para que al desactivar una cuenta su sesion deje de
    // renovarse, en vez de seguir viva hasta el vencimiento.
    const [filas] = await conexion.query<RowDataPacket[]>(
      `SELECT s.id, s.usuario_id, u.activo
         FROM sesiones s
         INNER JOIN usuarios u ON u.id = s.usuario_id
        WHERE (s.refresh_token = ?
           OR (s.refresh_anterior = ? AND s.refresh_anterior_expira_en > NOW()))
          ${trainees ? CONDICION_TRAINEE : ''}
        FOR UPDATE`,
      [refreshHash, refreshHash]
    )

    if (filas.length === 0) {
      await conexion.rollback()
      return null
    }

    const fila = filas[0]
    if (Number(fila.activo) !== 1) {
      await conexion.rollback()
      return null
    }

    const nuevoAcceso = generateToken()
    const nuevoRefresh = generateToken()
    // Guardamos los hashes de los tokens nuevos; el cliente recibe los originales.
    const nuevoAccesoHash = hashToken(nuevoAcceso)
    const nuevoRefreshHash = hashToken(nuevoRefresh)
    const expiraAcceso = caducidadTokenAcceso()
    // El token de acceso puede renovar aunque la fila haya pasado su expira_en:
    // mientras el de renovación siga vivo, la sesión sigue existiendo. Si no,
    // un usuario que trabaja 12 h seguidas se quedaría fuera.
    const expiraRenovacion = masDias(REFRESH_TOKEN_DAYS)
    const finGracia = new Date()
    finGracia.setMinutes(finGracia.getMinutes() + REFRESH_GRACIA_MINUTES)

    await conexion.query(
      `UPDATE sesiones
          SET token = ?, expira_en = ?,
              refresh_anterior = refresh_token, refresh_anterior_expira_en = ?,
              refresh_token = ?, refresh_expira_en = ?, ultimo_uso = NOW()
        WHERE id = ?`,
      [nuevoAccesoHash, expiraAcceso, finGracia, nuevoRefreshHash, expiraRenovacion, fila.id]
    )

    await conexion.commit()
    return { token: nuevoAcceso, refreshToken: nuevoRefresh, expiraAcceso, expiraRenovacion, usuarioId: Number(fila.usuario_id) }
  } catch (error) {
    try {
      await conexion.rollback()
    } catch {}
    throw error
  } finally {
    conexion.release()
  }
}

/** Cierra la sesión de UN dispositivo, sin tocar las de los demás. */
export async function cerrarSesionDispositivo(refreshToken: string): Promise<void> {
  // Sin la migración no hay sesiones revocables por token de renovación.
    const hash = hashToken(refreshToken)
  await pool.query('DELETE FROM sesiones WHERE refresh_token = ? OR refresh_anterior = ?', [hash, hash])
}

/** Cierra el resto de sesiones del usuario, conservando la actual. */
export async function cerrarRestoDeSesiones(usuarioId: number, refreshTokenActual: string): Promise<number> {
  const [result] = await pool.query(
    `DELETE FROM sesiones
      WHERE usuario_id = ? AND refresh_token <> ? AND refresh_token IS NOT NULL`,
    [usuarioId, hashToken(refreshTokenActual)]
  )
  return (result as { affectedRows: number }).affectedRows
}

/** Lista los dispositivos con sesión abierta del usuario, marcando el actual. */
export async function listarSesiones(usuarioId: number, idSesionActual: number | null) {
  // Sin la migración no hay sesiones por dispositivo que listar.
    const [filas] = await pool.query<RowDataPacket[]>(
    `SELECT id, dispositivo, ultimo_uso, expira_en, refresh_expira_en, created_at
       FROM sesiones
      WHERE usuario_id = ? AND refresh_token IS NOT NULL
      ORDER BY ultimo_uso DESC, id DESC`,
    [usuarioId]
  )
  return filas.map((f) => ({
    id: Number(f.id),
    dispositivo: f.dispositivo == null ? null : String(f.dispositivo),
    ultimo_uso: f.ultimo_uso,
    expira_en: f.expira_en,
    expira_en_renovacion: f.refresh_expira_en,
    creada_en: f.created_at,
    actual: idSesionActual != null && Number(f.id) === idSesionActual,
  }))
}

/** Id de la sesión a la que pertenece un token de renovación, si sigue viva. */
export async function idSesionPorRefresh(refreshToken: string): Promise<number | null> {
    const hash = hashToken(refreshToken)
  const [filas] = await pool.query<RowDataPacket[]>(
    'SELECT id FROM sesiones WHERE (refresh_token = ? OR refresh_anterior = ?) AND refresh_expira_en > NOW() LIMIT 1',
    [hash, hash]
  )
  return filas.length ? Number(filas[0].id) : null
}

function leerCookie(request: Request, nombre: string): string | null {
  const cabecera = request.headers.get('cookie')
  if (!cabecera) return null
  for (const parte of cabecera.split(';')) {
    const [clave, ...resto] = parte.trim().split('=')
    if (clave === nombre) return decodeURIComponent(resto.join('='))
  }
  return null
}

export function leerCookieRefresh(request: Request): string | null {
  return leerCookie(request, COOKIE_REFRESH)
}

export function leerCookieAcceso(request: Request): string | null {
  return leerCookie(request, COOKIE_ACCESO)
}

/**
 * Credencial de acceso de la peticion, venga por donde venga.
 *
 * La app móvil manda `Authorization: Bearer`. La web manda la
 * cookie HttpOnly `pc_token`. Esta funcion sirve para las rutas que, ademas de
 * autenticar, necesitan la credencial misma (por ejemplo para localizar la fila
 * de `sesiones` y cambiarle la empresa). El token que devuelve es el ORIGINAL:
* el que haya en la base ya esta hasheado.
 */
export function tokenDeRequest(request: Request): string | null {
  const authHeader = request.headers.get('Authorization')
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7)
    return token.length >= 10 ? token : null
  }
  return leerCookieAcceso(request)
}

function construirCookie(nombre: string, valor: string, expira: Date, maxAge: number | null): string {
  // `Secure` hace que la cookie solo viaje por HTTPS, evitando que se filtre en
  // texto plano. Se activa en produccion (donde el sitio va tras TLS) y puede
  // forzarse con COOKIE_SECURE=true. En desarrollo se omite porque `next dev`
  // sirve por HTTP y el navegador descartaria la cookie.
  const seguro = process.env.NODE_ENV === 'production' || process.env.COOKIE_SECURE === 'true' ? '; Secure' : ''
  // HttpOnly en las dos: el JavaScript de la pagina no puede leer ninguna de las
  // dos credenciales, que es lo que evita que un XSS se lleve la sesion.
  const vida = maxAge == null ? `Expires=${expira.toUTCString()}` : `Max-Age=${maxAge}`
  return `${nombre}=${encodeURIComponent(valor)}; Path=/; HttpOnly; SameSite=Lax; ${vida}${seguro}`
}

export function cookieRefresh(refreshToken: string, expira: Date): string {
  return construirCookie(COOKIE_REFRESH, refreshToken, expira, null)
}

export function cookieAcceso(token: string, expira: Date): string {
  return construirCookie(COOKIE_ACCESO, token, expira, null)
}

export function cookieVacia(nombre: string): string {
  return construirCookie(nombre, '', new Date(0), 0)
}

export function cookieRefreshVacia(): string {
  return cookieVacia(COOKIE_REFRESH)
}

export function cookieAccesoVacia(): string {
  return cookieVacia(COOKIE_ACCESO)
}

/** Dos cookies en una sola cabecera Set-Cookie. */
export function cookiesSesion(acceso: string, expiraAcceso: Date, refresh: string, expiraRefresh: Date): string[] {
  return [cookieAcceso(acceso, expiraAcceso), cookieRefresh(refresh, expiraRefresh)]
}

export async function cleanExpiredSessions(): Promise<void> {
  // Misma degradacion que `createSession`: si la migracion de sesiones
  // persistentes todavia no esta aplicada, la tabla no tiene esas columnas y
  // esta consulta reventaba con 500 en CADA intento de login, dejando el
  // sistema sin acceso para todo el mundo. Con la comprobacion previa, se usa
  // el criterio antiguo mientras la migracion no exista.
  if (true) {
    await pool.query(
      `DELETE FROM sesiones WHERE expira_en < NOW() AND (refresh_token IS NULL OR refresh_expira_en < NOW())`
    )
    return
  }
  await pool.query(`DELETE FROM sesiones WHERE expira_en < NOW()`)
}
