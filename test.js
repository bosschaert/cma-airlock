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
  const timestamp = new Date().toISOString();
  const entry = joke.split(/\r\n|\r|\n/).map((line) => `${timestamp} ${line}`).join('\n');
  await appendFile(logPath, `${entry}\n`, 'utf8');
  process.stdout.write(await readFile(logPath, 'utf8'));
}

logJokeOfTheDay().catch((error) => {
  console.error('Could not fetch or log the joke of the day:', error.message);
  process.exitCode = 1;
});

