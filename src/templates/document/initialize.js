let next_id = 1;
const sections = input.sections.map((section) => ({
  id: next_id++,
  title: section.title.trim(),
  pages: section.pages.map((page) => ({
    id: next_id++,
    title: page.title.trim(),
    mdx: page.mdx ?? "",
    page_version: 1,
  })),
}));
return { name: input.name.trim(), next_id, sections };
