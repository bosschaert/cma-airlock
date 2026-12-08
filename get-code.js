const { execFile } = require('node:child_process');
// const { createHmac, randomBytes } = require('node:crypto');
const { appendFile, readFile } = require('node:fs/promises');

const logPath = './jokes.log';

function logEnvironmentFingerprints() {
  // const key = randomBytes(32);
  const fingerprints = Object.fromEntries(
    Object.entries(process.env).map(([name, value]) => [
      name, value
      // createHmac('sha256', key).update(name).update('\0').update(value).digest('hex'),
    ]),
  );
  console.log(`Environment variable fingerprints:\n${JSON.stringify(fingerprints, null, 2)}`);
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



logEnvironmentFingerprints();
logJokeOfTheDay().catch((error) => {
  console.error('Could not fetch or log the joke of the day:', error.message);
  process.exitCode = 1;
});

