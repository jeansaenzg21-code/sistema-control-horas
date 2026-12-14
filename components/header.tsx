'use client'

import { useRef, useState, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowLeft, Bell, User, CheckCheck, ArrowRight, Settings, LogOut, ChevronDown, Menu, ShieldCheck } from 'lucide-react'
import { opcionesApi } from '@/lib/api-cliente'
import { navegarModulo } from '@/lib/transicion-modulos'
import { useAuth } from '@/lib/auth-context'
import { useNotificaciones } from '@/lib/notificaciones-context'
import { Logo } from './logo'
import { cn } from '@/lib/utils'

interface HeaderProps {
  title: string
  subtitle?: string

  actions?: React.ReactNode
  onVolverMovil?: () => void
  onAbrirMenu: () => void
}

export function Header({ title, subtitle, onAbrirMenu, actions, onVolverMovil }: HeaderProps) {
  const { usuario, empresaActiva, empresasDisponibles, adminVistaGlobal, verTodasEmpresas, entrarEnEmpresa, logout, recargarContextoEmpresa, cargarUsuarios } = useAuth()
  const { notificaciones, noLeidas, marcarLeida, marcarTodasLeidas } = useNotificaciones()
  const rolVisible = usuario?.rol === 'admin' ? 'Administrador'
    : usuario?.rol === 'jefe_area' ? 'Jefe de área'
      : usuario?.rol === 'supervisor' ? 'Supervisor'
        : usuario?.rol === 'socio' ? 'Socio · solo lectura'
          : usuario?.cargo || 'Colaborador'
  const [notifAbierto, setNotifAbierto] = useState(false)
  const [menuUsuarioAbierto, setMenuUsuarioAbierto] = useState(false)
  const [cambiandoVista, setCambiandoVista] = useState(false)
  const [errorVista, setErrorVista] = useState('')
  const [cambiandoEmpresa, setCambiandoEmpresa] = useState(false)
  const contenedorNotifRef = useRef<HTMLDivElement>(null)
  const contenedorUsuarioRef = useRef<HTMLDivElement>(null)
  const router = useRouter()

  useEffect(() => {
    const manejarClick = (evento: MouseEvent) => {
      if (contenedorNotifRef.current && !contenedorNotifRef.current.contains(evento.target as Node)) {
        setNotifAbierto(false)
      }
      if (contenedorUsuarioRef.current && !contenedorUsuarioRef.current.contains(evento.target as Node)) {
        setMenuUsuarioAbierto(false)
      }
    }
    const manejarTecla = (evento: KeyboardEvent) => {
      if (evento.key === 'Escape') {
        setNotifAbierto(false)
        setMenuUsuarioAbierto(false)
      }
    }
    document.addEventListener('mousedown', manejarClick)
    document.addEventListener('keydown', manejarTecla)
    return () => {
      document.removeEventListener('mousedown', manejarClick)
      document.removeEventListener('keydown', manejarTecla)
    }
  }, [])

  const abrirNotificacion = (notificacion: (typeof notificaciones)[number]) => {
    marcarLeida(notificacion.id)
    setNotifAbierto(false)
    if (notificacion.url) router.push(notificacion.url)
  }

  const irAConfiguracion = () => {
    setMenuUsuarioAbierto(false)
    navegarModulo('/configuracion', router)
  }

  const manejarLogout = () => {
    setMenuUsuarioAbierto(false)
    logout()
    router.replace('/login')
    router.refresh()
  }

  const cambiarVista = async () => {
    if (!usuario || cambiandoVista) return
    setCambiandoVista(true)
    setErrorVista('')
    try {
      const res = await fetch('/api/auth/vista-admin', opcionesApi({ method: 'POST', body: { activa: !usuario.vista_admin_activa } }))
      const data = await res.json().catch(() => ({})) as { error?: string }
      if (!res.ok) throw new Error(data.error || 'No se pudo cambiar la vista.')
      await recargarContextoEmpresa()
      await cargarUsuarios()
      setMenuUsuarioAbierto(false)
      router.push('/')
      router.refresh()
    } catch (error) {
      setErrorVista(error instanceof Error ? error.message : 'No se pudo cambiar la vista.')
    } finally {
      setCambiandoVista(false)
    }
  }

  const cambiarEmpresa = async (empresaId: number) => {
    if (cambiandoEmpresa || (empresaId === empresaActiva?.id && !adminVistaGlobal)) return
    setCambiandoEmpresa(true)
    setErrorVista('')
    try {
      const resultado = await entrarEnEmpresa(empresaId)
      if (!resultado.ok) throw new Error(resultado.error || 'No se pudo cambiar de empresa.')
      await cargarUsuarios()
      setMenuUsuarioAbierto(false)
      router.refresh()
    } catch (fallo) {
      setErrorVista(fallo instanceof Error ? fallo.message : 'No se pudo cambiar de empresa.')
    } finally {
      setCambiandoEmpresa(false)
    }
  }

  return (
    <header data-detalle-movil={onVolverMovil ? true : undefined} className="app-module-header no-print sticky top-0 z-30 flex min-h-14 items-center justify-between gap-2 border-b border-border bg-header px-4 py-2 sm:px-6">
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <button
          type="button"
          onClick={onAbrirMenu}
          aria-label="Abrir menú"
          className="rounded-lg p-2 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground md:hidden"
        >
          <Menu size={20} />
        </button>
        {onVolverMovil && <button type="button" onClick={onVolverMovil} aria-label="Volver a la cartera" className="volver-cliente-movil">
          <ArrowLeft size={20} aria-hidden="true" />
        </button>}
        <div className="admin-brand"><Logo size={54} /><div><strong>Paredes Cano</strong><small>Registro de horas</small></div></div>
        <div key={title} className="min-w-0 module-heading-enter">
          <h1 className="truncate text-lg font-bold tracking-tight text-foreground">{title}</h1>
          {subtitle && <p className="truncate text-[11px] text-muted-foreground">{subtitle}</p>}
        </div>
      </div>

      <div className="flex items-center gap-1 sm:gap-3">
        {actions && <div className="app-header-actions">{actions}</div>}

        {usuario?.rol === 'admin' && empresasDisponibles.length > 0 && <label className="hidden items-center gap-2 text-xs text-muted-foreground md:flex">
          <span>Empresa</span>
          <select aria-label="Filtrar módulos por empresa" value={adminVistaGlobal ? '' : empresaActiva?.id ?? ''} disabled={cambiandoEmpresa}
            onChange={(evento) => { if (!evento.target.value) verTodasEmpresas(); else void cambiarEmpresa(Number(evento.target.value)) }}
            className="max-w-48 rounded-lg border border-border bg-background px-2 py-1.5 text-sm text-foreground transition-colors focus:outline-none focus:ring-2 focus:ring-violet-500/50 disabled:opacity-50">
            <option value="">Todas las empresas</option>
            {empresasDisponibles.map((empresa) => <option key={empresa.id} value={empresa.id}>{empresa.nombre}</option>)}
          </select>
        </label>}

        <div className="app-header-notifications relative" ref={contenedorNotifRef}>
          <button
            onClick={() => setNotifAbierto((valor) => !valor)}
            className="relative rounded-lg p-2 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            aria-label="Notificaciones"
          >
            <Bell size={18} />
            {noLeidas > 0 && (
              <span className="absolute -right-0.5 -top-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-[#7c3aed] text-[10px] font-bold text-white">
                {noLeidas > 9 ? '9+' : noLeidas}
              </span>
            )}
          </button>

          {notifAbierto && (
            <div className="absolute right-0 top-full z-50 mt-2 w-80 max-w-[calc(100vw-5rem)] overflow-hidden rounded-xl border border-border bg-card shadow-2xl shadow-black/30 animate-in fade-in-0 zoom-in-95">
              <div className="flex items-center justify-between border-b border-border px-4 py-3">
                <span className="text-sm font-semibold text-foreground">Notificaciones</span>
                {noLeidas > 0 && (
                  <button
                    onClick={marcarTodasLeidas}
                    className="flex items-center gap-1 text-xs font-medium text-[#c4b5fd] transition-colors hover:text-[#a78bfa]"
                  >
                    <CheckCheck size={13} />
                    Marcar todas como leídas
                  </button>
                )}
              </div>

              <div className="max-h-80 overflow-y-auto">
                {notificaciones.length === 0 && (
                  <div className="px-4 py-8 text-center text-sm text-muted-foreground">
                    No tienes notificaciones.
                  </div>
                )}
                {notificaciones.map((notificacion) => (
                  <button
                    key={notificacion.id}
                    onClick={() => abrirNotificacion(notificacion)}
                    className={cnItem(notificacion.leida)}
                  >
                    <span className="min-w-0 flex-1 text-left">
                      <span className="block truncate text-sm font-medium text-foreground">
                        {notificacion.titulo}
                      </span>
                      <span className="mt-0.5 block text-xs leading-snug text-muted-foreground">
                        {notificacion.mensaje}
                      </span>
                      <span className="mt-1 block text-[11px] text-muted-foreground/70">
                        {formatearFecha(notificacion.created_at)}
                      </span>
                    </span>
                    {notificacion.url && (
                      <ArrowRight size={14} className="shrink-0 text-muted-foreground/60" />
                    )}
                    {!notificacion.leida && (
                      <span className="absolute right-3 top-3 h-2 w-2 rounded-full bg-[#7c3aed]" />
                    )}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="app-header-profile relative" ref={contenedorUsuarioRef}>
          <button
            onClick={() => setMenuUsuarioAbierto((valor) => !valor)}
            className="flex items-center gap-2 rounded-lg px-2 py-1.5 transition-colors hover:bg-muted"
          >
            <div className="admin-avatar flex h-7 w-7 items-center justify-center">
              {usuario ? (
                <span className="text-xs font-bold uppercase text-[#c4b5fd]">
                  {usuario.nombre
                    .split(' ')
                    .map((p) => p[0])
                    .slice(0, 2)
                    .join('')}
                </span>
              ) : (
                <User size={14} className="text-[#c4b5fd]" />
              )}
            </div>
            <span className="hidden text-sm font-medium text-foreground sm:inline">
              <span className="admin-profile">{usuario?.nombre || 'Sin sesión'}{usuario && <small>{rolVisible}</small>}</span>
            </span>
            <ChevronDown
              size={14}
              className={cn(
                'hidden text-muted-foreground transition-transform sm:block',
                menuUsuarioAbierto && 'rotate-180',
              )}
            />
          </button>

          {menuUsuarioAbierto && usuario && (
            <div className="absolute right-0 top-full z-50 mt-2 w-56 overflow-hidden rounded-xl border border-border bg-card shadow-2xl shadow-black/30 animate-in fade-in-0 zoom-in-95">
              <div className="border-b border-border px-4 py-3">
                <p className="truncate text-sm font-semibold text-foreground">{usuario.nombre}</p>
                <p className="text-[11px] text-muted-foreground">{rolVisible}</p>
              </div>

              <div className="p-1">
                {(usuario.rol === 'socio' && empresasDisponibles.length > 1 || usuario.rol === 'admin' && empresasDisponibles.length > 0) && (
                  <div className="px-3 py-2">
                    <label htmlFor="perfil-empresa" className="mb-1 block text-xs text-muted-foreground">Empresa</label>
                    <select id="perfil-empresa" value={usuario.rol === 'admin' && adminVistaGlobal ? '' : empresaActiva?.id ?? ''} disabled={cambiandoEmpresa}
                      onChange={(evento) => { if (!evento.target.value) verTodasEmpresas(); else void cambiarEmpresa(Number(evento.target.value)) }}
                      className="w-full rounded-lg border border-border bg-background px-2 py-2 text-sm text-foreground">
                      {usuario.rol === 'admin' && <option value="">Todas las empresas</option>}
                      {empresasDisponibles.map((empresa) => <option key={empresa.id} value={empresa.id}>{empresa.nombre}</option>)}
                    </select>
                  </div>
                )}
                {usuario.vista_admin_disponible && <button
                  type="button"
                  disabled={cambiandoVista}
                  onClick={cambiarVista}
                  className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-[#c4b5fd] transition-colors hover:bg-muted disabled:opacity-50"
                >
                  <ShieldCheck size={16} />
                  {cambiandoVista ? 'Cambiando vista...' : usuario.vista_admin_activa ? 'Volver a mi perfil' : 'Vista administrador'}
                </button>}
                {errorVista && <p className="px-3 py-1 text-xs text-rose-400" role="alert">{errorVista}</p>}
                <button
                  onClick={irAConfiguracion}
                  className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-foreground transition-colors hover:bg-muted"
                >
                  <Settings size={16} className="text-muted-foreground" />
                  Configuración
                </button>
                <button
                  onClick={manejarLogout}
                  className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-rose-500 transition-colors hover:bg-muted"
                >
                  <LogOut size={16} />
                  Cerrar sesión
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </header>
  )
}

function cnItem(leida: boolean) {
  return leida
    ? 'relative flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-muted'
    : 'relative flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-muted bg-[#7c3aed]/5'
}

function formatearFecha(fechaISO: string) {
  try {
    const fecha = new Date(fechaISO)
    return fecha.toLocaleDateString('es-MX', {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    })
  } catch {
    return ''
  }
}
