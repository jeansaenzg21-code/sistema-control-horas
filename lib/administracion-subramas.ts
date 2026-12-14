export const SUBRAMAS_ADMINISTRACION = {
  'Soporte a socios': [
    'Gestión de logística y viajes corporativos',
    'Asistencia ejecutiva a socios y gerencia',
    'Elaboración y consolidación de informes operativos',
    'Coordinación logística de actividades con clientes',
    'Soporte en LinkedIn',
  ],
  Mantenimiento: ['Control de suministros', 'Limpieza y Mantenimiento de la Oficina'],
  Facturación: ['Facturación y emisión de comprobantes'],
  Tesorería: ['Seguimiento y Control de Cobranzas', 'Controlar el flujo de caja y la liquidez', 'Control y programación de ingresos y egresos', 'Bancos y Financiación'],
  Contabilidad: ['Conciliaciones bancarias', 'Contabilidad Interna', 'Elaboración de reportes financieros para gerencia'],
  'Soporte comercial': ['Propuestas, cotizaciones y seguimiento del pipeline', 'Seguimiento de Facturación'],
} as const

export type SubramaAdministracion = keyof typeof SUBRAMAS_ADMINISTRACION
export const NOMBRES_SUBRAMAS = Object.keys(SUBRAMAS_ADMINISTRACION) as SubramaAdministracion[]

export function normalizarNombreActividad(texto: string) {
  return texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase()
}

export function leerActividadesExcluidas(valor: unknown): string[] {
  try {
    const lista = typeof valor === 'string' ? JSON.parse(valor) : valor
    return Array.isArray(lista) ? lista.filter((item): item is string => typeof item === 'string') : []
  } catch { return [] }
}

export function esAreaAdministracion(nombre: string) {
  return nombre.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase() === 'administracion'
}

export function subramaDeActividad(nombre: string): SubramaAdministracion | null {
  const normalizar = normalizarNombreActividad
  for (const [rama, actividades] of Object.entries(SUBRAMAS_ADMINISTRACION)) {
    if (actividades.some((actividad) => normalizar(actividad) === normalizar(nombre))) return rama as SubramaAdministracion
  }
  return null
}
