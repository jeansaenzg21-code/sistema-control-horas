export type TipoCargo = 'JEFE' | 'GERENTE' | 'SUPERVISOR' | 'PERSONAL'
export type RolPorCargo = 'JEFE_AREA' | 'PERSONAL' | 'SOCIO'

export function normalizarCargo(valor: unknown): string {
  return String(valor ?? '')
    .replace(/\uFFFD/g, 'I')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Z0-9]+/gi, ' ')
    .trim()
    .toUpperCase()
}

export function tipoCargo(valor: unknown): TipoCargo {
  const cargo = normalizarCargo(valor)
  if (!cargo) return 'PERSONAL'
  if (/\bASISTENTE\b/.test(cargo)) return 'PERSONAL'
  if (/\bJEFES?\b|\bJEFATURA\b/.test(cargo)) return 'JEFE'
  if (/\bGERENTE\b/.test(cargo)) return 'GERENTE'
  if (/\bSUPERVISOR\w*\b|\bLIDER\b|\bDIRECTOR\w*\b|\bCEO\b/.test(cargo)) return 'SUPERVISOR'
  return 'PERSONAL'
}

export function esJefePorCargo(valor: unknown): boolean {
  return tipoCargo(valor) === 'JEFE'
}

export function esGerentePorCargo(valor: unknown): boolean {
  return tipoCargo(valor) === 'GERENTE'
}

export function esTraineePorCargo(valor: unknown): boolean {
  return /\bTRAINEE?\b/.test(normalizarCargo(valor))
}

export function clasificarRolPorCargo(
  valor: unknown,
  opciones: { areaYaTieneJefe?: boolean; areaTieneJefeEnImportacion?: boolean } = {},
): RolPorCargo {
  const cargo = normalizarCargo(valor)
  if (/\bSOCIO\b/.test(cargo)) return 'SOCIO'
  const tipo = tipoCargo(cargo)
  if (tipo === 'JEFE') return opciones.areaYaTieneJefe || opciones.areaTieneJefeEnImportacion ? 'PERSONAL' : 'JEFE_AREA'
  if (tipo === 'GERENTE' && !opciones.areaYaTieneJefe && !opciones.areaTieneJefeEnImportacion) return 'JEFE_AREA'
  // El cargo describe el puesto; no crea un perfil de acceso adicional.
  if (tipo === 'SUPERVISOR' || tipo === 'GERENTE') return 'PERSONAL'
  return 'PERSONAL'
}
