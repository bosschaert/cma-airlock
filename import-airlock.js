import { execFileSync } from 'node:child_process';

const repo = '/Users/bosschae/clones/aem-boilerplate';
const url = 'https://airlock.aem.new/aemcoder/sites/bosschae-1/codebase/main';
const token = process.env.AEM_IMS_TOKEN;
if (!token) throw new Error('Export AEM_IMS_TOKEN first');

const git = (...args) => execFileSync('git', ['-C', repo, ...args]);
const head = git('rev-parse', 'HEAD').toString().trim();
const paths = git('ls-tree', '-rz', '--name-only', head).toString().split('\0').filter(Boolean);
const changes = paths.map((path) => ({
  path,
  content: git('cat-file', 'blob', `${head}:${path}`).toString('base64'),
  encoding: 'base64',
}));

const result = await fetch(url, {
  method: 'POST',
  headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({ message: 'Import aem-boilerplate', changes }),
});
if (!result.ok) throw new Error(`Upload failed: ${result.status} ${result.headers.get('x-error') ?? result.statusText}`);
console.log(await result.json());

