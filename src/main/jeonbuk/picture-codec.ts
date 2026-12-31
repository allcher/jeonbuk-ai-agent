import { nativeImage } from 'electron'

export function normalizePicture(url: string, lesson = false) {
  const prefix = /^data:image\/(png|jpeg);base64,/.exec(url)
  if (!prefix || url.length > 24000000) {
    throw new Error('그림 형식을 확인해 주세요.')
  }
  const bytes = Buffer.from(url.slice(prefix[0].length), 'base64')
  const image = nativeImage.createFromBuffer(bytes)
  const { width, height } = image.getSize()
  if (image.isEmpty() || width > 4096 || height > 4096) {
    throw new Error('그림 크기를 확인해 주세요.')
  }
  if (!lesson) {
    return image.toPNG()
  }
  for (const side of [1024, 768, 512, 384]) {
    const scaled =
      Math.max(width, height) > side
        ? image.resize(width >= height ? { width: side } : { height: side })
        : image
    const jpeg = scaled.toJPEG(85)
    if (jpeg.length < 260000) {
      return `data:image/jpeg;base64,${jpeg.toString('base64')}`
    }
  }
  throw new Error('그림을 수업 화면에 넣지 못했습니다. 크기를 확인해 주세요.')
}
