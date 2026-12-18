export const staffLabels = {
  editor: '编辑',
  managing_editor: '主编',
  support: '客服',
  operations: '运营',
} as const

export type StaffDuty = keyof typeof staffLabels
export const staffDuties = Object.keys(staffLabels) as StaffDuty[]

export function isDuty(value: unknown): value is StaffDuty {
  return typeof value === 'string' && Object.hasOwn(staffLabels, value)
}

export function canWork(user: { role: string; duties?: StaffDuty[] } | null | undefined, duty: StaffDuty) {
  return user?.role === 'admin' || !!user?.duties?.some(item => item === duty || (duty === 'editor' && item === 'managing_editor'))
}
