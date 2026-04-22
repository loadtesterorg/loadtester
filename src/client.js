// LoadTester REST client. Uses Node 20's global fetch.
import * as core from './core.js'

export class ApiError extends Error {
  constructor(status, body, method, path) {
    const msg =
      (body && (body.error?.formErrors?.join('; ') ||
                body.error?.fieldErrors && JSON.stringify(body.error.fieldErrors) ||
                body.error ||
                body.message)) ||
      `HTTP ${status}`
    super(`[${method} ${path}] ${status} ${msg}`)
    this.status = status
    this.body = body
  }
}

export class Client {
  constructor({ baseUrl, token }) {
    if (!token) throw new Error('api-token is required')
    if (!baseUrl) throw new Error('api-url is required')
    this.baseUrl = baseUrl.replace(/\/+$/, '')
    this.token = token
    core.setSecret(token)
  }

  async request(method, path, { body, query, accept = 'application/json' } = {}) {
    let url = `${this.baseUrl}/api${path}`
    if (query) {
      const qs = new URLSearchParams(
        Object.entries(query).filter(([, v]) => v !== undefined && v !== null && v !== '')
      ).toString()
      if (qs) url += `?${qs}`
    }

    const res = await fetch(url, {
      method,
      headers: {
        'Authorization': `Bearer ${this.token}`,
        'Accept': accept,
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        'User-Agent': 'loadtester-action/1.0',
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    })

    const contentType = res.headers.get('content-type') || ''
    const isJson = contentType.includes('application/json')
    const payload = isJson ? await res.json().catch(() => null) : await res.text()

    if (!res.ok) throw new ApiError(res.status, payload, method, path)
    return payload
  }

  get (path, opts)    { return this.request('GET',    path, opts) }
  post(path, body, q) { return this.request('POST',   path, { body, query: q }) }
  put (path, body, q) { return this.request('PUT',    path, { body, query: q }) }
  patch(path, body, q){ return this.request('PATCH',  path, { body, query: q }) }
  del (path, opts)    { return this.request('DELETE', path, opts) }

  // Raw GET (bytes) — used to stream CSV exports to disk.
  async getRaw(path, { query } = {}) {
    let url = `${this.baseUrl}/api${path}`
    if (query) {
      const qs = new URLSearchParams(
        Object.entries(query).filter(([, v]) => v !== undefined && v !== null && v !== '')
      ).toString()
      if (qs) url += `?${qs}`
    }
    const res = await fetch(url, {
      headers: {
        'Authorization': `Bearer ${this.token}`,
        'User-Agent': 'loadtester-action/1.0',
      },
    })
    if (!res.ok) {
      const text = await res.text().catch(() => '')
      throw new ApiError(res.status, text, 'GET', path)
    }
    return Buffer.from(await res.arrayBuffer())
  }
}
