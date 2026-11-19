// 인라인 SVG 아이콘. 외부 이미지 없이 색(currentColor)만 물려받아 어디서든 쓸 수 있습니다.

const PATHS = {
  // 도구
  wrench: '<path d="M9 2.5 11 8M15 2.5 13 8"/><circle cx="12" cy="9.5" r="1.8"/><path d="M11 11 7.5 21.5M13 11l3.5 10.5"/>',
  scissors: '<circle cx="7" cy="18" r="3"/><circle cx="17" cy="18" r="3"/><path d="M8.8 15.6 17 3M15.2 15.6 7 3"/>',
  cutter: '<path d="M9 2.5h6L13.2 8h-2.4Z" fill="currentColor"/><circle cx="12" cy="10" r="1.6"/><path d="M11 11.4 8.5 16M13 11.4l2.5 4.6"/><path d="M8.5 16 7 21.5M15.5 16l1.5 5.5" stroke-width="3.4"/>',
  saw: '<path d="M2.5 9.5 14 7v7l-1.4 1.6-1.5-1.6-1.5 1.6L8.1 14l-1.5 1.6L5.1 14l-1.4 1.4L2.5 14Z"/><rect x="14" y="5.5" width="7.5" height="10" rx="2.2"/><path d="M17 9v3"/>',
  // 즉시 승리 칸
  key: '<circle cx="7" cy="12" r="4"/><path d="M11 12h10.5M17 12v3.5M20.5 12v2.5"/>',
  code: '<rect x="4.5" y="10" width="15" height="11" rx="2.5"/><path d="M8 10V7.5a4 4 0 0 1 8 0V10"/><path d="M8.5 15.5h.01M12 15.5h.01M15.5 15.5h.01" stroke-width="2.6"/>',
  // 카드 종류
  power: '<path d="M8 12h8"/><rect x="4.5" y="7" width="3.5" height="10" rx="1.2"/><rect x="16" y="7" width="3.5" height="10" rx="1.2"/><path d="M2.5 10v4M21.5 10v4"/>',
  observe: '<path d="M2 12s3.8-6.5 10-6.5S22 12 22 12s-3.8 6.5-10 6.5S2 12 2 12Z"/><circle cx="12" cy="12" r="2.8"/>',
  memory: '<rect x="4" y="3" width="16" height="18" rx="3"/><path d="M8.5 8.5h.01M12 8.5h.01M15.5 8.5h.01M8.5 12h.01M12 12h.01M15.5 12h.01M8.5 15.5h.01M12 15.5h.01M15.5 15.5h.01" stroke-width="2.4"/>',
  // 특수 카드
  brokenKey: '<circle cx="6.5" cy="13" r="3.5"/><path d="M10 13h3l1.2-2.2M15.6 15l1-2h4.9M19 13v2.5"/><path d="M13 5.5 14.5 3M16.5 6.5l2.5-1.5M10.5 6.5 8.5 5"/>',
  notMine: '<rect x="4.5" y="10" width="15" height="11" rx="2.5"/><path d="M8 10V7.5a4 4 0 0 1 8 0V10"/><path d="M10.4 14.2a1.7 1.7 0 1 1 2.4 1.6c-.5.3-.8.6-.8 1.2M12 19h.01"/>',
  fixedKey: '<circle cx="6.5" cy="14" r="3.5"/><path d="M10 14h11.5M17.5 14v3M20.5 14v2.5"/><path d="M15.5 3.5v4M13.5 5.5h4M20.5 6.5v2.5M19.2 7.8h2.6"/>',
  recall: '<path d="M9.5 18h5M10.5 21h3"/><path d="M12 3a6 6 0 0 0-3.6 10.8c.7.5 1.1 1.3 1.1 2.2h5c0-.9.4-1.7 1.1-2.2A6 6 0 0 0 12 3Z"/><path d="M10.5 8.4a1.6 1.6 0 1 1 2.3 1.5c-.5.2-.8.6-.8 1.1M12 13h.01"/>',
  // 그 외
  guard: '<path d="M12 2.5 20 5.5v6c0 5-3.6 8.3-8 10-4.4-1.7-8-5-8-10v-6Z"/><path d="m12 8 1.2 2.5 2.8.4-2 2 .5 2.8L12 14.4l-2.5 1.3.5-2.8-2-2 2.8-.4Z" fill="currentColor" stroke="none"/>',
  bike: '<circle cx="5.5" cy="16" r="3.5"/><circle cx="18.5" cy="16" r="3.5"/><path d="M5.5 16 9 8.5h6.5l3 7.5M9 8.5l3.5 7.5h-7M15.5 8.5 12.5 16M8 6h2.5M14.5 6h2.5"/>',
  beer: '<path d="M6 8h10v11a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2Z"/><path d="M16 11h2.5a1.5 1.5 0 0 1 1.5 1.5v3a1.5 1.5 0 0 1-1.5 1.5H16"/><path d="M5.5 8a2.5 2.5 0 0 1 1-4.8 3.2 3.2 0 0 1 6-.6A2.6 2.6 0 0 1 16.5 8M9.5 12v5M12.5 12v5"/>',
  lock: '<rect x="4.5" y="10" width="15" height="11" rx="2.5"/><path d="M8 10V7.500a4 4 0 0 1 8 0V10"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.500v2.500M12 19v2.500M2.5 12H5M19 12h2.500M5.3 5.3 7 7M17 17l1.7 1.700M18.7 5.3 17 7M7 17l-1.7 1.7"/>',
  book: '<path d="M4 5.500A2.5 2.5 0 0 1 6.5 3H20v15H6.500A2.5 2.5 0 0 0 4 20.500Z"/><path d="M4 20.500A2.5 2.5 0 0 0 6.5 21H20M8.5 7.500h7M8.5 11h5"/>',
  restart: '<path d="M4 12a8 8 0 1 0 2.6-5.9"/><path d="M4 4v4.500h4.5"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  trash: '<path d="M4.5 7h15M9.5 7V4.500h5V7M6.5 7l1 13.500h9L17.5 7M10 11v6M14 11v6"/>',
  check: '<path d="m5 12.5 4.5 4.500L19 7.5"/>',
};

/** @param {keyof typeof PATHS} name */
export function icon(name, className = '') {
  const body = PATHS[name];
  if (!body) return '';
  return `<svg class="icon ${className}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}
