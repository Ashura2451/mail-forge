export type ApiRecord = Record<string, any>

let csrf = ''

export class ApiError extends Error {
  status: number
  code?: string
  submissionUncertain: boolean

  constructor(
    message: string,
    status: number,
    code?: string,
    submissionUncertain = false,
  ) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.submissionUncertain = submissionUncertain
  }
}

function submissionMayBeUncertain(path: string, method: string) {
  return (
    (method === 'POST' && path.endsWith('/execute')) ||
    (method === 'POST' && path.endsWith('/test-send'))
  )
}

function unexpectedResponseMessage(path: string, method: string, status: number) {
  if (path === '/campaigns' && method === 'POST') {
    return `The send draft could not be created (HTTP ${status}). Your message, recipients, files and settings are still on screen; no recipient submission was started.`
  }
  if (submissionMayBeUncertain(path, method)) {
    return `The sending service returned an unexpected response (HTTP ${status}). Check Activity before retrying because submission status may be uncertain.`
  }
  return `The local service returned an unexpected response (HTTP ${status}). Your current work is still in place.`
}

async function readJsonResponse(
  response: Response,
  path: string,
  method: string,
  fallback: string,
): Promise<ApiRecord> {
  const body = await response.text()
  let payload: ApiRecord | null = null
  if (body.trim()) {
    try {
      const parsed = JSON.parse(body)
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        payload = parsed as ApiRecord
      }
    } catch {
      payload = null
    }
  }
  if (!response.ok) {
    throw new ApiError(
      payload?.error?.message || unexpectedResponseMessage(path, method, response.status) || fallback,
      response.status,
      payload?.error?.code,
      submissionMayBeUncertain(path, method),
    )
  }
  if (!payload) {
    throw new ApiError(
      `The local service returned an invalid response. ${fallback}`,
      response.status,
      undefined,
      submissionMayBeUncertain(path, method),
    )
  }
  return payload
}

export async function bootstrapSession() {
  const path = '/session'
  const response = await fetch(`/api/v1${path}`, { credentials: 'same-origin' })
  const payload = await readJsonResponse(response, path, 'GET', 'Unable to establish local session')
  csrf = payload.csrf_token
  return payload
}

export async function api<T = ApiRecord>(path: string, init: RequestInit = {}): Promise<T> {
  const method = init.method || 'GET'
  const headers = new Headers(init.headers)
  if (method !== 'GET') {
    headers.set('content-type', 'application/json')
    headers.set('x-mailforge-csrf', csrf)
  }
  const response = await fetch(`/api/v1${path}`, { ...init, headers, credentials: 'same-origin' })
  return readJsonResponse(response, path, method, 'Mailforge request failed') as Promise<T>
}

export async function upload(path: string, file: File, query = '') {
  const form = new FormData()
  form.append('file', file)
  const response = await fetch(`/api/v1${path}${query}`, {
    method: 'POST', body: form, credentials: 'same-origin', headers: { 'x-mailforge-csrf': csrf },
  })
  return readJsonResponse(response, path, 'POST', 'Import failed')
}

export async function uploadWithFields(path: string, file: File, fields: Record<string, string>) {
  const form = new FormData()
  form.append('file', file)
  Object.entries(fields).forEach(([key, value]) => form.append(key, value))
  const response = await fetch(`/api/v1${path}`, {
    method: 'POST', body: form, credentials: 'same-origin', headers: { 'x-mailforge-csrf': csrf },
  })
  return readJsonResponse(response, path, 'POST', 'Data Studio request failed')
}

export async function uploadMany(path: string, files: File[], fields: Record<string, string> = {}) {
  const form = new FormData()
  files.forEach(file => form.append('files', file))
  Object.entries(fields).forEach(([key, value]) => form.append(key, value))
  const response = await fetch(`/api/v1${path}`, { method: 'POST', body: form, credentials: 'same-origin', headers: { 'x-mailforge-csrf': csrf } })
  return readJsonResponse(response, path, 'POST', 'Data Studio request failed')
}

export async function uploadFiles(path: string, files: Record<string, File>, fields: Record<string, string> = {}) {
  const form = new FormData()
  Object.entries(files).forEach(([key, file]) => form.append(key, file))
  Object.entries(fields).forEach(([key, value]) => form.append(key, value))
  const response = await fetch(`/api/v1${path}`, { method: 'POST', body: form, credentials: 'same-origin', headers: { 'x-mailforge-csrf': csrf } })
  return readJsonResponse(response, path, 'POST', 'Import failed')
}

export async function uploadAsset(file: File, kind: 'attachment' | 'image' = 'attachment') {
  return uploadFiles('/message-studio/assets', { file }, { kind })
}

export async function exportSortSelection(jobId: string, providerKeys: string[], selectionMode: 'all' | 'selected' | 'none' | 'records', recordKeys: string[] = []) {
  const response = await fetch(`/api/v1/list-tools/jobs/${jobId}/export-selected`, {
    method: 'POST', body: JSON.stringify({ provider_keys: providerKeys, record_keys: recordKeys, selection_mode: selectionMode }), credentials: 'same-origin',
    headers: { 'content-type': 'application/json', 'x-mailforge-csrf': csrf },
  })
  if (!response.ok) {
    await readJsonResponse(response, `/list-tools/jobs/${jobId}/export-selected`, 'POST', 'Sort export failed')
  }
  return response.blob()
}

export async function uploadComparison(main: File | null, references: File[], fields: Record<string, string> = {}) {
  const form = new FormData()
  if (main) form.append('main', main)
  references.forEach(file => form.append('references', file))
  Object.entries(fields).forEach(([key, value]) => form.append(key, value))
  const response = await fetch('/api/v1/list-comparison/preview', {
    method: 'POST', body: form, credentials: 'same-origin', headers: { 'x-mailforge-csrf': csrf },
  })
  return readJsonResponse(response, '/list-comparison/preview', 'POST', 'Comparison failed')
}

export async function exportComparison(result: ApiRecord) {
  const response = await fetch('/api/v1/list-comparison/export', {
    method: 'POST', body: JSON.stringify(result), credentials: 'same-origin',
    headers: { 'content-type': 'application/json', 'x-mailforge-csrf': csrf },
  })
  if (!response.ok) {
    await readJsonResponse(response, '/list-comparison/export', 'POST', 'Export failed')
  }
  return response.blob()
}
