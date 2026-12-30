export const APP_VERSION: string = __APP_VERSION__
export const BUILD_TIME: string = __BUILD_TIME__

/** "Version 0.2.0, built 30 Dec 2026, 08:05" in the phone's time zone. A leading "v" is dropped. */
export function describeBuild(version: string, builtAt: string, timeZone?: string): string {
  version = version.replace(/^v(?=\d)/, '')
  const d = new Date(builtAt)
  if (Number.isNaN(d.getTime())) return `Version ${version}`
  const date = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone }).format(d)
  const time = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone }).format(d)
  return `Version ${version}, built ${date}, ${time}`
}
