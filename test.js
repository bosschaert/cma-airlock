async function printJokeOfTheDay() {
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
}

printJokeOfTheDay().catch((error) => {
  console.error('Could not fetch the joke of the day:', error.message);
  process.exitCode = 1;
});

