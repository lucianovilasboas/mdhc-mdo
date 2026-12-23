import {
  queryOData, getEntities, getAllSubmissions,
  fetchActiveProjects, fetchProjectFormIds, getParte1FormIds, isParte1FormId,
  ActiveProject,
} from "./odk"
import { getCached, setCache } from "./cache"
import { log } from "./logger"
import { RIGHTS_FIELDS } from "@/types"
import type {
  TimelinePoint, CityStat, AgentStat, DemographicProfile,
  RightsIndicator, MultiSelectIndicator, MultiSelectItem,
  CityMultiSelectEntry, CityRightsEntry, MapPoint,
  FuncionamentoItem, FuncionamentoProfile,
  InconsistencyGroup, InconsistencyType, CorrectionStatus,
} from "@/types"

/* ------------------------------------------------------------------ */
/* Labels                                                              */
/* ------------------------------------------------------------------ */

const LABEL_MAP: Record<string, Record<string, string>> = {
  genero: {
    masculino: "Masculino", feminino: "Feminino",
    outro: "Outro", nao_binario: "Não binário", "ns_nr": "Não sabe/Não respondeu",
  },
  cor_etnia: {
    branca: "Branca", preta: "Preta", parda: "Parda",
    amarela: "Amarela", indígena: "Indígena", indigena: "Indígena",
    "ns_nr": "Não sabe",
  },
  escolaridade: {
    analfabeto: "Analfabeto", nao_alfabetizado: "Não alfabetizado",
    fundamental_incompleto: "Fund. Incompleto",
    fundamental_completo: "Fund. Completo", medio_incompleto: "Médio Incompleto",
    medio_completo: "Médio Completo", superior_incompleto: "Superior Incompleto",
    superior_completo: "Superior Completo", pos_graduacao_incompleta: "Pós incompleta",
    pos_graduacao_completa: "Pós completa", "ns_nr": "Não sabe",
  },
  avaliacao_saude: {
    muito_boa: "Muito Boa", boa: "Boa", regular: "Regular",
    ruim: "Ruim", muito_ruim: "Muito Ruim", "ns_nr": "Não sabe",
  },
  renda: {
    nenhuma: "Nenhuma", sem_renda: "Sem renda",
    um_sm: "Até 1 SM", ate_meio_sm: "Até meio SM",
    acima_um_ate_dois_sm: "1 a 2 SM", acima_dois_ate_quatro_sm: "2 a 4 SM",
    acima_quatro_sm: "Acima de 4 SM", "ns_nr": "Não sabe",
  },
}

function label(category: string, key: string) {
  return LABEL_MAP[category]?.[key] ?? key
}

/* ------------------------------------------------------------------ */
/* Normalização de município                                           */
/* ------------------------------------------------------------------ */

/** Chave de comparação: sem acentos, minúscula e sem espaços duplicados. */
function chaveMunicipio(nome: string): string {
  return nome
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ")
}

/**
 * Variantes digitadas manualmente no campo "outro município" que devem ser
 * consolidadas em um único nome canônico (evita fragmentação nos gráficos).
 */
const MUNICIPIO_CORRECOES: Record<string, string> = {
  invinhema: "Ivinhema",
  "frei": "Frei Miguelinho",
  "frei miguelinho": "Frei Miguelinho",
  "cumaru pernambuco": "Cumaru",
  "vitoria de santo antao": "Vitória de Santo Antão",
}

/** Corrige typos/acentos/caixa conhecidos nos nomes de município vindos do ODK. */
export function normalizarMunicipio(nome: string): string {
  const bruto = nome.trim()
  if (!bruto) return bruto
  return MUNICIPIO_CORRECOES[chaveMunicipio(bruto)] ?? bruto
}

interface OdkEntityLabel {
  uuid: string
  currentVersion?: { label?: string } | null
}

/**
 * Lê o label da entidade apenas para vínculo/auditoria.
 * O município exibido nos gráficos vem sempre do formulário (Parte 1).
 */
function partesDoLabelEntidade(e: OdkEntityLabel) {
  const label = e.currentVersion?.label ?? ""
  const [nome = "", afterPipe = ""] = label.split("|")
  const slash = afterPipe.match(/\/([a-z]{2,3})$/i)
  const semUf = slash ? afterPipe.slice(0, slash.index) : afterPipe
  const dash = semUf.lastIndexOf("-")
  const refUuid = label.match(/uuid:([0-9a-f-]+)\s*$/i)?.[1]
  return {
    nome: nome.trim(),
    cidade: dash >= 0 ? semUf.slice(dash + 1).trim() : "",
    uf: (slash?.[1] ?? "").toUpperCase(),
    refUuid,
  }
}

function idSemPrefixo(id: string | undefined): string {
  return (id ?? "").replace(/^uuid:/, "")
}

function cidadeDaSubmissao(v: SubmissionRow): { cidade: string; uf: string } | null {
  const raw = v.preliminar?.municipio_nome?.trim() || v.preliminar?.municipio_outro?.trim() || ""
  if (!raw) return null
  return { cidade: normalizarMunicipio(raw), uf: (v.preliminar?.uf ?? "").toUpperCase() }
}

/* ------------------------------------------------------------------ */
/* Tipos das submissões OData                                          */
/* ------------------------------------------------------------------ */

interface SubmissionRow {
  preliminar?: {
    auto_id?: string
    nome_agente?: string
    municipio?: string
    municipio_nome?: string
    municipio_outro?: string
    uf?: string
    bairro?: string
    nome_pessoa_idosa?: string
    pessoa_idosa?: string
    localizacao?: {
      coordinates?: number[]
      properties?: { accuracy?: number }
    }
  }
  entrevista?: Record<string, unknown>
  meta?: { instanceID?: string; entity?: { label?: string } }
  __system?: { submissionDate?: string; submitterName?: string; submitterId?: string }
  __id?: string
}

interface SocioDemo {
  idade?: number
  genero?: string
  cor_etnia?: string
  escolaridade?: string
}

interface TrabalhoRenda {
  renda_familiar_mensal?: string
  renda_individual_mensal?: string
}

interface CondicaoSaude {
  avaliacao_saude?: string
}

function socioDemo(v: SubmissionRow): SocioDemo | undefined {
  const s = v.entrevista?.aspectos_sociodemograficos
  return s as SocioDemo | undefined
}

