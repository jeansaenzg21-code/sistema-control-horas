'use client'

// Gestión del perfil SOCIO: usuarios que ven todo y no modifican nada.
//
// Sigue el mismo patrón que la pantalla de administradores (crear, promover,
// revocar), con dos diferencias que no son estilísticas:
//
//   - Pide DIVISIÓN. Solo el administrador queda fuera de las áreas; un socio
//     sigue necesitando una. No le da ningún permiso sobre ella: el bloqueo de
//     escritura no depende del área.
//   - "Revocar" devuelve a `personal`, no borra nada. Un socio pasa a ver solo sus
//     propias horas, que es lo que tenía antes de darle el rol.

import { useCallback, useEffect, useRef, useState } from 'react'
import { Eye, Pencil, Plus } from 'lucide-react'
import { useAuth, type Usuario } from '@/lib/auth-context'
import { opcionesApi } from '@/lib/api-cliente'

interface DivisionSocio { id: number; empresa_id: number; nombre: string; empresa_nombre: string; activo: boolean }
type Socio = Pick<Usuario, 'id' | 'nombre' | 'correo' | 'usuario' | 'cargo' | 'area_id' | 'activo' | 'area_nombre'> & { empresa_nombre: string; area_secundaria_id: number | null }

interface FormularioSocio {
  nombre: string
  correo: string
  usuario: string
  cargo: string
  password: string
  area_id: string
  area_secundaria_id: string
}

