'use strict'
const fs = require('node:fs')
const { syncBuiltinESMExports } = require('node:module')

function refuse() {
  throw new Error('파일을 지우거나 옮기려면 먼저 허락을 받아 주세요.')
}
if (!process.permission || process.permission.has('child')) {
  throw new Error('작업 폴더를 확인할 수 없어 노드를 멈췄습니다.')
}
for (const name of ['rm', 'rmdir', 'unlink', 'truncate', 'rename']) {
  fs[name] = refuse
  fs[`${name}Sync`] = refuse
  fs.promises[name] = refuse
}
syncBuiltinESMExports()