function trabalhoRenda(v: SubmissionRow): TrabalhoRenda | undefined {
  const t = v.entrevista?.trabalho_renda
  return t as TrabalhoRenda | undefined
}

function condicaoSaude(v: SubmissionRow): CondicaoSaude | undefined {
  const c = v.entrevista?.condicao_geral_saude
  return c as CondicaoSaude | undefined
}

/* ------------------------------------------------------------------ */
/* Projetos                                                            */
/* ------------------------------------------------------------------ */

async function getProjects(projectId?: number): Promise<ActiveProject[]> {
  const all = await fetchActiveProjects()
  return projectId
    ? all.filter((p) => p.id === projectId)
    : all
}

/* ------------------------------------------------------------------ */
/* KPIs                                                                */
/* ------------------------------------------------------------------ */

export async function getKPIs(projectId?: number) {
  const projects = await getProjects(projectId)
  let totalIdosos = 0
  let totalParte1 = 0
  let totalParte2 = 0
  let totalAgents = 0
  let lastSubmissionDate: string | null = null
  const citySet = new Set<string>()
  const perProject: Record<number, { submissions: number; parte1: number; parte2: number; agents: number; idosos: number }> = {}

  for (const p of projects) {
    try {
      const formIds = await fetchProjectFormIds(p.id)
      const parte1Ids = formIds.filter(isParte1FormId)
      const hasParte2 = formIds.includes("form_parte_2")

      const [p1RowsList, p2, agents, idosos] = await Promise.all([
        Promise.all(
          parte1Ids.map((fid) =>
            getAllSubmissions(p.id, fid).catch(() => [] as unknown[]) as Promise<SubmissionRow[]>
          )
        ),
        hasParte2
          ? queryOData(p.id, "form_parte_2", 1).catch(() => ({ "@odata.count": 0, value: [] as unknown[] }))
          : Promise.resolve({ "@odata.count": 0, value: [] as unknown[] }),
        getEntities(p.id, "Agentes").catch(() => []),
        getEntities(p.id, "pessoas_idosas").catch(() => []),
      ])
      const c1 = p1RowsList.reduce((acc, rows) => acc + rows.length, 0)
      const c2 = p2["@odata.count"] ?? 0
      const agentCount = agents.length
      const idosoCount = idosos.length || c1
      totalParte1 += c1
      totalParte2 += c2
      totalIdosos += idosoCount
      totalAgents += agentCount
      perProject[p.id] = { submissions: c1 + c2, parte1: c1, parte2: c2, agents: agentCount, idosos: idosoCount }

      for (const rows of p1RowsList) {
        for (const v of rows) {
          const c = cidadeDaSubmissao(v)
          if (c) citySet.add(`${p.id}:${c.cidade}`)
          const sd = v.__system?.submissionDate
          if (sd && (!lastSubmissionDate || sd > lastSubmissionDate)) lastSubmissionDate = sd
        }
      }
      const sd2 = (p2.value as SubmissionRow[] | undefined)?.[0]?.__system?.submissionDate
      if (sd2 && (!lastSubmissionDate || sd2 > lastSubmissionDate)) lastSubmissionDate = sd2
    } catch {
      perProject[p.id] = { submissions: 0, parte1: 0, parte2: 0, agents: 0, idosos: 0 }
    }
  }

  log("stats", "getKPIs", { projects: projects.length, totalIdosos, totalParte1, totalParte2, totalAgents, lastSubmissionDate, cities: citySet.size })

  return {
    totalIdosos,
    totalSubmissions: totalParte1 + totalParte2,
    totalParte1,
    totalParte2,
    totalProjects: projects.length,
    totalCities: citySet.size,
    totalAgents,
    lastSubmissionDate,
    perProject,
  }
}

/* ------------------------------------------------------------------ */
/* Timeline                                                            */
/* ------------------------------------------------------------------ */

const TIMELINE_CACHE_TTL = 5 * 60 * 1000

export async function getSubmissionsTimeline(projectId?: number, city?: string): Promise<TimelinePoint[]> {
  const cacheKey = `timeline:${projectId ?? "all"}:${city ?? "all"}`
  const cached = getCached(cacheKey)
  if (cached) return cached as TimelinePoint[]

  const projects = await getProjects(projectId)
  const daily: Record<string, TimelinePoint> = {}
  const filterCity = city ? normalizarMunicipio(city) : ""

  for (const p of projects) {
    let cityLookup: Record<string, { cidade: string; uf: string }> | null = null
    if (filterCity) {
      try {
        cityLookup = await buildCityLookup(p.id)
      } catch {
        cityLookup = {}
      }
    }

    const forms = await fetchProjectFormIds(p.id)
    for (const form of forms) {
      const isParte1 = isParte1FormId(form)
      if (!isParte1 && form !== "form_parte_2") continue
      try {
        const values = await getAllSubmissions(p.id, form) as SubmissionRow[]
        for (const v of values) {
          if (filterCity) {
            const submissionCity = isParte1
              ? (cidadeDaSubmissao(v)?.cidade ?? "")
              : (cityLookup?.[v.preliminar?.pessoa_idosa ?? ""]?.cidade ?? "")
            if (chaveMunicipio(submissionCity) !== chaveMunicipio(filterCity)) continue
          }
          const date = v.__system?.submissionDate
          if (!date) continue
          const day = date.slice(0, 10)
          if (!daily[day]) {
            daily[day] = { date: day, parte1: 0, parte2: 0, total: 0 }
          }
          if (isParte1) daily[day].parte1++
          else daily[day].parte2++
          daily[day].total++
        }
      } catch {
        /* skip */
      }
    }
  }

  const result = Object.values(daily).sort((a, b) => a.date.localeCompare(b.date))
  setCache(cacheKey, result, TIMELINE_CACHE_TTL)
  return result
}

/* ------------------------------------------------------------------ */
/* Municípios                                                          */
/* ------------------------------------------------------------------ */

