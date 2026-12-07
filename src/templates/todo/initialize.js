return {
  next_id: input.tasks.length + 1,
  tasks: input.tasks.map((task, index) => ({
    id: index + 1,
    text: task.text.trim(),
    completed: task.completed ?? false,
  })),
};
