import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parse } from 'yaml';
import { describe, expect, it } from 'vitest';
import { compareProtectedEnvironment, DESIRED_PATH } from '../../scripts/gitlab/brief-lock-approval.mjs';

const repositoryRoot = resolve(import.meta.dirname, '../..');
const readRepo = (path: string) => readFileSync(join(repositoryRoot, path), 'utf8');

const desired = JSON.parse(readRepo(DESIRED_PATH));
const ENV = 'brief-lock/production';

const correctActual = {
  name: ENV,
  required_approval_count: 2,
  deploy_access_levels: [{ access_level: 40, user_id: null, group_id: null }],
};
const project = { allow_pipeline_trigger_approve_deployment: false };

describe('brief-lock/production two-person approval: declared state', () => {
  it('declares the protected environment with two approvals from Maintainers', () => {
    expect(desired.name).toBe(ENV);
    expect(desired.approval_rules.length).toBeGreaterThan(0);
    for (const rule of desired.approval_rules) {
      expect(rule.access_level).toBe(40);
      expect(rule.required_approvals).toBeGreaterThanOrEqual(2);
    }
    expect(desired.deploy_access_levels.every((level: { access_level: number }) => level.access_level === 40)).toBe(true);
  });
});

describe('compareProtectedEnvironment', () => {
  it('asks for a create when the environment is absent', () => {
    const result = compareProtectedEnvironment({ desired, actual: null, project });
    expect(result.action).toBe('create');
    expect(result.problems).toEqual(expect.arrayContaining([expect.stringMatching(/missing/)]));
  });

  it('reports fewer than two required approvals as drift', () => {
    const result = compareProtectedEnvironment({
      desired,
      actual: { ...correctActual, required_approval_count: 1 },
      project,
    });
    expect(result.action).toBe('update');
    expect(result.problems.join(' ')).toMatch(/required_approval_count/);
  });

  it('reports a project that lets the deployment triggerer approve as drift', () => {
    const result = compareProtectedEnvironment({
      desired,
      actual: correctActual,
      project: { allow_pipeline_trigger_approve_deployment: true },
    });
    expect(result.action).toBe('none');
    expect(result.problems.join(' ')).toMatch(/allow_pipeline_trigger_approve_deployment/);
  });

  it('reports deploy access below Maintainer as drift', () => {
    const result = compareProtectedEnvironment({
      desired,
      actual: { ...correctActual, deploy_access_levels: [{ access_level: 30, user_id: null, group_id: null }] },
      project,
    });
    expect(result.action).toBe('update');
    expect(result.problems.join(' ')).toMatch(/deploy_access_levels/);
  });

  it('returns no drift when the live state matches the declaration', () => {
    const result = compareProtectedEnvironment({ desired, actual: correctActual, project });
    expect(result.problems).toEqual([]);
    expect(result.action).toBe('none');
  });
});

describe('brief-lock/production approval gate in CI', () => {
  const ci = parse(readRepo('.gitlab/ci/brief-delivery.yml'), { merge: true }) as Record<string, any>;

  it('makes the production deploy need the approval drift check, so drift fails closed', () => {
    const needs = (ci.brief_lock_deploy.needs as Array<string | { job: string }>).map((n) => (typeof n === 'string' ? n : n.job));
    expect(needs).toContain('brief_lock_approval_check');
  });

  it('runs the drift check on the demo deploy path and on schedules, never blocking', () => {
    const check = ci.brief_lock_approval_check;
    expect(check).toBeDefined();
    expect(check.allow_failure).not.toBe(true);
    const conditions = (check.rules as Array<{ if?: string; when?: string }>).map((r) => r.if ?? '').join(' ');
    expect(conditions).toContain('RUN_BRIEF_LOCK_DEPLOY');
    expect(conditions).toContain('$CI_PIPELINE_SOURCE == "schedule"');
    expect(check.when).not.toBe('manual');
  });

  it('applies the declared state only on explicit demand, never as a blocking manual job', () => {
    const sync = ci.brief_lock_approval_sync;
    expect(sync).toBeDefined();
    expect(sync.when).not.toBe('manual');
    const rules = sync.rules as Array<{ if?: string; when?: string; allow_failure?: boolean }>;
    expect(rules.every((r) => r.when !== 'manual')).toBe(true);
    expect(rules.map((r) => r.if ?? '').join(' ')).toContain('RUN_GITLAB_SETTINGS_SYNC == "1"');
  });

  it('keeps the approval values out of the CI config: the token is a variable name only', () => {
    const text = readRepo('.gitlab/ci/brief-delivery.yml');
    expect(text).toContain('GITLAB_BRIEF_LOCK_APPROVAL_TOKEN');
    expect(text).not.toMatch(/glpat-/);
  });

  it('keeps the new test file in the npm test script so CI runs it', () => {
    const pkg = JSON.parse(readRepo('package.json')) as { scripts: Record<string, string> };
    expect(pkg.scripts.test).toContain('tests/deployment/brief-lock-approval.test.ts');
  });
});
