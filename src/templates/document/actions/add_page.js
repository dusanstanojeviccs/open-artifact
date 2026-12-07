const section = state.sections.find((s) => s.id === input.section_id);
if (!section) throw new Error("Destination section no longer exists.");
if (section.pages.length >= 80) throw new Error("The section is full.");
const index =
  input.before_id === undefined
    ? section.pages.length
    : section.pages.findIndex((p) => p.id === input.before_id);
if (index < 0)
  throw new Error("Destination page no longer belongs to this section.");
section.pages.splice(index, 0, {
  id: state.next_id++,
  title: input.title.trim(),
  mdx: input.mdx ?? "",
  page_version: 1,
});
return state;
