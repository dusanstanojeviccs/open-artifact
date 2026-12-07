const origin = state.sections.find((group) =>
  group.pages.some((row) => row.id === input.page_id),
);
const destination = state.sections.find(
  (group) => group.id === input.section_id,
);
if (!origin || !destination)
  throw new Error("The page or destination no longer exists.");
if (destination !== origin && destination.pages.length >= 80)
  throw new Error("The destination is full.");
if (origin === destination && input.before_id === input.page_id) return state;
const [row] = origin.pages.splice(
  origin.pages.findIndex((row) => row.id === input.page_id),
  1,
);
const index =
  input.before_id === undefined
    ? destination.pages.length
    : destination.pages.findIndex((row) => row.id === input.before_id);
if (index < 0) throw new Error("The destination position has changed.");
destination.pages.splice(index, 0, row);
return state;
