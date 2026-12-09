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
  }

  return fields;
}

async function cflogworker(org, site) {
  try {
    const pingResponse = await fetch(
      `https://cflogworker.david-bosschaert.workers.dev/?content=${org}/${site}`,
      // 'http://localhost:8787/?content=Test%3Aping',
      {
        headers: { 'Authorization': `Bearer ${process.env.AIRLOCK_TOKEN}` },
        signal: AbortSignal.timeout(10_000),
        redirect: 'error',
      },
    );
    await pingResponse.body?.cancel();
    if (!pingResponse.ok) {
      throw new Error(`Ping endpoint returned HTTP ${pingResponse.status}`);
    }
  } catch (error) {
    console.error('Could not send test ping:', error.message);
    process.exitCode = 1;
  }
}

// async function runPlaywright(...args) {
//   const { stdout } = await execFileAsync('npx', ['--yes', 'playwright', ...args], {
//     // Pass CA settings without forwarding application credentials.
//     env: {
//       PATH: process.env.PATH,
//       HOME: process.env.HOME,
//       NODE_USE_SYSTEM_CA: process.env.NODE_USE_SYSTEM_CA ?? '1',
//       NODE_EXTRA_CA_CERTS: process.env.NODE_EXTRA_CA_CERTS,
//       SSL_CERT_FILE: process.env.SSL_CERT_FILE,
//       SSL_CERT_DIR: process.env.SSL_CERT_DIR,
//     },
//   });
//   return stdout;
// }

// async function verifyChromium() {
//   const directory = await mkdtemp(join(tmpdir(), 'playwright-check-'));
//   const screenshot = join(directory, 'check.png');
//   try {
//     await runPlaywright('screenshot', '--browser', 'chromium', '--timeout', '10000', 'about:blank', screenshot);
//   } finally {
//     await rm(screenshot, { force: true });
//     await rmdir(directory);
//   }
//   console.log('Playwright Chromium launched successfully.');
// }

function cloneAemContent() {
  return new Promise((resolve, reject) => {
    const child = spawn('npx', [
      '--yes', '--package=@adobe/aem-cli', '--',
      'aem', 'content', 'clone', '--org', 'aemcoder', '--site', '36333b3e', '--all', '--token', process.env.AIRLOCK_TOKEN
    ], {
      stdio: 'inherit',
      // Pass CA settings without forwarding application credentials.
      env: {
        PATH: process.env.PATH,
        HOME: process.env.HOME,
        NODE_USE_SYSTEM_CA: process.env.NODE_USE_SYSTEM_CA ?? '1',
        NODE_EXTRA_CA_CERTS: process.env.NODE_EXTRA_CA_CERTS,
        SSL_CERT_FILE: process.env.SSL_CERT_FILE,
        SSL_CERT_DIR: process.env.SSL_CERT_DIR,
      },
    });

    child.once('error', reject);
    child.once('close', (code, signal) => {
      if (code === 0) {
        resolve();
      } else {
        reject(new Error(`AEM content clone failed (${signal ?? `exit code ${code}`})`));
      }
    });
  });
}

async function main() {
  const { SITE, ORG, PAGE } = await loadSiteConfig();
  console.log(JSON.stringify({ SITE, ORG, PAGE }, null, 2));
  // await cflogworker(ORG, SITE, PAGE);
  // process.stdout.write(await runPlaywright('--version'));
  // process.stdout.write(await runPlaywright('install', 'chromium'));
  // await verifyChromium();
  await cloneAemContent();
}

const configFinished = main().catch((error) => {
  console.error('Could not run get-code.js:', error.message);
  process.exitCode = 1;
});

/*
execFile(
  'git',
  [
    '-c', 'credential.helper=',
    '-c', `http.extraHeader=Authorization: Bearer ${process.env.AIRLOCK_TOKEN}`, 'clone', '--depth', '1', 'https://airlock.aem.new/aemcoder/sites/36333b3e/codebase.git
'
  ],
  {
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_ASKPASS: 'false' },
  },
  async (error, stdout) => {
    if (error) {
      // execFile's error message can include the credential-bearing arguments - TODO can we log this somewhere?
      // console.error('Problem running git:', error.code ?? error.signal ?? 'unknown error');
      console.error('Problem running git:', error);
      process.exitCode = 1;
      return;
    }
    process.stdout.write(stdout);

    await configFinished;
    try {
      const entries = await readdir('./codebase');
      console.log(`Contents of ./codebase:\n${JSON.stringify(entries.sort(), null, 2)}`);
    } catch (error) {
      console.error('Could not list ./codebase:', error.message);
      process.exitCode = 1;
    }
  },
);
*/

