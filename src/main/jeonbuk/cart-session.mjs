import { join } from 'node:path'
import { writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { guardedBrowser, mockSite } from './cart-browser.mjs'
import { shopping } from './cart.mjs'

export async function mockShopping(electron, repo, profile) {
  const modulePath = pathToFileURL(join(repo, 'config/scripts/jeonbuk/mock-shop.mjs')).href
  const { openMockShop } = await import(/* @vite-ignore */ modulePath)
  const shop = await openMockShop()
  const site = mockSite(shop.origin)
  const observed = []
  const open = () => guardedBrowser(electron, site, (event) => observed.push(event))
  try {
    const api = shopping(site, await open(), open)
    return {
      ...api,
      close() {
        api.close()
        shop.close()
        writeFileSync(
          join(profile, 'mock-shopping.json'),
          JSON.stringify({ observed, ...shop.log })
        )
      }
    }
  } catch (error) {
    shop.close()
    throw error
  }
}
