import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { basename, isAbsolute, join, relative } from 'node:path'
import { CallToolResultSchema, ListToolsResultSchema } from '@modelcontextprotocol/sdk/types.js'
import { spawnProcess } from '@orca/process-host'
import { ChildStdioMcpTransport } from '../../mcp-servers/shared-process/child-stdio-mcp-transport'
import { initializeChild, McpPeer } from '../../mcp-servers/shared-process/shared-mcp-peer'
import { check, withFile } from '../folder.mjs'
import { malformed, ToolProblem, unavailable, type Entry } from './protocol'
import { schoolEntries, schoolResult } from './school-data'

// 459d804, SHA-256 after Git line ending normalization. Only the serve imports are staged.
const files = {
  'school.mjs': 'c73cf8608d156140956d5df8006110f28c534f683a718ea1fd117932fd39127d',
  'store.mjs': '23ff842b471f9b6e721203ba71b2c5e995f49f34b2d18d21c6a8963730b93e49',
  'guides.mjs': '048365eecc917e9af26237d33f2ec20b2fe0a3ddf3dfe099b7e6f89296c30a04'
}

function read(file: string) {
  return withFile(file, 65536, (fd: number) => readFileSync(fd, 'utf8')) as string
}

function verified(directory: string) {
  try {
    if (!/^[a-z]:\\/i.test(directory)) {
      throw new Error('도구는 이 컴퓨터의 폴더에서만 열 수 있습니다.')
    }
    check(directory, true)
    return Object.entries(files).map(([name, digest]) => {
      const source = read(join(directory, name)).replaceAll('\r\n', '\n')
      if (createHash('sha256').update(source).digest('hex') !== digest) {
        throw new Error('파일 확인값이 다릅니다.')
      }
      return { name, source }
    })
  } catch {
    throw new ToolProblem(
      '학교 도구 파일이 없거나 확인한 판과 달라서 실행하지 않았습니다. 둘째 판 폴더를 골라 주세요.'
    )
  }
}

function checkData(home: string) {
  try {
    check(home, true)
    check(join(home, 'practice.sqlite3'), false)
    const guides = join(home, 'guides')
    check(guides, true)
    const settings = JSON.parse(read(join(home, 'settings.json')))
    if (
      Object.keys(settings).length !== 1 ||
      !isAbsolute(settings.guides) ||
      relative(guides, settings.guides) !== ''
    ) {
      throw new Error('안내 글이 연습 폴더 밖에 있습니다.')
    }
  } catch {
    throw new ToolProblem(
      '학교 연습 자료를 열 수 없습니다. 미리 준비한 SchoolPractice2 폴더와 그 안의 안내 글 폴더를 확인해 주세요.'
    )
  }
}

export type SchoolLink = { directory: string; entries: Entry[] }
type Paths = { node?: string; home: string; temp: string; pick: () => Promise<string | undefined> }

export class SchoolProgram {
  constructor(private readonly paths: Paths) {}

  async choose(signal: AbortSignal): Promise<SchoolLink | undefined> {
    const directory = await this.paths.pick()
    if (!directory) {
      return
    }
    const stop = AbortSignal.any([signal, AbortSignal.timeout(10000)])
    const entries = await this.run(directory, stop, async (_peer, tools) => tools)
    return { directory, entries }
  }

  async call(link: SchoolLink, tool: Entry, args: Record<string, unknown>, signal: AbortSignal) {
    if (!link.entries.some((entry) => entry.id === tool.id)) {
      throw new ToolProblem(unavailable)
    }
    return this.run(link.directory, signal, async (peer, tools) => {
      if (!tools.some((entry) => entry.id === tool.id)) {
        throw new ToolProblem(unavailable)
      }
      const result = await peer.request(
        { method: 'tools/call', params: { name: tool.name, arguments: args } },
        CallToolResultSchema,
        { signal }
      )
      return schoolResult(tool.name, result)
    })
  }

  private async run<T>(
    directory: string,
    signal: AbortSignal,
    action: (peer: McpPeer, tools: Entry[]) => Promise<T>
  ) {
    signal.throwIfAborted()
    const { node, home, temp } = this.paths
    if (
      process.platform !== 'win32' ||
      !node ||
      !isAbsolute(node) ||
      basename(node).toLowerCase() !== 'node.exe'
    ) {
      throw new ToolProblem('학교 도구는 실행기가 포함된 Windows용 앱에서만 쓸 수 있습니다.')
    }
    const verifiedFiles = verified(directory)
    checkData(home)
    check(node, false)
    check(temp, true)
    const stage = mkdtempSync(join(temp, 'jbai-tools-'))
    const created: string[] = []
    try {
      for (const { name, source } of verifiedFiles) {
        const file = join(stage, name)
        writeFileSync(file, source, { flag: 'wx', mode: 0o600 })
        created.push(file)
      }
      return await this.serve(node, stage, signal, action)
    } finally {
      check(stage, true)
      for (const file of created) {
        unlinkSync(file)
      }
      rmdirSync(stage)
    }
  }

  private async serve<T>(
    node: string,
    stage: string,
    signal: AbortSignal,
    action: (peer: McpPeer, tools: Entry[]) => Promise<T>
  ) {
    const peer = new McpPeer()
    const child = spawnProcess({
      program: node,
      args: [join(stage, 'school.mjs'), 'serve', this.paths.home],
      env: { SystemRoot: process.env.SystemRoot },
      cwd: stage,
      stdio: 'pipe'
    })
    const ended = new Promise<void>((resolve) => child.once('close', () => resolve()))
    const stop = () => {
      if (child.exitCode === null && child.signalCode === null) {
        child.kill()
      }
    }
    child.once('error', () => void peer.close())
    child.stderr.resume()
    signal.addEventListener('abort', stop, { once: true })
    try {
      const init = await initializeChild(peer, new ChildStdioMcpTransport(child), 5000)
      if (!init.capabilities.tools || init.serverInfo.version !== '0.2.0') {
        throw new ToolProblem(malformed)
      }
      signal.throwIfAborted()
      const result = await peer.request(
        { method: 'tools/list', params: {} },
        ListToolsResultSchema,
        { signal }
      )
      signal.throwIfAborted()
      return await action(peer, schoolEntries(result.tools))
    } catch (error) {
      signal.throwIfAborted()
      if (error instanceof ToolProblem) {
        throw error
      }
      throw new ToolProblem(
        '학교 도구의 응답을 확인할 수 없어 멈췄습니다. 연습 자료와 도구 폴더를 확인해 주세요.'
      )
    } finally {
      signal.removeEventListener('abort', stop)
      const force = setTimeout(stop, 500)
      try {
        await peer.close()
        await ended
      } finally {
        clearTimeout(force)
      }
    }
  }
}
