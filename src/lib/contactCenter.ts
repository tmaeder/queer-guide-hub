export type TicketStatus = 'open' | 'pending' | 'resolved' | 'spam';
export type TicketPriority = 'urgent' | 'high' | 'normal' | 'low';
export interface ContactTicket {
  id: string;
  number: number;
  source_type: 'email' | 'contact' | 'report';
  source_id: string;
  subject: string;
  sender: string;
  reply_address: string;
  to_address: string;
  body: string;
  can_reply: boolean;
  matched_history?: boolean;
  issue_url: string;
  status: TicketStatus;
  priority: TicketPriority;
  queue: string;
  assignee_id: string | null;
  assignee_name: string;
  received_at: string;
  response_due_at: string;
  first_response_at: string | null;
  version: number;
}
export interface ContactRule {
  queue: string;
  label: string;
  priority: TicketPriority;
  response_hours: number;
  enabled: boolean;
}
export interface ContactEvent {
  id: string;
  actor_id: string | null;
  kind: 'intake' | 'update' | 'note' | 'reply';
  body: string;
  created_at: string;
}
export const ticketViews = [
  ['active', 'All active'],
  ['mine', 'Assigned to me'],
  ['unassigned', 'Unassigned'],
  ['overdue', 'Overdue'],
  ['open', 'Open'],
  ['pending', 'Waiting on customer'],
  ['resolved', 'Resolved'],
  ['spam', 'Spam'],
  ['all', 'All tickets'],
] as const;
export const sourceLabels = {
  email: 'Email',
  contact: 'Contact form',
  report: 'Feedback / correction',
};
export const statusLabels = {
  open: 'Open',
  pending: 'Waiting on customer',
  resolved: 'Resolved',
  spam: 'Spam',
};
export function responseTarget(ticket: ContactTicket, now = Date.now()) {
  if (ticket.status === 'spam') return 'Spam';
  if (ticket.first_response_at) return 'First response sent';
  if (ticket.status === 'resolved') return 'Resolved';
  const minutes = Math.ceil((Date.parse(ticket.response_due_at) - now) / 60000);
  const duration =
    Math.abs(minutes) < 60 ? `${Math.abs(minutes)}m` : `${Math.ceil(Math.abs(minutes) / 60)}h`;
  return minutes <= 0 ? `${duration} overdue` : `Due in ${duration}`;
}
export const replyMacros = [
  {
    id: 'acknowledge',
    label: 'Acknowledge request',
    body: 'Thanks for contacting queer.guide. We have received your request and are reviewing it. We will follow up here when we have an update.',
  },
  {
    id: 'details',
    label: 'Ask for details',
    body: 'Thanks for reporting this. Could you share the page URL, the steps you followed, and what you expected to happen? Please remove any personal or sensitive information from screenshots.',
  },
  {
    id: 'listing',
    label: 'Listing update',
    body: 'Thanks for helping keep queer.guide accurate. Please send the listing URL and the details that need updating, together with an official source we can check.',
  },
];

export interface ContactContent {
  doc_id: string;
  entity_type: string;
  entity_id: string;
  title: string;
  slug: string;
  description: string | null;
  linked?: boolean;
}
export interface ContactContext {
  account: {
    user_id: string;
    display_name: string | null;
    username: string | null;
    created_at: string;
    provenance: 'authenticated_submitter' | 'email_match_unverified';
  } | null;
  related_tickets: Pick<ContactTicket, 'id' | 'number' | 'status' | 'subject' | 'received_at'>[];
  content: ContactContent[];
}
