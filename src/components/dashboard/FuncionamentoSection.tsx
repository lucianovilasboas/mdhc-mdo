"use client"

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip,
  ResponsiveContainer, Cell, LabelList,
} from "recharts"
import { PALETA_CORES } from "@/types"
import type { FuncionamentoProfile } from "@/types"

interface FuncionamentoSectionProps {
  data: FuncionamentoProfile
}

const NIVEIS = [
  { key: "nenhuma", label: "Nenhuma dificuldade", color: PALETA_CORES.verde },
  { key: "alguma", label: "Alguma dificuldade", color: PALETA_CORES.amarelo },
  { key: "muita", label: "Muita dificuldade", color: PALETA_CORES.laranja },
  { key: "naoConsegue", label: "Não consegue", color: PALETA_CORES.vermelho },
  { key: "nsNr", label: "Não sabe/NR", color: PALETA_CORES.bronze },
] as const

function CategoriasBars({ titulo, data }: { titulo: string; data: { label: string; count: number }[] }) {
  return (
    <div>
      <h4 className="text-sm font-medium mb-2">{titulo}</h4>
      <ResponsiveContainer width="100%" height={200}>
        <BarChart data={data}>
          <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
          <XAxis dataKey="label" tick={{ fontSize: 9 }} angle={-25} />
          <YAxis allowDecimals={false} />
          <Tooltip />
          <Bar dataKey="count" radius={[4, 4, 0, 0]}>
            {data.map((entry, i) => (
              <Cell key={entry.label} fill={NIVEIS[(i + 1) % NIVEIS.length].color} />
            ))}
            <LabelList dataKey="count" position="top" fontSize={11} className="fill-muted-foreground" />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

export function FuncionamentoSection({ data }: FuncionamentoSectionProps) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">Formas de Funcionamento e Participação no Cotidiano</CardTitle>
        <p className="text-sm text-muted-foreground">
          Bloco 5A — exclusivo do Formulário Parte 1 (a) · {data.totalRespostas} entrevista(s) com este bloco
        </p>
      </CardHeader>
      <CardContent className="space-y-8">
        <div>
          <h4 className="text-sm font-medium mb-3">Dificuldade para realizar atividades</h4>
          <div className="flex flex-wrap gap-4 mb-3">
            {NIVEIS.map((n) => (
              <span key={n.key} className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ backgroundColor: n.color }} />
                {n.label}
              </span>
            ))}
          </div>
          <ResponsiveContainer width="100%" height={Math.max(260, data.atividades.length * 46)}>
            <BarChart data={data.atividades} layout="vertical" margin={{ left: 0, right: 24 }}>
              <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
              <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11 }} />
              <YAxis type="category" dataKey="atividade" width={170} tick={{ fontSize: 11 }} />
              <Tooltip />
              {NIVEIS.map((n, i) => (
                <Bar
                  key={n.key}
                  dataKey={n.key}
                  name={n.label}
                  stackId="a"
                  fill={n.color}
                  radius={i === NIVEIS.length - 1 ? [0, 4, 4, 0] : undefined}
                />
              ))}
            </BarChart>
          </ResponsiveContainer>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <CategoriasBars titulo="5A-2 · Essas experiências" data={data.frequencia} />
          <CategoriasBars titulo="5A-3 · Principal causa das dificuldades" data={data.causaDificuldade} />
          <CategoriasBars titulo="5A-4 · Conta com algum apoio" data={data.contaApoio} />
          <CategoriasBars titulo="5A-4 · Tipos de apoio" data={data.tiposApoio} />
          <CategoriasBars titulo="5A-5 · Se considera pessoa com deficiência" data={data.consideraPcd} />
        </div>
      </CardContent>
    </Card>
  )
}
