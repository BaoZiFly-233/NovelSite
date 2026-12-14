import { redirect, type LoaderFunctionArgs } from 'react-router'

export function loader({ params, request }: LoaderFunctionArgs) {
  return redirect(`/book/${encodeURIComponent(params.id ?? '')}${new URL(request.url).search}`, 301)
}