export async function getCityStats(projectId?: number): Promise<CityStat[]> {
  const projects = await getProjects(projectId)
  const stats: Record<string, CityStat> = {}

  for (const p of projects) {
    try {
      const parte1Ids = await getParte1FormIds(p.id)
      const cityCount: Record<string, { count: number; uf: string }> = {}
      for (const fid of parte1Ids) {
        const values = await getAllSubmissions(p.id, fid).catch(() => [] as unknown[]) as SubmissionRow[]
        for (const v of values) {
          const c = cidadeDaSubmissao(v)
          if (!c) continue
          if (!cityCount[c.cidade]) cityCount[c.cidade] = { count: 0, uf: c.uf }
          cityCount[c.cidade].count++
        }
      }
      for (const [city, info] of Object.entries(cityCount)) {
        const key = `${p.id}-${city}`
        stats[key] = {
          projectId: p.id, projectName: p.name,
          city, uf: info.uf,
          submissions: info.count, agents: 0,
        }
      }
    } catch {
      /* skip */
    }
  }

  return Object.values(stats).sort((a, b) => b.submissions - a.submissions)
}

/* ------------------------------------------------------------------ */
/* Agentes                                                             */
/* ------------------------------------------------------------------ */

export async function getAgentRanking(projectId?: number): Promise<AgentStat[]> {
  const projects = await getProjects(projectId)
  const agentMap: Record<string, AgentStat> = {}

  // Build canonical name lookup from Agentes entities for each project
  const entityLookup: Record<number, Record<string, string>> = {}
  for (const p of projects) {
    try {
      const entities = await getEntities(p.id, "Agentes")
      const lookup: Record<string, string> = {}
      for (const e of entities) {
        const name = (e.currentVersion?.label as string | undefined)?.split(" - ")[0]?.trim()
        if (name) lookup[name.toLowerCase()] = name
      }
      entityLookup[p.id] = lookup
    } catch {
      entityLookup[p.id] = {}
    }
  }

  for (const p of projects) {
    const forms = await fetchProjectFormIds(p.id)
    for (const form of forms) {
      const isParte1 = isParte1FormId(form)
      if (!isParte1 && form !== "form_parte_2") continue
      try {
        const values = await getAllSubmissions(p.id, form) as SubmissionRow[]
        for (const v of values) {
          const rawName = v.preliminar?.nome_agente || v.__system?.submitterName || "desconhecido"
          const normalized = rawName.trim().toLowerCase()
          const canonicalName = entityLookup[p.id]?.[normalized] || rawName.trim()
          const city = normalizarMunicipio(v.preliminar?.municipio_nome ?? "")
          if (!agentMap[canonicalName]) {
            agentMap[canonicalName] = {
              name: canonicalName, projectId: p.id, projectName: p.name,
              city, submissions: 0, parte1: 0, parte2: 0,
              lastSubmission: v.__system?.submissionDate ?? "",
            }
          }
          agentMap[canonicalName].submissions++
          if (isParte1) agentMap[canonicalName].parte1++
          else agentMap[canonicalName].parte2++
          const sd = v.__system?.submissionDate
          if (sd && sd > agentMap[canonicalName].lastSubmission) agentMap[canonicalName].lastSubmission = sd
        }
      } catch {
        /* skip */
      }
    }
  }

  return Object.values(agentMap)
    .sort((a, b) => b.submissions - a.submissions)
}

/* ------------------------------------------------------------------ */
/* Perfil demográfico                                                  */
/* ------------------------------------------------------------------ */

/** Bloco 5A — presente apenas no Formulário Parte 1 (a). */
const FUNCIONAMENTO_ATIVIDADES = [
  { key: "formas_pergunta_a", atividade: "Enxergar" },
  { key: "formas_pergunta_b", atividade: "Ouvir" },
  { key: "formas_pergunta_c", atividade: "Andar ou subir degraus" },
  { key: "formas_pergunta_d", atividade: "Lembrar ou se concentrar" },
  { key: "formas_pergunta_e", atividade: "Se cuidar (banho, vestir-se)" },
  { key: "formas_pergunta_f", atividade: "Se comunicar" },
  { key: "formas_pergunta_g", atividade: "Resolver coisas do dia a dia" },
] as const

const FORMAS_COTIDIANO: Record<string, keyof Omit<FuncionamentoItem, "key" | "atividade" | "total">> = {
  "nenhuma-dificuldade": "nenhuma",
  "alguma-dificuldade": "alguma",
  "muita-dificuldade": "muita",
  "nao-consegue-de-modo-algum": "naoConsegue",
  "ns_nr": "nsNr",
}

const FUNCIONAMENTO_LABELS: Record<string, Record<string, string>> = {
  frequencia: {
    "sao-continuas": "São contínuas",
    "aparecem-em-alguns-periodos": "Aparecem em alguns períodos",
    "variam-bastante-ao-longo-do-tempo": "Variam bastante ao longo do tempo",
    "ns_nr": "Não sabe/não responde",
  },
  causa: {
    "condicoes-do-ambiente": "Condições do ambiente",
    "falta-de-apoio-ou-ajuda": "Falta de apoio ou ajuda",
    "atitudes-de-outras-pessoas": "Atitudes de outras pessoas",
    "condicoes-de-saude": "Condições de saúde",
    "combinacao-desses-fatores": "Combinação desses fatores",
    "ns_nr": "Não sabe/não responde",
  },
  contaApoio: {
    "sim": "Sim",
    "nao": "Não",
    "ja-possui-apoio-suficiente": "Já possui apoio suficiente",
    "ns_nr": "Não sabe/não responde",
  },
  tiposApoio: {
    "pessoas": "Pessoas",
    "servicos": "Serviços",
    "adaptacoes": "Adaptações",
  },
  pcd: {
    "sim": "Sim",
    "nao": "Não",
    "prefere-nao-responder": "Prefere não responder",
  },
}

interface FuncionamentoBlock {
  formas_pergunta_a?: string
  formas_pergunta_b?: string
  formas_pergunta_c?: string
  formas_pergunta_d?: string
  formas_pergunta_e?: string
  formas_pergunta_f?: string
  formas_pergunta_g?: string
  formas_experiencias_5a2?: string
  formas_experiencias_5a3?: string
  formas_experiencias_5a4?: string
  formas_experiencias_5a4_apoios?: string
  formas_experiencias_5a5?: string
}

function funcionamentoBloco(v: SubmissionRow): FuncionamentoBlock | undefined {
  return v.entrevista?.formas_funcionamento as FuncionamentoBlock | undefined
}

