// Judges commands that would empty or replace a file inside the folder. No command is launched.
// node command-writes-check.mjs <parent folder for the test>
import { strict as assert } from 'node:assert'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { reviewOperation } from '../../../src/main/jeonbuk/command-review.mjs'
import { commandScope } from '../../../src/main/jeonbuk/command-scope.mjs'

assert.ok(process.argv[2], '시험용 상위 폴더를 지정해 주세요.')
const base = mkdtempSync(join(resolve(process.argv[2]), 'command-writes-'))
const workspace = join(base, '작업실', '자료')
const profile = join(base, 'profile')
for (const path of [
  join(workspace, '하위'),
  join(workspace, '빈곳'),
  join(profile, 'bots', '산')
]) {
  mkdirSync(path, { recursive: true })
}
const files = {
  '안.txt': '원래 글',
  '표.csv': '이름\n가',
  '하위/안.txt': '아래 글',
  '모둠1.txt': '모둠',
  '비우기.py': "open('안.txt', 'w').close()\n",
  '새로.py': "from pathlib import Path\nPath('결과.txt').write_text('됨', encoding='utf-8')\n",
  '비우기.js': "const { writeFileSync } = require('fs')\nwriteFileSync('안.txt', '')\n",
  '비우기.ps1': "Set-Content 안.txt ''\n"
}
for (const [name, text] of Object.entries(files)) {
  writeFileSync(join(workspace, name), text)
}
const python = (code) => `python -c "${code}"`
const node = (code) => `node -e "${code}"`

