const column = state.columns.find((c) => c.id === input.column_id);
if (!column) throw new Error("Column no longer exists.");
if (column.cards.length >= 64) throw new Error("The column is full.");
column.cards.push({
  id: state.next_id++,
  title: input.title.trim(),
  completed: false,
  items: [],
});
return state;
