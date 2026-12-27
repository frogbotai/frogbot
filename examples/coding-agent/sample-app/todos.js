let nextId = 1;
const todos = [];

export function list() {
  return todos;
}

export function add(text) {
  const todo = { id: nextId++, text, done: false };

  todos.push(todo);

  return todo;
}

export function toggle(id) {
  const todo = todos.find((each) => each.id === id);

  if (todo) todo.done = !todo.done;

  return todo;
}

// TODO: say "1 thing left", not "1 things left"
export function summary() {
  return `${todos.filter((todo) => !todo.done).length} things left`;
}
