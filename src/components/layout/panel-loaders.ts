export const loadSearch = () => import('./SearchCommand').then(module => ({ default: module.SearchCommand }))
export const loadAuth = () => import('./AuthDialog').then(module => ({ default: module.AuthDialog }))
export const loadSettingsDialog = () => import('./SettingsDialog')
