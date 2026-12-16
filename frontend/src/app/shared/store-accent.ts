/** Brand-independent accent colour per store, used for chips, badges and chart lines. */
const ACCENTS: Record<string, string> = {
  tesco: '#2563eb',
  auchan: '#db2777',
};

export function storeAccent(storeId: string, theme = document.documentElement.dataset['theme']): string {
  if (theme === 'dark') {
    if (storeId === 'tesco') return '#99c6ff';
    if (storeId === 'auchan') return '#ff99c9';
  }
  return ACCENTS[storeId] ?? '#64748b';
}
