/**
 * Outlays Core Constants & Date Helpers (zero demo/seed data).
 */

export const CATEGORIES = [
  { id: 'FOOD', label: 'FOOD', emoji: '🍽️', color: '#E4E4E7' },
  { id: 'CHAI', label: 'CHAI', emoji: '☕', color: '#D4D4D8' },
  { id: 'CAB', label: 'CAB', emoji: '🚕', color: '#A1A1AA' },
  { id: 'GROCERY', label: 'GROCERY', emoji: '🛒', color: '#F4F4F5' },
  { id: 'TECH', label: 'TECH', emoji: '⚡', color: '#71717A' },
  { id: 'RENT', label: 'RENT', emoji: '🏠', color: '#52525B' },
  { id: 'SETTLED', label: 'SETTLED', emoji: '🤝', color: '#3F3F46' },
];

export const AVATAR_GLYPHS = [
  { id: 'orb', label: 'Orb' },
  { id: 'bolt', label: 'Bolt' },
  { id: 'prism', label: 'Prism' },
  { id: 'cat', label: 'Cat' },
  { id: 'ghost', label: 'Ghost' },
  { id: 'bot', label: 'Bot' },
  { id: 'alien', label: 'Orbit' },
  { id: 'vinyl', label: 'Disc' },
];

export const ACCENT_COLORS = [
  '#F5F5F7',
  '#E4E4E7',
  '#D4D4D8',
  '#A1A1AA',
  '#71717A',
  '#52525B',
];

export function getLocalTodayISO() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getOffsetDateISO(daysAgo) {
  const now = new Date();
  now.setDate(now.getDate() - daysAgo);
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}
