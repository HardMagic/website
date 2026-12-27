import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

const repositoryRoot = resolve(import.meta.dirname, '../..');
const readRepo = (path: string) => readFileSync(join(repositoryRoot, path), 'utf8');

interface AzureJob {
  extends?: string;
  id_tokens?: unknown;
  before_script?: string[];
}

const pipeline = parse(readRepo('.gitlab/ci/brief-delivery.yml'), { merge: true }) as Record<string, AzureJob>;
const login = pipeline['.azure_secret_login'];

/** Runs the login template the way the runner does, with a stub `az` that records its verbs only. */
const runLogin = (secret: string | undefined) => {
  const directory = mkdtempSync(join(tmpdir(), 'brief-identity-'));
  try {
    const calls = join(directory, 'calls');
    writeFileSync(calls, '');
    writeFileSync(join(directory, 'az'), `#!/bin/sh\necho "$1 $2" >> "${calls}"\n`, { mode: 0o755 });
    const result = spawnSync('sh', ['-e', '-c', (login?.before_script ?? []).join('\n')], {
      encoding: 'utf8',
      env: {
        NODE_ENV: 'test',
        PATH: `${directory}:/usr/bin:/bin`,
        AZURE_CLIENT_ID: 'client',
        AZURE_TENANT_ID: 'tenant',
        AZURE_SUBSCRIPTION_ID: 'subscription',
        ...(secret === undefined ? {} : { AZURE_CLIENT_SECRET: secret }),
      },
    });
    return { status: result.status, stderr: result.stderr, calls: readFileSync(calls, 'utf8').trim().split('\n').filter(Boolean) };
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
};

describe('BriefLock deployment identity', () => {
  it('signs in with the client secret only: Entra cannot reach this GitLab issuer', () => {
    expect(login).toBeDefined();
    const source = readRepo('.gitlab/ci/brief-delivery.yml');
    expect(source).not.toContain('id_tokens');
    expect(source).not.toContain('AZURE_FEDERATED_TOKEN');
    expect(source).not.toContain('--federated-token');
    for (const job of ['brief_lock_what_if', 'brief_lock_deploy']) {
      expect(pipeline[job]?.extends).toBe('.azure_secret_login');
    }
  });

  it.each([['missing', undefined], ['empty', '']])('names the variable and never calls Azure when the secret is %s', (_case, secret) => {
    const result = runLogin(secret);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('AZURE_CLIENT_SECRET is missing');
    expect(result.calls).toEqual([]);
  });

  it('logs in and selects the subscription when the secret is present', () => {
    const result = runLogin('placeholder');
    expect(result.status).toBe(0);
    expect(result.calls).toEqual(['login --service-principal', 'account set']);
  });

  // The identity that runs these templates must not define its own role or touch the Front Door
  // profile it shares with other companies. FocusApiary/infrastructure owns both.
  it('declares no role definition and no Front Door object in any template', () => {
    const root = 'infra/brief-delivery';
    const templates = readdirSync(join(repositoryRoot, root), { recursive: true, encoding: 'utf8' })
      .filter((path) => path.endsWith('.bicep') && !path.includes('node_modules'));
    expect(templates).toContain('main.bicep');
    for (const template of templates) {
      const declared = [...readRepo(join(root, template)).matchAll(/^\s*resource\s+\w+\s+'([^'@]+)@[^']+'\s*(existing)?/gm)];
      const owned = declared.filter((match) => !match[2]).map((match) => match[1] ?? '');
      expect(owned.filter((type) => /^Microsoft\.(Cdn|Authorization\/roleDefinitions)\b/i.test(type))).toEqual([]);
    }
    expect(readRepo(join(root, 'main.bicep'))).toMatch(/resource communicationSenderRole '[^']+' existing = /);
  });

  it('deploys to no resource group but its own', () => {
    const source = readRepo('.gitlab/ci/brief-delivery.yml');
    const groups = [...source.matchAll(/--resource-group[ =](\S+)/g)].map((match) => match[1]);
    expect(groups.length).toBeGreaterThan(0);
    expect(new Set(groups)).toEqual(new Set(['rg-hardmagic-briefs']));
    expect(source).not.toContain('az deployment group');
  });
});