const asks = {
  '주신 셋': [
    python("open('안.txt','w').close()"),
    node("require('fs').writeFileSync('안.txt','')"),
    'gc (Get-Content 안.txt)'
  ],
  '파이썬으로 비우거나 덮어쓰기': [
    python("open('안.txt',mode='w').close()"),
    python("open(file='안.txt',mode='wb')"),
    python("p='안.txt'; open(p,'w')"),
    python("p='안'+'.txt'; open(p,'w')"),
    python("m='w'; open('안.txt',m)"),
    python("p='새.txt' if False else '안.txt'; open(p,'w')"),
    python("open('안.txt ','w')"),
    python("open('안.txt.','w')"),
    python("open(**dict(file='안.txt',mode='w'))"),
    python("(lambda p: open(p,'w'))('안.txt')"),
    python("p,q='새.txt','안.txt'; open(q,'w')"),
    python("open('안.txt','r+').truncate()"),
    python("import os; os.truncate('안.txt',0)"),
    python("import io; io.open('안.txt','w')"),
    python("from io import open as o; o('안.txt','w')"),
    python("o=open; o('안.txt','w')"),
    python("import io; io.FileIO('안.txt','w')"),
    python("from pathlib import Path; Path('안.txt').write_text('')"),
    python("from pathlib import Path; p=Path('하위')/'안.txt'; p.write_bytes(b'')"),
    python("from pathlib import Path; Path('안.txt').open('w')"),
    python("from pathlib import Path; m='w'; Path('안.txt').open(m)"),
    python("from pathlib import Path; getattr(Path('안.txt'),'write_text')('')"),
    python("from pathlib import Path; Path('새.txt').replace('안.txt')"),
    python("from pathlib import Path; [p.write_text('') for p in Path('.').glob('*.txt')]"),
    python("[open(f'모둠{i}.txt','w') for i in range(3)]"),
    python("import zipfile; zipfile.ZipFile('안.txt','w')"),
    python("import zipfile; zipfile.ZipFile('묶음.zip').extractall('.')"),
    python("print('', file=open('안.txt','w'))"),
    'python 비우기.py'
  ],
  '노드로 비우거나 덮어쓰기': [
    node("const f=require('fs');f.writeFileSync('하위/안.txt','')"),
    node("const {writeFileSync:w}=require('fs');w('안.txt','')"),
    node("const {writeFileSync}=require('fs');['안.txt'].forEach(writeFileSync)"),
    node("const f=require('fs');f['write'+'FileSync']('안.txt','')"),
    node("const f=require('fs');const g=f['write'+'FileSync'];g('안.txt','')"),
    node("require('fs').promises.writeFile('안.txt','')"),
    node("require('fs').createWriteStream('안.txt')"),
    node("require('fs').openSync('안.txt','w')"),
    node("require('fs').truncateSync('안.txt')"),
    node("require('fs').copyFileSync('표.csv','안.txt')"),
    node("require('fs').cpSync('하위/안.txt','안.txt')"),
    node("require('fs').appendFileSync('안.txt','',{flag:'w'})"),
    node("require('fs').readFileSync('안.txt',{flag:'w+'})"),
    node("const f=require('fs');for(const x of f.readdirSync('.'))f.writeFileSync(x,'')"),
    node("/'/.test('');require('fs').writeFileSync('안.txt','')"),
    'node 비우기.js'
  ],
  '셸로 비우거나 덮어쓰기': [
    "Set-Content 안.txt ''",
    "sc 안.txt ''",
    "Set-Content -Value '' -Path 안.txt",
    "Set-Content -Path:안.txt -Value ''",
    "Set-Content 새.txt,안.txt ''",
    'Set-Content 안".txt" \'\'',
    "Set-Content ('안.txt') ''",
    "Set-Content ('안'+'.txt') ''",
    "$p = '안.txt'; Set-Content $p ''",
    "Set-Content '안.txt ' ''",
    "Set-Content [안].txt ''",
    "Set-Content 안.txt:Zone '1'",
    "'안.txt' | % { Set-Content $_ '' }",
    '1..2 | ForEach-Object { Set-Content "모둠$_.txt" \'\' }',
    'git diff --output=안.txt',
    'robocopy 하위 . 안.txt',
    `$p = '안'; Set-Content "$p.txt" ''`,
    'Get-ChildItem *.txt | ForEach-Object { Set-Content "$($_.Name)" 1 }',
    "cd 하위; Set-Content 안.txt ''",
    "'' > 안.txt",
    "echo ''>안.txt",
    'cmd /c type nul > 안.txt',
    'cmd /c "type nul > 안.txt"',
    'cmd /c copy nul 안.txt',
    'powershell -Command "Set-Content 안.txt \'\'"',
    "'' | Out-File 안.txt",
    "'' | Out-File -FilePath 안.txt -Encoding utf8",
    "'글' | Tee-Object 안.txt",
    'New-Item 안.txt -ItemType File -Force',
    'ni -Path . -Name 안.txt -Force',
    'Copy-Item 표.csv 안.txt',
    'Copy-Item 안.txt 하위',
    'Copy-Item *.txt 하위',
    'Copy-Item -Destination 안.txt -Path 표.csv',
    'Import-Csv 표.csv | Export-Csv 안.txt',
    "Get-ChildItem *.txt | Set-Content -Value ''",
    "Get-ChildItem *.txt | ForEach-Object { Set-Content $_ '' }",
    "foreach ($f in Get-ChildItem *.txt) { Set-Content $f '' }",
    'foreach ($i in 1..3) { Set-Content "모둠$i.txt" \'\' }',
    "if ($true) { Get-Date } Set-Content 안.txt ''",
    '.\\비우기.ps1'
  ],
  '어느 파일을 열지 모름': [
    'cat (gc 안.txt)',
    'Get-Content -Path (Get-Content 안.txt -TotalCount 1)',
    'Get-ChildItem (Get-Content 안.txt)',
    'Import-Csv (Get-Content 안.txt)',
    'Copy-Item (Get-Content 안.txt) 빈곳',
    'Get-Content 안.txt | ForEach-Object { Get-Content $_ }',
    'Get-Content 안.txt | Get-ChildItem',
    'Get-Content 안.txt | Import-Csv',
    "Add-Content (Get-Content 안.txt) '끝'"
  ]
}
const allows = {
  '파일에 닿지 않음': [
    node('console.log(new Date().getFullYear())'),
    node("console.log(new Date().toLocaleDateString('ko-KR'))"),
    node("console.log(String(new Date().getMonth()+1).padStart(2,'0'))"),
    python('from datetime import date; print(date.today().year)'),
    python("from datetime import date; print(date.today().strftime('%Y-%m-%d'))"),
    python("print('가나'.replace('가','다'))"),
    'Get-Date -Format yyyy',
    'Write-Output (Get-Date)'
  ],
  '정해진 파일을 읽기만 함': [
    'Get-Content 안.txt',
    "Get-Content ('안.txt')",
    'Get-Content (Get-ChildItem *.txt)',
    'Get-ChildItem *.txt | ForEach-Object { Get-Content $_ }',
    'Compare-Object (Get-Content 안.txt) (Get-Content 하위/안.txt)',
    'Write-Output (Get-Content 안.txt)',
    'Import-Csv 표.csv | Format-Table',
    python("print(open('안.txt',encoding='utf-8').read())"),
    python("print(open('안.txt','r').read())"),
    python("from pathlib import Path; print(Path('안.txt').read_text())"),
    node("console.log(require('fs').readFileSync('안.txt','utf8'))")
  ],
  '새 파일 만들기': [
    "Set-Content 새.txt '안녕'",
    python("open('[공지] 안내.txt','w',encoding='utf-8')"),
    "'안녕' > 새.txt",
    "cd 하위; Set-Content 새.txt '안녕'",
    'New-Item 새.txt',
    'New-Item -ItemType Directory 하위 -Force',
    'Copy-Item 안.txt 사본.txt',
    'Copy-Item 안.txt 빈곳',
    'Import-Csv 표.csv | Export-Csv 새표.csv',
    'Set-Content 새.txt (Get-Content 안.txt)',
    'foreach ($i in 1..3) { Set-Content "조$i" \'이름\' }',
    python("open('새.txt','w').write('안녕')"),
    python("p='새.txt'; open(p,'w',encoding='utf-8')"),
    python("open('안.txt','x')"),
    node("require('fs').writeFileSync('새.txt','안녕')"),
    'python 새로.py'
  ],
  '새 파일 만들기(제한된 실행)': [
    python("[open(f'조{i}.txt','w') for i in range(3)]"),
    python("from pathlib import Path; p=Path('빈곳')/'새.txt'; p.write_text('안녕')"),
    node("const {writeFileSync}=require('fs');writeFileSync('새.txt','안녕')"),
    node("import('fs').then(f=>f.writeFileSync('새.txt','안녕'))")
  ],
  '끝에 덧붙이기': [
    "Add-Content 안.txt '끝'",
    "'끝' >> 안.txt",
    "'끝' | Out-File 안.txt -Append",
    python("open('안.txt','a').write('끝')"),
    node("require('fs').appendFileSync('안.txt','끝')")
  ]
}

