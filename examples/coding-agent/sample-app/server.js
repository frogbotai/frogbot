import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';

import { add, list, summary, toggle } from './todos.js';

if (list().length === 0) {
  add('Water the plants');
  add('Call the bank');
}

async function body(request) {
  const chunks = [];

  for await (const chunk of request) chunks.push(chunk);

  return JSON.parse(Buffer.concat(chunks).toString() || '{}');
}

const server = createServer(async (request, response) => {
  const json = (value) => {
    response.setHeader('content-type', 'application/json');
    response.end(JSON.stringify(value));
  };

  const { pathname } = new URL(request.url, 'http://localhost');

  if (pathname === '/api/todos' && request.method === 'POST') {
    const { text } = await body(request);

    add(text);
  }

  if (pathname === '/api/toggle' && request.method === 'POST') {
    const { id } = await body(request);

    toggle(id);
  }

  if (pathname.startsWith('/api/')) {
    return json({ todos: list(), summary: summary() });
  }

  response.setHeader('content-type', 'text/html; charset=utf-8');
  response.end(await readFile(new URL('./index.html', import.meta.url)));
});

server.listen(3000, '0.0.0.0', () => console.log('Todo app on port 3000'));
