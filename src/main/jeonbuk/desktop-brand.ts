import icon from '../../../resources/icon.png?asset'
import product from '../../shared/jeonbuk-product.json'

export const schoolBrand = process.env.JEONBUK_DESKTOP === '1' ? { name: product.name, icon } : null
