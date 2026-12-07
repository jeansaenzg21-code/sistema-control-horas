'use client'

import { useAuth } from '@/lib/auth-context'
import { SettingsUsers } from './settings-users'
import { SettingsTrainees } from './settings-trainees'

export function SettingsUsuariosArea() {
  const { usuario } = useAuth()
  const areaId = usuario?.area_id

  if (areaId == null) {
    return (
      <div className="rounded-xl border border-border bg-card p-6 text-sm text-muted-foreground">
        No tienes una división asignada.
      </div>
    )
  }

  return <div className="space-y-4"><SettingsTrainees areaId={areaId} /><SettingsUsers areaId={areaId} /></div>
}
