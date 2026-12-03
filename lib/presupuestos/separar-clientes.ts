import * as XLSX from 'xlsx'

type ArchivoExcel = Pick<File, 'name' | 'arrayBuffer'>
const identidadesDeHojas = new WeakMap<File, { cliente: string; area: string }>()

export function clienteDeHojaSeparada(archivo: File): string | undefined {
  return identidadesDeHojas.get(archivo)?.cliente
}

export function identidadDeHojaSeparada(archivo: File): { cliente: string; area: string } | undefined {
  return identidadesDeHojas.get(archivo)
}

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

/** Cada hoja de presupuesto se importa como una versión independiente del cliente. */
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
  if (hojas.length <= 1 || (clientes.size <= 1 && hojas.some((hoja) => !hoja.marca))) return [archivo as File]

  if (hojas.some((hoja) => !hoja.marca || !hoja.cliente || !hoja.area)) {
    throw new Error('El libro contiene varios clientes y hojas sin cliente, división o formato de presupuesto. Revisa esas hojas antes de importar.')
  }

  // La versión más reciente debe entrar al final para quedar vigente.
  const anioDeHoja = (nombre: string) => {
    const match = nombre.match(/(?:^|[^0-9])((?:20)?2[0-9])(?:[^0-9]|$)/)
    return match ? Number(match[1].length === 2 ? `20${match[1]}` : match[1]) : 0
  }
  const nombreBase = archivo.name.replace(/\.(xlsx|xlsm)$/i, '')
  return [...hojas].sort((a, b) => anioDeHoja(a.nombre) - anioDeHoja(b.nombre)).map((hoja) => {
    const nuevo = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(nuevo, hoja.hoja, hoja.nombre)
    // Sin compresión, cada hoja de este libro supera 1 MB pese a que el
    // archivo original completo ocupa ~100 KB. La carga masiva envía y guarda
    // nueve hojas; comprimir evita inflar memoria, tráfico y paquetes MySQL.
    const bytes = XLSX.write(nuevo, { type: 'array', bookType: 'xlsx', compression: true })
    const separado = new File([bytes], `${nombreBase} - ${hoja.cliente.replace(/[. ]+$/, '')} - ${hoja.nombre}.xlsx`, {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    })
    identidadesDeHojas.set(separado, { cliente: hoja.cliente.trim(), area: hoja.area.trim() })
    return separado
  })
}
