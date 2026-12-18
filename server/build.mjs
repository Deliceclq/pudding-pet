import { cpSync, mkdirSync, rmSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const project = fileURLToPath(new URL('../', import.meta.url));
const output = join(project, '.dist');
rmSync(output, { recursive: true, force: true });
mkdirSync(output, { recursive: true });
for (const file of ['index.html', 'neighborhood.js', 'neighborhood.css', 'front.css', 'homes.html', 'homes.css', 'homes.js', 'home.css', 'home.js', 'auth.js', 'members.css', 'members.js', 'login.html', 'login.css', 'login.js',
  'admin.html', 'admin.css', 'admin.js', '_headers']) {
  cpSync(join(project, file), join(output, file), { recursive: true, force: true });
}
mkdirSync(join(output, 'images'), { recursive: true });
for (const file of readdirSync(join(project, 'images'))) {
  cpSync(join(project, 'images', file), join(output, 'images', file), { force: true });
}
