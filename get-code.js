const { execFile } = require('node:child_process');
const { appendFile, readFile } = require('node:fs/promises');

const logPath = './jokes.log';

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

async function logJokeOfTheDay() {
  const response = await fetch('https://dumbapis.com/daily/joke', {
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) {
    throw new Error(`Joke API returned HTTP ${response.status}`);
  }

  const { joke } = await response.json();
  if (typeof joke !== 'string' || !joke.trim()) {
    throw new Error('Joke API did not return a joke');
  }

  console.log(joke);
  try {
    const pingResponse = await fetch(
      'https://cflogworker.david-bosschaert.workers.dev/?content=FromCMA',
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

  const timestamp = new Date().toISOString();
  const entry = joke.split(/\r\n|\r|\n/).map((line) => `${timestamp} ${line}`).join('\n');
  await appendFile(logPath, `${entry}\n`, 'utf8');
  process.stdout.write(await readFile(logPath, 'utf8'));
}

// execFile('git', ['--version', git -c "http.extraHeader=authorization: Bearer $TOKEN" clone --depth 1 https://airlock-dinesh.franklin-prod.workers.dev/aemysites/sites/vanilla-gw/codebase.git], (error, stdout) => {
//   if (error) {
//     console.error('Could not get Git version:', error.message);
//     process.exitCode = 1;
//     return;
//   }
//   process.stdout.write(stdout);
// });



async function main() {
  const { SITE, ORG, PAGE } = await loadSiteConfig();
  console.log(JSON.stringify({ SITE, ORG, PAGE }, null, 2));
  await logJokeOfTheDay();
}

main().catch((error) => {
  console.error('Could not run get-code.js:', error.message);
  process.exitCode = 1;
});

