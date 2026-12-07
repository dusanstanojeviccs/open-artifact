const card = state.columns
  .flatMap((column) => column.cards)
  .find((card) => card.id === input.card_id);
if (!card) throw new Error("Card no longer exists.");
const item = card.items.find((item) => item.id === input.item_id);
if (!item) throw new Error("Checklist item no longer exists.");
item.checked = input.checked;
return state;