export function SettingsSocios() {
  const { usuarios, usuario: actual, cargarUsuarios } = useAuth()
  const [areas, setAreas] = useState<DivisionSocio[]>([])
  const [socios, setSocios] = useState<Socio[]>([])
  const [cargando, setCargando] = useState<number | null>(null)
  const [formularioAbierto, setFormularioAbierto] = useState(false)
  const [editandoId, setEditandoId] = useState<number | null>(null)
  const formularioRef = useRef<HTMLFormElement>(null)
  const [formulario, setFormulario] = useState<FormularioSocio>({
    nombre: '', correo: '', usuario: '', cargo: '', password: '', area_id: '', area_secundaria_id: '',
  })
  const [error, setError] = useState('')
  const [areasSecundarias, setAreasSecundarias] = useState<Record<number, number>>({})
  const [confirmar, setConfirmar] = useState<{ usuarioExistente: { id: number; nombre: string } } | null>(null)

  const inputClase = 'w-full rounded-lg border border-border bg-background px-3 py-2.5 text-sm text-foreground transition-colors focus:outline-none focus:ring-2 focus:ring-[#7c3aed]/50'
  const divisiones = areas.filter((a) => a.activo || a.id === Number(formulario.area_id))
  const cargarAreasSecundarias = useCallback(async () => {
    if (actual?.rol !== 'admin') return
    const res = await fetch('/api/socios/areas', opcionesApi())
    const datos = await res.json().catch(() => ({})) as { error?: string; areas?: DivisionSocio[]; socios?: Socio[] }
    if (!res.ok) throw new Error(datos.error || 'No se pudieron cargar las áreas de los socios.')
    setAreas(datos.areas ?? [])
    setSocios(datos.socios ?? [])
    setAreasSecundarias(Object.fromEntries((datos.socios ?? []).filter((socio) => socio.area_secundaria_id != null).map((socio) => [socio.id, Number(socio.area_secundaria_id)])))
  }, [actual?.rol])

  useEffect(() => { void cargarAreasSecundarias().catch((fallo) => setError(fallo instanceof Error ? fallo.message : 'No se pudieron cargar las áreas de socios.')) }, [cargarAreasSecundarias])

  const guardarAreaSecundaria = async (usuarioId: number) => {
    const res = await fetch('/api/socios/areas', opcionesApi({ method: 'PUT', body: { usuario_id: usuarioId, area_secundaria_id: formulario.area_secundaria_id ? Number(formulario.area_secundaria_id) : null } }))
    const datos = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(datos.error || 'No se pudo guardar la segunda división.')
    await cargarAreasSecundarias()
  }

  const limpiarFormulario = () => {
    setFormulario({ nombre: '', correo: '', usuario: '', cargo: '', password: '', area_id: '', area_secundaria_id: '' })
    setEditandoId(null)
    setError('')
    setConfirmar(null)
  }

  const editarSocio = (socio: Socio) => {
    setEditandoId(socio.id)
    setFormulario({
      nombre: socio.nombre,
      correo: socio.correo || '',
      usuario: socio.usuario,
      cargo: socio.cargo || '',
      password: '',
      area_id: socio.area_id == null ? '' : String(socio.area_id),
      area_secundaria_id: areasSecundarias[socio.id] == null ? '' : String(areasSecundarias[socio.id]),
    })
    setConfirmar(null)
    setError('')
    setFormularioAbierto(true)
    window.requestAnimationFrame(() => formularioRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
  }

  const manejarCambio = (campo: keyof FormularioSocio, valor: string) => {
    setFormulario((prev) => ({ ...prev, [campo]: valor }))
  }

  const promover = async (userId: number) => {
    setCargando(userId)
    setError('')
    try {
      const res = await fetch(`/api/usuarios/${userId}`, opcionesApi({
        method: 'PUT',
        body: { rol: 'socio', area_id: Number(formulario.area_id) },
      }))
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(data.error || 'No se pudo convertir en socio.')
        return
      }
      setEditandoId(userId)
      setConfirmar(null)
      await cargarUsuarios()
      await guardarAreaSecundaria(userId)
      setFormularioAbierto(false)
      limpiarFormulario()
    } catch (fallo) {
      setError(fallo instanceof Error ? fallo.message : 'No se pudo conectar al servidor.')
    } finally {
      setCargando(null)
    }
  }

  const revocar = async (userId: number) => {
    if (userId === actual?.id) return
    setCargando(userId)
    setError('')
    try {
      const resAreas = await fetch('/api/socios/areas', opcionesApi({ method: 'PUT', body: { usuario_id: userId, area_secundaria_id: null } }))
      const datosAreas = await resAreas.json().catch(() => ({}))
      if (!resAreas.ok) throw new Error(datosAreas.error || 'No se pudo quitar la segunda división.')
      const res = await fetch(`/api/usuarios/${userId}`, opcionesApi({
        method: 'PUT',
        // Vuelve a colaborador: recupera el acceso normal a sus propias horas.
        body: { rol: 'personal' },
      }))
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(data.error || 'No se pudo revocar el rol de socio.')
        return
      }
      await cargarUsuarios()
      await cargarAreasSecundarias()
    } catch (fallo) {
      setError(fallo instanceof Error ? fallo.message : 'No se pudo conectar al servidor.')
    } finally {
      setCargando(null)
    }
  }

  const manejarGuardar = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')

    if (!formulario.nombre.trim() || !formulario.usuario.trim()) {
      setError('El nombre y el usuario son obligatorios.')
      return
    }
    if (editandoId === null && !formulario.password) {
      setError('La contraseña es obligatoria.')
      return
    }
    if (!formulario.area_id) {
      setError('Selecciona la división del socio.')
      return
    }
    if (formulario.area_secundaria_id && formulario.area_secundaria_id === formulario.area_id) {
      setError('La segunda división debe ser distinta de la principal.')
      return
    }

    if (editandoId !== null) {
      await guardarEdicion(editandoId)
      return
    }

    const correoLimpio = formulario.correo.trim().toLowerCase()
    const usuarioLimpio = formulario.usuario.trim().toLowerCase()
    const existente = usuarios.find(
      (u) =>
        (correoLimpio && u.correo.toLowerCase() === correoLimpio) ||
        (usuarioLimpio && u.usuario.toLowerCase() === usuarioLimpio)
    )
    if (existente && existente.rol !== 'socio') {
      setConfirmar({ usuarioExistente: existente })
      return
    }
    if (existente && existente.rol === 'socio') {
      setError('Ese usuario o correo ya pertenece a un socio.')
      return
    }

    await crearSocio()
  }

  const guardarEdicion = async (id: number) => {
    setCargando(id)
    try {
      const body: Record<string, unknown> = {
        nombre: formulario.nombre.trim(),
        correo: formulario.correo.trim(),
        usuario: formulario.usuario.trim(),
        cargo: formulario.cargo.trim(),
      }
      if (Number(formulario.area_id) !== socios.find((socio) => socio.id === id)?.area_id) {
        body.area_id = Number(formulario.area_id)
      }
      if (formulario.password) body.password = formulario.password
      const res = await fetch(`/api/usuarios/${id}`, opcionesApi({ method: 'PUT', body }))
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(data.error || 'No se pudo actualizar al socio.')
        return
      }
      await guardarAreaSecundaria(id)
      await cargarUsuarios()
      setFormularioAbierto(false)
      limpiarFormulario()
    } catch (fallo) {
      setError(fallo instanceof Error ? fallo.message : 'No se pudo conectar al servidor.')
    } finally {
      setCargando(null)
    }
  }

  const crearSocio = async () => {
    setError('')
    try {
      const res = await fetch('/api/usuarios', opcionesApi({
        method: 'POST',
        body: {
          nombre: formulario.nombre,
          correo: formulario.correo,
          usuario: formulario.usuario,
          cargo: formulario.cargo,
          password: formulario.password,
          area_id: Number(formulario.area_id),
          rol: 'socio',
        },
      }))
      const data = await res.json()
      if (!res.ok) {
        setError(data.error || 'No se pudo crear el usuario.')
        return
      }
      const nuevoId = Number(data.usuario?.id)
      if (!nuevoId) throw new Error('No se recibió el ID del socio creado.')
      setEditandoId(nuevoId)
      await guardarAreaSecundaria(nuevoId)
      await cargarUsuarios()
      setFormularioAbierto(false)
      limpiarFormulario()
    } catch (fallo) {
      setError(fallo instanceof Error ? fallo.message : 'No se pudo conectar al servidor.')
    }
  }

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-border bg-card p-6">
        <div className="flex items-start gap-4">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-sky-500/15">
            <Eye size={24} className="text-sky-300" />
          </div>
          <div className="flex-1">
            <h3 className="text-base font-semibold text-foreground">Socios (solo lectura)</h3>
            <p className="mt-1 text-sm text-muted-foreground">
              Ven todos los datos de la empresa: registros de horas, clientes, presupuestos,
              consolidación, cumplimiento y reportes. No pueden registrar, aprobar, editar nada ni
              entrar en la configuración. El bloqueo está en el servidor, no en la pantalla: un POST
              hecho a mano recibe «no autorizado».
            </p>
          </div>
        </div>
      </div>

      <div className="rounded-xl border border-border bg-card p-6">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h4 className="text-sm font-semibold text-foreground">Socios actuales</h4>
            <p className="mt-1 text-xs text-muted-foreground">
              Revocar devuelve a la persona al rol de colaborador: conserva su cuenta y sus horas.
            </p>
          </div>
          {!formularioAbierto && (
            <button
              type="button"
              onClick={() => { setFormularioAbierto(true); limpiarFormulario() }}
              className="flex shrink-0 items-center gap-2 rounded-lg bg-[#7c3aed] px-3.5 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#7c3aed]/90"
            >
              <Plus size={16} />
              Nuevo socio
            </button>
          )}
        </div>

        {formularioAbierto && (
          <form ref={formularioRef} onSubmit={manejarGuardar} autoComplete="off" className="mt-4 rounded-xl border border-border bg-muted/30 p-4">
            <h3 className="mb-3 text-sm font-semibold text-foreground">{editandoId === null ? 'Nuevo socio' : 'Editar socio'}</h3>

            {confirmar && (
              <div className="mb-4 rounded-lg border border-amber-500/30 bg-amber-500/10 p-4">
                <p className="text-sm text-amber-300">
                  El usuario o correo ya existe. ¿Convertir a <strong>{confirmar.usuarioExistente.nombre}</strong> en socio (solo lectura)?
                </p>
                <div className="mt-3 flex gap-2">
                  <button
                    type="button"
                    disabled={cargando === confirmar.usuarioExistente.id}
                    onClick={() => promover(confirmar.usuarioExistente.id)}
                    className="rounded-lg bg-[#7c3aed] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#6d28d9] disabled:opacity-50"
                  >
                    {cargando === confirmar.usuarioExistente.id ? 'Convirtiendo...' : 'Sí, convertir'}
                  </button>
                  <button
                    type="button"
                    onClick={() => { setConfirmar(null); setError('') }}
                    className="rounded-lg border border-border px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-muted"
                  >
                    Cancelar
                  </button>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-sm font-medium text-foreground">Nombre completo</label>
                <input
                  type="text"
                  value={formulario.nombre}
                  onChange={(e) => manejarCambio('nombre', e.target.value)}
                  className={inputClase}
                  placeholder="Ej. Juan Pérez"
                  autoComplete="off"
                  name="socio_nombre"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-sm font-medium text-foreground">Correo</label>
                <input
                  type="email"
                  value={formulario.correo}
                  onChange={(e) => manejarCambio('correo', e.target.value)}
                  className={inputClase}
                  placeholder="correo@paredescano.com"
                  autoComplete="off"
                  name="socio_correo"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-sm font-medium text-foreground">Usuario</label>
                <input
                  type="text"
                  value={formulario.usuario}
                  onChange={(e) => manejarCambio('usuario', e.target.value)}
                  className={inputClase}
                  placeholder="nombre.usuario"
                  autoComplete="off"
                  name="socio_usuario"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-sm font-medium text-foreground">Contraseña {editandoId !== null && <span className="text-muted-foreground">(vacía para conservarla)</span>}</label>
                <input
                  type="password"
                  value={formulario.password}
                  onChange={(e) => manejarCambio('password', e.target.value)}
                  className={inputClase}
                  placeholder="Contraseña"
                  autoComplete="new-password"
                  name="socio_password"
                />
              </div>
              <div className="md:col-span-2">
                <label className="mb-1.5 block text-sm font-medium text-foreground">Cargo</label>
                <input
                  type="text"
                  value={formulario.cargo}
                  onChange={(e) => manejarCambio('cargo', e.target.value)}
                  className={inputClase}
                  placeholder="Ej. Socio director"
                  name="socio_cargo"
                />
              </div>
              <div className="md:col-span-2">
                <label className="mb-1.5 block text-sm font-medium text-foreground">División principal</label>
                <select
                  value={formulario.area_id}
                  onChange={(e) => manejarCambio('area_id', e.target.value)}
                  className={inputClase}
                  autoComplete="off"
                  name="socio_area"
                >
                  <option value="">Selecciona una división...</option>
                  {divisiones.map((a) => (
                    <option key={a.id} value={String(a.id)}>{a.empresa_nombre} · {a.nombre}</option>
                  ))}
                </select>
                <p className="mt-1.5 text-xs text-muted-foreground">
                  Obligatoria para el perfil de socio. Las divisiones indican su pertenencia, sin ampliar sus permisos.
                </p>
              </div>
              <div className="md:col-span-2">
                <label className="mb-1.5 block text-sm font-medium text-foreground">Segunda división (opcional)</label>
                <select value={formulario.area_secundaria_id} onChange={(e) => manejarCambio('area_secundaria_id', e.target.value)} className={inputClase} name="socio_area_secundaria">
                  <option value="">Solo la división principal</option>
                  {areas.filter((a) => a.id !== Number(formulario.area_id) && (a.activo || a.id === Number(formulario.area_secundaria_id))).map((a) => <option key={a.id} value={a.id}>{a.empresa_nombre} · {a.nombre}</option>)}
                </select>
              </div>
            </div>

            {error && (
              <p className="mt-3 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-400">
                {error}
              </p>
            )}

            <div className="mt-4 flex gap-2">
              <button
                type="submit"
                disabled={cargando !== null}
                className="rounded-lg bg-[#7c3aed] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#7c3aed]/90"
              >
                {cargando === editandoId && editandoId !== null ? 'Guardando...' : editandoId === null ? 'Crear socio' : 'Guardar cambios'}
              </button>
              <button
                type="button"
                onClick={() => { setFormularioAbierto(false); limpiarFormulario() }}
                className="rounded-lg border border-border px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-muted"
              >
                Cancelar
              </button>
            </div>
          </form>
        )}

        {socios.length === 0 ? (
          <div className="mt-4 rounded-xl border border-dashed border-border bg-card/50 p-6 text-center">
            <Eye size={28} className="mx-auto mb-2 text-muted-foreground" />
            <p className="text-sm text-muted-foreground">No hay socios asignados.</p>
          </div>
        ) : (
          <div className="mt-4 space-y-2">
            {socios.map((u) => (
              <div key={u.id} className="flex items-center justify-between gap-3 rounded-xl border border-border bg-muted/20 p-3">
                <div className="flex min-w-0 items-center gap-3">
                  <div className="flex h-9 w-9 flex-none items-center justify-center rounded-lg bg-sky-500/20">
                    <span className="text-xs font-bold uppercase text-sky-300">
                      {u.nombre.split(' ').map((p) => p[0]).slice(0, 2).join('')}
                    </span>
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-foreground">
                      {u.nombre}
                      {u.id === actual?.id && (
                        <span className="ml-2 rounded-full bg-[#7c3aed]/15 px-2 py-0.5 text-[11px] font-semibold text-[#c4b5fd]">
                          Tú
                        </span>
                      )}
                      {!u.activo && (
                        <span className="ml-2 rounded-full bg-muted px-2 py-0.5 text-[11px] font-semibold text-muted-foreground">
                          Inactivo
                        </span>
                      )}
                    </p>
                    <p className="truncate text-xs text-muted-foreground">
                      {u.usuario}{u.area_nombre ? ` · ${u.empresa_nombre} / ${u.area_nombre}` : ''}{areasSecundarias[u.id] ? ` · ${(() => { const area = areas.find((item) => item.id === areasSecundarias[u.id]); return area ? `${area.empresa_nombre} / ${area.nombre}` : 'Segunda división' })()}` : ''}
                    </p>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    disabled={cargando === u.id}
                    onClick={() => editarSocio(u)}
                    className="flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-muted disabled:opacity-50"
                  >
                    <Pencil size={14} /> Editar
                  </button>
                  {u.id !== actual?.id && (
                    <button
                      type="button"
                      disabled={cargando === u.id}
                      onClick={() => revocar(u.id)}
                      className="shrink-0 rounded-lg border border-border px-3 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:border-rose-500/30 hover:bg-rose-500/10 hover:text-rose-400 disabled:opacity-50"
                    >
                      {cargando === u.id ? 'Revocando...' : 'Revocar socio'}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
