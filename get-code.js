const { execFile } = require('node:child_process');
const { appendFile, readFile, readdir } = require('node:fs/promises');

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

async function main() {
  const { SITE, ORG, PAGE } = await loadSiteConfig();
  console.log(JSON.stringify({ SITE, ORG, PAGE }, null, 2));
  await cflogworker(ORG, SITE, PAGE); 
}

const configFinished = main().catch((error) => {
  console.error('Could not run get-code.js:', error.message);
  process.exitCode = 1;
});

execFile(
  'git',
  [
    '-c', 'credential.helper=',
    '-c', `http.extraHeader=authorization: Bearer ${process.env.AIRLOCK_TOKEN}`, 'clone', '--depth', '1', 'https://airlock-dinesh.franklin-prod.workers.dev/aemysites/sites/vanilla-gw/codebase.git'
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

