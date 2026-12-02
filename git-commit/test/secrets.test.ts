import { describe, it } from 'vitest';

import {
  expectExitStatus,
  expectStagedDiff,
  expectStderrHas,
  expectStderrLacks,
  expectStdoutHas,
  expectStdoutLacks,
} from './helpers/asserts.ts';
import { runCli } from './helpers/cli.ts';
import { withFixture } from './helpers/fixture.ts';

type CliResult = Awaited<ReturnType<typeof runCli>>;

const awsSignature = `AKIA${'1234567890ABCDEF'}`;
const githubValue = 'abcdefghijklmnopqrstuvwxyz0123456789';
const githubSignature = `ghp_${githubValue}`;
const privateKeyHeader = `-----BEGIN ${'PRIVATE KEY'}-----`;
const rsaPrivateKeyHeader = `-----BEGIN ${'RSA PRIVATE KEY'}-----`;
const rsaPrivateKeyFooter = `-----END ${'RSA PRIVATE KEY'}-----`;
const keyBody = `MIIEowIBAAKCAQEA${'secretmaterial'}`;
const anthropicToken = `sk-ant-api03-${'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789'}`;
const gitlabToken = `glpat-${'ZyXwVuTsRqPoNmLkJiHgFeDcBa'}`;
const npmToken = `npm_${'QwErTyUiOpAsDfGhJkLzXcVbNm1234567890'}`;
const slackWebhook = `https://hooks.slack.com/services/T12345678/B12345678/${'AbCdEfGhIjKlMnOpQrSt'}`;
const databasePrefix = 'DATABASE_URL=postgresql://app_user:';
const databasePassword = 'S3cur3L0ngPwd';
const databaseLine = `${databasePrefix}${databasePassword}@db.example.com:5432/app\n`;
const atlasPrefix = 'mongodb+srv://admin:';
const atlasPassword = 'fixture-password-not-real';
const atlasLine = `${atlasPrefix}${atlasPassword}@cluster0.mongodb.net\n`;
const jdbcPrefix = 'jdbc:postgresql://db:5432/app?user=app&password=';
const jdbcPassword = 'SuperSecretValue123';
const jdbcLine = `${jdbcPrefix}${jdbcPassword}\n`;
const docsScheme = 'postgres://';
const docsDsn = `${docsScheme}${'user'}:${'password'}@localhost/db\n`;
const exampleDatabasePrefix = 'DATABASE_URL=postgresql://app:';
const exampleDatabasePassword = 'P3ssw0rdL0ngValue';
const exampleDatabaseLine = `${exampleDatabasePrefix}${exampleDatabasePassword}@db.example.com:5432/app\n`;
const snowflakePrefix = 'snowflake://acct.example?password=';
const snowflakePassword = 'VeryL0ngSnowflakePassword';
const snowflakeLine = `${snowflakePrefix}${snowflakePassword}\n`;
const groqToken = `gsk_${'AbCdEfGhIjKlMnOpQrSt'}`;
const huggingFaceToken = `hf_${'AbCdEfGhIjKlMnOpQrStUvWxYz0123'}`;
const sentryToken = `sntrys_${'QwErTyUiOpAsDfGhJkLm'}`;
const stripeWebhookSecret = `whsec_${'ZxCvBnMlKjHgFdSaQwEr'}`;
const datadogPrefix = 'DD_API_KEY=';
const datadogValue = 'abcdef0123456789abcdef0123456789';
const datadogKey = `${datadogPrefix}${datadogValue}`;
const vercelPrefix = 'VERCEL_TOKEN=';
const vercelValue = 'AbCdEfGhIjKlMnOpQrStUvWx';
const vercelToken = `${vercelPrefix}${vercelValue}`;
const squareToken = `sq0atp-${'ZyXwVuTsRqPoNmLkJiHgFeDc'}`;

function run(cwd: string, args: readonly string[]): Promise<CliResult> {
  return runCli(args, { cwd });
}

