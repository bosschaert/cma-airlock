const { execFile, spawn } = require('node:child_process');
const { appendFile, mkdtemp, readFile, readdir, rm, rmdir } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { promisify } = require('node:util');

const execFileAsync = promisify(execFile);

async function loadSiteConfig() {
  const contents = await readFile('./config.json', 'utf8');
  let config;
  try {
    config = JSON.parse(contents);
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    throw new Error('config.json is not valid JSON');
  }

  const fields = { SITE: config?.site, ORG: config?.org, PAGE: config?.page };
  for (const [name, value] of Object.entries(fields)) {
    if (typeof value !== 'string' || !value.trim() || value.includes('\0')) {
      throw new Error(`config.json requires a non-empty "${name.toLowerCase()}" string`);
    }
    if (name !== 'PAGE' && !/^[a-z0-9_][a-z0-9_.-]*$/i.test(value)) {
      throw new Error(`config.json requires a valid "${name.toLowerCase()}" identifier`);
    }
  }

  return fields;
}

async function cloneCodebase(org, site) {
  const url = `https://airlock.aem.new/${org}/sites/${site}/codebase.git`;
  try {
    const { stdout } = await execFileAsync('git', [
      '-c', 'credential.helper=',
      '-c', `http.extraHeader=Authorization: Bearer ${process.env.AIRLOCK_TOKEN}`,
      'clone', '--depth', '1', url,
    ], {
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_ASKPASS: 'false' },
    });
    process.stdout.write(stdout);
  } catch (error) {
    // execFile errors can contain the credential-bearing arguments.
    throw new Error(`Git clone failed (${error.code ?? error.signal ?? 'unknown error'})`);
  }
}

async function main() {
  const { SITE, ORG, PAGE } = await loadSiteConfig();
  console.log(JSON.stringify({ SITE, ORG, PAGE }, null, 2));
  await cloneCodebase(ORG, SITE);
  const entries = await readdir('./codebase');
  console.log(`Contents of ./codebase:\n${JSON.stringify(entries.sort(), null, 2)}`);
}

main().catch((error) => {
  console.error('Could not run get-code.js:', error.message);
  process.exitCode = 1;
});

