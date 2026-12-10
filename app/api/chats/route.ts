import { listChats } from '../../../lib/history-store'

export async function GET() {
  return Response.json(listChats())
}
