const origin = state.columns.find((group) =>
  group.cards.some((row) => row.id === input.card_id),
);
const destination = state.columns.find((group) => group.id === input.column_id);
if (!origin || !destination)
  throw new Error("The card or destination no longer exists.");
if (destination !== origin && destination.cards.length >= 64)
  throw new Error("The destination is full.");
if (origin === destination && input.before_id === input.card_id) return state;
const [row] = origin.cards.splice(
  origin.cards.findIndex((row) => row.id === input.card_id),
  1,
);
const index =
  input.before_id === undefined
    ? destination.cards.length
    : destination.cards.findIndex((row) => row.id === input.before_id);
if (index < 0) throw new Error("The destination position has changed.");
destination.cards.splice(index, 0, row);
return state;
