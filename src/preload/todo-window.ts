import { contextBridge } from 'electron'
import { todoApi } from './api/todos'

contextBridge.exposeInMainWorld('todoWindow', todoApi)
