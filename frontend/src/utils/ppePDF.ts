import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { COMPANY_NAME, COMPANY_LOC, DEPT_NAME } from '../config/dept';
import { monthLabel, ruleText, type PpeRequest } from '../config/ppe';

// PDF of a PPE request for the Safety team. Monthly: summary + employee-wise sheet (landscape).
// Project: project details + quantities (portrait).

async function logoPng(): Promise<string | null> {
  try {
    const svg = await (await fetch('/logo.svg')).text();
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
    return await new Promise<string>((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const c = document.createElement('canvas'); c.width = 600; c.height = 120;
        const ctx = c.getContext('2d')!; ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, 600, 120);
        ctx.drawImage(img, 0, 0, 600, 120); URL.revokeObjectURL(url); resolve(c.toDataURL('image/jpeg', 0.9));
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(); };
      img.src = url;
    });
  } catch { return null; }
}
const d8 = (s?: string) => { if (!s) return ''; const d = new Date(s.length === 10 ? s + 'T00:00:00' : s); return isNaN(d.getTime()) ? s : d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }); };
const BLUE: [number, number, number] = [30, 64, 175];
// The PDF base font has no ≥ ≤ ✓ etc. — replace them so the text prints correctly
const pdfSafe = (v: any) => typeof v === 'string' ? v.replace(/≥/g, '>=').replace(/≤/g, '<=').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[^\x00-\xFF—–•]/g, '') : v;
const safeRows = (rows: any[][]) => rows.map(r => r.map(pdfSafe));

export const ppeFileName = (r: PpeRequest) => r.type === 'Monthly'
  ? `PPE_Request_${monthLabel(r.month).replace(' ', '_')}_${r.requestNo}.pdf`
  : `PPE_Request_${(r.project?.name || 'Project').replace(/[^\w]+/g, '_').slice(0, 40)}_${r.requestNo}.pdf`;

