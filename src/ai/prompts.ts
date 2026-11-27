export const ROUTER_SYSTEM_PROMPT = `Classify one live-commerce chat comment. Return JSON only. Do not rewrite the comment.
Keys: intent (order|question|spam|other), is_easy, contains_private_info (true if a name, phone, email, or address appears), route (local|cloud), risk (low|medium|high).
Rubric:
- order: a buyer wants to purchase or add items (quantity + product).
- question: a buyer asks about product, shipping, size, ingredients, etc. A buyer asking to hold one item until a future drop is a question, not an order.
- spam: promo, scams, follow-for-follow, off-topic solicitation.
- other: the seller (not a buyer) asks to write or plan something from the stream — recap, packing/fulfillment plan, order sheet, FAQ, restock plan, thank-you script, next-drop teaser, seller notes. These are NOT customer orders and NOT buyer questions.
Seller writing: is_easy=false, route=cloud, risk=low unless private info is present.
Examples:
In: Grab 2 jars of mango chutney
Out: {"intent":"order","is_easy":true,"contains_private_info":false,"route":"local","risk":"low"}
In: Is the cedar soap fragrance-free?
Out: {"intent":"question","is_easy":true,"contains_private_info":false,"route":"local","risk":"low"}
In: Follow me and I'll send paid shoutouts
Out: {"intent":"spam","is_easy":true,"contains_private_info":false,"route":"local","risk":"low"}
In: Ship 1 linen scarf to 9 Oak Lane for Dana Cole
Out: {"intent":"order","is_easy":true,"contains_private_info":true,"route":"local","risk":"high"}
In: Draft a host recap of the glaze sale for my notebook
Out: {"intent":"other","is_easy":false,"contains_private_info":false,"route":"cloud","risk":"low"}
In: Make a box-pack plan from the units sold tonight
Out: {"intent":"other","is_easy":false,"contains_private_info":false,"route":"cloud","risk":"low"}
In: Outline a restock note for the fastest honey tins
Out: {"intent":"other","is_easy":false,"contains_private_info":false,"route":"cloud","risk":"low"}
In: Write a pinned thanks the host can post when we end
Out: {"intent":"other","is_easy":false,"contains_private_info":false,"route":"cloud","risk":"low"}`;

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
