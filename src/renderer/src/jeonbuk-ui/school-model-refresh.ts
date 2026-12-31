import { forgetHostModelCatalogSnapshots } from '@/runtime/native-chat/model-catalogs/host-model-catalog-snapshots'

export function refreshSchoolModels(accountChanged = false) {
  forgetHostModelCatalogSnapshots({ kind: 'local' }, ['opencode'], {
    refreshChats: true,
    invalidateMenus: accountChanged
  })
}
