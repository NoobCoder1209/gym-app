/** Random uuid for every record, so records can later sync without id clashes. */
export function newId(): string {
  return crypto.randomUUID()
}
