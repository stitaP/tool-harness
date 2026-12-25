// US0321: Agent permission database operations.
// Re-exports from client-app.mjs for separation of concerns.
// This file exists for API consistency and future expansion.

export {
  insertAgentPermission,
  getAgentPermission,
  listAgentPermissions,
  getAgentPermissionByAppAndAgent,
  updateAgentPermission,
  deleteAgentPermission,
} from './client-app.mjs';