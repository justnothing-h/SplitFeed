/**
 * Outlays Core Constants & Date Helpers (zero demo/seed data).
 */

export const CATEGORIES = [
  { id: 'FOOD', label: 'Food', emoji: '☕', color: '#E4E4E7', inPicker: true },
  { id: 'GROCERY', label: 'Groceries', emoji: '🛒', color: '#F4F4F5', inPicker: true },
  { id: 'TRAVEL', label: 'Travel', emoji: '🚆', color: '#D4D4D8', inPicker: true },
  { id: 'MOVIES', label: 'Movies', emoji: '🎬', color: '#A1A1AA', inPicker: true },
  { id: 'SHOPPING', label: 'Shopping', emoji: '🛍️', color: '#E4E4E7', inPicker: true },
  { id: 'TECH', label: 'Bills', emoji: '⚡', color: '#71717A', inPicker: true },
  { id: 'RENT', label: 'Rent', emoji: '🏠', color: '#52525B', inPicker: true },
  { id: 'HEALTH', label: 'Health', emoji: '💊', color: '#A1A1AA', inPicker: true },
  { id: 'OTHER', label: 'Other', emoji: '✨', color: '#71717A', inPicker: true },
  // Legacy & internal categories kept for display compatibility on historical rows
  { id: 'CHAI', label: 'Chai', emoji: '☕', color: '#D4D4D8', inPicker: false },
  { id: 'SNACKS', label: 'Snacks', emoji: '🥟', color: '#E4E4E7', inPicker: false },
  { id: 'CAB', label: 'Cab', emoji: '🚕', color: '#A1A1AA', inPicker: false },
  { id: 'SETTLED', label: 'Settled', emoji: '🤝', color: '#3F3F46', inPicker: false },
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
  '#FFFFFF',
  '#E4E4E7',
  '#A1A1AA',
  '#22C55E',
  '#EF4444',
  '#71717A',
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
