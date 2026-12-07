let next_id = 1;
const columns = input.columns.map((column) => ({
  id: next_id++,
  title: column.title.trim(),
  cards: column.cards.map((card) => ({
    id: next_id++,
    title: card.title.trim(),
    completed: card.completed ?? false,
    items: (card.items ?? []).map((item) => ({
      id: next_id++,
      text: item.text.trim(),
      checked: item.checked ?? false,
    })),
  })),
}));
return { name: input.name.trim(), next_id, columns };
