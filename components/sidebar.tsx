'use client'

import {
  LayoutDashboard,
  House,
  Settings,
  ChevronsLeft,
  ChevronsRight,
  Clock,
  CheckCircle,
  BarChart3,
  CalendarCheck,
  FileText,
  Users,
  Laptop,
  ClipboardList,
  X,
  PanelLeftClose,
  PanelLeftOpen,
} from 'lucide-react'
import { useState } from 'react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { navegarModulo } from '@/lib/transicion-modulos'
import { cn } from '@/lib/utils'
import { Logo } from './logo'
import { useAuth, type Rol, type Usuario } from '@/lib/auth-context'
import { puedeVerGestionLaptops, puedeVerInventarioLaptops } from '@/lib/permisos'

interface NavItem {
  label: string
  href: string
  icon: React.ReactNode
  roles: Rol[]
  visiblePara?: (usuario: Usuario | null) => boolean
}

interface SidebarProps {
  abierto: boolean
  minimizada: boolean
  onAlternarMinimizado: () => void
  onCerrar: () => void
}

// Quién ve los módulos de administración y consulta: el admin de la empresa, el
// jefe de área (los que le tocan) y el socio. El socio entra por aquí porque ve
// todo igual que el admin, pero NO hereda su escritura: el bloqueo se decide en
// lib/auth.ts, no en el menú.
// El jefe tiene Aprobaciones porque revisa los registros de su propia área; la
// comprobación de a quién puede tocar es del servidor, no de este filtro.
const ROLES_CONSULTA: Rol[] = ['admin', 'jefe_area', 'socio']
const ROLES_MODULOS_TI: Rol[] = ['personal', 'supervisor', 'jefe_area', 'admin', 'socio']

const navItems: NavItem[] = [
  { label: 'Panel Principal', href: '/', icon: <LayoutDashboard size={19} />, roles: ROLES_CONSULTA },
  { label: 'Clientes', href: '/clientes', icon: <Users size={19} />, roles: ROLES_CONSULTA },
  // El supervisor siempre estuvo aquí aunque tampoco pueda registrar horas: su
  // módulo es el de aprobaciones, al que entra desde este enlace.
  { label: 'Registro de horas', href: '/actividades', icon: <Clock size={19} />, roles: ['personal', 'supervisor', 'jefe_area'] },
  { label: 'Aprobaciones', href: '/aprobaciones', icon: <CheckCircle size={19} />, roles: ['admin', 'supervisor', 'personal', 'jefe_area', 'socio'] },
  { label: 'Consolidación', href: '/consolidacion', icon: <BarChart3 size={19} />, roles: ROLES_CONSULTA },
  { label: 'Cumplimiento', href: '/cumplimiento', icon: <CalendarCheck size={19} />, roles: ROLES_CONSULTA },
  { label: 'Reportes', href: '/reportes', icon: <FileText size={19} />, roles: ['supervisor', 'jefe_area', 'admin', 'socio'] },
]

// Menú TI: módulos demostrativos reservados a Fran Laureano. No son un rol:
// `visiblePara` comprueba la identidad concreta, así que ni el administrador
// los ve. Se agrupan aparte para no mezclarlos con los módulos de la empresa.
const navItemsTI: NavItem[] = [
  { label: 'Inventario de Laptops', href: '/inventario-laptops', icon: <Laptop size={19} />, roles: ROLES_MODULOS_TI, visiblePara: puedeVerInventarioLaptops },
  { label: 'Gestión de Laptops', href: '/gestion-laptops', icon: <ClipboardList size={19} />, roles: ROLES_MODULOS_TI, visiblePara: puedeVerGestionLaptops },
]

export function obtenerModulosVisibles(usuario: Usuario | null) {
  const puedeVer = (item: NavItem) =>
    item.roles.includes(usuario?.rol ?? 'personal')
    && (!item.visiblePara || item.visiblePara(usuario))

  return {
    itemsVisibles: navItems.filter(puedeVer),
    itemsTIVisibles: navItemsTI.filter(puedeVer),
  }
}

