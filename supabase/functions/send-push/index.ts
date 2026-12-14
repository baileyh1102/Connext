// @ts-nocheck
import { createClient } from 'npm:@supabase/supabase-js@2'
import webpush from 'npm:web-push@3.6.7'

const supabase = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
)

webpush.setVapidDetails(
  Deno.env.get('VAPID_SUBJECT')!,
  Deno.env.get('VAPID_PUBLIC_KEY')!,
  Deno.env.get('VAPID_PRIVATE_KEY')!,
)

Deno.serve(async (req) => {
  if (req.headers.get('x-webhook-secret') !== Deno.env.get('WEBHOOK_SECRET')) {
    return new Response('unauthorized', { status: 401 })
  }

  const body = await req.json()
  if (body.type !== 'INSERT' || body.table !== 'messages') return new Response('ignored')
  const msg = body.record

  const { data: channel } = await supabase
    .from('channels')
    .select('id, name, server_id, category_id')
    .eq('id', msg.channel_id)
    .single()
  if (!channel) return new Response('no channel')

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
  const mentionedIds: string[] = msg.mentioned_user_ids || []

  const canView = (uid: string) => {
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
    .map((m) => m.user_id as string)
    .filter((uid) => uid !== msg.user_id)
    .filter((uid) => canView(uid))
    .filter((uid) => mentionedIds.includes(uid) || !muted.has(uid))

  if (recipients.length === 0) return new Response('no recipients')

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
        url: '/',
      })
      try {
        await webpush.sendNotification(
          { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          payload,
        )
      } catch (e: any) {
        if (e?.statusCode === 404 || e?.statusCode === 410) {
          await supabase.from('push_subscriptions').delete().eq('endpoint', s.endpoint)
        }
      }
    }),
  )

  return new Response('sent')
})