const page = state.sections
  .flatMap((s) => s.pages)
  .find((p) => p.id === input.page_id);
if (!page) throw new Error("Page no longer exists.");
if (page.page_version !== input.page_version)
  throw new Error(
    "This page was edited elsewhere. Copy your draft, discard it, and reconcile with the saved page.",
  );
page.title = input.title.trim();
page.mdx = input.mdx;
page.page_version++;
return state;
