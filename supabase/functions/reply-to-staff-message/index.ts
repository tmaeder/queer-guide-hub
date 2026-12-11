import { handleStaffReply } from './handler.ts';
Deno.serve((req) => handleStaffReply(req));
