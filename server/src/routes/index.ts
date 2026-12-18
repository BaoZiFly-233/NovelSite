import { Router } from '../lib/http.ts'
import { registerAdminRoutes } from './admin.routes.ts'
import { registerEditorialRoutes } from './editorial.routes.ts'
import { registerAuthRoutes } from './auth.routes.ts'
import { registerCatalogRoutes } from './catalog.routes.ts'
import { registerMeRoutes } from './me.routes.ts'
import { registerMiscRoutes } from './misc.routes.ts'
import { registerSeoRoutes } from './seo.routes.ts'
import { registerNotificationRoutes } from './notifications.routes.ts'
import { registerSocialRoutes } from './social.routes.ts'
import { registerUserRoutes } from './users.routes.ts'

export function createRouter(): Router {
  const router = new Router()
  registerAuthRoutes(router)
  registerUserRoutes(router)
  registerCatalogRoutes(router)
  registerSocialRoutes(router)
  registerMeRoutes(router)
  registerNotificationRoutes(router)
  registerMiscRoutes(router)
  registerSeoRoutes(router)
  registerAdminRoutes(router)
  registerEditorialRoutes(router)
  return router
}
