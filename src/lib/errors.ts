/**
 * Turns a failure message into one a renter can act on. The original message is kept (it often says exactly what
 * was wrong, e.g. a file type or quota); a short next step is added for the generic cases.
 */
export function actionableMessage(raw: string | undefined): string {
  const message = (raw ?? '').trim() || 'Something went wrong.'
  if (/failed to fetch|networkerror|network request failed|load failed/i.test(message)) {
    return 'No connection to the server. Check your internet connection and try again. Nothing was saved.'
  }
  if (/something went wrong on the server|HTTP 5\d\d|backend_error|Could not save/i.test(message)) {
    return `${message.replace(/\.$/, '')}. Nothing was saved; your file is still on this device. Try again in a moment.`
  }
  if (/expired|sign in again/i.test(message)) return `${message} Your entries are kept in this window.`
  return message
}