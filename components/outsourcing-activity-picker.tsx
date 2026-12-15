'use client'

import { useEffect, useMemo, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import type { TipoActividadOpcion } from '@/lib/use-catalogos-actividad'
import { BLOQUES_OUTSOURCING, CLAVES_BLOQUES_OUTSOURCING, bloqueDeActividadOutsourcing, type BloqueOutsourcing } from '@/lib/outsourcing-actividades'

export function OutsourcingActivityPicker({ tipos, valor, onChange }: {
  tipos: TipoActividadOpcion[]
  valor: number | ''
  onChange: (id: number | '') => void
}) {
  const [bloque, setBloque] = useState<BloqueOutsourcing | ''>('')
  const elegido = tipos.find((tipo) => tipo.id === valor)
  const bloqueElegido = elegido ? bloqueDeActividadOutsourcing(elegido) : null
  useEffect(() => {
    if (bloqueElegido && bloqueElegido !== bloque) setBloque(bloqueElegido)
  }, [bloqueElegido, bloque])
  const funciones = useMemo(() => tipos.filter((tipo) => bloqueDeActividadOutsourcing(tipo) === bloque), [bloque, tipos])
  useEffect(() => {
    if (bloque === 'C' && valor === '' && funciones.length === 1) onChange(funciones[0].id)
  }, [bloque, valor, funciones, onChange])
  const clases = 'w-full cursor-pointer appearance-none rounded-lg border border-border bg-background px-3 py-2.5 text-sm text-foreground transition-colors hover:border-[#7c3aed]/50 focus:outline-none focus:ring-2 focus:ring-[#7c3aed]/50'
  return <div className="grid gap-3 sm:grid-cols-2">
    <div>
      <label className="mb-1.5 block text-sm font-medium text-foreground">Bloque de Outsourcing</label>
      <div className="relative"><select value={bloque} required className={clases} onChange={(e) => {
        const siguiente = e.target.value as BloqueOutsourcing | ''
        setBloque(siguiente)
        onChange(siguiente === 'C' ? tipos.find((tipo) => bloqueDeActividadOutsourcing(tipo) === 'C')?.id ?? '' : '')
      }}>
        <option value="">Selecciona un bloque...</option>
        {CLAVES_BLOQUES_OUTSOURCING.map((clave) => <option key={clave} value={clave}>Bloque {clave} · {BLOQUES_OUTSOURCING[clave].nombre}</option>)}
      </select><ChevronDown size={17} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground" /></div>
      {bloque && <p className="mt-1 text-xs text-muted-foreground">{BLOQUES_OUTSOURCING[bloque].detalle}</p>}
    </div>
    {bloque === 'C' && funciones.length === 1 ? <div>
      <span className="mb-1.5 block text-sm font-medium text-foreground">Función asignada</span>
      <p className="rounded-lg border border-border bg-background px-3 py-2.5 text-sm text-foreground">{funciones[0].nombre}</p>
    </div> : bloque && <div>
      <label className="mb-1.5 block text-sm font-medium text-foreground">Función</label>
      <div className="relative"><select value={valor} required className={clases} onChange={(e) => onChange(e.target.value ? Number(e.target.value) : '')}>
        <option value="">Selecciona una función...</option>
        {funciones.map((tipo) => <option key={tipo.id} value={tipo.id}>{tipo.nombre}</option>)}
      </select><ChevronDown size={17} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground" /></div>
      {!funciones.length && <p className="mt-1 text-xs text-amber-300">Aún no hay funciones de este bloque en el catálogo de Outsourcing.</p>}
    </div>}
  </div>
}
