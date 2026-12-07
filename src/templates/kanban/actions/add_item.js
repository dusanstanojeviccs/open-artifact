const card = state.columns
  .flatMap((column) => column.cards)
  .find((card) => card.id === input.card_id);
if (!card) throw new Error("Card no longer exists.");
if (card.items.length >= 32) throw new Error("This checklist is full.");
card.items.push({
  id: state.next_id++,
  text: input.text.trim(),
  checked: false,
});
return state;
