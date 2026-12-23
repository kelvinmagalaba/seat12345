import { createClient } from '@supabase/supabase-js'
const url = import.meta.env.VITE_SUPABASE_URL,
  key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY
export const hosted = url && key ? createClient(url, key) : null
export const local = import.meta.env.VITE_LOCAL_AUTH === 'true' && !hosted
export async function token() {
  return hosted
    ? (await hosted.auth.getSession()).data.session?.access_token
    : local
      ? sessionStorage.getItem('vf_session')
      : null
}
export async function api<T = void>(
  path: string,
  method = 'GET',
  data?: unknown,
  headers: Record<string, string> = {},
): Promise<T> {
  const access = path.startsWith('/public/') ? null : await token()
  if (access) headers.Authorization = 'Bearer ' + access
  const file = data instanceof FormData
  if (data && !file) headers['Content-Type'] = 'application/json'
  const r = await fetch('/api/v1' + path, {
    method,
    headers,
    body: data ? (file ? data : JSON.stringify(data)) : undefined,
    cache: 'no-store',
  })
  if (!r.ok) {
    if (r.status === 401 && access && !path.startsWith('/local/')) {
      sessionStorage.removeItem('vf_session')
      window.dispatchEvent(new Event('sessionExpired'))
    }
    const err = await r.json().catch(() => ({}))
    throw new Error(
      err.message ||
        (
          {
            401: 'Please sign in again.',
            403: 'Access denied. Check your invitation or role.',
            404: 'This event is unavailable.',
            413: 'Please choose a smaller file.',
            429: 'Too many requests. Try again in a minute.',
          } as Record<number, string>
        )[r.status] ||
        'The request could not be completed.',
    )
  }
  if (r.headers.get('content-type')?.includes('image/')) return URL.createObjectURL(await r.blob()) as T
  const text = await r.text()
  return (text ? JSON.parse(text) : undefined) as T
}
export const invite = (slug: string, code: string) => location.origin + '/e/' + slug + '#invite=' + code
export function notify(message: unknown) {
  window.dispatchEvent(
    new CustomEvent('notice', { detail: message instanceof Error ? message.message : String(message) }),
  )
}
export async function task(fn: () => Promise<unknown>) {
  try {
    await fn()
  } catch (e) {
    notify(e)
  }
}
export const copy = async (s: string) => {
  try {
    await navigator.clipboard.writeText(s)
    notify('Copied to clipboard')
  } catch {
    prompt('Copy this link', s)
  }
}
export const dateText = (date: string) =>
  new Date(date + 'T12:00:00').toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
