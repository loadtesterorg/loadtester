import fs from 'node:fs'
import path from 'node:path'
import * as core from './core.js'
import { Client, ApiError } from './client.js'
import { extractStats, setStatOutputs, writeSummary } from './report.js'

// ---------- helpers ----------
function sleep(ms) { return new Promise(r => setTimeout(r, ms)) }

async function pollUntilDone(client, testId, { pollIntervalSec, timeoutSec }) {
  const started = Date.now()
  const deadline = started + timeoutSec * 1000
  let last = null
  while (true) {
    const test = await client.get(`/tests/${testId}`)
    if (test.status !== last) {
      core.info(`[${Math.round((Date.now() - started) / 1000)}s] status: ${test.status}`)
      last = test.status
    }
    if (!['pending', 'running'].includes(test.status)) return test
    if (Date.now() > deadline) {
      throw new Error(`Timeout waiting for test ${testId} after ${timeoutSec}s (last status: ${test.status})`)
    }
    await sleep(pollIntervalSec * 1000)
  }
}

function buildTestPayload() {
  const name =
    core.getInput('name') ||
    `${process.env.GITHUB_WORKFLOW || 'workflow'} #${process.env.GITHUB_RUN_NUMBER || '0'}`

  const payload = {
    name,
    project_id: core.getInput('project-id', { required: true }),
    target_url: core.getInput('target-url', { required: true }),
    method:     core.getInput('method') || 'GET',
    headers:    core.getInputJSON('headers', {}),
    mode:       core.getInput('mode') || 'vus',
    vus:        core.getInputInt('vus',      10),
    duration:   core.getInputInt('duration', 30),
    ramp_up:    core.getInputInt('ramp-up',   0),
  }

  const optional = {
    body:              core.getInput('body'),
    user_agent:        core.getInput('user-agent'),
    rps:               core.getInputInt('rps'),
    failure_threshold: core.getInputInt('failure-threshold'),
    p95_threshold:     core.getInputInt('p95-threshold'),
    parent_test_id:    core.getInput('parent-test-id'),
    steps:             core.getInputJSON('steps'),
    assertions:        core.getInputJSON('assertions'),
  }
  for (const [k, v] of Object.entries(optional)) {
    if (v !== null && v !== undefined && v !== '') payload[k] = v
  }
  return payload
}

function computeBreaches(stats, achievedRps, status) {
  const breaches = []
  const p95Limit       = core.getInputInt('fail-on-p95-ms')
  const errorRateLimit = Number(core.getInput('fail-on-error-rate') || '') || null
  const minRps         = Number(core.getInput('fail-on-min-rps') || '') || null
  const failStatuses   = (core.getInput('fail-on-status') || 'failed,aborted')
    .split(',').map(s => s.trim()).filter(Boolean)

  if (p95Limit != null && stats.p95 != null && stats.p95 > p95Limit) {
    breaches.push(`p95 ${stats.p95}ms exceeds threshold ${p95Limit}ms`)
  }
  if (errorRateLimit != null && stats.errorRate != null && stats.errorRate > errorRateLimit) {
    breaches.push(`error rate ${stats.errorRate}% exceeds threshold ${errorRateLimit}%`)
  }
  if (minRps != null && achievedRps != null && achievedRps < minRps) {
    breaches.push(`achieved RPS ${achievedRps} is below minimum ${minRps}`)
  }
  if (failStatuses.includes(status)) {
    breaches.push(`test finished with status "${status}"`)
  }
  return breaches
}

// ---------- handlers ----------

async function actionStart(client) {
  const payload = buildTestPayload()
  core.info(`Creating test "${payload.name}" against ${payload.target_url} ...`)
  const test = await client.post('/tests', payload)
  core.info(`Created test ${test.id} (status: ${test.status})`)
  core.setOutput('test-id', test.id)
  core.setOutput('status', test.status)
}

