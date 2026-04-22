import * as core from './core.js'

export function extractStats(report) {
  // /tests/:id/report returns { computedStats, analytics, source, integrity, ... }
  const s = report?.computedStats || {}
  const p95FromAnalytics = report?.analytics?.percentiles?.find(p => p.percentile === 'p95')?.value
  return {
    totalReqs: s.totalReqs ?? null,
    latency:   s.latency   ?? null,
    p95:       s.p95 ?? (p95FromAnalytics != null ? Math.round(p95FromAnalytics) : null),
    errorRate: s.errorRate ?? null,
    dataSent:  s.dataSent  ?? null,
    dataRecv:  s.dataRecv  ?? null,
  }
}

export function setStatOutputs(stats, { status, testId, rps } = {}) {
  if (testId != null) core.setOutput('test-id', testId)
  if (status != null) core.setOutput('status', status)
  core.setOutput('p95',           stats.p95 ?? '')
  core.setOutput('latency',       stats.latency ?? '')
  core.setOutput('error-rate',    stats.errorRate ?? '')
  core.setOutput('total-reqs',    stats.totalReqs ?? '')
  core.setOutput('rps',           rps ?? '')
  core.setOutput('data-sent',     stats.dataSent ?? '')
  core.setOutput('data-received', stats.dataRecv ?? '')
}

function fmtNum(v, digits = 0) {
  if (v == null) return '—'
  const n = Number(v)
  if (!Number.isFinite(n)) return String(v)
  return n.toLocaleString('en-US', { maximumFractionDigits: digits })
}

function fmtBytes(v) {
  if (v == null) return '—'
  const n = Number(v)
  if (!Number.isFinite(n)) return String(v)
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let i = 0, x = n
  while (x >= 1024 && i < units.length - 1) { x /= 1024; i++ }
  return `${x.toFixed(i === 0 ? 0 : 2)} ${units[i]}`
}

export function writeSummary({ test, stats, breaches = [], title = 'LoadTester results' }) {
  const statusEmoji =
    test.status === 'completed' ? '✅' :
    test.status === 'aborted'   ? '⛔' :
    test.status === 'failed'    ? '❌' : '⏳'

  const rows = [
    ['Status',        `${statusEmoji} \`${test.status}\``],
    ['Target',        `\`${test.target_url || '—'}\``],
    ['Mode',          `${test.mode}${test.mode === 'rps' ? ` (${fmtNum(test.rps)} rps)` : ` (${fmtNum(test.vus)} VUs)`}`],
    ['Duration',      `${fmtNum(test.duration)}s (+${fmtNum(test.ramp_up)}s ramp)`],
    ['Total requests', fmtNum(stats.totalReqs)],
    ['Avg latency',   `${fmtNum(stats.latency, 1)} ms`],
    ['p95 latency',   `${fmtNum(stats.p95, 1)} ms`],
    ['Error rate',    `${fmtNum(stats.errorRate, 2)} %`],
    ['Data sent',      fmtBytes(stats.dataSent)],
    ['Data received',  fmtBytes(stats.dataRecv)],
  ]

  let md = `## ${title}\n\n`
  md += `| Metric | Value |\n| --- | --- |\n`
  md += rows.map(([k, v]) => `| ${k} | ${v} |`).join('\n') + '\n'

  if (breaches.length) {
    md += `\n### ❌ Threshold breaches\n\n`
    md += breaches.map(b => `- ${b}`).join('\n') + '\n'
  }

  core.addSummary(md)
}