function contabilizarFuncionamento(
  bloco: FuncionamentoBlock,
  atividades: Record<string, Record<string, number>>,
  frequencia: Record<string, number>,
  causa: Record<string, number>,
  contaApoio: Record<string, number>,
  tiposApoio: Record<string, number>,
  pcd: Record<string, number>,
): boolean {
  for (const { key } of FUNCIONAMENTO_ATIVIDADES) {
    const grupo = FORMAS_COTIDIANO[bloco[key] ?? ""]
    if (grupo) atividades[key][grupo]++
  }
  if (bloco.formas_experiencias_5a2) frequencia[bloco.formas_experiencias_5a2] = (frequencia[bloco.formas_experiencias_5a2] || 0) + 1
  if (bloco.formas_experiencias_5a3) causa[bloco.formas_experiencias_5a3] = (causa[bloco.formas_experiencias_5a3] || 0) + 1
  if (bloco.formas_experiencias_5a4) contaApoio[bloco.formas_experiencias_5a4] = (contaApoio[bloco.formas_experiencias_5a4] || 0) + 1
  if (bloco.formas_experiencias_5a4_apoios) {
    for (const token of bloco.formas_experiencias_5a4_apoios.split(" ")) {
      const t = token.trim()
      if (t) tiposApoio[t] = (tiposApoio[t] || 0) + 1
    }
  }
  if (bloco.formas_experiencias_5a5) pcd[bloco.formas_experiencias_5a5] = (pcd[bloco.formas_experiencias_5a5] || 0) + 1
  return Object.keys(bloco).some((k) => bloco[k as keyof FuncionamentoBlock])
}

function montarFuncionamento(
  totalRespostas: number,
  atividades: Record<string, Record<string, number>>,
  frequencia: Record<string, number>,
  causa: Record<string, number>,
  contaApoio: Record<string, number>,
  tiposApoio: Record<string, number>,
  pcd: Record<string, number>,
): FuncionamentoProfile | undefined {
  if (totalRespostas === 0) return undefined
  const mapEntries = (
    counts: Record<string, number>,
    labels: Record<string, string>,
  ) => Object.entries(counts).map(([k, count]) => ({ label: labels[k] ?? k, count }))
  return {
    totalRespostas,
    atividades: FUNCIONAMENTO_ATIVIDADES.map(({ key, atividade }) => {
      const c = atividades[key]
      const total = Object.values(c).reduce((s, n) => s + n, 0)
      return { key, atividade, ...c, total } as FuncionamentoItem
    }),
    frequencia: mapEntries(frequencia, FUNCIONAMENTO_LABELS.frequencia),
    causaDificuldade: mapEntries(causa, FUNCIONAMENTO_LABELS.causa),
    contaApoio: mapEntries(contaApoio, FUNCIONAMENTO_LABELS.contaApoio),
    tiposApoio: mapEntries(tiposApoio, FUNCIONAMENTO_LABELS.tiposApoio),
    consideraPcd: mapEntries(pcd, FUNCIONAMENTO_LABELS.pcd),
  }
}

export async function getDemographics(projectId?: number): Promise<DemographicProfile> {
  const projects = await getProjects(projectId)
  const idade: Record<string, number> = { "60-69": 0, "70-79": 0, "80+": 0 }
  const genero: Record<string, number> = {}
  const cor_etnia: Record<string, number> = {}
  const escolaridade: Record<string, number> = {}
  const renda: Record<string, number> = {}
  const rendaFamiliar: Record<string, number> = {}
  const avaliacao_saude: Record<string, number> = {}

  const funcAtividades: Record<string, Record<string, number>> = {}
  for (const { key } of FUNCIONAMENTO_ATIVIDADES) {
    funcAtividades[key] = { nenhuma: 0, alguma: 0, muita: 0, naoConsegue: 0, nsNr: 0 }
  }
  const funcFrequencia: Record<string, number> = {}
  const funcCausa: Record<string, number> = {}
  const funcContaApoio: Record<string, number> = {}
  const funcTiposApoio: Record<string, number> = {}
  const funcPcd: Record<string, number> = {}
  let funcTotal = 0

  for (const p of projects) {
    const parte1Ids = await getParte1FormIds(p.id)
    for (const formId of parte1Ids) {
      try {
        const values = await getAllSubmissions(p.id, formId) as SubmissionRow[]
        for (const v of values) {
          const s = socioDemo(v)
          if (s?.idade) {
            if (s.idade < 70) idade["60-69"]++
            else if (s.idade < 80) idade["70-79"]++
            else idade["80+"]++
          }
          if (s?.genero) genero[s.genero] = (genero[s.genero] || 0) + 1
          if (s?.cor_etnia) cor_etnia[s.cor_etnia] = (cor_etnia[s.cor_etnia] || 0) + 1
          if (s?.escolaridade) escolaridade[s.escolaridade] = (escolaridade[s.escolaridade] || 0) + 1

          const tr = trabalhoRenda(v)
          if (tr?.renda_individual_mensal) renda[tr.renda_individual_mensal] = (renda[tr.renda_individual_mensal] || 0) + 1
          if (tr?.renda_familiar_mensal) rendaFamiliar[tr.renda_familiar_mensal] = (rendaFamiliar[tr.renda_familiar_mensal] || 0) + 1

          const cs = condicaoSaude(v)
          if (cs?.avaliacao_saude) avaliacao_saude[cs.avaliacao_saude] = (avaliacao_saude[cs.avaliacao_saude] || 0) + 1

          const ff = funcionamentoBloco(v)
          if (ff && contabilizarFuncionamento(ff, funcAtividades, funcFrequencia, funcCausa, funcContaApoio, funcTiposApoio, funcPcd)) {
            funcTotal++
          }
        }
      } catch {
        /* skip */
      }
    }
  }

  return {
    idade: Object.entries(idade).map(([faixa, count]) => ({ faixa, count })),
    genero: Object.entries(genero).map(([k, count]) => ({ label: label("genero", k), count })),
    cor_etnia: Object.entries(cor_etnia).map(([k, count]) => ({ label: label("cor_etnia", k), count })),
    escolaridade: Object.entries(escolaridade).map(([k, count]) => ({ label: label("escolaridade", k), count })),
    renda: Object.entries(renda).map(([k, count]) => ({ label: label("renda", k), count })),
    rendaFamiliar: Object.entries(rendaFamiliar).map(([k, count]) => ({ label: label("renda", k), count })),
    avaliacao_saude: Object.entries(avaliacao_saude).map(([k, count]) => ({ label: label("avaliacao_saude", k), count })),
    funcionamento: montarFuncionamento(
      funcTotal, funcAtividades, funcFrequencia, funcCausa,
      funcContaApoio, funcTiposApoio, funcPcd,
    ),
  }
}

