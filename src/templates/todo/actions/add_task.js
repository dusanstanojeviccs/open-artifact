if (state.tasks.length >= 200)
  throw new Error("A list can have up to 200 tasks.");
state.tasks.push({
  id: state.next_id++,
  text: input.text.trim(),
  completed: false,
});
return state;
