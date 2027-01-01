// Only simplify known value expressions for inspection. The shell receives the original text.
export const simplify = (text) =>
  text
    .replace(/"[^"\r\n]*"/g, (value) =>
      value
        .replace(/`[nt]/g, ' ')
        .replace(/\$\((\$\w+\.(?:Count|Name|Length|Year|Month|Day))\)/gi, '$1')
    )
    .replace(
      /\bfor\s*\(\s*(\$\w+)\s*=\s*(\d+)\s*;\s*\1\s+-(?:lt|le)\s+\d+\s*;\s*\1\+\+\s*\)/gi,
      ';$1=$2;'
    )
    .replace(/\$_\.Trim\(\)\s*(?=}\s*\|\s*Set-Content\b)/gi, '$_')
    .replace(
      /-replace\s+(?:'[^']*'|"[^"$]*")\s*,\s*(?:'[^']*'|"[^"$]*")\s*(?=\|\s*Set-Content\b)/gi,
      ''
    )

export function knownValues(text) {
  const vars = new Map([
    ['$_', ''],
    ['$psitem', ''],
    ['$true', ''],
    ['$false', ''],
    ['$null', '']
  ])
  let shell = text.replace(
    /(?:^|[;\r\n])\s*(\$\w+)\s*=\s*('[^']*'|"[^"$]*"|\d+)\s*(?=[;\r\n]|$)/g,
    (_, key, value) => {
      vars.set(key.toLowerCase(), value.replace(/^(["'])(.*)\1$/, '$2'))
      return ';'
    }
  )
  const output = new Set()
  shell = shell.replace(
    /(^|[;\r\n])\s*(\$\w+)\s*=\s*(?=(?:Get-Content|Get-ChildItem|Get-Date|Import-Csv|gc|gci)\b)/gi,
    (_, separator, name) => {
      output.add(name.toLowerCase())
      vars.set(name.toLowerCase(), '')
      return separator
    }
  )
  for (const match of shell.matchAll(
    /\bforeach\s*\(\s*(\$\w+)\s+in\s+(?:Get-ChildItem|gci|ls|dir|\d+\.\.\d+)\b/gi
  )) {
    vars.set(match[1].toLowerCase(), '')
  }
  return { vars, output, shell }
}

// These two only show what was set aside, or change the list for the next commit.
export function harmlessGit(words) {
  const end = words.findIndex((word) => /^[;|&\r\n]$/.test(word))
  const [verb, first, ...rest] = end === -1 ? words : words.slice(0, end)
  return (
    (verb === 'stash' && /^(?:list|show)$/.test(first)) ||
    (verb === 'restore' && first === '--staged' && !rest.some((word) => /^-(?:-w|\w*W)/.test(word)))
  )
}
