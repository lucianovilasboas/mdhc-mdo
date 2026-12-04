import { getCached, setCache } from "./cache"
import { log } from "./logger"

const BASE_URL = process.env.ODK_BASE_URL!
const USERNAME = process.env.ODK_USERNAME!
const PASSWORD = process.env.ODK_PASSWORD!

let _token: string | null = null

async function getToken(): Promise<string> {
  if (_token) return _token
  const res = await fetch(`${BASE_URL}/v1/sessions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: USERNAME, password: PASSWORD }),
  })
  if (!res.ok) throw new Error(`ODK auth failed: ${res.status}`)
  const data = (await res.json()) as { token?: string }
  _token = data.token ?? null
  if (!_token) throw new Error("ODK auth: token ausente")
  return _token
}

const inflight = new Map<string, Promise<unknown>>()
const NEGATIVE_TTL = 5 * 60 * 1000
const NEGATIVE_CACHE_PREFIX = "__404__"

function isNegativeCached(path: string): boolean {
  return getCached(NEGATIVE_CACHE_PREFIX + path) !== null
}

function setNegativeCache(path: string): void {
  setCache(NEGATIVE_CACHE_PREFIX + path, null, NEGATIVE_TTL)
}

export interface OdkListResponse {
  "@odata.count"?: number
  value?: unknown[]
  [key: string]: unknown
}

export interface OdkEntity {
  uuid: string
  currentVersion: { label?: string } | null
}

export interface OdkProject {
  id: number
  name: string
  archived: boolean
  [key: string]: unknown
}

async function odkFetch(path: string, init?: RequestInit): Promise<unknown> {
  if (isNegativeCached(path)) {
    throw new Error(`ODK API cached 404: ${path}`)
  }

  const cached = getCached(path)
  if (cached) return cached

  if (inflight.has(path)) {
    log("odk", "DEDUP", path)
    return inflight.get(path)
  }

  const promise = (async () => {
    try {
      const token = await getToken()
      const res = await fetch(`${BASE_URL}${path}`, {
        ...init,
        headers: {
          ...init?.headers,
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
      })
      log("odk", `${res.status} ${path}`)
      if (!res.ok) {
        if (res.status === 401) { _token = null; return odkFetch(path, init) }
        if (res.status === 404) {
          setNegativeCache(path)
          throw new Error(`ODK API error 404: ${await res.text()}`)
        }
        throw new Error(`ODK API error ${res.status}: ${await res.text()}`)
      }
      const data = await res.json()
      setCache(path, data)
      return data
    } finally {
      inflight.delete(path)
    }
  })()

  inflight.set(path, promise)
  return promise
}

export async function queryOData(
  projectId: number,
  formId: string,
  top?: number,
  skip?: number,
  filter?: string,
): Promise<OdkListResponse> {
  const params = new URLSearchParams()
  if (top) params.set("$top", String(top))
  if (skip) params.set("$skip", String(skip))
  if (filter) params.set("$filter", filter)
  params.set("$count", "true")
  const qs = params.toString()
  const path = `/v1/projects/${projectId}/forms/${encodeURIComponent(formId)}.svc/Submissions${qs ? `?${qs}` : ""}`
  return odkFetch(path) as Promise<OdkListResponse>
}

export async function getEntities(
  projectId: number,
  datasetName: string,
): Promise<OdkEntity[]> {
  return odkFetch(`/v1/projects/${projectId}/datasets/${encodeURIComponent(datasetName)}/entities`) as Promise<OdkEntity[]>
}

export async function getSubmissionsCount(
  projectId: number,
  formId: string,
): Promise<number> {
  const data = await queryOData(projectId, formId, 1)
  return data["@odata.count"] ?? 0
}

/**
 * Busca TODAS as submissões de um formulário (paginação em lotes de 200),
 * sem teto artificial de 500/1000 registros.
 */
export async function getAllSubmissions(
  projectId: number,
  formId: string,
): Promise<unknown[]> {
  const all: unknown[] = []
  let skip = 0
  const batch = 200
  const MAX_ROWS = 50_000
  for (;;) {
    const data = await queryOData(projectId, formId, batch, skip)
    const values = data.value ?? []
    all.push(...values)
    if (values.length < batch) break
    skip += batch
    if (all.length >= MAX_ROWS) {
      log("odk", "getAllSubmissions limite de segurança", { projectId, formId, total: all.length })
      break
    }
  }
  return all
}

export async function getProjectForms(projectId: number): Promise<{ xmlFormId?: string }[]> {
  return odkFetch(`/v1/projects/${projectId}/forms`) as Promise<{ xmlFormId?: string }[]>
}

export async function getProject(projectId: number) {
  return odkFetch(`/v1/projects/${projectId}`)
}

export async function getProjects(): Promise<OdkProject[]> {
  return odkFetch("/v1/projects") as Promise<OdkProject[]>
}

export interface ActiveProject {
  id: number
  name: string
  uf: string
}

let _projCache: { data: ActiveProject[]; ts: number } | null = null

export async function fetchActiveProjects(): Promise<ActiveProject[]> {
  const now = Date.now()
  if (_projCache && now - _projCache.ts < 300_000) return _projCache.data
  try {
    const data = await getProjects()
    const list = data
      .filter((p) => !p.archived)
      .map((p) => ({ id: p.id, name: p.name, uf: "" }))
    list.sort((a, b) => b.id - a.id)
    _projCache = { data: list, ts: now }
    return list
  } catch {
    return [...ACTIVE_PROJECTS]
  }
}

const _formsCache: Record<number, { data: string[]; ts: number }> = {}

export async function fetchProjectFormIds(projectId: number): Promise<string[]> {
  const cached = _formsCache[projectId]
  if (cached && Date.now() - cached.ts < 300_000) return cached.data
  try {
    const data = await getProjectForms(projectId)
    const ids = data.map((f) => f.xmlFormId ?? "").filter(Boolean)
    const parte = ids.filter((id) => id.startsWith("form_parte"))
    const result = ids.length === 0 ? [] : (parte.length > 0 ? parte : ids)
    _formsCache[projectId] = { data: result, ts: Date.now() }
    return result
  } catch {
    return ["form_parte_1", "form_parte_1_a", "form_parte_2"]
  }
}

export function isParte1FormId(formId: string): boolean {
  return formId === "form_parte_1" || formId.startsWith("form_parte_1_")
}

export async function getParte1FormIds(projectId: number): Promise<string[]> {
  const ids = await fetchProjectFormIds(projectId)
  return ids.filter(isParte1FormId)
}

export const ACTIVE_PROJECTS = [
  { id: 5, name: "IFMS", uf: "MS" },
  { id: 6, name: "UFMS", uf: "MS" },
  { id: 2, name: "IFMG - João Monlevade", uf: "MG" },
  { id: 3, name: "IFMG - Bom Despacho", uf: "MG" },
  { id: 4, name: "FIOCRUZ", uf: "MT/DF" },
  { id: 7, name: "UFGD", uf: "MS" },
  { id: 8, name: "UFPE", uf: "PE" },
  { id: 9, name: "IFSP - Jundiaí", uf: "SP" },
  { id: 10, name: "IFSP - Guarulhos", uf: "SP" },
  { id: 11, name: "IFSP - Presidente Prudente", uf: "SP" },
  { id: 12, name: "ANADIPS", uf: "AP" },
  { id: 13, name: "IFRN", uf: "RN" },
  { id: 14, name: "IFPI", uf: "PI" },
] as const

/** Catálogo de referência (fallback). A fonte primária são os dados do ODK. */
export const PROJECT_CITIES: Record<number, { city: string; uf: string }[]> = {
  5: [
    { city: "Corumbá", uf: "MS" },
    { city: "Bela Vista", uf: "MS" },
    { city: "Ivinhema", uf: "MS" },
    { city: "Fátima do Sul", uf: "MS" },
  ],
  6: [
    { city: "Aquidauana", uf: "MS" },
    { city: "Coxim", uf: "MS" },
    { city: "Naviraí", uf: "MS" },
    { city: "Ponta Porã", uf: "MS" },
  ],
  2: [
    { city: "João Monlevade", uf: "MG" },
    { city: "Nova Era", uf: "MG" },
    { city: "Santa Bárbara", uf: "MG" },
    { city: "Rio Piracicaba", uf: "MG" },
  ],
  3: [
    { city: "Pompéu", uf: "MG" },
    { city: "Pitangui", uf: "MG" },
    { city: "Perdigão", uf: "MG" },
    { city: "Martinho Campos", uf: "MG" },
    { city: "Igaratinga", uf: "MG" },
    { city: "São Gonçalo do Pará", uf: "MG" },
  ],
  4: [
    { city: "Cáceres", uf: "MT" },
    { city: "Barra do Garças", uf: "MT" },
    { city: "Fercal", uf: "DF" },
    { city: "Itapoã", uf: "DF" },
    { city: "Paranoá", uf: "DF" },
    { city: "Estrutural", uf: "DF" },
  ],
  7: [{ city: "Dourados", uf: "MS" }],
  8: [{ city: "Vitória de Santo Antão", uf: "PE" }],
  9: [{ city: "Jundiaí", uf: "SP" }],
  10: [{ city: "Guarulhos", uf: "SP" }],
  11: [
    { city: "Alvares Machado", uf: "SP" },
    { city: "Regente Feijó", uf: "SP" },
    { city: "Presidente Epitácio", uf: "SP" },
    { city: "Pirapozinho", uf: "SP" },
  ],
  12: [{ city: "Macapá", uf: "AP" }],
}