describe('secrets', () => {
  it('test_whole_secret', async () => {
    await withFixture(async (fixture) => {
      await fixture.write('f.txt', 'a\nb\n');
      await fixture.commit();
      await fixture.write('f.txt', `a\nAPI_KEY=${'abc123'}\n`);

      const result = await run(fixture.root, ['f.txt']);
      expectExitStatus(result, 0, 'whole secret: rc');
      expectStderrHas(result, 'possible secret', 'whole secret: warning');
      await expectStagedDiff(fixture, `+API_KEY=${'abc123'}`, 'whole secret: staged');
    });
  });

  it('test_secrets', async () => {
    await withFixture(async (fixture) => {
      await fixture.write('f.txt', 'a\nb\nc\n');
      await fixture.commit();
      await fixture.write('f.txt', `a\nAPI_KEY=${'abc123'}\nc\n`);

      const added = await run(fixture.root, ['-n', 'f.txt', '1']);
      expectExitStatus(added, 0, 'secret added: dry-run rc');
      expectStderrHas(added, 'possible secret', 'secret added: warning');
      expectStderrLacks(added, 'abc123', 'secret added: value withheld from warning');
      expectStdoutLacks(added, `API_KEY=${'abc123'}`, 'secret added: value withheld from diff');
      expectStdoutHas(added, '[REDACTED]', 'secret added: diff line redacted');

      const list = await run(fixture.root, ['--list', 'f.txt']);
      expectStderrLacks(list, 'possible secret', 'secret added: list does not scan');
      expectStdoutLacks(list, `API_KEY=${'abc123'}`, 'secret added: list withholds value');
      expectStdoutHas(list, '[REDACTED]', 'secret added: list line redacted');

      await fixture.write('f.txt', 'a\npassword: changeme\nc\n');
      const placeholder = await run(fixture.root, ['-n', 'f.txt', '1']);
      expectExitStatus(placeholder, 0, 'secret placeholder: rc');
      expectStderrHas(placeholder, 'possible secret', 'secret placeholder: warning');
      expectStderrLacks(placeholder, 'changeme', 'secret placeholder: value withheld');

      await fixture.write('f.txt', 'a\nPASSWORD: hunter2\nc\n');
      const uppercase = await run(fixture.root, ['-n', 'f.txt', '1']);
      expectStderrHas(uppercase, 'possible secret', 'secret uppercase: warning');
      expectStderrLacks(uppercase, 'hunter2', 'secret uppercase: value withheld');
    });

    await withFixture(async (fixture) => {
      await fixture.write('f.txt', `a\nAPI_KEY=${'abc123'}\nc\n`);
      await fixture.commit();
      await fixture.write('f.txt', 'a\nAPI_KEY=\nc\n');

      const removed = await run(fixture.root, ['-n', 'f.txt', '1']);
      expectExitStatus(removed, 0, 'secret removed: rc');
      expectStderrHas(removed, 'possible secret', 'secret removed: warning');
    });

    await withFixture(async (fixture) => {
      await fixture.write('f.txt', 'a\nb\nc\n');
      await fixture.commit();
      await fixture.write('f.txt', 'a\nB\nc\n');

      const absent = await run(fixture.root, ['-n', 'f.txt', '1']);
      expectStderrLacks(absent, 'possible secret', 'secret absent: no warning');
    });
  });

  it('test_secret_files', async () => {
    await withFixture(async (fixture) => {
      await fixture.write('f.txt', 'a\nb\n');
      await fixture.commit();
      await fixture.write('f.txt', 'a\nB\n');

      const clean = await run(fixture.root, ['--list', 'f.txt']);
      expectExitStatus(clean, 0, 'secret files: clean list rc');
      expectStdoutHas(clean, 'secret file check: no findings', 'secret files: clean list result');

      await fixture.write('.env', `SECRET=${'abc'}\n`);
      const envList = await run(fixture.root, ['--list', '.env']);
      expectExitStatus(envList, 0, 'secret files: .env list rc');
      expectStdoutHas(
        envList,
        'secret file check: 1 finding(s): .env',
        'secret files: .env finding',
      );

      await fixture.write('deploy/key.pem', 'data\n');
      await fixture.write('id_rsa.pub', 'ssh-rsa AAAA\n');
      await fixture.write('credentials.json', `{"token":"x"}\n`);

      const whole = await run(fixture.root, ['.env', 'deploy/key.pem', 'credentials.json']);
      expectExitStatus(whole, 0, 'secret files: whole rc');
      expectStdoutHas(
        whole,
        'secret file check: 3 finding(s): .env deploy/key.pem credentials.json',
        'secret files: whole findings',
      );

      await fixture.write('.env.example', 'example\n');
      const allowed = await run(fixture.root, ['.env.example', 'id_rsa.pub']);
      expectStdoutHas(allowed, 'secret file check: no findings', 'secret files: allowed names');

      await fixture.write('id_ed25519', 'x\n');
      await fixture.write('app.ppk', 'x\n');
      await fixture.write('app.p12', 'x\n');
      await fixture.write('gcp-service-account.json', 'x\n');
      await fixture.write('gcp_service_account.json', 'x\n');
      await fixture.write('terraform.tfstate', 'x\n');
      await fixture.write('.npmrc', 'x\n');
      await fixture.write('.pypirc', 'x\n');
      await fixture.write('.netrc', 'x\n');
      await fixture.write('_netrc', 'x\n');
      await fixture.write('.git-credentials', 'x\n');
      await fixture.write('.htpasswd', 'x\n');
      await fixture.write('.aws/credentials', 'x\n');
      await fixture.write('.kube/config', 'x\n');

      const broad = await run(fixture.root, [
        'id_ed25519',
        'app.ppk',
        'app.p12',
        'gcp-service-account.json',
        'gcp_service_account.json',
        'terraform.tfstate',
        '.npmrc',
        '.pypirc',
        '.netrc',
        '_netrc',
        '.git-credentials',
        '.htpasswd',
        '.aws/credentials',
        '.kube/config',
      ]);
      expectStdoutHas(broad, 'secret file check: 14 finding(s):', 'secret files: broad set count');
      expectStdoutHas(broad, '.aws/credentials', 'secret files: cloud path finding');
      expectStdoutHas(broad, 'terraform.tfstate', 'secret files: terraform finding');
      expectStdoutHas(broad, '.npmrc', 'secret files: npmrc finding');

      await fixture.write('.env.sample', 'example\n');
      await fixture.write('.env.template', 'example\n');
      await fixture.write('id_ed25519.pub', 'public\n');
      await fixture.write('service-account-notes.json', 'notes\n');
      await fixture.write('README.md', 'notes\n');
      const exclusions = await run(fixture.root, [
        '.env.sample',
        '.env.template',
        'id_ed25519.pub',
        'service-account-notes.json',
        'README.md',
      ]);
      expectStdoutHas(
        exclusions,
        'secret file check: no findings',
        'secret files: broad exclusions',
      );
    });
  });

  it('test_secret_content', async () => {
    await withFixture(async (fixture) => {
      await fixture.write('clean.txt', 'clean\n');
      await fixture.commit();

      const clean = await run(fixture.root, ['--list', 'clean.txt']);
      expectStdoutHas(clean, 'secret content check: no findings', 'content: clean file');

      await fixture.write('aws.txt', `prefix ${awsSignature} suffix\n`);
      await fixture.write('gh.txt', `token ghp_${githubValue}\n`);
      await fixture.write('key.txt', `${privateKeyHeader}\ndata\n`);

      const awsList = await run(fixture.root, ['--list', 'aws.txt']);
      expectStdoutHas(
        awsList,
        `secret content check: 1 finding(s): aws.txt:1 (AWS access key)`,
        'content: AWS finding',
      );

      const awsStage = await run(fixture.root, ['aws.txt']);
      expectStdoutLacks(awsStage, awsSignature, 'content: AWS value not printed');

      const ghList = await run(fixture.root, ['--list', 'gh.txt']);
      expectStdoutHas(ghList, 'GitHub token', 'content: GitHub finding');

      const ghStage = await run(fixture.root, ['gh.txt']);
      expectStdoutLacks(ghStage, githubValue, 'content: GitHub value not printed');

      const keyList = await run(fixture.root, ['--list', 'key.txt']);
      expectStdoutHas(keyList, 'private key', 'content: private key finding');

      const multiple = await run(fixture.root, ['aws.txt', 'gh.txt', 'key.txt']);
      expectStdoutHas(
        multiple,
        'secret content check: 3 finding(s):',
        'content: multiple findings',
      );

      await fixture.write('anthropic.txt', `${anthropicToken}\n`);
      await fixture.write('gitlab.txt', `${gitlabToken}\n`);
      await fixture.write('npm.txt', `${npmToken}\n`);
      await fixture.write('webhook.txt', `${slackWebhook}\n`);

      const providers = await run(fixture.root, [
        'anthropic.txt',
        'gitlab.txt',
        'npm.txt',
        'webhook.txt',
      ]);
      expectStdoutHas(
        providers,
        'secret content check: 4 finding(s):',
        'content: provider signatures',
      );
      expectStdoutHas(providers, 'Anthropic key', 'content: Anthropic finding');
      expectStdoutHas(providers, 'GitLab token', 'content: GitLab finding');
      expectStdoutHas(providers, 'npm token', 'content: npm finding');
      expectStdoutHas(providers, 'Slack webhook', 'content: webhook finding');

      await fixture.write('db.txt', databaseLine);
      await fixture.write('atlas.txt', atlasLine);
      await fixture.write('jdbc.txt', jdbcLine);
      await fixture.write('dbdoc.txt', docsDsn);
      await fixture.write(
        'fpo.txt',
        [
          `Example token: ghp_${'x'.repeat(36)}\n`,
          `Fixture: ghp_${'test'}${'a'.repeat(36)}\n`,
          `Fixture: gsk_${'test'}${'a'.repeat(24)}\n`,
          `Local DSN: ${docsScheme}${'user'}:${'password'}@localhost:5432/mydb\n`,
        ].join(''),
      );

      const databases = await run(fixture.root, ['db.txt', 'atlas.txt', 'jdbc.txt']);
      expectStdoutHas(
        databases,
        'secret content check: 3 finding(s):',
        'content: database credentials',
      );
      expectStdoutHas(databases, 'database credential URL', 'content: DSN finding');
      expectStdoutHas(databases, 'JDBC credential URL', 'content: JDBC finding');

      const atlasStage = await run(fixture.root, ['atlas.txt']);
      expectStdoutLacks(atlasStage, 'fixture-password-not-real', 'content: DSN value not printed');

      const docsList = await run(fixture.root, ['--list', 'dbdoc.txt']);
      expectStdoutHas(docsList, 'secret content check: no findings', 'content: docs DSN ignored');

      await fixture.write('dbexample.txt', exampleDatabaseLine);
      await fixture.write('sf.txt', snowflakeLine);
      const examples = await run(fixture.root, ['dbexample.txt', 'sf.txt']);
      expectStdoutHas(
        examples,
        'secret content check: 2 finding(s):',
        'content: example host not skipped',
      );
      expectStdoutHas(examples, 'Snowflake connection', 'content: Snowflake finding');

      const placeholders = await run(fixture.root, ['--list', 'fpo.txt']);
      expectStdoutHas(
        placeholders,
        'secret content check: no findings',
        'content: placeholder values ignored',
      );

      await fixture.write('groq.txt', `${groqToken}\n`);
      await fixture.write('hf.txt', `${huggingFaceToken}\n`);
      await fixture.write('sentry.txt', `${sentryToken}\n`);
      await fixture.write('whsec.txt', `${stripeWebhookSecret}\n`);
      await fixture.write('dd.txt', `${datadogKey}\n`);
      await fixture.write('vercel.txt', `${vercelToken}\n`);
      await fixture.write('square.txt', `${squareToken}\n`);

      const secondTier = await run(fixture.root, [
        'groq.txt',
        'hf.txt',
        'sentry.txt',
        'whsec.txt',
        'dd.txt',
        'vercel.txt',
        'square.txt',
      ]);
      expectStdoutHas(
        secondTier,
        'secret content check: 7 finding(s):',
        'content: second tier signatures',
      );
      expectStdoutHas(secondTier, 'Groq key', 'content: Groq finding');
      expectStdoutHas(secondTier, 'Hugging Face token', 'content: Hugging Face finding');
      expectStdoutHas(secondTier, 'Sentry token', 'content: Sentry finding');
      expectStdoutHas(secondTier, 'Stripe webhook secret', 'content: webhook secret finding');
      expectStdoutHas(secondTier, 'Datadog key', 'content: Datadog finding');
      expectStdoutHas(secondTier, 'Vercel token', 'content: Vercel finding');
      expectStdoutHas(secondTier, 'Square token', 'content: Square finding');

      await fixture.write('generic.txt', 'password=changeme\napi_key: example\n');
      const generic = await run(fixture.root, ['--list', 'generic.txt']);
      expectStdoutHas(
        generic,
        'secret content check: no findings',
        'content: generic assignments ignored',
      );

      await fixture.write(
        'blob.bin',
        new TextEncoder().encode(`\u0000\u0001${privateKeyHeader}\u0000`),
      );
      const binary = await run(fixture.root, ['blob.bin']);
      expectStdoutHas(binary, 'secret content check: no findings', 'content: binary skipped');
    });
  });

  it('test_secret_redaction', async () => {
    await withFixture(async (fixture) => {
      await fixture.write('f.txt', 'a\nb\nc\n');
      await fixture.commit();
      await fixture.write('f.txt', `a\nAPI_KEY=${'supersecret123'}\nc\n`);
      await fixture.write('token.txt', `${githubSignature}\n`);
      await fixture.write('.env', `API_TOKEN=${'envvalue123456'}\n`);
      await fixture.write(
        'keys.txt',
        `${rsaPrivateKeyHeader}\n${keyBody}\n${rsaPrivateKeyFooter}\n`,
      );

      const review = await run(fixture.root, ['--review']);
      expectExitStatus(review, 0, 'review: rc');
      expectStderrHas(review, 'possible secret', 'review: warns without values');
      expectStderrLacks(review, 'supersecret123', 'review: warning withholds value');
      expectStdoutLacks(review, 'supersecret123', 'review: worktree diff withholds value');
      expectStdoutLacks(review, githubSignature, 'review: signature withheld');
      expectStdoutLacks(review, keyBody, 'review: key body withheld');
      expectStdoutLacks(review, 'envvalue123456', 'review: secret-named file withheld');
      expectStdoutHas(review, 'content withheld', 'review: secret-named file noted');
      expectStdoutHas(review, '[REDACTED]', 'review: matched lines redacted');

      const keysDryRun = await run(fixture.root, ['-n', '--', 'keys.txt']);
      expectExitStatus(keysDryRun, 0, 'secret-content dry-run: rc');
      expectStdoutLacks(keysDryRun, keyBody, 'secret-content dry-run: key body withheld');
      expectStdoutHas(keysDryRun, 'content withheld', 'secret-content dry-run: noted');

      const envDryRun = await run(fixture.root, ['-n', '--', '.env']);
      expectExitStatus(envDryRun, 0, 'secret-named dry-run: rc');
      expectStdoutLacks(envDryRun, 'envvalue123456', 'secret-named dry-run: value withheld');
      expectStdoutHas(envDryRun, 'content withheld', 'secret-named dry-run: noted');

      const emptyStaged = await run(fixture.root, ['--review', '--staged']);
      expectExitStatus(emptyStaged, 0, 'review staged: rc');
      expectStdoutHas(emptyStaged, 'no staged changes', 'review staged: empty index');
      expectStdoutLacks(emptyStaged, 'supersecret123', 'review staged: nothing leaked');

      await fixture.git(['add', '--', 'f.txt', '.env']);
      const staged = await run(fixture.root, ['--review', '--staged']);
      expectExitStatus(staged, 0, 'review staged: with staged secret rc');
      expectStdoutLacks(staged, 'supersecret123', 'review staged: value withheld');
      expectStdoutHas(staged, '[REDACTED]', 'review staged: line redacted');
      expectStdoutLacks(staged, githubSignature, 'review staged: only index shown');
      expectStdoutLacks(staged, 'envvalue123456', 'review staged: secret-named value withheld');
      expectStdoutHas(staged, 'withheld paths: .env', 'review staged: withheld path listed');
      await expectStagedDiff(
        fixture,
        `+API_KEY=${'supersecret123'}`,
        'review staged: index untouched',
      );
    });
  });

  it('test_secret_ignore', async () => {
    await withFixture(async (fixture) => {
      await fixture.write('f.txt', 'x\n');
      await fixture.commit();
      await fixture.write('aws.txt', `${awsSignature}\n`);
      await fixture.write('gh.txt', `${githubSignature}\n`);

      const before = await run(fixture.root, ['--list', 'aws.txt']);
      expectStdoutHas(
        before,
        `secret content check: 1 finding(s): aws.txt:1 (AWS access key)`,
        'ignore: finding before allowlist',
      );

      await fixture.write(
        '.secret-ignore',
        `# reviewed fixture\n\n^aws\\.txt:[0-9]+ \\(AWS access key\\)$\n`,
      );
      const allowlisted = await run(fixture.root, ['--list', 'aws.txt']);
      expectStdoutHas(
        allowlisted,
        'secret content check: no findings (1 ignored)',
        'ignore: allowlisted finding',
      );

      const other = await run(fixture.root, ['--list', 'gh.txt']);
      expectStdoutHas(
        other,
        `secret content check: 1 finding(s): gh.txt:1 (GitHub token)`,
        'ignore: other finding kept',
      );

      await fixture.write(
        '.secret-ignore',
        [
          '# reviewed fixture',
          '',
          String.raw`^aws\.txt:[0-9]+ \(AWS access key\)$`,
          String.raw`^gh\.txt:[0-9]+ \(GitHub token\)$`,
          '',
        ].join('\n'),
      );
      const multiple = await run(fixture.root, ['aws.txt', 'gh.txt']);
      expectStdoutHas(
        multiple,
        'secret content check: no findings (2 ignored)',
        'ignore: multiple allowlisted',
      );
    });
  });
});
