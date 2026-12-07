if (state.columns.length >= 16)
  throw new Error("The board has reached its column limit.");
state.columns.push({
  id: state.next_id++,
  title: input.title.trim(),
  cards: [],
});
return state;
