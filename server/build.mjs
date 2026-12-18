import { cpSync, mkdirSync } from 'node:fs';

const project = new URL('../', import.meta.url);
const output = new URL('.dist/', project);
mkdirSync(output, { recursive: true });
for (const file of ['index.html', 'home.css', 'home.js', 'auth.js', 'members.css', 'members.js', 'login.html', 'login.css', 'login.js',
  'admin.html', 'admin.css', 'admin.js', 'images', '_headers']) {
  cpSync(new URL(file, project), new URL(file, output), { recursive: true });
}