/* ------------------------------------------------------------------ */
/* Direitos (Parte 2)                                                  */
/* ------------------------------------------------------------------ */

type RightsTotals = Record<string, { sim: number; nao: number; total: number }>

function computeRights(values: SubmissionRow[], fields: readonly { key: string; name: string }[]): RightsTotals {
  const rights: RightsTotals = {}
  for (const f of fields) {
    rights[f.key] = { sim: 0, nao: 0, total: 0 }
  }
  for (const v of values) {
    const e = v.entrevista
    if (!e) continue
    for (const f of fields) {
      const val = e[f.key]
      if (val === "sim") rights[f.key].sim++
      else if (val === "nao") rights[f.key].nao++
      rights[f.key].total++
    }
  }
  return rights
}

function rightsFromTotals(totals: RightsTotals, fields: readonly { key: string; name: string }[]): RightsIndicator[] {
  return fields.map((f) => ({
    ...f,
    ...totals[f.key],
    percentual: totals[f.key].total > 0
      ? Math.round((totals[f.key].sim / totals[f.key].total) * 100)
      : 0,
  }))
}

export async function getRightsIndicators(projectId?: number): Promise<RightsIndicator[]> {
  const projects = await getProjects(projectId)
  const rights: RightsTotals = {}
  for (const f of RIGHTS_FIELDS) {
    rights[f.key] = { sim: 0, nao: 0, total: 0 }
  }

  for (const p of projects) {
    try {
      const values = await getAllSubmissions(p.id, "form_parte_2") as SubmissionRow[]
      const pr = computeRights(values, RIGHTS_FIELDS)
      for (const f of RIGHTS_FIELDS) {
        rights[f.key].sim += pr[f.key].sim
        rights[f.key].nao += pr[f.key].nao
        rights[f.key].total += pr[f.key].total
      }
    } catch {
      /* skip */
    }
  }

  return rightsFromTotals(rights, RIGHTS_FIELDS)
}

/* ------------------------------------------------------------------ */
/* Multi-select (desdobramentos)                                       */
/* ------------------------------------------------------------------ */

const MULTI_SELECT_FIELDS = [
  {
    key: "violencia",
    name: "Qual tipo de violência?",
    gateKey: "sofreu_violencia",
    gateName: "Sofreu violência",
    items: [
      { key: "fisica", label: "Violência física" },
      { key: "sexual", label: "Violência sexual" },
      { key: "psicologica", label: "Violência psicológica" },
      { key: "patrimonial_financeira", label: "Violência patrimonial, abuso financeiro ou material" },
      { key: "discriminacao", label: "Discriminação" },
      { key: "negligencia", label: "Negligência" },
      { key: "abandono", label: "Abandono" },
      { key: "institucional", label: "Violência institucional" },
    ],
  },
  {
    key: "educacao_tipos",
    name: "Dificuldade de acesso à educação",
    gateKey: "dificuldade_educacao",
    gateName: "Dificuldade acesso à educação",
    items: [
      { key: "permanencia", label: "Permanência" },
      { key: "acesso", label: "Acesso" },
      { key: "locomocao", label: "Locomoção" },
    ],
  },
  {
    key: "reuniao_tipos",
    name: "Dificuldade de reunião/manifestação",
    gateKey: "impedido_reuniao_manifestacao",
    gateName: "Impedido de reunião/manifestação",
    items: [
      { key: "politico", label: "Político" },
      { key: "sindical", label: "Sindical" },
      { key: "civico", label: "Cívico" },
      { key: "social", label: "Social" },
      { key: "esportivo", label: "Esportivo" },
      { key: "outros", label: "Outro" },
    ],
  },
  {
    key: "dificuldade_cuidados_tipos",
    name: "Dificuldade com cuidados",
    gateKey: "dificuldade_cuidados",
    gateName: "Dificuldade com cuidados",
    items: [
      { key: "saude", label: "Saúde" },
      { key: "assistencia_social", label: "Assistência social" },
      { key: "seguranca", label: "Segurança" },
      { key: "alimentacao", label: "Alimentação" },
      { key: "agua", label: "Água" },
      { key: "vestuario", label: "Vestuário" },
      { key: "habitacao", label: "Habitação" },
    ],
  },
]

type MultiTotals = Record<string, { gateSim: number; items: Record<string, number> }>

function newMultiSelectTotals(): MultiTotals {
  const totals: MultiTotals = {}
  for (const f of MULTI_SELECT_FIELDS) {
    const items: Record<string, number> = {}
    for (const it of f.items) items[it.key] = 0
    totals[f.key] = { gateSim: 0, items }
  }
  return totals
}

function accumulateMultiSelect(values: SubmissionRow[], totals: MultiTotals): void {
  for (const v of values) {
    const e = v.entrevista
    if (!e) continue
    for (const f of MULTI_SELECT_FIELDS) {
      if (e[f.gateKey] === "sim") totals[f.key].gateSim++
      const raw = e[f.key]
      if (typeof raw !== "string" || raw === "") continue
      for (const token of raw.split(" ")) {
        const t = token.trim()
        if (t && totals[f.key].items[t] !== undefined) totals[f.key].items[t]++
      }
    }
  }
}

function multiSelectFromTotals(totals: MultiTotals): MultiSelectIndicator[] {
  return MULTI_SELECT_FIELDS.map((f) => ({
    key: f.key,
    name: f.name,
    gateKey: f.gateKey,
    gateName: f.gateName,
    gateSim: totals[f.key].gateSim,
    items: f.items.map((it): MultiSelectItem => {
      const count = totals[f.key].items[it.key]
      return {
        key: it.key,
        label: it.label,
        count,
        percentual: totals[f.key].gateSim > 0
          ? Math.round((count / totals[f.key].gateSim) * 100)
          : 0,
      }
    }),
  }))
}

