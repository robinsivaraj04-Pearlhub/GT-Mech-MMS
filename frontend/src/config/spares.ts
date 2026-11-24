// Shared by Spare Inventory (issue slip) and Spare Consumption
export const SPARE_USE_AREAS = ['Batch Plant', 'Furnace', 'Rolling Machine', 'Lehr', 'Cutting Line', 'Solar Processing Line', 'Switchgear', 'Substation-1', 'Substation-2', 'Green House', 'Utility', 'General'];
export const SPARE_PURPOSES = ['Breakdown repair', 'Preventive maintenance', 'Replacement / upgrade', 'Project / modification', 'Shutdown job', 'Other'];

const esc = (s: any) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' } as any)[c]);
const fmtD = (s?: string) => { if (!s) return ''; const d = new Date(s.length === 10 ? s + 'T00:00:00' : s); return isNaN(d.getTime()) ? s : d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }); };
const nameOnly = (s: string) => (s || '').replace(/\s*\(.*\)$/, '');

// Printable spare issue slip with signature lines
export function printIssueSlip(s: any) {
  const row = (k: string, v: any) => `<tr><th>${k}</th><td>${esc(v) || '&nbsp;'}</td></tr>`;
  const html = `<html><head><title>${esc(s.slipNo)}</title><style>
    body{font-family:Arial,sans-serif;font-size:11pt;margin:24px;color:#111} h2{margin:6px 0 2px} .sub{color:#555;font-size:10pt;margin-bottom:12px}
    table{width:100%;border-collapse:collapse;margin-bottom:12px} th,td{border:1px solid #999;padding:6px 8px;text-align:left;vertical-align:top} th{width:30%;background:#f1f5f9}
    .sig{display:flex;gap:20px;margin-top:40px} .sig div{flex:1;border-top:1px solid #333;padding-top:4px;font-size:10pt;text-align:center}
  </style></head><body>
    <img src="${window.location.origin}/logo.svg" style="height:40px" onerror="this.style.display='none'"/>
    <h2>Spare Issue Slip — ${esc(s.slipNo)}</h2><div class="sub">E&amp;I Department · ${fmtD(s.issueDate)}</div>
    <table>${row('Spare code', s.spareCode)}${row('Description', s.itemName)}${row('Store', s.storeName)}${row('Quantity issued', `${s.quantity} ${s.unit || ''}`)}
      ${row('Unit price / value', s.unitPrice ? `AED ${Number(s.unitPrice).toLocaleString('en-US')} / AED ${(s.unitPrice * s.quantity).toLocaleString('en-US', { maximumFractionDigits: 2 })}` : '')}
      ${row('Stock before → after', `${s.stockBefore} → ${s.stockAfter}`)}</table>
    <table>${row('Issued to', `${s.issuedToName}${s.issuedToEmpId ? ` (${s.issuedToEmpId})` : ''}`)}${row('Area', s.area)}${row('Equipment / machine', s.equipment)}
      ${row('Purpose', s.purpose)}${row('Job / WO ref.', s.jobRef)}${row('Remarks', s.remarks)}${row('Slip made by', nameOnly(s.issuedBy))}</table>
    ${(s.returns || []).length ? `<table>${(s.returns || []).map((r: any) => row(`Returned ${fmtD(r.date)}`, `${r.qty} ${s.unit || ''} — ${r.remarks || ''} (${nameOnly(r.by)})`)).join('')}</table>` : ''}
    <div class="sig"><div>Issued by (store)</div><div>Received by</div><div>Approved by</div></div>
    <script>window.onload=()=>setTimeout(()=>window.print(),300)</script></body></html>`;
  const w = window.open('', '_blank'); if (!w) return; w.document.write(html); w.document.close();
}
