const card = state.columns
  .flatMap((column) => column.cards)
  .find((card) => card.id === input.card_id);
if (!card) throw new Error("Card no longer exists.");
card.completed = input.completed;
return state;
