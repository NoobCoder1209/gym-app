/**
 * Next semantic version from conventional commit messages since the last tag. Only each
 * message's subject line and a `BREAKING CHANGE:` footer count, not body bullets.
 * feat -> minor, breaking -> major (minor before 1.0), anything else -> patch.
 */
const TAG = /^v(\d+)\.(\d+)\.(\d+)$/

export function nextVersion(lastTag, messages) {
  if (!lastTag) return 'v0.1.0'
  const m = TAG.exec(lastTag)
  if (!m) throw new Error(`Last tag "${lastTag}" is not vX.Y.Z`)
  if (messages.length === 0) return lastTag
  const [major, minor, patch] = m.slice(1).map(Number)
  const subject = (msg) => msg.split('\n', 1)[0]
  const breaking = messages.some((msg) => /^\w+(\(.+\))?!:/.test(subject(msg)) || /^BREAKING[ -]CHANGE:/m.test(msg))
  const feature = messages.some((msg) => /^feat(\(.+\))?!?:/.test(subject(msg)))
  if (breaking && major > 0) return `v${major + 1}.0.0`
  if (breaking || feature) return `v${major}.${minor + 1}.0`
  return `v${major}.${minor}.${patch + 1}`
}
