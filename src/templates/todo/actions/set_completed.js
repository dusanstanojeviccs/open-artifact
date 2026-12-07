const task = state.tasks.find((task) => task.id === input.id);
if (!task) throw new Error("Task no longer exists.");
task.completed = input.completed;
return state;
