// Tests for hooks/mods/deploy-command.js, which command is a repo's deploy: deployCommand(text), the root package.json's
// text to its deploy's program and words; runsDeploy(words, command), whether one command is that deploy; and
// isDeployEvent(text, event, script), whether an npm event is, `script` the text npm hands its script shell.
// npm's script shell over it, through a real npx: test/scripts/script-shell-deploy.test.js; his Allow: ./grant.test.js.

const assert = require('node:assert/strict');
const { describe, test } = require('../lib/harness');
const { mods } = require('../lib/mods-inputs');

const pkg = (scripts) => JSON.stringify({ name: 'fixture', scripts });
const deploying = (script) => pkg({ deploy: script });
const BROKEN = '{ "scripts": ';

const command = (text) => mods('deploy-command').deployCommand(text);
const isDeploy = (text, event, script) => Boolean(mods('deploy-command').isDeployEvent(text, event, script));

describe('deploy-command: what the repo\'s deploy is', () => {
  test('case 12: the deploy script\'s program and its words, an assignment, npx or npm exec in front, the program\'s folder and every flag left out', () => {
    const table = [
      ['omega deploy', 'omega deploy'],
      ['npx mgr deploy', 'mgr deploy'],
      ['npm exec -- omega deploy --target=web', 'omega deploy'],
      ['firebase deploy --only functions', 'firebase deploy'],
      ['NODE_ENV=production ./node_modules/.bin/omega deploy', 'omega deploy'],
      ['vercel --prod', 'vercel'],
      ['node --env-file=.env deploy.js', 'node deploy.js'],
    ];
    for (const [script, wanted] of table) assert.strictEqual(command(deploying(script)), wanted, script);
  });

  test('case 13: in a script of several commands the last one is the deploy', () => {
    assert.strictEqual(command(deploying('npm run build && devvit upload')), 'devvit upload');
    assert.strictEqual(command(deploying('cd functions && npx mgr setup && npx mgr deploy')), 'mgr deploy');
  });

  test('a shell\'s own command at the script\'s end is passed over; a script of nothing else has no deploy command', () => {
    for (const end of ['|| true', '&& echo done', '|| exit 1', '; cd ..', '| tee d.log']) assert.strictEqual(command(deploying(`mgr deploy ${end}`)), 'mgr deploy', end);
    assert.strictEqual(command(deploying('if test -n "$CI"; then mgr deploy; fi')), 'mgr deploy', 'the word that closes a block');
    assert.strictEqual(command(deploying('(mgr deploy) 2>&1')), 'mgr deploy', 'a redirection of its own');
    assert.strictEqual(command(deploying('echo no deploy here')), null);
  });

  test('case 14: a root with release and no deploy has release\'s command; one with both, deploy\'s', () => {
    assert.strictEqual(command(pkg({ release: 'npx mgr release' })), 'mgr release', 'release alone');
    assert.strictEqual(command(pkg({ release: 'npx mgr release', deploy: 'omega deploy' })), 'omega deploy', 'both');
  });

  test('case 15: a script that ends on another npm script, no deploy script, no package.json or a text that does not parse has none', () => {
    const table = [
      ['another workspace\'s deploy', deploying('npm run deploy --workspace packages/site')],
      ['another script last', deploying('npm run build && npm run publish')],
      ['no deploy script', pkg({ build: 'omega deploy' })],
      ['no scripts', JSON.stringify({ name: 'fixture' })],
      ['no package.json', null],
      ['a text that does not parse', BROKEN],
    ];
    for (const [label, text] of table) assert.strictEqual(command(text), null, label);
  });
});

describe('deploy-command: runsDeploy, whether a command is that deploy', () => {
  test('the program and the words are the same: npx\'s own flags and their values are passed over, a flag\'s value and a redirection are no word, and one word more or less is another command', () => {
    const table = [
      [['npx', '--yes', 'vercel', '--prod'], 'vercel', true],
      [['npx', '-p', 'firebase-tools', 'firebase', 'deploy', '--only', 'functions'], 'firebase deploy', true],
      [['npm', 'exec', '--package=mgr', '--', 'mgr', 'deploy'], 'mgr deploy', true],
      [['npx', 'mgr', 'deploy', '2>&1'], 'mgr deploy', true],
      [['npx', 'mgr', 'deploy', '>', 'd.log', '2>&1'], 'mgr deploy', true],
      [['npx', 'mgr', 'deploy>d.log'], 'mgr deploy', true],
      [['npx', 'mgr', 'dev', '>', 'deploy'], 'mgr deploy', false],
      [['npx', 'devvit', 'upload', 'my-app'], 'devvit upload', false],
      [['npx', 'firebase'], 'firebase deploy', false],
      [['omega', 'deploy'], null, false],
    ];
    for (const [words, deploy, wanted] of table) {
      assert.strictEqual(Boolean(mods('deploy-command').runsDeploy(words, deploy)), wanted, `${words.join(' ')} where the deploy is ${deploy}`);
    }
  });
});

describe('deploy-command: which npm event is it', () => {
  const OMEGA = deploying('omega deploy');

  test('case 16: an npx event whose text runs the repo\'s deploy command, as npm 11 quotes it or npm 10 does not, a flag before or after its word, or beside another command, is the deploy', () => {
    for (const script of ["'omega' deploy --target=web", 'omega deploy', 'omega --target=web deploy', 'omega build && omega deploy']) {
      assert.strictEqual(isDeploy(OMEGA, 'npx', script), true, script);
    }
  });

  test('case 17: an npx event of another word, none, --help or another program is not the deploy, nor a word more where the script\'s program has none', () => {
    for (const script of ["'omega' dev", "'omega'", "'omega' release", "'omega' deploy --help", "'eslint' deploy", "'echo' omega deploy"]) {
      assert.strictEqual(isDeploy(OMEGA, 'npx', script), false, script);
    }
    assert.strictEqual(isDeploy(deploying('vercel --prod'), 'npx', "'vercel' dev"), false, 'vercel dev beside vercel --prod');
  });

  test('case 18: where the root package.json does not parse an npx event is not the deploy, while a deploy or a release event is still judged as one', () => {
    assert.strictEqual(isDeploy(BROKEN, 'npx', "'omega' deploy"), false, 'the npx event');
    for (const event of ['deploy', 'release']) assert.strictEqual(isDeploy(BROKEN, event, 'omega deploy'), true, `the ${event} event`);
  });
});