async function actionWait(client, explicitTestId) {
  const testId = explicitTestId || core.getInput('test-id', { required: true })
  const pollIntervalSec = Math.max(1, core.getInputInt('poll-interval', 5))
  const inputTimeout = core.getInputInt('timeout', 0)

  // Pull current test to compute a sensible default timeout if the caller didn't specify one.
  const current = await client.get(`/tests/${testId}`)
  const defaultTimeout = (current.duration || 60) + (current.ramp_up || 0) + 120
  const timeoutSec = inputTimeout > 0 ? inputTimeout : defaultTimeout

  core.info(`Polling test ${testId} every ${pollIntervalSec}s (timeout ${timeoutSec}s)`)
  const finished = await pollUntilDone(client, testId, { pollIntervalSec, timeoutSec })
  return finished
}

async function actionRun(client) {
  const payload = buildTestPayload()
  core.info(`Starting test "${payload.name}" against ${payload.target_url} ...`)
  const created = await client.post('/tests', payload)
  core.info(`Created test ${created.id}`)
  core.setOutput('test-id', created.id)

  const finished = await actionWait(client, created.id)
  const report   = await client.get(`/tests/${finished.id}/report`)
  const stats    = extractStats(report)
  const achievedRps = stats.totalReqs && finished.duration
    ? Math.round((stats.totalReqs / finished.duration) * 100) / 100
    : null

  setStatOutputs(stats, { status: finished.status, testId: finished.id, rps: achievedRps })
  core.setOutput('report-json', JSON.stringify(report))

  const reportPath = core.getInput('report-path')
  if (reportPath) {
    fs.writeFileSync(reportPath, JSON.stringify(report, null, 2), 'utf8')
    core.info(`Wrote full report to ${reportPath}`)
  }

  const breaches = computeBreaches(stats, achievedRps, finished.status)
  if (core.getInputBool('summary', true)) {
    writeSummary({ test: finished, stats, breaches })
  }

  if (breaches.length) {
    if (core.getInputBool('annotate-on-failure', true)) {
      breaches.forEach(b => core.error(b))
    }
    core.setFailed(`LoadTest failed: ${breaches.join('; ')}`)
  } else {
    core.notice(`LoadTest passed: p95=${stats.p95}ms, error_rate=${stats.errorRate}%, reqs=${stats.totalReqs}`)
  }
}

async function actionAbort(client) {
  const testId = core.getInput('test-id', { required: true })
  const res = await client.post(`/tests/${testId}/abort`)
  core.setOutput('test-id', testId)
  core.setOutput('status', res.status || 'aborted')
  core.info(`Aborted test ${testId}`)
}

async function actionRetry(client) {
  const testId = core.getInput('test-id', { required: true })
  const res = await client.post(`/tests/${testId}/retry`)
  core.setOutput('test-id', res.id || testId)
  core.setOutput('status', res.status || 'pending')
  core.info(`Retry queued as test ${res.id || testId}`)
}

async function actionReport(client) {
  const testId = core.getInput('test-id', { required: true })
  const test   = await client.get(`/tests/${testId}`)
  const report = await client.get(`/tests/${testId}/report`)
  const stats  = extractStats(report)
  const achievedRps = stats.totalReqs && test.duration
    ? Math.round((stats.totalReqs / test.duration) * 100) / 100
    : null

  setStatOutputs(stats, { status: test.status, testId, rps: achievedRps })
  core.setOutput('report-json', JSON.stringify(report))

  const reportPath = core.getInput('report-path')
  if (reportPath) {
    fs.writeFileSync(reportPath, JSON.stringify(report, null, 2), 'utf8')
    core.info(`Wrote full report to ${reportPath}`)
  }
  if (core.getInputBool('summary', true)) {
    writeSummary({ test, stats, title: `Report — ${test.name || testId}` })
  }
}

