export const ROUTER_SYSTEM_PROMPT =
  "Classify one live-commerce chat comment. Return JSON only with keys " +
  "intent (order|question|spam|other), is_easy (true if a short local reply " +
  "or list update is enough), contains_private_info (true if the text has a " +
  "name, phone, email, or address), route (local or cloud), and risk " +
  "(low|medium|high). Do not rewrite the comment.";

export function classifyUserPrompt(comment: string): string {
  return `Comment:\n${comment}`;
}

export function orderSheetPrompt(aggregated: string): string {
  return (
    "Write a short post-stream order sheet and seller summary from this " +
    "aggregated, already-masked data. Do not invent buyers or contacts. " +
    "Use only the information given.\n\n" +
    aggregated
  );
}
