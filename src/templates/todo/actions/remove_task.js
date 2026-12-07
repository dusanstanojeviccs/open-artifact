const index = state.tasks.findIndex((task) => task.id === input.id);
if (index < 0) throw new Error("Task no longer exists.");
state.tasks.splice(index, 1);
return state;
