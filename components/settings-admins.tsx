'use client'

import { useEffect, useState } from 'react'
import { Shield, ShieldCheck, Plus, Search } from 'lucide-react'
import { useAuth } from '@/lib/auth-context'
import { opcionesApi } from '@/lib/api-cliente'

interface FormularioAdmin {
  nombre: string
  correo: string
  usuario: string
  password: string
}

export function SettingsAdmins() {
  const { usuarios, usuario: actual, cargarUsuarios } = useAuth()
  const [cargando, setCargando] = useState<number | null>(null)
  const [formularioAbierto, setFormularioAbierto] = useState(false)
  const [formulario, setFormulario] = useState<FormularioAdmin>({ nombre: '', correo: '', usuario: '', password: '' })
  const [error, setError] = useState('')
  const [confirmar, setConfirmar] = useState<{ usuarioExistente: { id: number; nombre: string } } | null>(null)
  const [delegados, setDelegados] = useState<number[]>([])
  const [busqueda, setBusqueda] = useState('')
  const [seleccionado, setSeleccionado] = useState<number | null>(null)

  const cargarDelegados = async () => {
    const res = await fetch('/api/administradores/delegados', opcionesApi())
    if (res.ok) setDelegados(((await res.json()) as Array<{ usuario_id: number }>).map((item) => Number(item.usuario_id)))
  }
  useEffect(() => { void cargarDelegados() }, [])
  const candidatos = usuarios.filter((u) => u.activo && u.area_id != null && u.rol !== 'admin' && !delegados.includes(u.id) &&
    `${u.nombre} ${u.usuario} ${u.area_nombre || ''}`.toLocaleLowerCase('es').includes(busqueda.toLocaleLowerCase('es')))
  const asignarVista = async () => {
    if (!seleccionado) return
    setCargando(seleccionado)
    setError('')
    try {
      const res = await fetch('/api/administradores/delegados', opcionesApi({ method: 'POST', body: { usuario_id: seleccionado } }))
      const data = await res.json() as { error?: string }
      if (!res.ok) throw new Error(data.error || 'No se pudo asignar la vista.')
      setSeleccionado(null)
      setBusqueda('')
      await cargarDelegados()
    } catch (e) { setError(e instanceof Error ? e.message : 'No se pudo asignar la vista.') }
    finally { setCargando(null) }
  }
  const revocarVista = async (id: number) => {
    setCargando(id)
    setError('')
    try {
      const res = await fetch('/api/administradores/delegados', opcionesApi({ method: 'DELETE', body: { usuario_id: id } }))
      const data = await res.json() as { error?: string }
      if (!res.ok) throw new Error(data.error || 'No se pudo revocar la vista.')
      await cargarDelegados()
    } catch (e) { setError(e instanceof Error ? e.message : 'No se pudo revocar la vista.') }
    finally { setCargando(null) }
  }

  const admins = usuarios.filter((u) => u.rol === 'admin')
  const inputClase = 'w-full rounded-lg border border-border bg-background px-3 py-2.5 text-sm text-foreground transition-colors focus:outline-none focus:ring-2 focus:ring-[#7c3aed]/50'

  const limpiarFormulario = () => {
    setFormulario({ nombre: '', correo: '', usuario: '', password: '' })
    setError('')
    setConfirmar(null)
  }

  const manejarCambio = (campo: keyof FormularioAdmin, valor: string) => {
    setFormulario((prev) => ({ ...prev, [campo]: valor }))
  }

  const promover = async (userId: number) => {
    setCargando(userId)
    try {
      const res = await fetch(`/api/usuarios/${userId}`, opcionesApi({
        method: 'PUT',
        body: { rol: 'admin' },
      }))
      if (res.ok) {
        await cargarUsuarios()
        setFormularioAbierto(false)
        limpiarFormulario()
      }
    } finally {
      setCargando(null)
    }
  }

  const revocar = async (userId: number) => {
    if (userId === actual?.id) return
    setCargando(userId)
    try {
      const res = await fetch(`/api/usuarios/${userId}`, opcionesApi({
        method: 'PUT',
        body: { rol: 'personal' },
      }))
      if (res.ok) await cargarUsuarios()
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
    if (!formulario.password) {
      setError('La contraseña es obligatoria.')
      return
    }

    const correoLimpio = formulario.correo.trim().toLowerCase()
    if (correoLimpio) {
      const existente = usuarios.find((u) => u.correo.toLowerCase() === correoLimpio && u.rol !== 'admin')
      if (existente) {
        setConfirmar({ usuarioExistente: existente })
        return
      }
    }

    await crearAdmin()
  }

  const crearAdmin = async () => {
    setError('')
    try {
      const res = await fetch('/api/usuarios', opcionesApi({
        method: 'POST',
        body: {
          nombre: formulario.nombre,
          correo: formulario.correo,
          usuario: formulario.usuario,
          password: formulario.password,
          rol: 'admin',
        },
      }))
      const data = await res.json()
      if (!res.ok) {
        setError(data.error || 'No se pudo crear el usuario.')
        return
      }
      await cargarUsuarios()
      setFormularioAbierto(false)
      limpiarFormulario()
    } catch {
      setError('No se pudo conectar al servidor.')
    }
  }

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-border bg-card p-6">
        <div className="flex items-start gap-3">
          <ShieldCheck size={23} className="shrink-0 text-[#a78bfa]" />
          <div><h3 className="text-base font-semibold text-foreground">Vista de administrador para personal existente</h3>
            <p className="mt-1 text-sm text-muted-foreground">La persona conserva su rol y división. Puede cambiar de vista desde el menú de su perfil, con acceso completo de administrador.</p></div>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <div className="relative min-w-[220px] flex-1"><Search size={16} className="absolute left-3 top-3 text-muted-foreground" />
            <input aria-label="Buscar colaborador" value={busqueda} onChange={(e) => { setBusqueda(e.target.value); setSeleccionado(null) }} placeholder="Buscar por nombre, usuario o división" className={`${inputClase} pl-9`} />
          </div>
          <select aria-label="Seleccionar colaborador" value={seleccionado ?? ''} onChange={(e) => setSeleccionado(Number(e.target.value) || null)} className={`${inputClase} min-w-[220px] flex-1`}>
            <option value="">Selecciona una persona de la planilla</option>
            {candidatos.map((u) => <option key={u.id} value={u.id}>{u.nombre} · {u.area_nombre || 'División'}</option>)}
          </select>
          <button type="button" disabled={!seleccionado || cargando != null} onClick={asignarVista} className="rounded-lg bg-[#7c3aed] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">Asignar vista</button>
        </div>
        {delegados.length > 0 && <div className="mt-4 space-y-2">{delegados.map((id) => {
          const u = usuarios.find((item) => item.id === id)
          return <div key={id} className="flex items-center justify-between gap-3 rounded-lg border border-border px-3 py-2 text-sm">
            <span className="min-w-0 truncate text-foreground">{u?.nombre || `Usuario ${id}`} <span className="text-muted-foreground">· {u?.area_nombre || 'División'}</span></span>
            <button type="button" disabled={cargando === id} onClick={() => revocarVista(id)} className="shrink-0 text-rose-400 disabled:opacity-50">Revocar vista</button>
          </div>
        })}</div>}
        {error && <p role="alert" className="mt-3 text-sm text-rose-400">{error}</p>}
      </div>
      <div className="rounded-xl border border-border bg-card p-6">
        <div className="flex items-start gap-4">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#7c3aed]/15">
            <ShieldCheck size={24} className="text-[#a78bfa]" />
          </div>
          <div className="flex-1">
            <h3 className="text-base font-semibold text-foreground">Administradores</h3>
            <p className="mt-1 text-sm text-muted-foreground">
              Los administradores tienen acceso total al sistema: divisiones, empresa, aprobaciones, consolidación y reportes.
            </p>
          </div>
        </div>
      </div>

      <div className="rounded-xl border border-border bg-card p-6">
        <div className="flex items-center justify-between">
          <div>
            <h4 className="text-sm font-semibold text-foreground">Administradores actuales</h4>
            <p className="mt-1 text-xs text-muted-foreground">
              Estos usuarios tienen permisos de administrador en el sistema.
            </p>
          </div>
          {!formularioAbierto && (
            <button
              type="button"
              onClick={() => { setFormularioAbierto(true); limpiarFormulario() }}
              className="flex items-center gap-2 rounded-lg bg-[#7c3aed] px-3.5 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#7c3aed]/90"
            >
              <Plus size={16} />
              Nuevo administrador
            </button>
          )}
        </div>

        {formularioAbierto && (
          <form onSubmit={manejarGuardar} className="mt-4 rounded-xl border border-border bg-muted/30 p-4">
            <h3 className="mb-3 text-sm font-semibold text-foreground">Nuevo administrador</h3>

            {confirmar && (
              <div className="mb-4 rounded-lg border border-amber-500/30 bg-amber-500/10 p-4">
                <p className="text-sm text-amber-300">
                  El correo coincide con <strong>{confirmar.usuarioExistente.nombre}</strong>. ¿Desea promover a <strong>{confirmar.usuarioExistente.nombre}</strong> a Administrador del sistema?
                </p>
                <div className="mt-3 flex gap-2">
                  <button
                    type="button"
                    disabled={cargando === confirmar.usuarioExistente.id}
                    onClick={() => promover(confirmar.usuarioExistente.id)}
                    className="rounded-lg bg-[#7c3aed] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#6d28d9] disabled:opacity-50"
                  >
                    {cargando === confirmar.usuarioExistente.id ? 'Promoviendo...' : 'Sí, promover'}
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
                />
              </div>
              <div>
                <label className="mb-1.5 block text-sm font-medium text-foreground">Contraseña</label>
                <input
                  type="password"
                  value={formulario.password}
                  onChange={(e) => manejarCambio('password', e.target.value)}
                  className={inputClase}
                  placeholder="Contraseña"
                />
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
                className="rounded-lg bg-[#7c3aed] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#7c3aed]/90"
              >
                Crear administrador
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

        {admins.length === 0 ? (
          <div className="mt-4 rounded-xl border border-dashed border-border bg-card/50 p-6 text-center">
            <Shield size={28} className="mx-auto mb-2 text-muted-foreground" />
            <p className="text-sm text-muted-foreground">No hay administradores asignados.</p>
          </div>
        ) : (
          <div className="mt-4 space-y-2">
            {admins.map((u) => (
              <div key={u.id} className="flex items-center justify-between rounded-xl border border-border bg-muted/20 p-3">
                <div className="flex min-w-0 items-center gap-3">
                  <div className="flex h-9 w-9 flex-none items-center justify-center rounded-lg bg-[#7c3aed]/20">
                    <span className="text-xs font-bold uppercase text-[#c4b5fd]">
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
                    </p>
                    <p className="truncate text-xs text-muted-foreground">{u.usuario}</p>
                  </div>
                </div>
                {u.id !== actual?.id && (
                  <button
                    type="button"
                    disabled={cargando === u.id}
                    onClick={() => revocar(u.id)}
                    className="rounded-lg border border-border px-3 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-rose-500/10 hover:text-rose-400 hover:border-rose-500/30 disabled:opacity-50"
                  >
                    Revocar admin
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
