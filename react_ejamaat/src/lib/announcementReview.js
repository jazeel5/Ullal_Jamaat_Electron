export function announcementDateKey(value) {
  if (!value) return null;
  const match = String(value).match(/^(\d{4}-\d{2}-\d{2})(?:$|T)/);
  if (!match) return null;
  const date = new Date(`${match[1]}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0,10) === match[1] ? match[1] : null;
}
export function jamaatDay(value = new Date()) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  const parts = new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(date);
  const part = type => parts.find(item => item.type === type).value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}
export function announcementIsExpired(item, now = new Date()) {
  const end = announcementDateKey(item?.expireDate) || announcementDateKey(item?.eventDate);
  return Boolean(end && end < jamaatDay(now));
}
export function matchesAnnouncementDates(item, from = '', through = '') {
  if (!from && !through) return true;
  const published = item?.createdAt ? jamaatDay(item.createdAt) : null;
  return Boolean(published && (!from || published >= from) && (!through || published <= through));
}
export function announcementDraftError(draft) {
  if (!draft.title?.trim() || !draft.description?.trim()) return 'Enter a title and the announcement details.';
  if (draft.title.trim().length > 200) return 'Keep the title within 200 characters.';
  if (draft.description.trim().length > 20000) return 'Keep the announcement details within 20,000 characters.';
  if ((draft.eventDate && !announcementDateKey(draft.eventDate)) || (draft.expireDate && !announcementDateKey(draft.expireDate))) return 'Choose valid event and expiry dates.';
  if (draft.eventDate && draft.expireDate && draft.expireDate < draft.eventDate) return 'The expiry date must be on or after the event date.';
  return '';
}
export function announcementAudienceLabel(item) {
  const kariyas = Array.isArray(item?.targetKariyas) ? item.targetKariyas.length : 0;
  const mohallas = Array.isArray(item?.targetMohallas) ? item.targetMohallas.length : 0;
  if (!kariyas && !mohallas) return 'Entire Jamaat';
  return [kariyas ? `${kariyas} kariya${kariyas === 1 ? '' : 's'}` : '', mohallas ? `${mohallas} mohalla${mohallas === 1 ? '' : 's'}` : ''].filter(Boolean).join(' · ');
}

export function announcementQueuedWriteError(result, action = 'save') {
  if (result?.offline?.source !== 'queue') return '';
  return action === 'delete'
    ? 'Reconnect to delete this announcement. The notice has not been removed.'
    : 'Reconnect to save this announcement. Your draft is kept open; it has not been published.';
}
