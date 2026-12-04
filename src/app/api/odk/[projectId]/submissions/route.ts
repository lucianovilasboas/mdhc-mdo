import { queryOData, getParte1FormIds } from "@/lib/odk"
import { getRequestScope } from "@/lib/scope"
import { NextRequest, NextResponse } from "next/server"

export const dynamic = "force-dynamic"

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ projectId: string }> }
) {
  const { projectId } = await params
  const pid = parseInt(projectId)
  const rawForm = req.nextUrl.searchParams.get("form")
  const top = parseInt(req.nextUrl.searchParams.get("top") || "100")
  const skip = parseInt(req.nextUrl.searchParams.get("skip") || "0")
  const filter = req.nextUrl.searchParams.get("$filter") || undefined

  const scope = await getRequestScope()
  if (!scope.userId) {
    return NextResponse.json({ error: "Não autenticado" }, { status: 401 })
  }
  if (scope.restricted && scope.projectId !== pid) {
    return NextResponse.json({ error: "Acesso negado a este projeto" }, { status: 403 })
  }

  try {
    let form = rawForm || "form_parte_1"
    if (!rawForm) {
      const p1Ids = await getParte1FormIds(pid)
      if (p1Ids.length > 0 && !p1Ids.includes(form)) {
        form = p1Ids[0]
      }
    }
    const data = await queryOData(pid, form, top, skip, filter)
    return NextResponse.json(data)
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Erro desconhecido"
    return NextResponse.json({ error: msg }, { status: 500 })
  }
}