export async function getMultiSelectIndicators(projectId?: number): Promise<MultiSelectIndicator[]> {
  const projects = await getProjects(projectId)
  const totals = newMultiSelectTotals()

  for (const p of projects) {
    try {
      const values = await getAllSubmissions(p.id, "form_parte_2") as SubmissionRow[]
      accumulateMultiSelect(values, totals)
    } catch {
      /* skip */
    }
  }

  return multiSelectFromTotals(totals)
}

/* ------------------------------------------------------------------ */
/* Direitos e multi-select por município                               */
/* ------------------------------------------------------------------ */

interface CityAccumulator {
  city: string
  projectName: string
  projectId: number
  totals: MultiTotals
}

interface CityRightsAccumulator {
  city: string
  projectName: string
  projectId: number
  totals: RightsTotals
}

async function carregarParte1(projectId: number): Promise<{ formId: string; valores: SubmissionRow[] }[]> {
  const ids = await getParte1FormIds(projectId)
  const out: { formId: string; valores: SubmissionRow[] }[] = []
  for (const formId of ids) {
    const valores = await getAllSubmissions(projectId, formId).catch(() => [] as unknown[]) as SubmissionRow[]
    out.push({ formId, valores })
  }
  return out
}

/** Vínculo entidade (pessoa idosa) -> município da submissão da Parte 1. */
async function buildCityLookup(projectId: number): Promise<Record<string, { cidade: string; uf: string }>> {
  try {
    const parte1 = await carregarParte1(projectId)
    const porSubmissao: Record<string, { cidade: string; uf: string }> = {}
    for (const { valores } of parte1) {
      for (const v of valores) {
        const c = cidadeDaSubmissao(v)
        if (!c) continue
        for (const id of [v.__id, v.meta?.instanceID, v.preliminar?.auto_id]) {
          const key = idSemPrefixo(id)
          if (key) porSubmissao[key] = c
        }
      }
    }
    const entities = await getEntities(projectId, "pessoas_idosas").catch(() => [])
    const lookup: Record<string, { cidade: string; uf: string }> = {}
    for (const e of entities) {
      const ref = partesDoLabelEntidade(e).refUuid
      const c = ref ? porSubmissao[ref] : undefined
      if (c) lookup[e.uuid] = c
    }
    return lookup
  } catch {
    return {}
  }
}

export async function getMultiSelectIndicatorsByCity(projectId?: number): Promise<CityMultiSelectEntry[]> {
  const projects = await getProjects(projectId)
  const cityMap: Record<string, CityAccumulator> = {}

  for (const p of projects) {
    try {
      const cityLookup = await buildCityLookup(p.id)

      const values = await getAllSubmissions(p.id, "form_parte_2") as SubmissionRow[]
      for (const v of values) {
        const uuid = v.preliminar?.pessoa_idosa
        if (!uuid) continue
        const c = cityLookup[uuid]
        if (!c) continue
        const key = `${p.id}-${c.cidade}`
        if (!cityMap[key]) {
          cityMap[key] = { city: c.cidade, projectName: p.name, projectId: p.id, totals: newMultiSelectTotals() }
        }
        accumulateMultiSelect([v], cityMap[key].totals)
      }
    } catch {
      /* skip */
    }
  }

  return Object.values(cityMap).map((entry) => ({
    city: entry.city,
    projectName: entry.projectName,
    projectId: entry.projectId,
    indicators: multiSelectFromTotals(entry.totals),
  }))
}

export async function getRightsIndicatorsByCity(projectId?: number): Promise<CityRightsEntry[]> {
  const projects = await getProjects(projectId)
  const cityMap: Record<string, CityRightsAccumulator> = {}

  for (const p of projects) {
    try {
      const cityLookup = await buildCityLookup(p.id)

      const values = await getAllSubmissions(p.id, "form_parte_2") as SubmissionRow[]
      for (const v of values) {
        const uuid = v.preliminar?.pessoa_idosa
        if (!uuid) continue
        const c = cityLookup[uuid]
        if (!c) continue
        const key = `${p.id}-${c.cidade}`
        if (!cityMap[key]) {
          const totals: RightsTotals = {}
          for (const f of RIGHTS_FIELDS) {
            totals[f.key] = { sim: 0, nao: 0, total: 0 }
          }
          cityMap[key] = { city: c.cidade, projectName: p.name, projectId: p.id, totals }
        }
        const pr = computeRights([v], RIGHTS_FIELDS)
        for (const f of RIGHTS_FIELDS) {
          cityMap[key].totals[f.key].sim += pr[f.key].sim
          cityMap[key].totals[f.key].nao += pr[f.key].nao
          cityMap[key].totals[f.key].total += pr[f.key].total
        }
      }
    } catch {
      /* skip */
    }
  }

  const result = Object.values(cityMap).map((entry) => ({
    city: entry.city,
    projectName: entry.projectName,
    projectId: entry.projectId,
    indicators: rightsFromTotals(entry.totals, RIGHTS_FIELDS),
  }))

  log("stats", "getRightsIndicatorsByCity", { cities: result.map(r => `${r.city}(${r.indicators.reduce((s, i) => s + i.sim, 0)})`) })

  return result
}

/* ------------------------------------------------------------------ */
/* Mapa de pontos (localização das pessoas idosas)                     */
/* ------------------------------------------------------------------ */

const MAP_POINTS_TTL = 10 * 60 * 1000

/**
 * Pontos geográficos por submissão com localização preenchida.
 * Só entram registros cujo formulário capturou coordenadas (sem viés de cidade).
 */
