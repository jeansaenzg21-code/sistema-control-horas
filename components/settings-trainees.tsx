'use client'

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { GraduationCap, Plus } from 'lucide-react'
import { useAuth } from '@/lib/auth-context'
import { opcionesApi } from '@/lib/api-cliente'

type Trainee = {
  id: number; nombre: string; usuario: string; correo: string; inicio: string; vencimiento: string
  activo: number; vencido: number; sugerir_conversion: number
}
type Edicion = { modo: 'alta' } | { modo: 'editar' | 'convertir'; trainee: Trainee } | null
const control = 'block w-full min-w-0 max-w-full rounded-lg border border-border bg-background px-3 py-2 text-sm'
const boton = 'rounded-lg border border-border px-3 py-2 text-sm font-medium hover:bg-muted disabled:opacity-50'

export function SettingsTrainees({ areaId }: { areaId: number }) {
  const { usuario, cargarUsuarios } = useAuth()
  const [filas, setFilas] = useState<Trainee[] | null>(null)
  const [edicion, setEdicion] = useState<Edicion>(null)
  const [error, setError] = useState('')
  const [aviso, setAviso] = useState('')
  const [guardando, setGuardando] = useState(false)
  const cargar = useCallback(async (signal?: AbortSignal) => {
    try {
      const respuesta = await fetch('/api/usuarios/trainees?area_id=' + areaId, opcionesApi({ signal }))
      if (!respuesta.ok) { const fallo = await respuesta.json().catch(() => ({})); throw new Error(fallo.error || 'No se pudo cargar la lista de trainees.') }
      const datos = await respuesta.json()
      if (!signal?.aborted) setFilas(datos)
    } catch (fallo) {
      if (!signal?.aborted) setError(fallo instanceof Error ? fallo.message : 'No se pudo cargar la lista.')
    }
  }, [areaId])

  useEffect(() => {
    if (usuario?.rol !== 'admin' && usuario?.rol !== 'jefe_area') return
    const controlador = new AbortController()
    void cargar(controlador.signal)
    return () => controlador.abort()
  }, [cargar, usuario?.rol])

  const dialogo = useRef<HTMLDialogElement>(null)
  const abierto = edicion !== null
  useEffect(() => {
    const modal = dialogo.current
    if (!modal) return
    if (abierto && !modal.open) modal.showModal()
    else if (!abierto && modal.open) modal.close()
  }, [abierto])

  if (usuario?.rol !== 'admin' && usuario?.rol !== 'jefe_area') return null

  async function enviar(body: Record<string, unknown>, confirmacion: string) {
    if (guardando) return
    setGuardando(true)
    setError('')
    setAviso('')
    try {
      const respuesta = await fetch('/api/usuarios/trainees', opcionesApi({ method: 'POST', body: { ...body, area_id: areaId } }))
      const datos = await respuesta.json()
      if (!respuesta.ok) throw new Error(datos.error || 'No se pudo aplicar el cambio.')
      setEdicion(null)
      setAviso(confirmacion)
      await Promise.all([cargar(), cargarUsuarios()])
    } catch (fallo) {
      setError(fallo instanceof Error ? fallo.message : 'No se pudo aplicar el cambio.')
    } finally {
      setGuardando(false)
    }
  }

  function guardar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    if (!edicion) return
    const campos = Object.fromEntries(new FormData(evento.currentTarget))
    if (edicion.modo === 'alta') void enviar({ ...campos, accion: 'alta' }, 'Cuenta trainee creada.')
    else if (edicion.modo === 'editar') void enviar({ ...campos, accion: 'editar', usuario_id: edicion.trainee.id }, 'Datos del trainee actualizados.')
    else void enviar({ ...campos, accion: 'convertir', usuario_id: edicion.trainee.id }, 'Cuenta convertida a practicante. Su historial se conservó.')
  }

  const trainee = edicion && edicion.modo !== 'alta' ? edicion.trainee : null
  const titulo = edicion?.modo === 'alta' ? 'Crear cuenta de trainee' : edicion?.modo === 'editar' ? 'Editar trainee' : 'Convertir a practicante'
  const textoBoton = edicion?.modo === 'alta' ? 'Crear cuenta' : edicion?.modo === 'editar' ? 'Guardar cambios' : 'Confirmar conversión'

  return <section className="space-y-3 rounded-2xl border border-border bg-card p-4">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-2"><GraduationCap size={21} className="text-violet-400" /><h2 className="text-base font-semibold">Trainees de la división</h2></div>
      <button type="button" className="inline-flex items-center gap-2 rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground" onClick={() => { setError(''); setEdicion({ modo: 'alta' }) }} disabled={guardando}><Plus size={17} /> Nuevo trainee</button>
    </header>
    <dialog
      ref={dialogo}
      aria-labelledby="trainee-dialogo-titulo"
      onCancel={(evento) => {
        evento.preventDefault()
        if (!guardando) { setEdicion(null); setError('') }
      }}
      className="fixed inset-0 m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-xl overflow-y-auto rounded-2xl border border-border bg-card p-0 text-foreground shadow-2xl backdrop:bg-black/60"
    >
    {edicion && <form key={edicion.modo === 'alta' ? 'alta' : `${edicion.modo}-${edicion.trainee.id}`} onSubmit={guardar} className="grid min-w-0 gap-4 p-4 sm:p-6">
      <h3 id="trainee-dialogo-titulo" className="text-lg font-semibold">{titulo}</h3>
      <div className="grid gap-3 sm:grid-cols-2">
      <label className="grid min-w-0 content-start gap-2 text-sm"><span>Nombre completo</span><input name="nombre" autoComplete="name" className={control} maxLength={150} defaultValue={trainee?.nombre ?? ''} required /></label>
      <label className="grid min-w-0 content-start gap-2 text-sm"><span>{edicion.modo === 'convertir' ? 'Correo oficial' : 'Correo'}</span><input type="email" name="correo" className={control} maxLength={150} defaultValue={trainee?.correo ?? ''} required /></label>
      {edicion.modo !== 'convertir' && <label className="grid min-w-0 content-start gap-2 text-sm"><span>Usuario</span><input name="usuario" autoComplete="username" className={control} maxLength={50} defaultValue={trainee?.usuario ?? ''} required /></label>}
      {edicion.modo === 'alta' && <label className="grid min-w-0 content-start gap-2 text-sm"><span>Contraseña (DNI o carnet de extranjería)</span><input type="password" autoComplete="new-password" name="password" inputMode="numeric" pattern="[0-9]{8,9}" maxLength={9} className={control} required /></label>}
      {edicion.modo === 'editar' && <label className="grid min-w-0 content-start gap-2 text-sm"><span>Nueva contraseña (opcional)</span><input type="password" autoComplete="new-password" name="password" className={control} maxLength={72} placeholder="Dejar vacío para conservar la actual" /></label>}
      {edicion.modo === 'convertir' && <label className="grid min-w-0 content-start gap-2 text-sm"><span>DNI o carnet de extranjería (contraseña inicial)</span><input type="password" name="dni" autoComplete="new-password" inputMode="numeric" pattern="[0-9]{8,9}" maxLength={9} className={control} required /></label>}
      {edicion.modo === 'editar' && <>
        <label className="grid min-w-0 content-start gap-2 text-sm"><span>Inicio</span><input type="date" name="trainee_inicio" className={control} defaultValue={trainee?.inicio ?? ''} required /></label>
        <label className="grid min-w-0 content-start gap-2 text-sm"><span>Vencimiento</span><input type="date" name="trainee_vence" className={control} defaultValue={trainee?.vencimiento ?? ''} required /></label>
      </>}
</div>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <footer className="flex flex-wrap justify-end gap-2 border-t border-border pt-3">
        <button type="button" className={boton} onClick={() => { setEdicion(null); setError('') }} disabled={guardando}>Cancelar</button>
        <button type="submit" className="rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50" disabled={guardando}>{guardando ? 'Guardando…' : textoBoton}</button>
      </footer>
    </form>}
    </dialog>
    {!edicion && error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    {aviso && <p role="status" className="text-sm text-emerald-400">{aviso}</p>}
    {filas === null ? !error && <p role="status" className="text-sm text-muted-foreground">Cargando trainees…</p>
      : filas.length === 0 ? !edicion && <p className="text-sm text-muted-foreground">Esta división aún no tiene trainees.</p>
        : <ul className="divide-y divide-border">{filas.map((fila) => <li key={fila.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
          <div className="min-w-0">
            <strong className="break-all text-sm">{fila.nombre || fila.correo}</strong>
            <p className="break-all text-xs text-muted-foreground">{fila.correo} · {fila.usuario}</p>
            <p className="text-xs text-muted-foreground">{!fila.activo ? 'De baja' : fila.vencido ? 'Acceso vencido' : 'Activo'} · Alta {fila.inicio} · Vencimiento {fila.vencimiento}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={boton} disabled={guardando} onClick={() => { setError(''); setEdicion({ modo: 'editar', trainee: fila }) }}>Editar</button>
            {usuario?.rol === 'admin' && Boolean(fila.activo) && Boolean(fila.sugerir_conversion) && <button type="button" className={boton} disabled={guardando} onClick={() => { setError(''); setEdicion({ modo: 'convertir', trainee: fila }) }}>Convertir a practicante</button>}
            {usuario?.rol === 'admin' && <button type="button" className={boton + ' text-destructive'} disabled={guardando} onClick={() => {
              if (window.confirm('¿Eliminar definitivamente esta cuenta trainee? Se borrarán sus datos y registros; esta acción no se puede deshacer.')) void enviar({ accion: 'eliminar', usuario_id: fila.id }, 'Cuenta trainee eliminada.')
            }}>Eliminar</button>}
          </div>
        </li>)}</ul>}
  </section>
}
