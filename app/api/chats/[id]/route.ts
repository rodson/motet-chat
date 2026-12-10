import { deleteChat, getChat } from '../../../../lib/history-store'

type Ctx = { params: Promise<{ id: string }> }

const notFound = () => Response.json({ error: 'Chat not found' }, { status: 404 })

export async function GET(_req: Request, ctx: Ctx) {
  const { id } = await ctx.params
  const chat = getChat(id)
  if (!chat) return notFound()
  return Response.json(chat)
}

export async function DELETE(_req: Request, ctx: Ctx) {
  const { id } = await ctx.params
  if (!deleteChat(id)) return notFound()
  return Response.json({ ok: true })
}
