export const STATUS_LABELS: Record<string, string> = { open: "Open", in_progress: "In progress", awaiting_response: "Awaiting your reply", resolved: "Resolved", closed: "Closed" };
export const HANDLER_STATUS_LABELS: Record<string, string> = { ...STATUS_LABELS, awaiting_response: "Awaiting employee" };
export const PRIORITY_LABELS: Record<string, string> = { low: "Low", normal: "Normal", high: "High", urgent: "Urgent" };
