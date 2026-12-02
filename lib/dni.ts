/**
 * Normaliza un documento de identidad peruano.
 *
 * Acepta DNI de ocho dígitos y carnet de extranjería de nueve dígitos.
 * Los valores numéricos de hasta ocho dígitos recuperan los ceros que Excel
 * pierde al leer la celda como número; los de nueve dígitos se conservan tal cual.
 */
export function normalizarDni(valor: unknown): string | null {
  if (typeof valor !== 'string' && typeof valor !== 'number') return null
  const texto = String(valor).trim()
  if (!/^\d{1,9}$/.test(texto)) return null
  return texto.length <= 8 ? texto.padStart(8, '0') : texto
}