// sizeTypeOf: itemId → 'shoe' | 'coverall' | 'glove' | '' — a size prints only when that kind of item is given
export async function buildPpePdf(r: PpeRequest, requestedBy: string, sizeTypeOf: Record<string, string> = {}): Promise<jsPDF> {
  const monthly = r.type === 'Monthly';
  const doc = new jsPDF({ orientation: monthly ? 'landscape' : 'portrait', unit: 'mm', format: 'a4', compress: true });
  const pw = doc.internal.pageSize.getWidth(), ph = doc.internal.pageSize.getHeight(), M = 12;
  const logo = await logoPng();
  if (logo) doc.addImage(logo, 'JPEG', M, 8, 50, 10);
  const title = pdfSafe(monthly ? `PPE Request — ${monthLabel(r.month)}` : `PPE Request — ${r.project?.name || 'Project'}`);
  doc.setFont('helvetica', 'bold'); doc.setTextColor(...BLUE);
  let fs = 15; doc.setFontSize(fs);
  while (fs > 9 && doc.getTextWidth(title) > pw - 2 * M - 58) doc.setFontSize(--fs);   // keep clear of the logo
  doc.text(title, pw - M, 13, { align: 'right' });
  doc.setFont('helvetica', 'normal'); doc.setTextColor(80);
  const sub = `${COMPANY_NAME}, ${COMPANY_LOC} · ${DEPT_NAME} Department · Ref ${r.requestNo} · ${d8(new Date().toISOString())}`;
  let ss = 9; doc.setFontSize(ss);
  while (ss > 6.5 && doc.getTextWidth(sub) > pw - 2 * M - 58) doc.setFontSize(ss -= 0.5);
  doc.text(sub, pw - M, 18.5, { align: 'right' });
  doc.setDrawColor(...BLUE); doc.setLineWidth(0.5); doc.line(M, 22, pw - M, 22);
  let y = 28;
  doc.setTextColor(30); doc.setFontSize(10);
  doc.text(`To: Safety Department`, M, y); doc.text(pdfSafe(`From: ${requestedBy || `${DEPT_NAME} Manager`}`), M + (monthly ? 90 : 70), y); y += 6;

  const head = { fillColor: BLUE, textColor: 255, fontStyle: 'bold' as const, fontSize: 8.5 };
  if (monthly) {
    const used = r.items.filter(it => r.lines.some(l => Number(l.qty?.[it.itemId]) > 0));
    const total = (id: string) => r.lines.reduce((s, l) => s + (Number(l.qty?.[id]) || 0), 0);
    doc.setFontSize(10); doc.text(`Monthly PPE for ${r.lines.filter(l => used.some(it => Number(l.qty?.[it.itemId]) > 0)).length} employees — ${monthLabel(r.month)}`, M, y); y += 3;
    autoTable(doc, {
      startY: y, margin: { left: M, right: M }, head: [['#', 'PPE item', 'Specification / standard', 'Unit', 'Total qty']],
      body: safeRows(used.map((it, i) => [i + 1, it.name, it.spec, it.unit, total(it.itemId)])),
      foot: [['', 'Total', '', '', used.reduce((s, it) => s + total(it.itemId), 0)]],
      headStyles: head, footStyles: { fillColor: [241, 245, 249], textColor: 30, fontStyle: 'bold' }, styles: { fontSize: 8.5, cellPadding: 1.6 },
      columnStyles: { 0: { cellWidth: 8 }, 3: { cellWidth: 16 }, 4: { cellWidth: 20, halign: 'center', fontStyle: 'bold' } },
    });
    y = (doc as any).lastAutoTable.finalY + 7;
    if (y > ph - 40) { doc.addPage(); y = 16; }
    doc.setFontSize(10); doc.setFont('helvetica', 'bold'); doc.text('Employee-wise distribution', M, y); doc.setFont('helvetica', 'normal'); y += 3;
    const short = (n: string) => n.replace(/\s*[—(].*$/, '').slice(0, 22);
    const lines = r.lines.filter(l => used.some(it => Number(l.qty?.[it.itemId]) > 0));
    const gets = (l: any, t: string) => used.some(it => sizeTypeOf[it.itemId] === t && Number(l.qty?.[it.itemId]) > 0);
    const sizeText = (l: any) => [gets(l, 'shoe') && l.shoeSize && `Shoe ${l.shoeSize}`, gets(l, 'coverall') && l.coverallSize && `Cov ${l.coverallSize}`, gets(l, 'glove') && l.gloveSize && `Glv ${l.gloveSize}`].filter(Boolean).join(' · ');
    const withSizes = lines.some(l => sizeText(l));   // no size column when nobody gets a sized item
    autoTable(doc, {
      startY: y, margin: { left: M, right: M },
      head: [safeRows([['#', 'Employee', 'ID', ...(withSizes ? ['Sizes'] : []), ...used.map(it => short(it.name)), 'Remarks']])[0]],
      body: safeRows(lines.map((l, i) => [i + 1, l.empName, l.empId === 'GENERAL' ? 'Stock' : l.empId, ...(withSizes ? [sizeText(l)] : []),
        ...used.map(it => Number(l.qty?.[it.itemId]) || ''), l.remarks || ''])),
      foot: [['', 'Total', '', ...(withSizes ? [''] : []), ...used.map(it => total(it.itemId)), '']],
      headStyles: { ...head, fontSize: used.length > 10 ? 6.5 : 7.5, halign: 'center', valign: 'middle' }, footStyles: { fillColor: [241, 245, 249], textColor: 30, fontStyle: 'bold', halign: 'center' },
      styles: { fontSize: used.length > 10 ? 7 : 8, cellPadding: 1.2, halign: 'center' },
      columnStyles: { 0: { cellWidth: 7 }, 1: { halign: 'left', cellWidth: 38 }, 2: { cellWidth: 14 }, ...(withSizes ? { 3: { cellWidth: 24, fontSize: 6.5 } } : {}) },
    });
    y = (doc as any).lastAutoTable.finalY + 6;
  } else {
    const p = r.project!;
    autoTable(doc, {
      startY: y, margin: { left: M, right: M }, theme: 'grid',
      body: safeRows([['Project', p.name], ['Location / area', p.location || ''], ['Manpower', `${p.manpower} persons${p.manpowerType ? ` · ${p.manpowerType}` : ''}${p.contractor ? ` (${p.contractor})` : ''}`],
        ['Duration', `${d8(p.startDate)} to ${d8(p.endDate)} — ${p.days} day${p.days === 1 ? '' : 's'}`]]),
      styles: { fontSize: 9.5, cellPadding: 2 }, columnStyles: { 0: { cellWidth: 40, fontStyle: 'bold', fillColor: [241, 245, 249] } },
    });
    y = (doc as any).lastAutoTable.finalY + 6;
    const rows = r.projLines.filter(l => l.include && l.qty > 0);
    autoTable(doc, {
      startY: y, margin: { left: M, right: M }, head: [['#', 'PPE item', 'Specification / standard', 'Basis', 'Qty', 'Unit']],
      body: safeRows(rows.map((l, i) => [i + 1, l.name, l.spec, ruleText(l.projectQty, l.projectPer, l.unit), l.qty, l.unit])),
      foot: [['', 'Total', '', '', rows.reduce((s, l) => s + l.qty, 0), '']],
      headStyles: head, footStyles: { fillColor: [241, 245, 249], textColor: 30, fontStyle: 'bold' }, styles: { fontSize: 8.5, cellPadding: 1.8 },
      columnStyles: { 0: { cellWidth: 8 }, 3: { cellWidth: 34, fontSize: 7.5 }, 4: { cellWidth: 14, halign: 'center', fontStyle: 'bold' }, 5: { cellWidth: 14 } },
    });
    y = (doc as any).lastAutoTable.finalY + 6;
  }
  if (r.notes) { doc.setFontSize(9); doc.setTextColor(60); const t = doc.splitTextToSize(pdfSafe(`Notes: ${r.notes}`), pw - 2 * M); if (y + t.length * 4.5 > ph - 30) { doc.addPage(); y = 16; } doc.text(t, M, y); y += t.length * 4.5 + 4; }
  if (y > ph - 28) { doc.addPage(); y = 20; }
  doc.setDrawColor(120); doc.setLineWidth(0.2); doc.setTextColor(60); doc.setFontSize(9);
  const sy = Math.max(y + 14, ph - 24), w = (pw - 2 * M - 20) / 3;
  ['Requested by (M&U Manager)', 'Approved by', 'Issued by (Safety)'].forEach((t, i) => { const x = M + i * (w + 10); doc.line(x, sy, x + w, sy); doc.text(t, x + w / 2, sy + 4.5, { align: 'center' }); });
  const n = doc.getNumberOfPages();
  for (let i = 1; i <= n; i++) { doc.setPage(i); doc.setFontSize(7.5); doc.setTextColor(140); doc.text(`${r.requestNo} · page ${i} of ${n}`, pw - M, ph - 6, { align: 'right' }); }
  return doc;
}
