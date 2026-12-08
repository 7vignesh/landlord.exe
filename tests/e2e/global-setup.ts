import { storageUp } from '../../scripts/storage.mjs'
import { clearRegistry } from './support'

/** Local S3 must be up before any upload test. The app and backend come from playwright.config.ts `webServer`. */
export default async function globalSetup() {
  await storageUp()
  clearRegistry()
}
