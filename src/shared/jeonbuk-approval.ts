import product from './jeonbuk-product.json'

export const schoolApprovalPrefix = `${product.name} · `
export const isSchoolApproval = (name?: string | null): boolean =>
  !!name && (name.startsWith(schoolApprovalPrefix) || name.startsWith('전북AI · '))
