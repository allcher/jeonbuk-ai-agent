const { join } = require('node:path')
const { readFileSync, writeFileSync } = require('node:fs')

function validate({ productName, fileName = productName, shortName, version }) {
  if (
    typeof shortName !== 'string' ||
    typeof version !== 'string' ||
    [productName, fileName].some(
      (part) =>
        typeof part !== 'string' ||
        !/^[가-힣A-Za-z0-9][가-힣A-Za-z0-9 ()_-]{0,47}$/.test(part) ||
        part.trim() !== part
    ) ||
    !/^[A-Za-z][A-Za-z0-9_-]{0,31}$/.test(shortName) ||
    [productName, fileName, shortName].some((part) =>
      /^(?:aux|con|prn|nul|com[1-9]|lpt[1-9])$/i.test(part)
    ) ||
    !/^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(version)
  ) {
    throw new Error('제품 이름과 영어 이름, 판 번호를 확인해 주세요.')
  }
}
function prepareInstaller(dest, { productName, fileName = productName, shortName, version }) {
  const script = readFileSync(join(__dirname, 'installer.nsi'), 'utf8')
    .replaceAll('@PRODUCT@', productName)
    .replaceAll('@FILE@', fileName)
    .replaceAll('@SHORT@', shortName)
    .replaceAll('@VERSION@', version)
  writeFileSync(join(dest, 'installer.nsi'), script)
}
function writeGuides(dest, { productName, fileName = productName, shortName, version }) {
  const title = `${productName} (${shortName}) ${version}`
  writeFileSync(
    join(dest, '읽어주세요.txt'),
    `${[
      `\ufeff${title}`,
      '',
      `Windows 64비트 컴퓨터에서 ${fileName}.exe를 두 번 누르세요.`,
      '압축 파일을 받았다면 먼저 모두 풀고 맨 위의 실행 파일을 여세요.',
      '처음 한 번은 준비에 1분 정도 걸릴 수 있습니다.',
      '전북AI 키를 입력하고 작업 폴더를 고른 다음 봇에게 자료를 부탁하세요.',
      '시험판에는 지어낸 자료만 사용하세요. 학생 이름과 연락처를 넣지 마세요.',
      '문서를 고치거나 지우거나 옮기면 이 컴퓨터에 원본을 보관합니다. 확인 창은 설정에서 켤 수 있습니다.',
      '공용 PC에서는 사용 후 설정에서 이 컴퓨터의 키를 지우고 창을 닫으세요.',
      '키를 지워도 대화와 기록, 폴더와 보관 사본은 남습니다.'
    ].join('\r\n')}\r\n`
  )
  writeFileSync(
    join(dest, '소개.md'),
    `${[
      `# ${title}`,
      '',
      `${productName}에서 수업 자료와 학교 문서를 만들고, 정리할 파일을 비서에게 맡길 수 있습니다.`,
      '선생님이 추가한 폴더마다 담당 봇이 생깁니다. 폴더의 글을 읽거나 고친 결과는 원래 파일과 함께 확인하세요.',
      '대화와 필요한 문서 내용이 전북AI에 전달됩니다. 이 시험판에는 개인정보를 넣지 마세요.',
      '',
      'Orca를 바탕으로 만들었습니다. 원본과 포함한 라이브러리의 저작권 및 허가문은 배포 폴더에 있습니다.'
    ].join('\n')}\n`
  )
}
module.exports = { validate, prepareInstaller, writeGuides }
