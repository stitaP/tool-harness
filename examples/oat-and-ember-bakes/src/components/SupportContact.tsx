/**
 * US01517: customer support channel capture.
 *
 * Plain TypeScript module (the project has no UI framework, so no JSX and no
 * React import here — `tsc --noEmit` must keep passing).
 * The logic lives in src/lib/supportContact.ts and is re-exported here.
 */

export {
  SUPPORT_EMAIL,
  SUPPORT_PHONE,
  SUPPORT_ROUTING_QUEUE,
  captureSupportTicket,
  supportQueueFor,
  validateSupportContact,
  type SupportContact,
  type SupportTicket,
  type SupportTicketInput,
  type SupportTicketResult,
} from "../lib/supportContact.ts";
