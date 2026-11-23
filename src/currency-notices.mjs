// Published notices may remain queued while readers finish them. They must not
// become the first change in a new burst, or evict its actual first change.
export function queueCurrencyNotice(queue, announcement, published = []) {
  const pending = queue.filter((item) => !published.includes(item.id));
  return pending.length ? [pending[0], announcement] : [announcement];
}

export function currencyNoticeText(queue) {
  if (!queue.length) return "";
  const first = queue[0], newest = queue.at(-1);
  const changes = first.id === newest.id
    ? first.currency
    : `${first.currency}, then ${newest.currency}`;
  return `Currency updated to ${changes}. Amounts were not converted.`;
}
