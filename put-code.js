const { execFile } = require('node:child_process');
const { lstat, readFile, realpath } = require('node:fs/promises');
const { join } = require('node:path');
const { isDeepStrictEqual, promisify } = require('node:util');

const execFileAsync = promisify(execFile);

async function git(repo, args, options) {
  const { stdout } = await execFileAsync('git', ['--no-pager', '-C', repo, ...args], options);
  return stdout;
}

async function getTarget(repo) {
  if ((await git(repo, ['rev-parse', '--show-toplevel'])).trimEnd() !== repo) {
    throw new Error('Expected ./codebase to be its own Git checkout');
  }
  const origin = (await git(repo, ['remote', 'get-url', 'origin'])).trim();
  const match = /^https:\/\/airlock\.aem\.new\/([a-z0-9_][a-z0-9_.-]*)\/sites\/([a-z0-9_][a-z0-9_.-]*)\/codebase\.git$/i.exec(origin);
  if (!match) throw new Error('Expected an Airlock HTTPS clone from get-code.js');

  const [, org, site] = match;
  const upstream = (await git(repo, ['rev-parse', '--symbolic-full-name', '@{upstream}'])).trim();
  const branch = /^refs\/remotes\/origin\/([a-z0-9]+(?:-[a-z0-9]+)*)$/.exec(upstream)?.[1];
  if (!branch || `${branch}--${site}--${org}`.length > 63 || /^[a-f0-9]{40}$/.test(branch)) {
    throw new Error('The checkout must track a valid Airlock branch on origin');
  }

  const base = (await git(repo, ['rev-parse', upstream])).trim();
  const head = (await git(repo, ['rev-parse', 'HEAD'])).trim();
  const localRef = (await git(repo, ['symbolic-ref', 'HEAD'])).trim();
  try {
    await git(repo, ['merge-base', '--is-ancestor', base, head]);
  } catch (error) {
    if (error.code !== 1) throw error;
    throw new Error(`Integrate origin/${branch} into the local checkout before uploading`);
  }
  const url = `https://airlock.aem.new/${org}/sites/${site}/codebase/${branch}`;
  return { url, origin, org, site, branch, upstream, base, head, localRef };
}

async function collectChanges(repo, base) {
  // Compare the working tree to the last known remote commit, including staged additions.
  const diff = await git(repo, ['diff', '--name-status', '-z', '--no-renames', '--no-ext-diff', base, '--']);
  const fields = diff.split('\0');
  const changes = [];
  for (let i = 0; i < fields.length - 1; i += 2) {
    const [status, path] = [fields[i], fields[i + 1]];
    if (!path || path.split('/').some((part) => !/^[a-z0-9._-]+$/i.test(part)
      || /^\.+$|^\.git\.*$/i.test(part))) {
      throw new Error(`Invalid Airlock file path: ${JSON.stringify(path)}`);
    }
    if (status === 'D') {
      changes.push({ path, delete: true });
    } else {
      const file = join(repo, path);
      if (!['A', 'M'].includes(status) || !(await lstat(file)).isFile() || await realpath(file) !== file) {
        throw new Error(`Cannot upload ${path}: expected a regular file addition or modification`);
      }
      changes.push({ path, content: (await readFile(file)).toString('base64'), encoding: 'base64' });
    }
  }
  return changes;
}

