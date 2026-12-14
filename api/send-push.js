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
  if (body.type !== 'INSERT' || body.table !== 'messages') return res.status(200).send('ignored')
  const msg = body.record

  const { data: channel } = await supabase
    .from('channels')
    .select('id, name, server_id, category_id')
    .eq('id', msg.channel_id)
    .single()
  if (!channel) return res.status(200).send('no channel')

  const [members, mutes, chPerms, catPerms, sender] = await Promise.all([
    supabase.from('server_members').select('user_id').eq('server_id', channel.server_id),
    supabase.from('channel_mutes').select('user_id').eq('channel_id', channel.id),
    supabase.from('channel_permissions').select('member_user_id, can_view').eq('channel_id', channel.id),
    channel.category_id
      ? supabase.from('category_permissions').select('member_user_id, can_view').eq('category_id', channel.category_id)
      : Promise.resolve({ data: [] }),
    supabase.from('profiles').select('display_name').eq('user_id', msg.user_id).maybeSingle(),
  ])

  const muted = new Set((mutes.data || []).map((m) => m.user_id))
  const chRows = chPerms.data || []
  const catRows = catPerms.data || []
  const mentionedIds = msg.mentioned_user_ids || []

  const canView = (uid) => {
    const chUser = chRows.find((p) => p.member_user_id === uid)
    if (chUser) return chUser.can_view !== false
    const catUser = catRows.find((p) => p.member_user_id === uid)
    if (catUser) return catUser.can_view !== false
    const chDefault = chRows.find((p) => p.member_user_id == null)
    if (chDefault) return chDefault.can_view !== false
    const catDefault = catRows.find((p) => p.member_user_id == null)
    if (catDefault) return catDefault.can_view !== false
    return true
  }

  const recipients = (members.data || [])
    .map((m) => m.user_id)
    .filter((uid) => uid !== msg.user_id)
    .filter((uid) => canView(uid))
    .filter((uid) => mentionedIds.includes(uid) || !muted.has(uid))

  if (recipients.length === 0) return res.status(200).send('no recipients')

  const { data: subs } = await supabase
    .from('push_subscriptions')
    .select('user_id, endpoint, p256dh, auth')
    .in('user_id', recipients)

  const who = sender.data?.display_name || 'Someone'

  await Promise.allSettled(
    (subs || []).map(async (s) => {
      const mentioned = mentionedIds.includes(s.user_id)
      const payload = JSON.stringify({
        title: 'Connext',
        body: mentioned ? `${who} mentioned you in #${channel.name}` : `${who} sent a message in #${channel.name}`,
        tag: `ch-${channel.id}`,
        url: `/?s=${channel.server_id}&c=${channel.id}`,
      })
      try {
        await webpush.sendNotification(
          { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          payload,
        )
      } catch (e) {
        console.error('push failed', s.endpoint.slice(0, 40), e && e.statusCode, e && e.body)
        if (e && (e.statusCode === 404 || e.statusCode === 410)) {
          await supabase.from('push_subscriptions').delete().eq('endpoint', s.endpoint)
        }
      }
    }),
  )

  return res.status(200).send('sent')
}