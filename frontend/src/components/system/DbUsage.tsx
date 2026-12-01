import { useEffect, useState } from 'react';
import { Database, RefreshCw, AlertTriangle, ImageDown } from 'lucide-react';
import { apiFetch } from '../../utils/api';
import { shrinkImageDataUrl, dataUrlBytes } from '../../utils/image';

// Settings → Database usage (Manager / Deputy): space used in the MongoDB Atlas cluster vs the free-tier limit,
// every database on the cluster (Atlas counts them all), the largest collections of the MMS database, photo clean-up.
interface Coll { name: string; model: string; module: string; count: number; dataBytes: number; storageBytes: number; indexBytes: number }
interface Db { name: string; current: boolean; dataBytes: number; indexBytes: number; storageBytes: number; collections: number; objects: number }
interface Usage { dbName: string; limitMb: number; objects: number; dataBytes: number; storageBytes: number; indexBytes: number; collections: Coll[]; cluster: { dbs: Db[]; dataBytes: number; indexBytes: number } | null; at: string }

const MB = 1024 * 1024;
const mb = (b: number) => b >= MB * 10 ? `${(b / MB).toFixed(0)} MB` : b >= MB ? `${(b / MB).toFixed(1)} MB` : b >= 1024 ? `${(b / 1024).toFixed(0)} KB` : `${b} B`;
const dbNote = (d: Db) => d.current ? '' : /^sample_/i.test(d.name) ? 'Atlas sample data — not used by MMS, safe to delete' : d.name === 'test' ? 'Default database (created when a connection string has no database name) — check, then delete if not needed'
  : 'Not used by this MMS — check what it is, then delete in Atlas if not needed';

