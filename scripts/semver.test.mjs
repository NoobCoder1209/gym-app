import { describe, expect, it } from 'vitest'
import { nextVersion } from './semver.mjs'

describe('nextVersion', () => {
  it('bumps minor for a feature and patch for anything else', () => {
    expect(nextVersion('v0.1.0', ['fix: thing', 'feat: new screen (#8)'])).toBe('v0.2.0')
    expect(nextVersion('v0.2.0', ['fix: thing', 'docs: readme'])).toBe('v0.2.1')
  })

  it('treats a breaking change as minor before 1.0 and major after', () => {
    expect(nextVersion('v0.4.2', ['feat!: new storage'])).toBe('v0.5.0')
    expect(nextVersion('v1.4.2', ['refactor: x\n\nBREAKING CHANGE: y'])).toBe('v2.0.0')
  })

  it('starts at v0.1.0 when there is no tag yet', () => {
    expect(nextVersion(null, ['feat: first'])).toBe('v0.1.0')
  })

  it('only the subject line decides, not body bullets', () => {
    expect(nextVersion('v0.2.0', ['fix: x (#9)\n\n* feat: y'])).toBe('v0.2.1')
    expect(nextVersion('v0.2.0', ['fix: x\n\n* docs: explain BREAKING CHANGE footers'])).toBe('v0.2.1')
  })

  it('bang subjects are breaking after 1.0', () => {
    expect(nextVersion('v1.2.3', ['feat(scan)!: new scanner'])).toBe('v2.0.0')
    expect(nextVersion('v1.2.3', ['fix!: change'])).toBe('v2.0.0')
  })

  it('rejects a tag that is not vX.Y.Z', () => {
    expect(() => nextVersion('v1.2', ['fix: a'])).toThrow()
  })

  it('returns the same version when there are no new commits', () => {
    expect(nextVersion('v0.3.1', [])).toBe('v0.3.1')
  })
})
