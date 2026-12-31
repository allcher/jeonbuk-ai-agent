import { mascotAvatar, PICKABLE_BOT_MASCOT_IDS } from '#shared/bot-avatar'
import { readHostBots } from '@/lib/bot-catalog-snapshot'

export function chooseMascot() {
  const used = new Set(readHostBots('local').map((bot) => bot.avatar))
  const available = PICKABLE_BOT_MASCOT_IDS.filter((id) => !used.has(mascotAvatar(id)))
  const pool = available.length ? available : PICKABLE_BOT_MASCOT_IDS
  return pool[Math.floor(Math.random() * pool.length)] ?? 'A1'
}
