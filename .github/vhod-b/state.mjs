import { execFileSync } from 'node:child_process';

const git = (args, input) => execFileSync('git', args, { encoding: 'utf8', input }).trim();

export function openState(branch = 'vhod-b-state-character') {
  const ref = `refs/heads/${branch}`;
  const remoteRef = git(['ls-remote', 'origin', ref]);
  let commit = null;
  let data = { attempts: [] };
  if (remoteRef) {
    git(['fetch', '--no-tags', 'origin', ref]);
    commit = git(['rev-parse', 'FETCH_HEAD']);
    data = JSON.parse(git(['show', `${commit}:attempts.json`]));
    if (!Array.isArray(data.attempts)) throw new Error('Невалиден журнал за публикуване.');
  }

  return {
    attempts: data.attempts,
    save() {
      const blob = git(['hash-object', '-w', '--stdin'], JSON.stringify(data, null, 2) + '\n');
      const tree = git(['mktree'], `100644 blob ${blob}\tattempts.json\n`);
      const args = ['-c', 'user.name=github-actions[bot]', '-c',
        'user.email=41898282+github-actions[bot]@users.noreply.github.com', 'commit-tree', tree];
      if (commit) args.push('-p', commit);
      const next = git([...args, '-m', 'Запис на опит за публикуване във Вход Б']);
      git(['push', `--force-with-lease=${ref}:${commit ?? ''}`, 'origin', `${next}:${ref}`]);
      commit = next;
    },
  };
}
