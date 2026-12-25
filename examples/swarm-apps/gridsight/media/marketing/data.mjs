// Two years of monthly sales for a small online store (made up, for the demo)
export function salesTable() {
  const m = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  const t = [['Month', 'Revenue', 'Ad spend', 'Orders', 'Visitors']];
  for (let i = 0; i < 24; i++) {
    const season = 1 + 0.25 * Math.sin((i - 2) * Math.PI / 6);
    const visitors = Math.round((4200 + i * 110) * season);
    const ad = Math.round(900 + i * 35 + (i % 3) * 60);
    const orders = Math.round(visitors * 0.031 + ad * 0.02);
    const basket = 36 + ((i * 7) % 5) + (i === 16 ? -14 : 0);
    t.push([`${m[i % 12]} ${2025 + Math.floor(i / 12)}`, Math.round(orders * basket), ad, orders, visitors]);
  }
  return t;
}
