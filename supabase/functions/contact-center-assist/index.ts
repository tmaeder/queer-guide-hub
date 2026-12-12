import { handleContactAssistance } from "./handler.ts";
Deno.serve((req) => handleContactAssistance(req));
