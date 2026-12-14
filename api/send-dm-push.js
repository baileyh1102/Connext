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
  if (body.type !== 'INSERT' || body.table !== 'dm_messages') return res.status(200).send('ignored')
  const msg = body.record

  const { data: convo } = await supabase
    .from('dm_conversations')
    .select('id, user_a, user_b, is_group, name, created_by')
    .eq('id', msg.conversation_id)
    .single()
  if (!convo) return res.status(200).send('no conversation')

  let participantIds = []
  if (convo.is_group) {
    const { data: members } = await supabase
      .from('dm_conversation_members')
      .select('user_id')
      .eq('conversation_id', convo.id)
    participantIds = (members || []).map((m) => m.user_id)
    if (convo.created_by) participantIds.push(convo.created_by)
  } else {
    participantIds = [convo.user_a, convo.user_b]
  }

  const recipients = [...new Set(participantIds)].filter((uid) => uid && uid !== msg.sender_id)
  if (recipients.length === 0) return res.status(200).send('no recipients')

  const [subsRes, senderRes] = await Promise.all([
    supabase.from('push_subscriptions').select('user_id, endpoint, p256dh, auth').in('user_id', recipients),
    supabase.from('profiles').select('display_name').eq('user_id', msg.sender_id).maybeSingle(),
  ])

  const who = senderRes.data?.display_name || 'Someone'
  const text = convo.is_group
    ? `${who} sent a message in ${convo.name || 'a group chat'}`
    : `${who} sent you a message`

  const payload = JSON.stringify({
    title: 'Connext',
    body: text,
    tag: `dm-${convo.id}`,
    url: `/?dm=${convo.id}`,
  })

  await Promise.allSettled(
    (subsRes.data || []).map(async (s) => {
      try {
        await webpush.sendNotification(
          { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          payload,
        )
      } catch (e) {
        console.error('dm push failed', s.endpoint.slice(0, 40), e && e.statusCode, e && e.body)
        if (e && (e.statusCode === 404 || e.statusCode === 410)) {
          await supabase.from('push_subscriptions').delete().eq('endpoint', s.endpoint)
        }
      }
    }),
  )

  return res.status(200).send('sent')
}