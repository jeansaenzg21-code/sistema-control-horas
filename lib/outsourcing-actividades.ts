export const BLOQUES_OUTSOURCING = {
  A: { nombre: 'Ciclo mensual', detalle: 'Facturable · por cliente', funciones: [
    'SIRE y libros electrónicos', 'Bancos y conciliación', 'Cierre contable mensual',
    'Liquidación de impuestos mensuales', 'Declaración mensual y confirmación de pago', 'Estados financieros mensuales',
  ] },
  B: { nombre: 'Ciclo anual y obligaciones eventuales', detalle: 'Facturable · por cliente', funciones: [
    'Cierre anual y DJ Anual de Renta', 'Declaraciones informativas', 'Gestión ante SUNAT',
  ] },
  C: { nombre: 'Coordinación', detalle: 'Por cliente cuando se pueda asociar', funciones: [
    'Coordinación, comunicación y archivo',
  ] },
  D: { nombre: 'Transversal', detalle: 'No facturable · para toda la firma', funciones: [
    'Capacitaciones', 'Reuniones generales e integración', 'Proyectos internos y mejora',
  ] },
} as const

export type BloqueOutsourcing = keyof typeof BLOQUES_OUTSOURCING
export const CLAVES_BLOQUES_OUTSOURCING = Object.keys(BLOQUES_OUTSOURCING) as BloqueOutsourcing[]

const normalizar = (valor: string) => valor.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLocaleLowerCase('es')

export function esAreaOutsourcing(nombre: string | null | undefined) {
  return normalizar(nombre ?? '') === 'outsourcing'
}

export function bloqueDeActividadOutsourcing(tipo: { nombre: string; codigo?: string | null }): BloqueOutsourcing | null {
  const codigo = tipo.codigo?.toUpperCase().match(/^OUT-(?:\d+-)?([ABCD])-/)?.[1]
  if (codigo) return codigo as BloqueOutsourcing
  for (const bloque of CLAVES_BLOQUES_OUTSOURCING) {
    if (BLOQUES_OUTSOURCING[bloque].funciones.some((funcion) => normalizar(funcion) === normalizar(tipo.nombre))) return bloque
  }
  return null
}

export function esFacturableOutsourcing(bloque: BloqueOutsourcing | null) {
  return bloque === 'A' || bloque === 'B' || bloque === 'C'
}

export function etiquetaActividadOutsourcing(nombre: string | null | undefined, areaNombre: string | null | undefined) {
  if (!nombre) return ''
  if (!esAreaOutsourcing(areaNombre)) return nombre
  const bloque = bloqueDeActividadOutsourcing({ nombre })
  return bloque ? `Bloque ${bloque} · ${nombre}` : nombre
}
