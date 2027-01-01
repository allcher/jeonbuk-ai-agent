import { modelLimit } from './guide.mjs'
import { providerOf } from './model-catalog.mjs'
import { sceneToolEnabled } from './scenes.mjs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

export const shellPrefix =
  process.platform === 'win32'
    ? "[Console]::InputEncoding = [Text.UTF8Encoding]::new($false); $OutputEncoding = [Console]::OutputEncoding = [Text.UTF8Encoding]::new($false); $PSDefaultParameterValues['*:Encoding']='utf8'; "
    : ''

export const allowed = [
  'school_history',
  'school_team',
  'school_folder',
  'school_list',
  'school_mkdir',
  'school_inbox',
  'school_read',
  'school_search',
  'school_create',
  'school_image',
  'school_quiz',
  'school_slides',
  'school_standards',
  'school_assessment',
  'school_hwpx',
  'school_hwpx_find',
  'school_hwpx_edit',
  'school_replace',
  'school_delete',
  'school_sort',
  'school_move',
  'school_mail'
].filter(sceneToolEnabled)
export const shopTools = ['shop_find', 'shop_item', 'shop_add', 'shop_cart']
export const engineTools = ['bash', 'read', 'edit', 'write', 'glob', 'grep', 'apply_patch']
export function engineEnvironment(
  home,
  repo,
  bridge,
  ticket,
  models,
  shop = false,
  teacher = true
) {
  const primary =
    models.find((m) => m.id === 'claude-haiku-5-5') ??
    models.find((m) => !m.kind || m.kind === 'llm')
  const preferred = `${providerOf(primary.id)}/${primary.id}`
  function provider(key, npm) {
    return {
      name: '전북AI',
      npm,
      env: ['JBAI_TICKET'],
      options: {
        baseURL: `${bridge}/v1`,
        timeout: false,
        headerTimeout: false,
        chunkTimeout: false
      },
      models: Object.fromEntries(
        models
          .filter((m) => providerOf(m.id) === key && !m.quoteOnly)
          .map(({ id, label, effortSupported }) => {
            const variants =
              !teacher && effortSupported
                ? Object.fromEntries(
                    ['low', 'medium', 'high'].map((effort) => [effort, { reasoningEffort: effort }])
                  )
                : undefined
            return [id, { name: label, limit: modelLimit(id), variants }]
          })
      )
    }
  }
  const config = {
    enabled_providers: ['jbai', 'jbai-chat'],
    provider: {
      jbai: provider('jbai', '@ai-sdk/anthropic'),
      'jbai-chat': provider('jbai-chat', '@ai-sdk/openai-compatible')
    },
    model: preferred,
    agent: {
      title: { disable: true },
      ...(teacher ? { build: { prompt: '선생님의 요청과 학교 업무 안내에 따라 일하세요.' } } : {})
    },
    small_model: preferred,
    plugin: [
      pathToFileURL(join(repo, 'src/main/jeonbuk', teacher ? 'plugin.mjs' : 'native-files.mjs'))
        .href
    ],
    permission: {
      '*': 'deny',
      external_directory: 'ask',
      list: 'deny',
      task: 'deny',
      ...Object.fromEntries(
        [...engineTools, ...allowed, ...(shop ? shopTools : [])].map((k) => [k, 'allow'])
      )
    },
    share: 'disabled',
    autoupdate: false,
    snapshot: false,
    formatter: false,
    lsp: false
  }
  if (!teacher) {
    config.permission = { external_directory: 'ask' }
  }
  return {
    JBAI_NATIVE_FILES: teacher ? 'teacher' : 'off',
    NO_PROXY: '127.0.0.1,localhost',
    JBAI_TICKET: ticket,
    JBAI_BRIDGE: bridge,
    JBAI_SHOP: shop ? '1' : '0',
    XDG_DATA_HOME: join(home, 'data'),
    XDG_STATE_HOME: join(home, 'state'),
    XDG_CACHE_HOME: join(home, 'cache'),
    XDG_CONFIG_HOME: join(home, 'config'),
    OPENCODE_EXPERIMENTAL_OUTPUT_TOKEN_MAX: String(
      Math.max(...models.map(({ id }) => modelLimit(id).output))
    ),
    OPENCODE_CONFIG_DIR: join(home, 'config', 'opencode'),
    OPENCODE_CONFIG_CONTENT: JSON.stringify(config),
    OPENCODE_DISABLE_PROJECT_CONFIG: 'true',
    OPENCODE_DISABLE_MODELS_FETCH: 'true',
    OPENCODE_DISABLE_AUTOUPDATE: 'true',
    OPENCODE_DISABLE_DEFAULT_PLUGINS: 'true',
    OPENCODE_DISABLE_CLAUDE_CODE: 'true',
    OPENCODE_DISABLE_EXTERNAL_SKILLS: 'true',
    OPENCODE_DISABLE_LSP_DOWNLOAD: 'true',
    OPENCODE_DISABLE_SHARE: 'true',
    OPENCODE_DISABLE_AUTO_SHARE: 'true',
    NPM_CONFIG_OFFLINE: 'true',
    NPM_CONFIG_AUDIT: 'false',
    NPM_CONFIG_IGNORE_SCRIPTS: 'true',
    NPM_CONFIG_FETCH_RETRIES: '0',
    NPM_CONFIG_REGISTRY: 'http://127.0.0.1:1/'
  }
}
export function safePrompt(parts) {
  return (
    Array.isArray(parts) &&
    parts.every(
      (p) =>
        p.type === 'text' && typeof p.text === 'string' && !/(?:^|\s)@\S|file:\/\//i.test(p.text)
    )
  )
}
