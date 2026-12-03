import { NextResponse } from 'next/server'

import { getEmpresaContext, getUserFromRequest } from '@/lib/auth'
import { analizarPresupuesto } from '@/lib/presupuestos/importar-excel'
import {
  buscarAreaPorNombre,
  buscarClientePorNombre,
  listarAreas,
} from '@/lib/presupuestos/consultar'
import { resolverPermiso } from '@/lib/presupuestos/permisos'
import * as XLSX from 'xlsx'

export const runtime = 'nodejs'

const TAMANO_MAXIMO = 15 * 1024 * 1024

/**
 * Lee el Excel y devuelve lo que se puede rellenar del cliente, SIN guardar nada.
 *
 * Sirve para el flujo "cliente nuevo con presupuesto": se sube el archivo, se ve
 * qué cliente y qué área trae, se confirma, y solo entonces se crea el cliente y
 * se importa el presupuesto. Guardar aquí sería dejar basura si el usuario
 * cancela a medio camino.
 */
export async function POST(request: Request) {
  const user = await getUserFromRequest(request)
  if (!user) return NextResponse.json({ error: 'No autorizado.' }, { status: 401 })
  const context = await getEmpresaContext(user)
  if (!context.activa) return NextResponse.json({ error: 'No hay una empresa activa.' }, { status: 409 })

  let formulario: FormData
  try {
    formulario = await request.formData()
  } catch {
    return NextResponse.json({ error: 'No se recibio un archivo.' }, { status: 400 })
  }

  const archivo = formulario.get('archivo')
  if (!(archivo instanceof File)) {
    return NextResponse.json({ error: 'Falta el archivo del presupuesto.' }, { status: 400 })
  }
  if (!/\.(xlsx|xlsm)$/i.test(archivo.name)) {
    return NextResponse.json({ error: 'El archivo debe ser un Excel .xlsx.' }, { status: 400 })
  }
  if (archivo.size > TAMANO_MAXIMO) {
    return NextResponse.json({ error: 'El archivo supera los 15 MB.' }, { status: 400 })
  }

  const bytes = Buffer.from(await archivo.arrayBuffer())

  const soloIdentidad = formulario.get('soloIdentidad') === '1'
  let analisis: Awaited<ReturnType<typeof analizarPresupuesto>> | null = null
  let nombreCliente: string | null = null
  let nombreArea: string | null = null
  try {
    if (soloIdentidad) {
      const libro = XLSX.read(bytes, { type: 'buffer', sheetRows: 20, cellFormula: false, cellStyles: false })
      if (libro.SheetNames.length !== 1) throw new Error('La carga masiva requiere una hoja por presupuesto.')
      const hoja = libro.Sheets[libro.SheetNames[0]]
      const normalizar = (valor: unknown) => String(valor ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase()
      const dato = (etiqueta: string) => {
        for (let fila = 1; fila <= 20; fila++) {
          if (normalizar(hoja[`D${fila}`]?.v) === etiqueta) return String(hoja[`F${fila}`]?.v ?? '').trim()
        }
        return ''
      }
      if (!Array.from({ length: 20 }, (_, indice) => normalizar(hoja[`D${indice + 1}`]?.v)).some((valor) => valor.includes('formato de presupuesto de tiempo'))) {
        throw new Error('La hoja no tiene el formato de presupuesto de tiempo.')
      }
      nombreCliente = dato('cliente')
      nombreArea = dato('area')
      if (!nombreCliente || !nombreArea) throw new Error('La hoja debe indicar cliente y división.')
    } else {
      analisis = await analizarPresupuesto(bytes)
      nombreCliente = analisis.cliente
      nombreArea = analisis.area
    }
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'No se pudo leer el Excel.' },
      { status: 422 }
    )
  }

  // El área del Excel se propone, nunca se impone. Si no existe en la base, el
  // usuario tiene que elegir otra a mano.
  const area = nombreArea ? await buscarAreaPorNombre(nombreArea, context.activa.id) : null
  const clienteExistente = nombreCliente
    ? await buscarClientePorNombre(nombreCliente, context.activa.id)
    : null

  const permiso = await resolverPermiso({
    presupuestoId: 0,
    usuario: { id: user.id, rol: user.rol, area_id: user.area_id },
    accion: 'IMPORTAR',
    proyectoIdForzado: null,
    areaIdDelCliente: area?.id ?? null,
  })

  return NextResponse.json({
    cliente: {
      nombre: nombreCliente,
      areaDetectada: nombreArea,
      areaId: area?.id ?? null,
      areaCoincide: area !== null,
    },
    clienteYaExiste: clienteExistente
      ? { id: clienteExistente.id, nombre: clienteExistente.nombre, areaId: clienteExistente.areaId }
      : null,
    puedeImportar: permiso.permitido,
    motivoPermiso: permiso.motivo,
    ...(analisis ? { resumen: {
      hojas: analisis.hojas.length,
      serviciosDetallado: analisis.servicios.filter((s) => s.origen === 'DETALLADO').length,
      serviciosConsolidado: analisis.servicios.filter((s) => s.origen === 'CONSOLIDADO').length,
      horasDetallado: analisis.totales.horasDetallado,
      horasConsolidado: analisis.totales.horasSegunConsolidado,
      horasComplementario: analisis.totales.horasComplementario,
      observaciones: analisis.observaciones.length,
      observacionesBloqueantes: analisis.observaciones.filter((o) => o.severidad === 'BLOQUEANTE').length,
    }, areasDisponibles: await listarAreas(context.activa.id) } : {}),
    // El archivo vuelve en base64 para que el cliente se cree y el presupuesto se
    // importe en un solo paso, sin pedirlo otra vez.
    ...((formulario.get('sinArchivoBase64') === '1') ? {} : { archivoBase64: bytes.toString('base64') }),
    nombreArchivo: archivo.name,
  })
}
