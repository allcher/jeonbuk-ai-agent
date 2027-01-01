export function evidenceLines(facts) {
  const files = new Set(facts.flatMap((fact) => fact.files))
  return files.size ? [`근거: ${[...files].join(', ')}`] : []
}

export function rememberEvidence(turn, path, facts) {
  turn.formEvidence ??= new Map()
  turn.formEvidence.set(path, evidenceLines(facts))
}

// Only replace source claims on a turn in which the program saved a form.
export function formAnswer(text, evidence) {
  if (!evidence?.size) {
    return text
  }
  const body = text
    .split('\n')
    .filter((line) => !/^[\s>*#_'"‘“`-]*확인 못 한 칸/u.test(line))
    .map((line) =>
      line
        .replace(
          /(?:^[\s>*#_-]*|[ \t]+(?:\*\*)?)(?:근거(?:\s*파일)?|확인 못 한 칸)\s*(?:\*\*)?\s*(?:[:：]|는\s+`).*$/u,
          ''
        )
        .trimEnd()
    )
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  const notes = []
  for (const [name, lines] of evidence) {
    if (lines.length) {
      notes.push([name, ...lines].join('\n'))
    }
  }
  return [body, ...notes].filter(Boolean).join('\n\n')
}
