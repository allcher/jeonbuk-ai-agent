import settings from '../../shared/jeonbuk-scenes.json' with { type: 'json' }

export const scenes = Object.freeze(settings)

export function sceneToolEnabled(name) {
  switch (name) {
    case 'school_mail':
    case 'school_team':
      return scenes.assistant === true
    case 'school_folder':
      return scenes.assistant && scenes.makeFolders
    case 'school_sort':
      return scenes.sort === true
    case 'school_hwpx_find':
    case 'school_hwpx_edit':
      return scenes.edit === true
    case 'school_standards':
    case 'school_assessment':
      return scenes.standards === true
    default:
      return true
  }
}

export function enabledClassroomTools(tools) {
  return Object.fromEntries(Object.entries(tools).filter(([name]) => sceneToolEnabled(name)))
}