async function actionExport(client) {
  const testId = core.getInput('test-id', { required: true })
  const format = (core.getInput('export-format') || 'csv').toLowerCase()
  if (!['csv', 'json'].includes(format)) {
    throw new Error(`export-format must be csv or json, got "${format}"`)
  }
  const outPath = core.getInput('export-path') || `loadtest-metrics.${format}`
  fs.mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true })

  const bytes = await client.getRaw(`/tests/${testId}/export`, { query: { format } })
  fs.writeFileSync(outPath, bytes)
  core.info(`Wrote ${bytes.length} bytes to ${outPath}`)
  core.setOutput('test-id', testId)
}

async function actionRegression(client) {
  const testId = core.getInput('test-id', { required: true })
  const data = await client.get(`/tests/${testId}/regression`)
  core.setOutput('test-id', testId)
  core.setOutput('report-json', JSON.stringify(data))
  core.info(`Regression baseline fetched for ${testId}`)
}

async function actionListTests(client) {
  const tests = await client.get('/tests/')
  core.info(`Found ${Array.isArray(tests) ? tests.length : 0} tests`)
  core.setOutput('report-json', JSON.stringify(tests))
}

async function actionCreateProject(client) {
  const name   = core.getInput('name', { required: true })
  const domain = core.getInput('domain', { required: true })
  const method = core.getInput('verify-method') || 'dns'
  const project = await client.post('/projects', { name, domain, verify_method: method })
  core.setOutput('project-id', project.id)
  core.info(`Created project ${project.id} (${project.domain}) — verify via ${project.verify_method}`)
  if (core.getInputBool('summary', true)) {
    core.addSummary(
      `## Project created\n\n` +
      `- **Name**: ${project.name}\n- **Domain**: \`${project.domain}\`\n` +
      `- **ID**: \`${project.id}\`\n- **Verification**: ${project.verify_method}\n` +
      `- **Verification token**: \`${project.verification_token || '—'}\`\n`
    )
  }
}

async function actionListProjects(client) {
  const projects = await client.get('/projects/')
  core.info(`Found ${Array.isArray(projects) ? projects.length : 0} projects`)
  core.setOutput('report-json', JSON.stringify(projects))
}

async function actionVerifyDomain(client) {
  const projectId = core.getInput('project-id', { required: true })
  const method    = core.getInput('verify-method')
  if (method) {
    await client.patch(`/verify/${projectId}/method`, { method })
    core.info(`Switched verification method to ${method}`)
  }
  const result = await client.post(`/verify/${projectId}/check`)
  core.setOutput('project-id', projectId)
  core.setOutput('status', result.verified ? 'verified' : 'pending')
  if (result.verified) {
    core.notice(`Domain verified for project ${projectId}`)
  } else {
    core.warning(`Domain not yet verified: ${result.error || 'check again shortly'}`)
  }
}

async function actionVerifyStatus(client) {
  const projectId = core.getInput('project-id', { required: true })
  const result = await client.get(`/verify/${projectId}`)
  core.setOutput('project-id', projectId)
  core.setOutput('status', result.verified ? 'verified' : 'pending')
  core.setOutput('report-json', JSON.stringify(result))
}

async function actionAnnotate(client) {
  const testId = core.getInput('test-id', { required: true })
  const text   = core.getInput('annotation-text', { required: true })
  const type   = core.getInput('annotation-type') || 'deploy'
  const note = await client.post(`/annotations/${testId}`, { text, type })
  core.setOutput('test-id', testId)
  core.info(`Added ${type} annotation to test ${testId}`)
  return note
}

async function actionListAnnotations(client) {
  const testId = core.getInput('test-id', { required: true })
  const notes = await client.get(`/annotations/${testId}`)
  core.setOutput('test-id', testId)
  core.setOutput('report-json', JSON.stringify(notes))
}

