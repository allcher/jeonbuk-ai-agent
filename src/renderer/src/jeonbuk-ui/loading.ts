import product from '../../../shared/jeonbuk-product.json'
import icon from '../../../../resources/icon.png?url'

if (import.meta.env.RENDERER_VITE_JEONBUK === '1') {
  document.title = product.name
  const root = document.getElementById('root')
  if (root && !root.hasChildNodes()) {
    const mark = new Image(56, 56)
    mark.alt = product.name
    mark.src = icon
    mark.style.cssText = 'position:fixed;inset:0;margin:auto'
    root.append(mark)
  }
}
