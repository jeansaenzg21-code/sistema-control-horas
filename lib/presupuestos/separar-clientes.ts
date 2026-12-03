import * as XLSX from 'xlsx'

type ArchivoExcel = Pick<File, 'name' | 'arrayBuffer'>

function normalizar(texto: unknown): string {
  return String(texto ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toLocaleLowerCase('es')
}

function datoDeCabecera(hoja: XLSX.WorkSheet, etiqueta: string): string {
  for (let fila = 1; fila <= 20; fila++) {
    if (normalizar(hoja[`D${fila}`]?.v) === etiqueta) {
      return String(hoja[`F${fila}`]?.v ?? '').trim()
    }
  }
  return ''
}

/** Cada cliente conserva todas sus hojas (por ejemplo, presupuestos de 2025 y 2026). */
export async function separarPresupuestosPorCliente(archivo: ArchivoExcel): Promise<File[]> {
  if (!/\.(xlsx|xlsm)$/i.test(archivo.name)) return [archivo as File]

  const libro = XLSX.read(await archivo.arrayBuffer(), { type: 'array', cellFormula: true, cellStyles: true })
  const hojas = libro.SheetNames.map((nombre) => {
    const hoja = libro.Sheets[nombre]
    const marca = Object.keys(hoja).some((celda) =>
      /^D(?:[1-9]|1\d|20)$/.test(celda) && normalizar(hoja[celda]?.v).includes('formato de presupuesto de tiempo')
    )
    return { nombre, hoja, marca, cliente: datoDeCabecera(hoja, 'cliente'), area: datoDeCabecera(hoja, 'area') }
  })

  const clientes = new Set(hojas.filter((hoja) => hoja.marca).map((hoja) => normalizar(hoja.cliente)).filter(Boolean))
  if (clientes.size <= 1) return [archivo as File]

  if (hojas.some((hoja) => !hoja.marca || !hoja.cliente || !hoja.area)) {
    throw new Error('El libro contiene varios clientes y hojas sin cliente, división o formato de presupuesto. Revisa esas hojas antes de importar.')
  }

  const grupos = new Map<string, typeof hojas>()
  for (const hoja of hojas) {
    const clave = normalizar(hoja.cliente)
    const grupo = grupos.get(clave) ?? []
    if (grupo.length > 0 && normalizar(grupo[0].area) !== normalizar(hoja.area)) {
      throw new Error(`El cliente ${hoja.cliente} aparece en más de una división. Separa esas hojas antes de importar.`)
    }
    grupo.push(hoja)
    grupos.set(clave, grupo)
  }

  const nombreBase = archivo.name.replace(/\.(xlsx|xlsm)$/i, '')
  return [...grupos.values()].map((grupo) => {
    const nuevo = XLSX.utils.book_new()
    for (const hoja of grupo) XLSX.utils.book_append_sheet(nuevo, hoja.hoja, hoja.nombre)
    const bytes = XLSX.write(nuevo, { type: 'array', bookType: 'xlsx' })
    return new File([bytes], `${nombreBase} - ${grupo[0].cliente}.xlsx`, {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    })
  })
}