export async function getMapPoints(projectId?: number): Promise<MapPoint[]> {
  const cacheKey = `map-points:${projectId ?? "all"}`
  const cached = getCached(cacheKey)
  if (cached) return cached as MapPoint[]

  const projects = await getProjects(projectId)
  const points: MapPoint[] = []

  for (const p of projects) {
    let cityLookup: Record<string, { cidade: string; uf: string }> = {}
    try {
      cityLookup = await buildCityLookup(p.id)
    } catch {
      cityLookup = {}
    }

    const formIds = await fetchProjectFormIds(p.id)
    const mapForms: { form: "parte1" | "parte2"; formId: string }[] = []
    for (const fid of formIds) {
      if (isParte1FormId(fid)) mapForms.push({ form: "parte1", formId: fid })
      else if (fid === "form_parte_2") mapForms.push({ form: "parte2", formId: fid })
    }

    for (const { form, formId } of mapForms) {
      try {
        const count = await queryOData(p.id, formId, 1).catch(() => ({ "@odata.count": 0 }))
        if (!count["@odata.count"]) continue
        const values = await getAllSubmissions(p.id, formId) as SubmissionRow[]
        for (const v of values) {
          const coords = v.preliminar?.localizacao?.coordinates
          if (!coords || coords.length < 2) continue
          const lon = coords[0]
          const lat = coords[1]
          if (typeof lon !== "number" || typeof lat !== "number" || !Number.isFinite(lat) || !Number.isFinite(lon)) continue

          let cidade = ""
          let uf = ""
          if (form === "parte1") {
            const c = cidadeDaSubmissao(v)
            cidade = c?.cidade ?? ""
            uf = c?.uf ?? ""
          } else {
            const c = cityLookup[v.preliminar?.pessoa_idosa ?? ""]
            cidade = c?.cidade ?? ""
            uf = c?.uf ?? ""
          }

          points.push({
            lat: Number(lat.toFixed(5)),
            lon: Number(lon.toFixed(5)),
            accuracy: Math.round(v.preliminar?.localizacao?.properties?.accuracy ?? 0),
            cidade,
            uf,
            bairro: (v.preliminar?.bairro ?? "").trim(),
            projectId: p.id,
            projectName: p.name,
            form,
            data: v.__system?.submissionDate?.slice(0, 10) ?? "",
          })
        }
      } catch {
        /* skip */
      }
    }
  }

  setCache(cacheKey, points, MAP_POINTS_TTL)
  log("stats", "getMapPoints", { projects: projects.length, points: points.length })
  return points
}

/* ------------------------------------------------------------------ */
/* Inconsistências nos dados (auditoria)                               */
/* ------------------------------------------------------------------ */

function statusFormulario(bruto: string | undefined): CorrectionStatus {
  if (!bruto || !bruto.trim()) return "ausente"
  return bruto === normalizarMunicipio(bruto) ? "corrigido" : "pendente"
}

function statusLabel(lbl: { cidade: string; uf: string }, cidadeEsperada: string, ufEsperada: string): CorrectionStatus {
  if (!lbl.cidade || !lbl.uf) return "ausente"
  if (lbl.cidade === cidadeEsperada && lbl.uf === ufEsperada) return "corrigido"
  return "pendente"
}

function piorStatus(statuses: (CorrectionStatus | undefined)[]): CorrectionStatus {
  const validos = statuses.filter((s): s is CorrectionStatus => Boolean(s))
  if (validos.length === 0) return "nao_aplicavel"
  if (validos.includes("ausente")) return "ausente"
  if (validos.includes("pendente")) return "pendente"
  if (validos.includes("corrigido")) return "corrigido"
  return "nao_aplicavel"
}

function valorUnico(valores: (string | undefined)[]): string | undefined {
  const set = new Set(valores.filter((v): v is string => Boolean(v)))
  return set.size === 1 ? [...set][0] : undefined
}

