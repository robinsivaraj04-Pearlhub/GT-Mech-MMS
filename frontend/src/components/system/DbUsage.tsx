import { useEffect, useState } from 'react';
import { Database, RefreshCw, AlertTriangle } from 'lucide-react';
import { apiFetch } from '../../utils/api';

// Settings → Database usage (Manager / Deputy): space used in MongoDB Atlas vs the free-tier limit, largest collections.
interface Coll { name: string; model: string; module: string; count: number; dataBytes: number; storageBytes: number; indexBytes: number }
interface Usage { dbName: string; limitMb: number; objects: number; dataBytes: number; storageBytes: number; indexBytes: number; collections: Coll[]; at: string }

const MB = 1024 * 1024;
const mb = (b: number) => b >= MB * 10 ? `${(b / MB).toFixed(0)} MB` : b >= MB ? `${(b / MB).toFixed(1)} MB` : b >= 1024 ? `${(b / 1024).toFixed(0)} KB` : `${b} B`;

export default function DbUsage() {
  const [u, setU] = useState<Usage | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [all, setAll] = useState(false);
  const load = async () => { setBusy(true); setErr(''); try { setU(await apiFetch('/api/system/db-usage')); } catch (e: any) { setErr(e?.message || 'Could not read the database size'); } finally { setBusy(false); } };
  useEffect(() => { load(); }, []);

  const used = u ? u.storageBytes + u.indexBytes : 0, limit = (u?.limitMb || 512) * MB, pct = limit ? used / limit * 100 : 0;
  const col = pct >= 90 ? '#DC2626' : pct >= 80 ? '#D97706' : '#16A34A';
  const max = Math.max(1, ...(u?.collections || []).map(c => c.storageBytes + c.indexBytes));
  const list = (u?.collections || []).filter(c => all || c.count > 0 || c.storageBytes + c.indexBytes > 0);
  const shown = all ? list : list.slice(0, 12);
  return (
    <div className="glass-card" style={{ padding: 24 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14 }}>
        <Database size={16}/><div style={{ fontSize: 14, fontWeight: 700, color: '#1e293b' }}>Database usage</div>
        {u && <span style={{ fontSize: 11, color: '#94a3b8' }}>MongoDB Atlas · database “{u.dbName}” · checked {new Date(u.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</span>}
        <button onClick={load} disabled={busy} className="btn-secondary" style={{ marginLeft: 'auto', fontSize: 12, display: 'flex', alignItems: 'center', gap: 5, padding: '5px 10px' }}><RefreshCw size={12} className={busy ? 'spin' : ''}/> Refresh</button>
      </div>
      {err && <div style={{ fontSize: 13, color: '#B91C1C', background: '#FEF2F2', border: '1px solid #FECACA', borderRadius: 8, padding: '10px 12px' }}>{err}</div>}
      {!u && !err && <div style={{ fontSize: 13, color: '#64748b' }}>Reading the database size…</div>}
      {u && <>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
          <span style={{ fontSize: 28, fontWeight: 800, color: col }}>{mb(used)}</span>
          <span style={{ fontSize: 15, color: '#475569', fontWeight: 600 }}>of {u.limitMb} MB used</span>
          <span style={{ fontSize: 15, fontWeight: 800, color: col }}>({pct < 1 ? pct.toFixed(1) : pct.toFixed(0)}%)</span>
          <span style={{ marginLeft: 'auto', fontSize: 12, color: '#64748b' }}>{mb(Math.max(0, limit - used))} free</span>
        </div>
        <div style={{ height: 12, borderRadius: 6, background: '#E2E8F0', overflow: 'hidden', margin: '8px 0 6px' }}>
          <div style={{ width: `${Math.min(100, Math.max(pct, 0.5))}%`, height: '100%', background: col, borderRadius: 6 }}/>
        </div>
        <div style={{ fontSize: 11.5, color: '#64748b' }}>Data {mb(u.dataBytes)} · stored on disk {mb(u.storageBytes)} · indexes {mb(u.indexBytes)} · {u.objects.toLocaleString('en-US')} records in {u.collections.length} collections. Used = storage + indexes (what counts towards the Atlas limit).</div>
        {pct >= 80 && <div style={{ marginTop: 10, fontSize: 12.5, color: pct >= 90 ? '#991B1B' : '#92400E', background: pct >= 90 ? '#FEF2F2' : '#FFFBEB', border: `1px solid ${pct >= 90 ? '#FECACA' : '#FCD34D'}`, borderRadius: 8, padding: '8px 12px', display: 'flex', gap: 8 }}>
          <AlertTriangle size={15} style={{ flexShrink: 0, marginTop: 1 }}/>
          <span><b>The database is {pct >= 90 ? 'almost full' : 'filling up'}.</b> When it reaches {u.limitMb} MB, saving new records stops. Remove old files / photos that are not needed (largest collections below) or move to a bigger Atlas tier.</span></div>}

        <div style={{ fontSize: 12, fontWeight: 700, color: '#334155', margin: '18px 0 6px', display: 'flex', alignItems: 'center' }}>
          Where the space goes
          <label style={{ marginLeft: 'auto', fontSize: 11.5, fontWeight: 500, color: '#64748b', display: 'flex', alignItems: 'center', gap: 5 }}><input type="checkbox" checked={all} onChange={e => setAll(e.target.checked)}/> show all collections</label>
        </div>
        <table className="data-table" style={{ fontSize: 12, width: '100%' }}>
          <thead><tr><th>Module</th><th style={{ textAlign: 'right' }}>Records</th><th style={{ textAlign: 'right' }}>Size</th><th style={{ width: '32%' }}>Share</th></tr></thead>
          <tbody>{shown.map(c => { const sz = c.storageBytes + c.indexBytes, sh = used ? sz / used * 100 : 0; return (
            <tr key={c.name}>
              <td><b>{c.module}</b> <span style={{ fontSize: 10.5, color: '#94a3b8' }}>{c.name}</span></td>
              <td style={{ textAlign: 'right' }}>{c.count.toLocaleString('en-US')}</td>
              <td style={{ textAlign: 'right', fontWeight: 700 }}>{mb(sz)}</td>
              <td><div style={{ display: 'flex', alignItems: 'center', gap: 6 }}><div style={{ flex: 1, height: 6, borderRadius: 3, background: '#EEF2F7' }}><div style={{ width: `${sz / max * 100}%`, height: 6, borderRadius: 3, background: '#3B82F6' }}/></div><span style={{ fontSize: 11, color: '#64748b', width: 38, textAlign: 'right' }}>{sh.toFixed(sh < 10 ? 1 : 0)}%</span></div></td>
            </tr>); })}</tbody>
        </table>
        {!all && list.length > shown.length && <div style={{ fontSize: 11.5, color: '#94a3b8', marginTop: 6 }}>Showing the 12 largest of {list.length}. Tick “show all collections” for the rest.</div>}
      </>}
    </div>
  );
}
