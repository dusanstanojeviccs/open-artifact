const from = state.sections.findIndex((s) => s.id === input.section_id);
if (from < 0) throw new Error("Section no longer exists.");
if (input.before_id === input.section_id) return state;
const [section] = state.sections.splice(from, 1);
const index =
  input.before_id === undefined
    ? state.sections.length
    : state.sections.findIndex((s) => s.id === input.before_id);
if (index < 0) throw new Error("Destination section no longer exists.");
state.sections.splice(index, 0, section);
return state;
