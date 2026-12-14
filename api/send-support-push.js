import { createClient } from '@supabase/supabase-js'
import * as webpush from 'web-push'

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY)

webpush.setVapidDetails(
  process.env.VAPID_SUBJECT,
  process.env.VAPID_PUBLIC_KEY,
  process.env.VAPID_PRIVATE_KEY,
)

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).send('method not allowed')
  if (req.headers['x-webhook-secret'] !== process.env.WEBHOOK_SECRET) {
    return res.status(401).send('unauthorized')
  }

  const body = req.body || {}
  if (body.type !== 'INSERT' || body.table !== 'notifications') return res.status(200).send('ignored')
  const rec = body.record
  if (!rec || rec.type !== 'support' || !rec.recipient_id) return res.status(200).send('ignored')

  const { data: subs } = await supabase
    .from('push_subscriptions')
    .select('endpoint, p256dh, auth')
    .eq('user_id', rec.recipient_id)

  if (!subs || subs.length === 0) return res.status(200).send('no devices')

  let text = rec.content || 'New support message'
  if (text.length > 120) text = text.slice(0, 117) + '...'

  const payload = JSON.stringify({
    title: 'Connext Support',
    body: text,
    tag: `support-${rec.id}`,
    url: '/',
  })

  await Promise.allSettled(
    subs.map(async (s) => {
      try {
        await webpush.sendNotification(
          { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          payload,
        )
      } catch (e) {
        console.error('support push failed', s.endpoint.slice(0, 40), e && e.statusCode, e && e.body)
        if (e && (e.statusCode === 404 || e.statusCode === 410)) {
          await supabase.from('push_subscriptions').delete().eq('endpoint', s.endpoint)
        }
      }
    }),
  )

  return res.status(200).send('sent')
}