export async function getDataInconsistencies(projectId?: number): Promise<InconsistencyGroup[]> {
  const projects = await getProjects(projectId)
  const result: InconsistencyGroup[] = []

  for (const p of projects) {
    const groups: Record<string, InconsistencyGroup> = {}
    const add = (
      type: InconsistencyType,
      meta: { formId?: string; field?: string; foundValue?: string; expectedValue?: string },
      suggestion: string,
      record: {
        id: string
        name?: string
        createdAt?: string
        entityId?: string
        entityLabel?: string
        formValue?: string
        formPath?: string
        entityPath?: string
        formStatus?: CorrectionStatus
        entityStatus?: CorrectionStatus
        detail?: string
      },
    ) => {
      const id = [
        type, p.id, meta.formId ?? "", meta.field ?? "",
        meta.foundValue ?? "", meta.expectedValue ?? "",
      ].join("|")
      if (!groups[id]) {
        groups[id] = {
          id, type, projectId: p.id, projectName: p.name,
          ...meta, count: 0, suggestion, records: [],
        }
      }
      groups[id].records.push(record)
      groups[id].count = groups[id].records.length
    }

    try {
      const formIds = await fetchProjectFormIds(p.id)
      const parte1 = await carregarParte1(p.id)
      const entities: OdkEntityLabel[] = await getEntities(p.id, "pessoas_idosas").catch(() => [])
      const porSubmissao: Record<string, { formId: string; row: SubmissionRow }> = {}
      const entidadePorRef: Record<string, OdkEntityLabel> = {}
      const entidadePorUuid: Record<string, OdkEntityLabel> = {}
      for (const e of entities) {
        const lbl = partesDoLabelEntidade(e)
        entidadePorUuid[e.uuid] = e
        if (lbl.refUuid) entidadePorRef[lbl.refUuid] = e
      }

      for (const { formId, valores } of parte1) {
        for (const v of valores) {
          for (const sid of [v.__id, v.meta?.instanceID, v.preliminar?.auto_id]) {
            const key = idSemPrefixo(sid)
            if (key) porSubmissao[key] = { formId, row: v }
          }

          const ent = entidadePorRef[idSemPrefixo(v.__id)]
          const lblEnt = ent ? partesDoLabelEntidade(ent) : null
          const brutoNome = v.preliminar?.municipio_nome ?? ""
          const bruto = brutoNome.trim() ? brutoNome : (v.preliminar?.municipio_outro ?? "")
          const campo = brutoNome.trim() ? "municipio_nome" : "municipio_outro"
          const formPath = `${formId} › preliminar.${campo}`
          const ufForm = (v.preliminar?.uf ?? "").toUpperCase()
          const recordBase = {
            id: v.meta?.instanceID || v.__id || "",
            name: v.preliminar?.nome_pessoa_idosa?.trim() || undefined,
            createdAt: v.__system?.submissionDate?.slice(0, 10),
            entityId: ent?.uuid,
            entityLabel: ent?.currentVersion?.label ?? undefined,
            entityPath: ent ? "pessoas_idosas › currentVersion.label" : undefined,
          }

          if (!bruto.trim()) {
            const entStatus: CorrectionStatus = !ent
              ? "nao_aplicavel"
              : (lblEnt && (!lblEnt.cidade || !lblEnt.uf) ? "ausente" : "pendente")
            add(
              "municipio_ausente",
              { formId, field: "municipio_nome" },
              "Aguardando definição da correção.",
              {
                ...recordBase,
                formValue: "(vazio)",
                formPath: `${formId} › preliminar.municipio_nome`,
                formStatus: "ausente",
                entityStatus: entStatus,
                detail: !ent
                  ? "Entidade não vinculada a esta submissão"
                  : (lblEnt && !lblEnt.cidade ? "Label da entidade também sem cidade" : undefined),
              },
            )
            continue
          }

          const canonico = normalizarMunicipio(bruto)
          if (bruto !== canonico) {
            const entStatus: CorrectionStatus = ent && lblEnt
              ? statusLabel(lblEnt, canonico, ufForm)
              : "nao_aplicavel"
            add(
              "municipio_fora_padrao",
              { formId, field: campo, foundValue: bruto, expectedValue: canonico },
              "Aguardando definição da correção.",
              {
                ...recordBase,
                formValue: bruto,
                formPath,
                formStatus: "pendente",
                entityStatus: entStatus,
                detail: !ent ? "Entidade não vinculada a esta submissão" : undefined,
              },
            )
          }
        }
      }

      const entidadeComCidade: Record<string, boolean> = {}
      for (const e of entities) {
        const lbl = partesDoLabelEntidade(e)
        const link = lbl.refUuid ? porSubmissao[lbl.refUuid] : undefined
        if (!link) {
          add(
            "entidade_sem_submissao",
            { field: "label" },
            "Aguardando definição da correção.",
            {
              id: e.uuid,
              name: lbl.nome || undefined,
              entityId: e.uuid,
              entityLabel: e.currentVersion?.label ?? undefined,
              entityPath: "pessoas_idosas › currentVersion.label",
              entityStatus: "ausente",
              formStatus: "nao_aplicavel",
              detail: "Entidade não vinculada a nenhuma submissão",
            },
          )
          continue
        }

        const formCityRaw = link.row.preliminar?.municipio_nome ?? ""
        const formCity = formCityRaw.trim() || link.row.preliminar?.municipio_outro?.trim() || ""
        const ufForm = (link.row.preliminar?.uf ?? "").toUpperCase()
        if (lbl.cidade !== formCity || lbl.uf !== ufForm) {
          const canonico = normalizarMunicipio(formCity)
          const encontrado = `${lbl.cidade || "(sem cidade)"}/${lbl.uf.toLowerCase() || "(sem UF)"}`
          const esperado = `${canonico || "(sem cidade)"}/${ufForm.toLowerCase() || "(sem UF)"}`
          const formStatus = statusFormulario(formCityRaw.trim() ? formCityRaw : formCity)
          const entityStatus: CorrectionStatus = (!lbl.cidade || !lbl.uf) ? "ausente" : "pendente"
          add(
            "label_entidade_desatualizado",
            { formId: link.formId, field: "label", foundValue: encontrado, expectedValue: esperado },
            "Aguardando definição da correção.",
            {
              id: e.uuid,
              name: lbl.nome || undefined,
              entityId: e.uuid,
              entityLabel: e.currentVersion?.label ?? undefined,
              entityPath: "pessoas_idosas › currentVersion.label",
              entityStatus,
              formValue: `${formCity || "(vazio)"}/${ufForm.toLowerCase() || "(sem UF)"}`,
              formPath: `${link.formId} › preliminar.municipio_nome`,
              formStatus,
              detail: `Submissão vinculada: ${link.row.meta?.instanceID || link.row.__id || ""}`,
            },
          )
        }
        if (cidadeDaSubmissao(link.row)) entidadeComCidade[e.uuid] = true
      }

      if (formIds.includes("form_parte_2")) {
        const values = await getAllSubmissions(p.id, "form_parte_2")
          .catch(() => [] as unknown[]) as SubmissionRow[]
        for (const v of values) {
          const pid = v.preliminar?.pessoa_idosa ?? ""
          if (pid && entidadeComCidade[pid]) continue
          const ent = pid ? entidadePorUuid[pid] : undefined
          const lbl = ent ? partesDoLabelEntidade(ent) : null
          const link = lbl?.refUuid ? porSubmissao[lbl.refUuid] : undefined
          const formStatus: CorrectionStatus = pid ? "pendente" : "ausente"
          let entityStatus: CorrectionStatus = "ausente"
          let detail = "Entidade não vinculada a nenhuma submissão"
          if (!pid) {
            detail = "Campo pessoa_idosa vazio"
          } else if (!ent) {
            detail = "Entidade referenciada não existe em pessoas_idosas"
          } else if (!link) {
            detail = "Entidade não vinculada a nenhuma submissão"
          } else if (!cidadeDaSubmissao(link.row)) {
            entityStatus = "ausente"
            detail = "Parte 1 vinculada sem município"
          }
          add(
            "parte2_sem_vinculo",
            { formId: "form_parte_2", field: "pessoa_idosa" },
            "Aguardando definição da correção.",
            {
              id: v.meta?.instanceID || v.__id || "",
              name: v.preliminar?.nome_agente?.trim() || undefined,
              createdAt: v.__system?.submissionDate?.slice(0, 10),
              entityId: pid || undefined,
              entityLabel: ent?.currentVersion?.label ?? undefined,
              entityPath: ent ? "pessoas_idosas › currentVersion.label" : undefined,
              entityStatus,
              formValue: pid || "(vazio)",
              formPath: "form_parte_2 › preliminar.pessoa_idosa",
              formStatus,
              detail,
            },
          )
        }
      }

      for (const g of Object.values(groups)) {
        g.formStatus = piorStatus(g.records.map((r) => r.formStatus))
        g.entityStatus = piorStatus(g.records.map((r) => r.entityStatus))
        g.formPath = valorUnico(g.records.map((r) => r.formPath))
        g.entityPath = valorUnico(g.records.map((r) => r.entityPath))
        g.formValue = valorUnico(g.records.map((r) => r.formValue))
      }

      result.push(...Object.values(groups))
    } catch {
      /* skip */
    }
  }

  const ordem: Record<InconsistencyType, number> = {
    label_entidade_desatualizado: 1,
    municipio_fora_padrao: 2,
    municipio_ausente: 3,
    entidade_sem_submissao: 4,
    parte2_sem_vinculo: 5,
  }
  return result.sort((a, b) => ordem[a.type] - ordem[b.type] || a.projectId - b.projectId)
}
