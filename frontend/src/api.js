async function handle(res) {
  if (!res.ok) {
    let msg = `Greška ${res.status}`
    try {
      const detail = (await res.json()).detail
      msg = typeof detail === 'string' ? detail : JSON.stringify(detail)
    } catch { /* nije JSON */ }
    throw new Error(msg)
  }
  return res.json()
}

export async function uploadPdf(file, settings, job) {
  const form = new FormData()
  form.append('file', file)
  form.append('settings', JSON.stringify(settings))
  form.append('job', job)
  return handle(await fetch('/api/documents', { method: 'POST', body: form }))
}

export async function reprocess(docId, settings, job) {
  return handle(await fetch(`/api/documents/${docId}/reprocess?job=${job}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(settings),
  }))
}

export async function getDocument(docId) {
  return handle(await fetch(`/api/documents/${docId}`))
}

const json = (method, body) => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })

export const listTemplates = async () => handle(await fetch('/api/templates'))
export const createTemplate = async (tpl) => handle(await fetch('/api/templates', json('POST', tpl)))
export const updateTemplate = async (id, tpl) => handle(await fetch(`/api/templates/${id}`, json('PUT', tpl)))
export const getItems = async (docId) => handle(await fetch(`/api/documents/${docId}/items`))
export const saveItems = async (docId, payload) => handle(await fetch(`/api/documents/${docId}/items`, json('PUT', payload)))
export const deleteTemplate = async (id) => handle(await fetch(`/api/templates/${id}`, { method: 'DELETE' }))
export const readFields = async (docId, page, fields, types) =>
  handle(await fetch(`/api/documents/${docId}/read-fields`, json('POST', { page, fields, types })))

// napredak obrade u tijeku: {done, total} stranica
export const getProgress = async (job) => handle(await fetch(`/api/progress/${job}`))

// učitani računi (najnoviji prvi), po stranicama
export const listDocuments = async (page = 1, size = 10) => handle(await fetch(`/api/documents?page=${page}&size=${size}`))
