export function extractHashtags(text = '') {
  if (!text) return [];
  const matches = text.match(/#[a-zA-Z0-9_]{2,40}/g) || [];
  return [...new Set(matches.map((tag) => tag.slice(1).toLowerCase()))];
}

export function isValidUuid(value) {
  return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

export async function createNotification(client, payload) {
  if (!client || !payload?.recipient_id || payload.recipient_id === payload.actor_id) return;
  try {
    await client.from('notifications').insert({
      recipient_id: payload.recipient_id,
      actor_id: payload.actor_id || null,
      type: payload.type,
      entity_type: payload.entity_type || '',
      entity_id: payload.entity_id || null,
      message: payload.message || '',
    });
  } catch (err) {
    console.warn('Notification insert skipped:', err.message);
  }
}