async function syncCheckout(repo, target, commit, changes, token) {
  const { origin, branch, upstream, base, head, localRef } = target;
  if ((await git(repo, ['remote', 'get-url', 'origin'])).trim() !== origin) {
    throw new Error('Git origin changed during the upload; skipping reset');
  }
  try {
    await git(repo, [
      `--config-env=http.${origin}.extraHeader=AIRLOCK_GIT_AUTH`,
      '-c', `http.${origin}.followRedirects=false`,
      '-c', 'credential.helper=',
      'fetch', 'origin', branch,
    ], {
      env: {
        ...process.env,
        AIRLOCK_GIT_AUTH: `Authorization: Bearer ${token}`,
        GIT_TERMINAL_PROMPT: '0',
        GIT_ASKPASS: 'false',
      },
    });
  } catch (error) {
    throw new Error(`Git fetch failed (${error.code ?? error.signal ?? 'unknown error'})`);
  }
  if ((await git(repo, ['rev-parse', upstream])).trim() !== commit) {
    throw new Error(`origin/${branch} does not match the uploaded commit; skipping reset`);
  }
  if ((await git(repo, ['symbolic-ref', 'HEAD'])).trim() !== localRef
    || (await git(repo, ['rev-parse', 'HEAD'])).trim() !== head
    || !isDeepStrictEqual(await collectChanges(repo, base), changes)) {
    throw new Error('The local checkout changed during the upload; skipping reset');
  }
  await git(repo, ['reset', '--hard', `origin/${branch}`]);
}

async function requestAdminCodeSync({ org, site, branch }, token) {
  const response = await fetch(`https://api.aem.live/${org}/repos/${site}/code/${branch}/`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({ paths: ['/*'] }),
    redirect: 'error',
    signal: AbortSignal.timeout(60_000),
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`Helix Admin returned HTTP ${response.status}`);
  }

  const jobUrl = (await response.json())?.links?.self;
  if (typeof jobUrl !== 'string' || !jobUrl) {
    throw new Error('Helix Admin accepted the request but did not return a job URL');
  }
  return jobUrl;
}

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.length === 1 && args[0] === '--dry-run';
  if (args.length && !dryRun) throw new Error('Usage: node put-code.js [--dry-run]');

  const repo = await realpath(join(__dirname, 'codebase'));
  const target = await getTarget(repo);
  const { url, base, branch } = target;
  const changes = await collectChanges(repo, base);
  if (!changes.length) {
    console.log('No tracked changes to upload. Stage new files with git add.');
    return;
  }
  if (dryRun) {
    console.log(`Changes for ${url}:`);
    for (const change of changes) console.log(`${change.delete ? 'Delete' : 'Upload'} ${change.path}`);
    return;
  }

  const token = process.env.AIRLOCK_TOKEN;
  if (!token || !/^[a-z0-9._~+/-]+=*$/i.test(token)) {
    throw new Error('Set AIRLOCK_TOKEN to a valid Airlock bearer token');
  }
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'If-Match': `"${base}"`,
    },
    body: JSON.stringify({ message: 'Update code from local checkout', changes }),
    redirect: 'error',
    signal: AbortSignal.timeout(60_000),
  });
  if (!response.ok) {
    await response.body?.cancel();
    if (response.status === 412) {
      throw new Error('Airlock branch changed (HTTP 412). Fetch and reconcile the checkout before retrying.');
    }
    throw new Error(`Airlock upload failed (HTTP ${response.status})`);
  }

  const result = await response.json();
  if (!/^[a-f0-9]{40}$/.test(result?.commit ?? '')) {
    throw new Error('Airlock accepted the request but did not return a valid commit SHA');
  }
  console.log(`Uploaded ${changes.length} change(s) to Airlock commit ${result.commit}`);
  for (const change of changes) {
    console.log(`  ${change.delete ? 'Deleted' : 'Uploaded'} ${change.path}`);
  }

  try {
    await syncCheckout(repo, target, result.commit, changes, token);
  } catch (error) {
    throw new Error(`Upload succeeded, but the local checkout was not synced: ${error.message}`);
  }
  console.log(`Local codebase is up to date with origin/${branch}.`);

  try {
    const jobUrl = await requestAdminCodeSync(target, token);
    console.log(`Helix Admin code sync submitted: ${jobUrl}`);
  } catch (error) {
    throw new Error(`Airlock upload succeeded, but Helix Admin code sync could not be confirmed: ${error.message}`);
  }
}

main().catch((error) => {
  console.error('Could not run put-code.js:', error.message);
  process.exitCode = 1;
});
