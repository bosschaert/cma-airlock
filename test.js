const { execFile } = require('node:child_process');
const { appendFile, readFile } = require('node:fs/promises');

const logPath = './jokes.log';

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

execFile('git', ['--version'], (error, stdout) => {
  if (error) {
    console.error('Could not get Git version:', error.message);
    process.exitCode = 1;
    return;
  }
  process.stdout.write(stdout);
});

logJokeOfTheDay().catch((error) => {
  console.error('Could not fetch or log the joke of the day:', error.message);
  process.exitCode = 1;
});

