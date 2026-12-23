"use client"

import { AlertTriangle, CheckCircle2 } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { ErrorCard, LoadingCard } from "@/components/dashboard/LoadingCard"
import { useOdkData } from "@/components/dashboard/useOdkData"
import { PALETA_CORES } from "@/types"
import type { InconsistencyGroup, InconsistencyType } from "@/types"

const TYPE_META: Record<InconsistencyType, { title: string; color: string }> = {
  label_entidade_desatualizado: { title: "Label da entidade desatualizado", color: PALETA_CORES.amarelo },
  municipio_fora_padrao: { title: "Município fora do padrão", color: PALETA_CORES.laranja },
  municipio_ausente: { title: "Município não informado", color: PALETA_CORES.vermelho },
  entidade_sem_submissao: { title: "Entidade sem submissão vinculada", color: PALETA_CORES.roxo },
  parte2_sem_vinculo: { title: "Parte 2 sem vínculo com município", color: PALETA_CORES.teal },
}

function GroupCard({ group }: { group: InconsistencyGroup }) {
  const meta = TYPE_META[group.type]
  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="space-y-1">
            <CardTitle className="flex items-center gap-2 text-base">
              <AlertTriangle className="h-4 w-4 shrink-0" style={{ color: meta.color }} aria-hidden />
              {meta.title}
            </CardTitle>
            <CardDescription>
              {group.projectName}
              {group.formId ? ` · ${group.formId}` : ""}
              {group.field ? ` · campo ${group.field}` : ""}
            </CardDescription>
          </div>
          <Badge variant="outline">{group.count} {group.count === 1 ? "registro" : "registros"}</Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
          {group.foundValue !== undefined && (
            <span>
              Encontrado: <code className="rounded bg-muted px-1.5 py-0.5">{group.foundValue}</code>
            </span>
          )}
          {group.expectedValue !== undefined && (
            <span>
              Esperado: <code className="rounded bg-muted px-1.5 py-0.5">{group.expectedValue}</code>
            </span>
          )}
        </div>

        <div className="rounded-md border border-dashed p-3 text-sm">
          <p className="font-medium">Sugestão de correção segura</p>
          <p className="mt-1 text-muted-foreground">{group.suggestion}</p>
        </div>

        <details className="text-sm">
          <summary className="cursor-pointer font-medium text-muted-foreground hover:text-foreground">
            Ver registros afetados ({group.count})
          </summary>
          <ul className="mt-2 max-h-64 space-y-1 overflow-y-auto rounded-md border p-2 text-xs">
            {group.records.map((r, i) => (
              <li key={`${r.id}-${i}`} className="flex flex-wrap gap-x-2 border-b pb-1 last:border-0">
                {r.name && <span className="font-medium">{r.name}</span>}
                <span className="text-muted-foreground">{r.id}</span>
                {r.createdAt && <span className="text-muted-foreground">({r.createdAt})</span>}
              </li>
            ))}
          </ul>
        </details>
      </CardContent>
    </Card>
  )
}

function ExperimentalWarning() {
  return (
    <Card className="border-amber-500/60 bg-amber-50/70 dark:bg-amber-950/20">
      <CardContent className="flex gap-3 p-4 text-sm">
        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" aria-hidden />
        <div className="space-y-1">
          <p className="font-semibold">Experimental</p>
          <p className="text-muted-foreground">
            Esta aba está em fase experimental e destinada apenas a reportar possíveis erros e
            inconsistências nos dados. Não faça alterações nos formulários nem nos registros com
            base nestas informações. A aba será liberada após ser corrigida e testada; até lá, não
            realize nenhuma alteração nos formulários.
          </p>
        </div>
      </CardContent>
    </Card>
  )
}

export function InconsistenciesTab({ projectId }: { projectId?: number }) {
  const { data, loading, error, recarregar } = useOdkData<InconsistencyGroup[]>("inconsistencias", projectId)

  if (error && !data) {
    return (
      <ErrorCard
        message={error}
        onRetry={recarregar}
        label="Não foi possível carregar as inconsistências dos dados"
      />
    )
  }
  if (loading && !data) return <LoadingCard label="Verificando inconsistências dos dados..." />

  const groups = data ?? []
  const totalRegistros = groups.reduce((acc, g) => acc + g.count, 0)

  if (groups.length === 0) {
    return (
      <div className="space-y-4">
        <ExperimentalWarning />
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-12 text-center">
            <CheckCircle2 className="h-8 w-8" style={{ color: PALETA_CORES.verde }} aria-hidden />
            <div>
              <p className="font-medium">Nenhuma inconsistência encontrada</p>
              <p className="mt-1 text-sm text-muted-foreground">
                Os dados atuais estão padronizados e os vínculos entre formulários e entidades estão coerentes.
              </p>
            </div>
          </CardContent>
        </Card>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Inconsistências nos dados</CardTitle>
          <CardDescription>
            {groups.length} {groups.length === 1 ? "grupo" : "grupos"} com {totalRegistros}{" "}
            {totalRegistros === 1 ? "registro afetado" : "registros afetados"}. O dashboard é somente
            leitura: as sugestões indicam como corrigir com segurança no ODK Central.
          </CardDescription>
        </CardHeader>
      </Card>
      <ExperimentalWarning />
      {groups.map((g) => (
        <GroupCard key={g.id} group={g} />
      ))}
    </div>
  )
}
