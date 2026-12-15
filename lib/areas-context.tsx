'use client'

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { useAuth } from './auth-context'
import { opcionesApi } from '@/lib/api-cliente'

export interface Area {
  id: number
  empresa_id: number
  nombre: string
  descripcion: string | null
  activo: boolean
  jefe_id: number | null
  jefe_nombre: string | null
  jefe_rol: string | null
  total_usuarios: number
}

interface AreasContextValue {
  areas: Area[]
  cargando: boolean
  error: string | null
  cargarAreas: () => Promise<void>
  crearArea: (datos: { nombre: string; descripcion?: string }) => Promise<{ ok: boolean; error?: string }>
  actualizarArea: (id: number, cambios: { nombre?: string; descripcion?: string; jefe_id?: number | null; activo?: boolean }) => Promise<{ ok: boolean; error?: string }>
  eliminarArea: (id: number) => Promise<{ ok: boolean; error?: string }>
}

function normalizarArea(raw: Record<string, unknown>): Area {
  return {
    id: Number(raw.id),
    empresa_id: Number(raw.empresa_id),
    nombre: String(raw.nombre ?? ''),
    descripcion: raw.descripcion == null ? null : String(raw.descripcion),
    activo: Boolean(Number(raw.activo ?? 0)),
    jefe_id: raw.jefe_id == null ? null : Number(raw.jefe_id),
    jefe_nombre: raw.jefe_nombre == null ? null : String(raw.jefe_nombre),
    jefe_rol: raw.jefe_rol == null ? null : String(raw.jefe_rol),
    total_usuarios: Number(raw.total_usuarios ?? 0),
  }
}

const AreasContext = createContext<AreasContextValue | null>(null)

export function AreasProvider({ children }: { children: ReactNode }) {
  const { empresaActiva, usuario, adminVistaGlobal } = useAuth()
  const empresaId = empresaActiva?.id ?? null
  const global = usuario?.rol === 'admin' && adminVistaGlobal
  const alcance = global ? 'global' : `empresa:${empresaId ?? 'ninguna'}`
  const alcanceActual = useRef(alcance)
  alcanceActual.current = alcance
  const peticionActual = useRef(0)
  const [areas, setAreas] = useState<Area[]>([])
  const [alcanceCargado, setAlcanceCargado] = useState<string | null>(null)
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const cargarAreas = useCallback(async () => {
    const peticion = ++peticionActual.current
    if (!empresaId) {
      setAreas([])
      setError(null)
      setAlcanceCargado(alcance)
      setCargando(false)
      return
    }

    setCargando(true)
    try {
      const res = await fetch(global ? '/api/areas?alcance=global' : '/api/areas', opcionesApi())
      if (res.ok) {
        const data = await res.json()
        if (peticion !== peticionActual.current || alcance !== alcanceActual.current) return
        setAreas(Array.isArray(data) ? data.map(normalizarArea) : [])
        setError(null)
      } else {
        const data = await res.json().catch(() => ({}))
        if (peticion !== peticionActual.current || alcance !== alcanceActual.current) return
        setAreas([])
        setError(data.error || 'No se pudieron cargar las divisiones.')
      }
    } catch {
      if (peticion === peticionActual.current && alcance === alcanceActual.current) {
        setAreas([])
        setError('No se pudo conectar con el servidor para cargar las divisiones.')
      }
    } finally {
      if (peticion === peticionActual.current && alcance === alcanceActual.current) {
        setAlcanceCargado(alcance)
        setCargando(false)
      }
    }
  }, [empresaId, global, alcance])

  useEffect(() => {
    const solicitudes = peticionActual
    void cargarAreas()
    return () => { solicitudes.current++ }
  }, [cargarAreas])

  const crearArea = useCallback(async (datos: { nombre: string; descripcion?: string }) => {
    if (!empresaId) return { ok: false, error: 'No hay una empresa activa.' }
    try {
      const res = await fetch('/api/areas', opcionesApi({ method: 'POST', body: datos }))
      const data = await res.json()
      if (!res.ok) return { ok: false, error: data.error }
      await cargarAreas()
      return { ok: true }
    } catch {
      return { ok: false, error: 'Error de conexión.' }
    }
  }, [empresaId, cargarAreas])

  const actualizarArea = useCallback(async (id: number, cambios: { nombre?: string; descripcion?: string; jefe_id?: number | null; activo?: boolean }) => {
    if (!empresaId) return { ok: false, error: 'No hay una empresa activa.' }
    try {
      const res = await fetch('/api/areas', opcionesApi({ method: 'PUT', body: { id, ...cambios } }))
      const data = await res.json().catch(() => ({}))
      if (!res.ok) return { ok: false, error: data.error || 'Error al actualizar.' }
      await cargarAreas()
      return { ok: true }
    } catch {
      return { ok: false, error: 'Error de conexión.' }
    }
  }, [empresaId, cargarAreas])

  const eliminarArea = useCallback(async (id: number) => {
    if (!empresaId) return { ok: false, error: 'No hay una empresa activa.' }
    try {
      const res = await fetch('/api/areas', opcionesApi({ method: 'DELETE', body: { id } }))
      const data = await res.json().catch(() => ({}))
      if (!res.ok) return { ok: false, error: data.error || 'Error al eliminar.' }
      await cargarAreas()
      return { ok: true }
    } catch {
      return { ok: false, error: 'Error de conexión.' }
    }
  }, [empresaId, cargarAreas])

  return (
    <AreasContext.Provider value={{
      areas: alcanceCargado === alcance ? areas : [],
      cargando: cargando || alcanceCargado !== alcance,
      error: alcanceCargado === alcance ? error : null,
      cargarAreas,
      crearArea,
      actualizarArea,
      eliminarArea,
    }}>
      {children}
    </AreasContext.Provider>
  )
}

export function useAreas(): AreasContextValue {
  const contexto = useContext(AreasContext)
  if (!contexto) {
    throw new Error('useAreas debe usarse dentro de AreasProvider')
  }
  return contexto
}