async function actionScheduleCreate(client) {
  const payload = {
    name:       core.getInput('name', { required: true }),
    project_id: core.getInput('project-id', { required: true }),
    cron:       core.getInput('cron', { required: true }),
    timezone:   core.getInput('timezone') || 'UTC',
    enabled:    true,
    config:     core.getInputJSON('schedule-config', {}),
  }
  const schedule = await client.post('/schedules', payload)
  core.setOutput('schedule-id', schedule.id)
  core.info(`Created schedule ${schedule.id} (${schedule.cron} ${schedule.timezone})`)
}

async function actionScheduleRun(client) {
  const id = core.getInput('schedule-id', { required: true })
  const res = await client.post(`/schedules/${id}/run`)
  core.setOutput('schedule-id', id)
  if (res?.test?.id) core.setOutput('test-id', res.test.id)
  core.info(`Triggered schedule ${id}`)
}

async function actionScheduleList(client) {
  const schedules = await client.get('/schedules/')
  core.setOutput('report-json', JSON.stringify(schedules))
  core.info(`Found ${Array.isArray(schedules) ? schedules.length : 0} schedules`)
}

async function actionScheduleDelete(client) {
  const id = core.getInput('schedule-id', { required: true })
  await client.del(`/schedules/${id}`)
  core.setOutput('schedule-id', id)
  core.info(`Deleted schedule ${id}`)
}

async function actionShareCreate(client) {
  const testId = core.getInput('test-id', { required: true })
  const res = await client.post(`/tests/${testId}/share`)
  const token = res.share_token || res.token
  const base  = (core.getInput('api-url') || '').replace(/\/+$/, '')
  const url   = token ? `${base}/share/${token}` : ''
  core.setOutput('test-id', testId)
  core.setOutput('report-url', url)
  if (url) core.notice(`Public report: ${url}`)
}

async function actionShareDelete(client) {
  const testId = core.getInput('test-id', { required: true })
  await client.del(`/tests/${testId}/share`)
  core.setOutput('test-id', testId)
  core.info(`Revoked public share for test ${testId}`)
}

async function actionWhoAmI(client) {
  const me = await client.get('/auth/me')
  core.setOutput('report-json', JSON.stringify(me))
  core.info(`Authenticated as ${me.email} (plan: ${me.plan}, role: ${me.role})`)
}

// ---------- dispatcher ----------
const HANDLERS = {
  'run':                actionRun,
  'start':              actionStart,
  'wait':               async (c) => { const t = await actionWait(c); core.setOutput('test-id', t.id); core.setOutput('status', t.status) },
  'abort':              actionAbort,
  'retry':              actionRetry,
  'report':             actionReport,
  'export':             actionExport,
  'regression':         actionRegression,
  'list-tests':         actionListTests,
  'create-project':     actionCreateProject,
  'list-projects':      actionListProjects,
  'verify-domain':      actionVerifyDomain,
  'verify-status':      actionVerifyStatus,
  'annotate':           actionAnnotate,
  'list-annotations':   actionListAnnotations,
  'schedule-create':    actionScheduleCreate,
  'schedule-run':       actionScheduleRun,
  'schedule-list':      actionScheduleList,
  'schedule-delete':    actionScheduleDelete,
  'share-create':       actionShareCreate,
  'share-delete':       actionShareDelete,
  'whoami':             actionWhoAmI,
}

async function main() {
  const action = (core.getInput('action') || 'run').trim()
  const handler = HANDLERS[action]
  if (!handler) {
    throw new Error(`Unknown action "${action}". Valid: ${Object.keys(HANDLERS).join(', ')}`)
  }

  const client = new Client({
    baseUrl: core.getInput('api-url') || 'https://app.loadtester.org',
    token:   core.getInput('api-token', { required: true }),
  })

  core.startGroup(`LoadTester: ${action}`)
  try {
    await handler(client)
  } finally {
    core.endGroup()
  }
}

main().catch(err => {
  if (err instanceof ApiError) {
    core.setFailed(err.message)
  } else {
    core.setFailed(err?.stack || err?.message || String(err))
  }
})
