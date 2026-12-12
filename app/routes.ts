import { index, layout, route, type RouteConfig } from '@react-router/dev/routes'

export default [
  layout('routes/shell.tsx', [
    index('routes/home.tsx'),
    route('browse', 'routes/browse.tsx'),
    route('book/:id', 'routes/book.tsx'),
    route('read/:bookId/:chapterId', 'routes/read.tsx'),
    route('ranking', 'routes/ranking.tsx'),
    route('community', 'routes/community.tsx'),
    route('shelf', 'routes/shelf.tsx'),
    route('notifications', 'routes/notifications.tsx'),
    route('u/:id', 'routes/profile.tsx'),
    route('creator', 'routes/creator.tsx'),
    route('admin', 'routes/admin.tsx'),
    route('promote', 'routes/promote.tsx'),
    route('search', 'routes/search.tsx'),
    route('settings', 'routes/settings.tsx'),
    route('*', 'routes/not-found.tsx'),
  ]),
] satisfies RouteConfig