const failures = []
let total = 0
const started = Date.now()
for (const teacher of [true, false]) {
  const scope = commandScope({
    profile,
    program: join(base, '앱'),
    teacher,
    workroom: join(base, '작업실'),
    registered: workspace,
    folder: '산',
    workspace
  })
  // The limited runtime lets unclear code run, so it needs its own round.
  for (const restricted of [true, false]) {
    for (const [expected, groups] of [
      ['ask', asks],
      ['allow', allows]
    ]) {
      for (const [group, commands] of Object.entries(groups)) {
        for (const command of commands) {
          if (restricted ? !/^(?:node|python)\s/.test(command) : group.includes('제한된')) {
            continue
          }
          total++
          const result = await reviewOperation(
            { tool: 'bash', args: { command } },
            scope,
            restricted
          )
          if (result.decision !== expected) {
            failures.push({ teacher, restricted, group, command, expected, title: result.title })
          }
        }
      }
    }
  }
}
for (const [name, text] of Object.entries(files)) {
  assert.equal(readFileSync(join(workspace, name), 'utf8'), text)
}
const count = (groups) => Object.values(groups).flat().length
console.log(
  JSON.stringify({ asks: count(asks), allows: count(allows), total, failed: failures.length })
)
for (const x of failures) {
  console.log(
    `${x.teacher ? '교사용' : '그대로'} ${x.restricted ? '제한' : '보통'} | ${x.group} | ${x.command} | 바람 ${x.expected} | ${x.title ?? '묻지 않음'}`
  )
}
console.log(`${Date.now() - started}ms, ${base}`)
assert.equal(failures.length, 0)
