import { useEffect, useMemo, useState } from 'react';
import { DataPanel, DataRow } from '../components/HardwareUI';
import { useHardware } from '../context/HardwareContext';
import { formatBytes, formatPercent } from '../lib/formatters';

/**
 * Desktop process monitor showing live OS processes with search, state filtering, sortable resource columns, and pause control.
 */
export default function ProcessesPage() {
  const { hardware } = useHardware();
  const [data, setData] = useState(null);
  const [query, setQuery] = useState('');
  const [stateFilter, setStateFilter] = useState('all');
  const [sortBy, setSortBy] = useState('cpuPercent');
  const [sortDir, setSortDir] = useState('desc');
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    let mounted = true;
    const api = window.deviceHardware;
    if (!api || typeof api.getProcesses !== 'function') return undefined;

    const load = () => {
      if (paused) return;
      api.getProcesses().then((res) => {
        if (mounted && res) setData(res);
      }).catch(() => {});
    };
    load();
    const timer = window.setInterval(load, 2000);
    return () => {
      mounted = false;
      window.clearInterval(timer);
    };
  }, [paused]);

  const toggleSort = (col) => {
    if (sortBy === col) setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'));
    else {
      setSortBy(col);
      setSortDir(col === 'name' ? 'asc' : 'desc');
    }
  };

  const filtered = useMemo(() => {
    const list = data?.processes || [];
    const q = query.trim().toLowerCase();
    return list
      .filter((p) => {
        if (stateFilter !== 'all' && String(p.state || '').toLowerCase() !== stateFilter) return false;
        if (!q) return true;
        return (
          String(p.name || '').toLowerCase().includes(q) ||
          String(p.user || '').toLowerCase().includes(q) ||
          String(p.pid).includes(q)
        );
      })
      .sort((a, b) => {
        const av = a[sortBy] ?? (sortBy === 'name' ? '' : -1);
        const bv = b[sortBy] ?? (sortBy === 'name' ? '' : -1);
        const cmp = typeof av === 'string' ? av.localeCompare(String(bv)) : av - bv;
        return sortDir === 'asc' ? cmp : -cmp;
      });
  }, [data, query, stateFilter, sortBy, sortDir]);

  if (!hardware) return null;

  if (hardware.runtime !== 'desktop') {
    return (
      <DataPanel title="Process resource monitor" icon="grid">
        <DataRow label="Access" value="Process-level CPU and memory monitoring requires the desktop app." />
      </DataPanel>
    );
  }

  const totals = data?.totals || {};

  return (
    <DataPanel title="Process-level resource monitor" icon="grid" className="full-width">
      <div className="summary-strip">
        <div className="summary-tile"><span>Total Processes</span><strong>{totals.all ?? '—'}</strong></div>
        <div className="summary-tile"><span>Running</span><strong>{totals.running ?? '—'}</strong></div>
        <div className="summary-tile"><span>Sleeping</span><strong>{totals.sleeping ?? '—'}</strong></div>
        <div className="summary-tile"><span>Aggregate CPU</span><strong>{totals.cpuPercent != null ? `${totals.cpuPercent}%` : '—'}</strong></div>
        <div className="summary-tile"><span>Resident RAM</span><strong>{totals.residentBytes ? formatBytes(totals.residentBytes) : '—'}</strong></div>
      </div>

      <div className="toolbar-row">
        <input
          type="search"
          className="inline-input"
          placeholder="Filter by process name, user, or PID…"
          aria-label="Filter processes"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <div className="toolbar-controls">
          <select
            className="inline-select"
            aria-label="Filter by process state"
            value={stateFilter}
            onChange={(e) => setStateFilter(e.target.value)}
          >
            <option value="all">All states</option>
            <option value="running">Running</option>
            <option value="sleeping">Sleeping</option>
            <option value="blocked">Blocked</option>
          </select>
          <button
            type="button"
            className={`pill-btn ${paused ? 'active' : ''}`}
            onClick={() => setPaused((p) => !p)}
          >
            {paused ? 'Resume' : 'Pause'}
          </button>
        </div>
      </div>

      <div className="table-scroll">
        <table className="diagnostics-table">
          <thead>
            <tr>
              <th><button type="button" className="sort-btn" onClick={() => toggleSort('name')}>Process {sortBy === 'name' ? (sortDir === 'asc' ? '▲' : '▼') : ''}</button></th>
              <th><button type="button" className="sort-btn" onClick={() => toggleSort('pid')}>PID {sortBy === 'pid' ? (sortDir === 'asc' ? '▲' : '▼') : ''}</button></th>
              <th>User</th>
              <th>State</th>
              <th><button type="button" className="sort-btn" onClick={() => toggleSort('cpuPercent')}>CPU % {sortBy === 'cpuPercent' ? (sortDir === 'asc' ? '▲' : '▼') : ''}</button></th>
              <th><button type="button" className="sort-btn" onClick={() => toggleSort('memoryPercent')}>Mem % {sortBy === 'memoryPercent' ? (sortDir === 'asc' ? '▲' : '▼') : ''}</button></th>
              <th><button type="button" className="sort-btn" onClick={() => toggleSort('residentBytes')}>RSS {sortBy === 'residentBytes' ? (sortDir === 'asc' ? '▲' : '▼') : ''}</button></th>
              <th>Children</th>
            </tr>
          </thead>
          <tbody>
            {filtered.slice(0, 120).map((proc) => (
              <tr key={`${proc.pid}-${proc.started || ''}`}>
                <td className="strong-cell">{proc.name}</td>
                <td className="mono">{proc.pid}</td>
                <td>{proc.user || '—'}</td>
                <td><span className={`status-badge state-${proc.state || 'unknown'}`}>{proc.state || 'unknown'}</span></td>
                <td className="mono">{formatPercent(proc.cpuPercent)}</td>
                <td className="mono">{formatPercent(proc.memoryPercent)}</td>
                <td className="mono">{proc.residentBytes ? formatBytes(proc.residentBytes) : '—'}</td>
                <td className="mono">{proc.childCount ?? 0}</td>
              </tr>
            ))}
            {!filtered.length && (
              <tr>
                <td colSpan={8} className="empty-table-cell">
                  {data ? 'No processes match the current filter.' : 'Loading process list…'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <p className="muted-footnote">
        Command-line arguments and full executable paths are intentionally omitted for privacy.
      </p>
    </DataPanel>
  );
}
