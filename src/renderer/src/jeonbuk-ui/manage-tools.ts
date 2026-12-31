import { createContext, useContext } from 'react'

export const ManageTools = createContext<(() => void) | null>(null)
export const useManageTools = () => useContext(ManageTools)
