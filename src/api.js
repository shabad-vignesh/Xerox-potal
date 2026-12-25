export function shopUploadUrl(token) {
  return location.origin + '/s/' + encodeURIComponent(token)
}

export function isLocal(url) {
  try {
    return ['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname)
  } catch {
    return false
  }
}

export function isInsecureLan(url) {
  try {
    const parsed = new URL(url)
    return parsed.protocol === 'http:' && !['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname)
  } catch {
    return false
  }
}

export function safeDecodeSegment(value) {
  try {
    return decodeURIComponent(value)
  } catch {
    return ''
  }
}

export function initials(name) {
  const parts = String(name || '?').trim().split(/\s+/)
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

export const labels = { all: 'All requests', pending: 'Pending', printing: 'Printing', completed: 'Completed' }