export function Sidebar({ abierto, minimizada, onAlternarMinimizado, onCerrar }: SidebarProps) {
  const router = useRouter()
  const [vistaRapida, setVistaRapida] = useState(false)
  const puedeDesplegar = minimizada
  const seleccionarModulo = () => {
    setVistaRapida(false)
    onCerrar()
  }
  const alternarMinimizado = () => {
    setVistaRapida(false)
    onAlternarMinimizado()
  }
  const pathname = usePathname()
  const { usuario } = useAuth()
  const { itemsVisibles, itemsTIVisibles } = obtenerModulosVisibles(usuario)

  const renderItem = (item: NavItem) => {
    const inicio = item.href === '/'
    const label = inicio ? 'Inicio' : item.label
    const isActive =
      pathname === item.href || (item.href !== '/' && pathname.startsWith(`${item.href}/`))
    return (
      <Link
        key={item.href}
        href={item.href}
        prefetch
        onClick={(evento) => { seleccionarModulo(); navegarModulo(item.href, router, evento) }}
        title={minimizada ? label : undefined}
        aria-label={minimizada ? label : undefined}
        aria-current={isActive ? 'page' : undefined}
        className={cn(
          'group relative flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
          minimizada && 'md:justify-center md:px-0',
          isActive
            ? 'bg-[#7c3aed]/10 text-[#c4b5fd]'
            : 'text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground',
        )}
      >
        <span className={cn('transition-colors', isActive ? 'text-[#c4b5fd]' : 'text-muted-foreground group-hover:text-sidebar-accent-foreground')}>
          {inicio ? <House size={19} /> : item.icon}
        </span>
        <span className={cn(minimizada && 'md:hidden')}>{label}</span>
      </Link>
    )
  }

  return (
    <>
      {abierto && (
        <button
          type="button"
          aria-label="Cerrar menú"
          onClick={onCerrar}
          className="fixed inset-0 z-40 bg-black/60 md:hidden"
        />
      )}

      <aside
        data-collapsed={minimizada}
        data-preview={puedeDesplegar && vistaRapida ? true : undefined}
        onPointerEnter={(event) => {
          if (puedeDesplegar && event.pointerType === 'mouse') setVistaRapida(true)
        }}
        onPointerLeave={() => setVistaRapida(false)}
        onFocus={(event) => {
          if (puedeDesplegar && event.target.matches(':focus-visible')) setVistaRapida(true)
        }}
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) setVistaRapida(false)
        }}
        onKeyDown={(event) => {
          if (event.key === 'Escape') setVistaRapida(false)
        }}
        className={cn(
          'no-print fixed inset-y-0 left-0 z-50 flex h-screen w-72 max-w-[85vw] flex-col border-r border-sidebar-border bg-sidebar transition-[width,transform] duration-200 md:max-w-none md:translate-x-0',
          'admin-sidebar',
          minimizada ? 'md:w-[4.75rem]' : 'md:w-56',
          abierto ? 'translate-x-0' : '-translate-x-full',
        )}
      >
        <div
          className={cn(
            'flex items-center gap-3 border-b border-sidebar-border px-5 py-5',
            'admin-sidebar-brand',
            minimizada && 'md:flex-col md:gap-2 md:px-1.5',
          )}
        >
          <Logo size={38} />
          <div className={cn('min-w-0', minimizada && 'md:hidden')}>
            <h1 className="truncate text-[15px] font-bold leading-tight text-sidebar-foreground">
              Paredes Cano
            </h1>
            <p className="truncate text-[11px] text-muted-foreground">Registro de horas</p>
          </div>
          <button
            type="button"
            onClick={alternarMinimizado}
            aria-label={minimizada ? 'Expandir menú' : 'Minimizar menú'}
            title={minimizada ? 'Expandir menú' : 'Minimizar menú'}
            className={cn(
              'hidden rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground md:flex',
              minimizada ? 'md:mx-auto' : 'ml-auto',
            )}
          >
            {minimizada ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
          </button>
          <button
            type="button"
            onClick={onCerrar}
            aria-label="Cerrar menú"
            className="ml-auto flex touch-manipulation items-center gap-1.5 rounded-lg bg-muted/60 px-2.5 py-2 text-xs font-medium text-foreground transition-colors hover:bg-muted md:hidden"
          >
            <X size={16} />
            Cerrar
          </button>
        </div>

        <nav
          aria-label="Módulos"
          className={cn('flex-1 space-y-1 overflow-y-auto px-3 py-4', minimizada && 'md:px-1.5')}
        >
          <p
            className={cn(
              'px-3 pb-2 text-[11px] font-medium uppercase tracking-wider text-muted-foreground',
              minimizada && 'md:hidden',
            )}
          >
            Módulos
          </p>
          {itemsVisibles.map(renderItem)}
          {itemsTIVisibles.length > 0 && (
            <>
              <p
                className={cn(
                  'border-t border-sidebar-border px-3 pb-2 pt-4 text-[11px] font-medium uppercase tracking-wider text-muted-foreground',
                  minimizada && 'md:hidden',
                )}
              >
                TI
              </p>
              {itemsTIVisibles.map(renderItem)}
            </>
          )}
        </nav>
        <div className={cn('space-y-2 border-t border-sidebar-border px-3 py-3', minimizada && 'md:px-1.5')}>
            <div className="admin-sidebar-footer">
              <Link href="/configuracion" prefetch onClick={(evento) => { seleccionarModulo(); navegarModulo('/configuracion', router, evento) }} aria-label="Configuración" aria-current={pathname === "/configuracion" ? "page" : undefined}><Settings size={23} /><span className={cn(minimizada && "md:hidden")}>Configuración</span></Link>
              <button type="button" onClick={alternarMinimizado} aria-label={minimizada ? "Expandir menú" : "Minimizar menú"}>{minimizada ? <ChevronsRight size={17} /> : <ChevronsLeft size={17} />}</button>
            </div>
          <button
            type="button"
            onClick={onCerrar}
            className="flex w-full touch-manipulation items-center justify-center gap-2 rounded-lg border border-sidebar-border py-2.5 text-sm font-medium text-sidebar-foreground transition-colors hover:bg-sidebar-accent md:hidden"
          >
            <X size={16} />
            Cerrar menú
          </button>
        </div>
      </aside>
    </>
  )
}
