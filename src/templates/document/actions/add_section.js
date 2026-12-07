if (state.sections.length >= 40)
  throw new Error("The document has reached its section limit.");
state.sections.push({
  id: state.next_id++,
  title: input.title.trim(),
  pages: [],
});
return state;
