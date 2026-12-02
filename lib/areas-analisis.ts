/**
 * Áreas que no participan en el análisis operativo.
 *
 * Dirección y Gerencia son órganos de gobierno, no divisiones de servicio: no
 * tienen equipo operativo ni cartera, así que no deben aparecer en los
 * indicadores, gráficos ni tablas del panel de administrador/socio.
 *
 * La comparación normaliza mayúsculas y acentos para que "Dirección",
 * "DIRECCION" o "dirección" se excluyan siempre.
 */
const AREAS_FUERA_DE_ANALISIS = ['direccion', 'gerencia']

export function normalizarNombreArea(nombre: string | null | undefined): string {
  return String(nombre ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLocaleLowerCase('es')
}

export function esAreaExcluidaDeAnalisis(nombre: string | null | undefined): boolean {
  if (nombre == null) return false
  return AREAS_FUERA_DE_ANALISIS.includes(normalizarNombreArea(nombre))
}

export function esAreaAnalizable(nombre: string | null | undefined): boolean {
  return !esAreaExcluidaDeAnalisis(nombre)
}
