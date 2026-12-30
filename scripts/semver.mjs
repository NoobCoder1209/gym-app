/**
 * Next semantic version from conventional commit subjects since the last tag.
 * feat -> minor, breaking -> major (minor before 1.0), anything else -> patch.
 */
export function nextVersion(lastTag, messages) {
  if (messages.length === 0 && lastTag) return lastTag
  const [major, minor, patch] = (lastTag ?? 'v0.0.0').replace(/^v/, '').split('.').map(Number)
  const breaking = messages.some((m) => /^\w+(\(.+\))?!:/.test(m) || /BREAKING CHANGE/.test(m))
  const feature = messages.some((m) => /^feat(\(.+\))?!?:/.test(m))
  if (!lastTag) return 'v0.1.0'
  if (breaking && major > 0) return `v${major + 1}.0.0`
  if (breaking || feature) return `v${major}.${minor + 1}.0`
  return `v${major}.${minor}.${patch + 1}`
}
