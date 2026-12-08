import { DEMO_WORKSPACE_ID } from '../demo/seed'
import { backendRepository } from './backendRepo'
import { demoRepository } from './demoRepo'
import type { WorkspaceRepository } from './types'

export { resetDemo } from './demoRepo'
export * from './types'

/** The demo id always maps to the in-memory demo (no login). Any other id is the signed-in user's own property. */
export function repositoryFor(workspaceId: string): WorkspaceRepository {
  return workspaceId === DEMO_WORKSPACE_ID ? demoRepository : backendRepository(workspaceId)
}
