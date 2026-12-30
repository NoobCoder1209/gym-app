import { afterEach, describe, expect, it, vi } from 'vitest'
import { handleAuthLanding, parseAuthHash, takeAuthLanding } from './authLanding'

afterEach(() => sessionStorage.clear())

describe('parseAuthHash', () => {
  it('recognises a confirmation link that worked', () => {
    expect(parseAuthHash('#access_token=eyJ.a.b&expires_in=3600&refresh_token=r&token_type=bearer&type=signup')).toBe('confirmed')
    expect(parseAuthHash('#refresh_token=r&access_token=a')).toBe('confirmed')
  })

  it('recognises a link that expired or was used', () => {
    expect(parseAuthHash('#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired')).toBe('link_error')
    expect(parseAuthHash('#type=signup&error_code=otp_expired')).toBe('link_error')
  })

  it('ignores the app routes', () => {
    expect(parseAuthHash('')).toBeNull()
    expect(parseAuthHash('#/')).toBeNull()
    expect(parseAuthHash('#/settings')).toBeNull()
    expect(parseAuthHash('#/plan/meals/abc')).toBeNull()
  })
})

describe('handleAuthLanding', () => {
  const loc = (hash: string) => ({ hash, pathname: '/gym-app/' })

  it('takes the tokens out of the URL and history, and leaves a one-off notice for Settings', () => {
    const replaceState = vi.fn()
    expect(handleAuthLanding(loc('#access_token=secret&refresh_token=secret2&type=signup'), { replaceState })).toBe('confirmed')
    expect(replaceState).toHaveBeenCalledWith(null, '', '/gym-app/#/settings')
    expect(JSON.stringify(sessionStorage)).not.toContain('secret')
    expect(takeAuthLanding()).toBe('confirmed')
    expect(takeAuthLanding()).toBeNull()
  })

  it('reports an expired link', () => {
    const replaceState = vi.fn()
    expect(handleAuthLanding(loc('#error=access_denied&error_code=otp_expired'), { replaceState })).toBe('link_error')
    expect(replaceState).toHaveBeenCalledWith(null, '', '/gym-app/#/settings')
    expect(takeAuthLanding()).toBe('link_error')
  })

  it('does nothing on a normal app URL', () => {
    const replaceState = vi.fn()
    expect(handleAuthLanding(loc('#/plan'), { replaceState })).toBeNull()
    expect(replaceState).not.toHaveBeenCalled()
    expect(takeAuthLanding()).toBeNull()
  })
})
