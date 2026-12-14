import { redirect, type LoaderFunctionArgs } from 'react-router'

export function loader({ params }: LoaderFunctionArgs) {
  return redirect(`/u/${encodeURIComponent(params.id ?? '')}`, 301)
}
