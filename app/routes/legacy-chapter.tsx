import { redirect, type LoaderFunctionArgs } from 'react-router'
import { apiGet, withApiRequest } from '../lib/api.server'

export async function loader({ params, request }: LoaderFunctionArgs) {
  const id = encodeURIComponent(params.chapterId ?? '')
  const data = await withApiRequest(request, () => apiGet<{ book: { id: string } }>(`/api/v1/chapters/${id}?track=false`))
  return redirect(`/read/${encodeURIComponent(data.book.id)}/${id}${new URL(request.url).search}`, 301)
}
