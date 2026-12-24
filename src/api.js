export async function api(path, method = 'GET', data, signal) {
  const form = data instanceof FormData
  const response = await fetch('/api/' + path, {
    method, signal, cache: 'no-store',
    headers: data && !form ? {'Content-Type': 'application/json'} : {},
    body: form ? data : JSON.stringify(data)
  }).catch(error => {
    if (error.name === 'AbortError') throw error
    throw new Error('Could not reach PrintDrop. Check your connection and try again.')
  })
  const result = response.status === 204 ? {} : await response.json().catch(() => ({}))
  if (!response.ok) {
    const error = new Error(result.error || 'Something went wrong. Please try again.')
    error.status = response.status
    if (response.status === 401 && !['login','register'].includes(path)) {
      window.dispatchEvent(new Event('session-expired'))
    }
    throw error
  }
  return result
}

export function isLocal(url) {
  return ['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname)
}

export function initials(name) {
  const parts = name.trim().split(/\s+/)
  return (Array.from(parts[0])[0] + (parts.length > 1 ? Array.from(parts.at(-1))[0] : '')).toUpperCase()
}

export function relativeTime(value) {
  const minutes = Math.max(0, Math.floor((Date.now() - Date.parse(value)) / 60000))
  if (!minutes) return 'Just now'
  if (minutes < 60) return minutes + ' min ago'
  return Math.floor(minutes / 60) + ' hr ago'
}

export function fileSize(bytes) {
  return bytes < 1048576 ? Math.max(1, Math.ceil(bytes / 1024)) + ' KB' : (bytes / 1048576).toFixed(1) + ' MB'
}

export const labels = {all: 'All requests', pending: 'Pending', printing: 'Printing', completed: 'Completed'}
