import { Component, type ReactNode } from 'react';

// Shows the error instead of a blank (white) page when a page crashes, with Reload and
// "Clear cache & reload" (removes the offline app copy / service worker, e.g. after an update).
export async function clearAppCacheAndReload() {
  try { const regs = await navigator.serviceWorker?.getRegistrations?.(); await Promise.all((regs || []).map(r => r.unregister())); } catch { /* ignore */ }
  try { const keys = await caches?.keys?.(); await Promise.all((keys || []).map(k => caches.delete(k))); } catch { /* ignore */ }
  window.location.reload();
}

export default class ErrorBoundary extends Component<{ children: ReactNode; where?: string }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error, info: { componentStack?: string | null }) { console.error('Page error', error, info?.componentStack); }
  render() {
    const e = this.state.error;
    if (!e) return this.props.children;
    return (
      <div style={{ margin: '24px auto', maxWidth: 640, padding: 22, borderRadius: 14, background: '#fff', border: '1px solid #FECACA', boxShadow: '0 4px 16px rgba(0,0,0,.06)', fontFamily: 'inherit' }}>
        <div style={{ fontSize: 17, fontWeight: 800, color: '#B91C1C' }}>This page could not be shown</div>
        <div style={{ fontSize: 13, color: '#475569', margin: '6px 0 12px' }}>Something went wrong{this.props.where ? ` on ${this.props.where}` : ''}. Try <b>Reload</b>. If it stays like this after an update, use <b>Clear cache &amp; reload</b>. If it still fails, send a screenshot of this box to the administrator.</div>
        <pre style={{ fontSize: 12, background: '#FEF2F2', color: '#991B1B', padding: '10px 12px', borderRadius: 8, whiteSpace: 'pre-wrap', wordBreak: 'break-word', margin: 0 }}>{String(e?.message || e)}{e?.stack ? '\n' + e.stack.split('\n').slice(1, 4).join('\n') : ''}</pre>
        <div style={{ display: 'flex', gap: 8, marginTop: 14, flexWrap: 'wrap' }}>
          <button onClick={() => window.location.reload()} style={{ padding: '8px 14px', borderRadius: 8, border: 'none', background: '#2563EB', color: '#fff', fontWeight: 700, cursor: 'pointer' }}>Reload</button>
          <button onClick={clearAppCacheAndReload} style={{ padding: '8px 14px', borderRadius: 8, border: '1px solid #CBD5E1', background: '#fff', color: '#334155', fontWeight: 700, cursor: 'pointer' }}>Clear cache &amp; reload</button>
          <button onClick={() => { window.location.href = '/dashboard'; }} style={{ padding: '8px 14px', borderRadius: 8, border: '1px solid #CBD5E1', background: '#fff', color: '#334155', fontWeight: 700, cursor: 'pointer' }}>Go to dashboard</button>
        </div>
      </div>
    );
  }
}
