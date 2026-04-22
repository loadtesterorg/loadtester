// Minimal re-implementation of @actions/core so this Action stays
// zero-dependency and needs no bundling step.
// Docs: https://docs.github.com/en/actions/reference/workflow-commands-for-github-actions
import fs from 'node:fs'

export function getInput(name, { required = false } = {}) {
  const key = 'INPUT_' + name.replace(/ /g, '_').toUpperCase()
  const val = (process.env[key] || '').trim()
  if (required && !val) throw new Error(`Input required: ${name}`)
  return val
}

export function getInputJSON(name, fallback = null) {
  const raw = getInput(name)
  if (!raw) return fallback
  try { return JSON.parse(raw) }
  catch (e) { throw new Error(`Input ${name} must be valid JSON: ${e.message}`) }
}

export function getInputInt(name, fallback = null) {
  const raw = getInput(name)
  if (!raw) return fallback
  const n = parseInt(raw, 10)
  if (Number.isNaN(n)) throw new Error(`Input ${name} must be an integer, got "${raw}"`)
  return n
}

export function getInputBool(name, fallback = false) {
  const raw = getInput(name).toLowerCase()
  if (!raw) return fallback
  return raw === 'true' || raw === '1' || raw === 'yes'
}

function writeToFileEnv(envVar, line) {
  const p = process.env[envVar]
  if (!p) return
  fs.appendFileSync(p, line + '\n', 'utf8')
}

export function setOutput(name, value) {
  const v = value == null ? '' : String(value)
  // Multiline-safe heredoc delimiter.
  const delim = `ghadelim_${Math.random().toString(36).slice(2)}`
  writeToFileEnv('GITHUB_OUTPUT', `${name}<<${delim}\n${v}\n${delim}`)
}

export function exportVariable(name, value) {
  process.env[name] = String(value)
  const delim = `ghadelim_${Math.random().toString(36).slice(2)}`
  writeToFileEnv('GITHUB_ENV', `${name}<<${delim}\n${value}\n${delim}`)
}

export function addSummary(markdown) {
  writeToFileEnv('GITHUB_STEP_SUMMARY', markdown)
}

export function info(msg)    { process.stdout.write(String(msg) + '\n') }
export function warning(msg) { process.stdout.write(`::warning::${String(msg).replace(/\r?\n/g, ' ')}\n`) }
export function error(msg)   { process.stdout.write(`::error::${String(msg).replace(/\r?\n/g, ' ')}\n`) }
export function notice(msg)  { process.stdout.write(`::notice::${String(msg).replace(/\r?\n/g, ' ')}\n`) }

export function startGroup(name) { process.stdout.write(`::group::${name}\n`) }
export function endGroup()       { process.stdout.write(`::endgroup::\n`) }

export function setSecret(secret) {
  if (!secret) return
  process.stdout.write(`::add-mask::${secret}\n`)
}

export function setFailed(msg) {
  error(msg)
  process.exitCode = 1
}
