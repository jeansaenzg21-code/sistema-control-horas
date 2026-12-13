'use client'

import { useEffect, useState } from 'react'
import { Users } from 'lucide-react'
import { opcionesApi } from '@/lib/api-cliente'

interface PersonaDirectorio { id: number; nombre: string; cargo: string | null; usuario: string; activo: boolean }

export function SettingsDirectorio() {
  const [personas, setPersonas] = useState<PersonaDirectorio[]>([])
  const [error, setError] = useState('')
  const [cargando, setCargando] = useState(true)

  useEffect(() => {
    let vigente = true
    fetch('/api/directorio', opcionesApi())
      .then(async (respuesta) => {
        const datos = await respuesta.json()
        if (!respuesta.ok) throw new Error(datos.error || 'No se pudo cargar el directorio.')
        if (vigente) setPersonas(datos)
      })
      .catch((fallo) => { if (vigente) setError(fallo instanceof Error ? fallo.message : 'No se pudo cargar el directorio.') })
      .finally(() => { if (vigente) setCargando(false) })
    return () => { vigente = false }
  }, [])

  return <div className="space-y-4">
    <div className="flex items-center gap-3">
      <Users className="text-purple-400" size={24} />
      <div><h2 className="text-lg font-semibold">Directorio</h2><p className="text-sm text-muted-foreground">Compartido por todas las empresas. Las cuentas conservan su historial.</p></div>
    </div>
    {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
    {cargando ? <p className="text-sm text-muted-foreground">Cargando personas...</p>
      : personas.length === 0 ? <p className="text-sm text-muted-foreground">No hay personas asignadas a Dirección.</p>
      : <div className="overflow-hidden rounded-xl border border-border">
          {personas.map((persona) => <div key={persona.id} className="flex items-center justify-between gap-4 border-b border-border px-4 py-3 last:border-b-0">
            <div><p className="font-medium">{persona.nombre}</p><p className="text-sm text-muted-foreground">{persona.cargo || persona.usuario}</p></div>
            <span className={persona.activo ? 'text-sm text-emerald-400' : 'text-sm text-amber-400'}>{persona.activo ? 'Activo' : 'Inactivo'}</span>
          </div>)}
        </div>}
  </div>
}
