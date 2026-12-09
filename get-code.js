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

function cloneAemContent(org, site) {
  return new Promise((resolve, reject) => {
    const child = spawn('npx', [
      '--yes', '--package=@adobe/aem-cli', '--',
      'aem', 'content', 'clone', '--org', org, '--site', site, '--all', '--token', process.env.AIRLOCK_TOKEN,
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
  // await cflogworker(ORG, SITE, PAGE);
  // process.stdout.write(await runPlaywright('--version'));
  // process.stdout.write(await runPlaywright('install', 'chromium'));
  // await verifyChromium();
  const [content, codebase] = await Promise.allSettled([
    cloneAemContent(ORG, SITE),
    cloneCodebase(ORG, SITE),
  ]);
  if (content.status === 'rejected') {
    console.error('Could not clone AEM content:', content.reason.message);
    process.exitCode = 1;
  }
  if (codebase.status === 'rejected') {
    throw codebase.reason;
  }

  const entries = await readdir('./codebase');
  console.log(`Contents of ./codebase:\n${JSON.stringify(entries.sort(), null, 2)}`);
}

main().catch((error) => {
  console.error('Could not run get-code.js:', error.message);
  process.exitCode = 1;
});