export default function DbUsage() {
  const [u, setU] = useState<Usage | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [all, setAll] = useState(false);
  const [photos, setPhotos] = useState<{ n: number; bytes: number; big: number; docs: number; docBytes: number } | null>(null);
  const [shrink, setShrink] = useState('');
  const load = async () => {
    setBusy(true); setErr('');
    try { setU(await apiFetch('/api/system/db-usage')); } catch (e: any) { setErr(e?.message || 'Could not read the database size'); }
    try {
      const emps: any[] = await apiFetch('/api/employees');
      const ph = emps.map(e => dataUrlBytes(e.photo)).filter(Boolean), docs = emps.flatMap(e => (e.documents || []).map((d: any) => dataUrlBytes(d?.dataUrl))).filter(Boolean);
      setPhotos({ n: ph.length, bytes: ph.reduce((a, b) => a + b, 0), big: ph.filter(b => b > 150 * 1024).length, docs: docs.length, docBytes: docs.reduce((a, b) => a + b, 0) });
    } catch { setPhotos(null); }
    setBusy(false);
  };
  useEffect(() => { load(); }, []);
  const shrinkPhotos = async () => {
    if (!window.confirm('Shrink all large employee photos to a passport-photo size (about 480 px, JPEG)? They still look sharp in the app and on PDFs. This cannot be undone.')) return;
    setBusy(true); setShrink('Shrinking photos…');
    let done = 0, saved = 0, failed = 0;
    try {
      const emps: any[] = await apiFetch('/api/employees');
      for (const e of emps) {
        const before = dataUrlBytes(e.photo); if (before <= 150 * 1024) continue;
        const out = await shrinkImageDataUrl(e.photo);
        if (dataUrlBytes(out) >= before) continue;
        try { await apiFetch(`/api/employees/${e.id}`, { method: 'PATCH', body: JSON.stringify({ photo: out }) }); done++; saved += before - dataUrlBytes(out); setShrink(`Shrinking photos… ${done} done`); }
        catch { failed++; }
      }
      setShrink(done ? `${done} photo${done === 1 ? '' : 's'} shrunk — about ${mb(saved)} less.${failed ? ` ${failed} could not be saved.` : ''} Atlas updates its figure within a few minutes.` : 'No large photos found.');
    } catch (e: any) { setShrink(e?.message || 'Could not shrink the photos'); }
    await load();
  };

  const cl = u?.cluster, limit = (u?.limitMb || 512) * MB;
  const used = cl ? cl.dataBytes : u ? u.dataBytes : 0;          // Atlas "Data size" (shown in the Atlas cluster overview)
  const pct = limit ? used / limit * 100 : 0;
  const col = pct >= 90 ? '#DC2626' : pct >= 80 ? '#D97706' : '#16A34A';
  const others = (cl?.dbs || []).filter(d => !d.current);
  const otherBytes = others.reduce((a, d) => a + d.dataBytes, 0);
  const sizeOf = (c: Coll) => c.dataBytes + c.indexBytes, dbTotal = (u?.dataBytes || 0) + (u?.indexBytes || 0);
  const max = Math.max(1, ...(u?.collections || []).map(sizeOf));
  const list = (u?.collections || []).filter(c => all || c.count > 0 || sizeOf(c) > 0);
  const shown = all ? list : list.slice(0, 12);
  const h3: React.CSSProperties = { fontSize: 12.5, fontWeight: 700, color: '#334155', margin: '20px 0 6px', display: 'flex', alignItems: 'center', gap: 8 };
  return (
    <div className="glass-card" style={{ padding: 24 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14, flexWrap: 'wrap' }}>
        <Database size={16}/><div style={{ fontSize: 14, fontWeight: 700, color: '#1e293b' }}>Database usage</div>
        {u && <span style={{ fontSize: 11, color: '#94a3b8' }}>MongoDB Atlas · MMS database “{u.dbName}” · checked {new Date(u.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</span>}
        <button onClick={load} disabled={busy} className="btn-secondary" style={{ marginLeft: 'auto', fontSize: 12, display: 'flex', alignItems: 'center', gap: 5, padding: '5px 10px' }}><RefreshCw size={12}/> Refresh</button>
      </div>
      {err && <div style={{ fontSize: 13, color: '#B91C1C', background: '#FEF2F2', border: '1px solid #FECACA', borderRadius: 8, padding: '10px 12px' }}>{err}</div>}
      {!u && !err && <div style={{ fontSize: 13, color: '#64748b' }}>Reading the database size…</div>}
      {u && <>
        <div style={{ fontSize: 11.5, color: '#64748b', fontWeight: 600, marginBottom: 2 }}>{cl ? 'Whole Atlas cluster (all databases) — same as “Data size” in Atlas' : `MMS database only (the login cannot list the other databases)`}</div>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
          <span style={{ fontSize: 28, fontWeight: 800, color: col }}>{mb(used)}</span>
          <span style={{ fontSize: 15, color: '#475569', fontWeight: 600 }}>of {u.limitMb} MB used</span>
          <span style={{ fontSize: 15, fontWeight: 800, color: col }}>({pct < 1 ? pct.toFixed(1) : pct.toFixed(0)}%)</span>
          <span style={{ marginLeft: 'auto', fontSize: 12, color: '#64748b' }}>{mb(Math.max(0, limit - used))} free</span>
        </div>
        <div style={{ height: 12, borderRadius: 6, background: '#E2E8F0', overflow: 'hidden', margin: '8px 0 6px', display: 'flex' }}>
          <div title={`MMS (${u.dbName})`} style={{ width: `${Math.min(100, Math.max((cl ? (cl.dbs.find(d => d.current)?.dataBytes || 0) : used) / limit * 100, 0.5))}%`, height: '100%', background: col }}/>
          {otherBytes > 0 && <div title="other databases on the cluster" style={{ width: `${Math.min(100, otherBytes / limit * 100)}%`, height: '100%', background: '#94A3B8' }}/>}
        </div>
        {cl && otherBytes > 0 && <div style={{ fontSize: 11.5, color: '#64748b' }}><span style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 2, background: col, marginRight: 4 }}/>MMS “{u.dbName}” {mb(cl.dbs.find(d => d.current)?.dataBytes || 0)} <span style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 2, background: '#94A3B8', margin: '0 4px 0 10px' }}/>other databases {mb(otherBytes)}</div>}
        {pct >= 80 && <div style={{ marginTop: 10, fontSize: 12.5, color: pct >= 90 ? '#991B1B' : '#92400E', background: pct >= 90 ? '#FEF2F2' : '#FFFBEB', border: `1px solid ${pct >= 90 ? '#FECACA' : '#FCD34D'}`, borderRadius: 8, padding: '8px 12px', display: 'flex', gap: 8 }}>
          <AlertTriangle size={15} style={{ flexShrink: 0, marginTop: 1 }}/>
          <span><b>The database is {pct >= 90 ? 'almost full' : 'filling up'}.</b> When it reaches {u.limitMb} MB, saving new records stops. Delete unused databases, shrink photos (below), or move to a bigger Atlas tier.</span></div>}

        {cl && cl.dbs.length > 0 && <>
          <div style={h3}>Databases on this cluster</div>
          <table className="data-table" style={{ fontSize: 12, width: '100%' }}>
            <thead><tr><th>Database</th><th style={{ textAlign: 'right' }}>Collections</th><th style={{ textAlign: 'right' }}>Records</th><th style={{ textAlign: 'right' }}>Data size</th><th>Note</th></tr></thead>
            <tbody>{cl.dbs.map(d => <tr key={d.name} style={{ background: d.current ? '#F0FDF4' : undefined }}>
              <td><b>{d.name}</b>{d.current && <span style={{ marginLeft: 6, fontSize: 10.5, fontWeight: 700, padding: '1px 7px', borderRadius: 10, background: '#DCFCE7', color: '#15803D' }}>used by MMS</span>}</td>
              <td style={{ textAlign: 'right' }}>{d.collections}</td><td style={{ textAlign: 'right' }}>{d.objects.toLocaleString('en-US')}</td>
              <td style={{ textAlign: 'right', fontWeight: 700 }}>{mb(d.dataBytes)}</td>
              <td style={{ fontSize: 11, color: d.current ? '#15803D' : '#B45309' }}>{d.current ? 'Keep' : dbNote(d)}</td></tr>)}</tbody>
          </table>
          {others.length > 0 && <div style={{ fontSize: 11.5, color: '#64748b', marginTop: 6 }}>To delete a database that is not needed: Atlas → <b>Browse collections</b> → hover the database name → bin icon. Make sure nothing else uses it — MMS uses only “{u.dbName}”.</div>}
        </>}

        <div style={h3}>Where the space goes in “{u.dbName}”
          <label style={{ marginLeft: 'auto', fontSize: 11.5, fontWeight: 500, color: '#64748b', display: 'flex', alignItems: 'center', gap: 5 }}><input type="checkbox" checked={all} onChange={e => setAll(e.target.checked)}/> show all collections</label>
        </div>
        <div style={{ fontSize: 11, color: '#94a3b8', marginBottom: 6 }}>Data {mb(u.dataBytes)} + indexes {mb(u.indexBytes)} · {u.objects.toLocaleString('en-US')} records in {u.collections.length} collections · space on disk {mb(u.storageBytes)} (can be larger than the data after deletions — MongoDB reuses it).</div>
        <table className="data-table" style={{ fontSize: 12, width: '100%' }}>
          <thead><tr><th>Module</th><th style={{ textAlign: 'right' }}>Records</th><th style={{ textAlign: 'right' }}>Size</th><th style={{ width: '32%' }}>Share</th></tr></thead>
          <tbody>{shown.map(c => { const sz = sizeOf(c), sh = dbTotal ? sz / dbTotal * 100 : 0; return (
            <tr key={c.name}>
              <td><b>{c.module}</b> <span style={{ fontSize: 10.5, color: '#94a3b8' }}>{c.name}</span></td>
              <td style={{ textAlign: 'right' }}>{c.count.toLocaleString('en-US')}</td>
              <td style={{ textAlign: 'right', fontWeight: 700 }} title={`data ${mb(c.dataBytes)} · indexes ${mb(c.indexBytes)} · on disk ${mb(c.storageBytes)}`}>{mb(sz)}</td>
              <td><div style={{ display: 'flex', alignItems: 'center', gap: 6 }}><div style={{ flex: 1, height: 6, borderRadius: 3, background: '#EEF2F7' }}><div style={{ width: `${sz / max * 100}%`, height: 6, borderRadius: 3, background: '#3B82F6' }}/></div><span style={{ fontSize: 11, color: '#64748b', width: 38, textAlign: 'right' }}>{sh.toFixed(sh < 10 ? 1 : 0)}%</span></div></td>
            </tr>); })}</tbody>
        </table>
        {!all && list.length > shown.length && <div style={{ fontSize: 11.5, color: '#94a3b8', marginTop: 6 }}>Showing the 12 largest of {list.length}. Tick “show all collections” for the rest.</div>}

        {photos && <>
          <div style={h3}><ImageDown size={14}/> Reduce: employee photos and resumes</div>
          <div style={{ fontSize: 12.5, color: '#475569', lineHeight: 1.5 }}>
            Photos and resumes are saved inside the employee record. <b>{photos.n}</b> photo{photos.n === 1 ? ' uses' : 's use'} <b>{mb(photos.bytes)}</b>{photos.big ? <> — <b style={{ color: '#B45309' }}>{photos.big} large</b> (over 150 KB)</> : ''}; <b>{photos.docs}</b> resume file{photos.docs === 1 ? ' uses' : 's use'} <b>{mb(photos.docBytes)}</b>.
            New photos are now shrunk automatically when uploaded.
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 8, flexWrap: 'wrap' }}>
            <button className="btn-primary" disabled={busy || !photos.big} onClick={shrinkPhotos} style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 6 }}><ImageDown size={13}/> Shrink {photos.big || ''} large photo{photos.big === 1 ? '' : 's'}</button>
            {shrink && <span style={{ fontSize: 12, color: '#15803D', fontWeight: 600 }}>{shrink}</span>}
          </div>
        </>}
      </>}
    </div>
  );
}
