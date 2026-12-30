// Prints the version for this build: the next semver after the latest v* tag,
// based on the commit messages since that tag. Used by the deploy workflow.
import { execSync } from 'node:child_process'
import { nextVersion } from './semver.mjs'

const sh = (cmd) => execSync(cmd, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()

let last = null
try {
  last = sh('git describe --tags --abbrev=0 --match "v[0-9]*.[0-9]*.[0-9]*"')
} catch {
  last = null
}
const range = last ? `${last}..HEAD` : 'HEAD'
const log = sh(`git log ${range} --format=%B%x1e`)
const messages = log.split('\x1e').map((m) => m.trim()).filter(Boolean)
process.stdout.write(nextVersion(last, messages))
