#!/usr/bin/env node
// Two-person approval for the brief-lock/production protected environment (infra/brief-delivery/OPERATIONS.md, gate 2).
// --check: read-only drift check; exits 1 when GitLab differs from the declared state.
// --apply: idempotent sync of the environment and the project setting, then re-check.
// Reads GITLAB_BRIEF_LOCK_APPROVAL_TOKEN (api scope, Maintainer) from the CI environment; never prints it.
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const DESIRED_PATH = 'infra/brief-delivery/gitlab/brief-lock-production.protected-environment.json';
const MAINTAINER = 40;

// Pure comparison: no I/O. desired = declared file, actual = protected environment or null, project = GET /projects/:id.
export function compareProtectedEnvironment({ desired, actual, project }) {
  if (!actual) {
    return { action: 'create', projectFix: false, problems: [`${desired.name} is missing from protected environments`] };
  }
  const problems = [];
  const need = Math.max(...desired.approval_rules.map((rule) => rule.required_approvals));
  if (!(actual.required_approval_count >= need)) {
    problems.push(`required_approval_count is ${actual.required_approval_count}, need at least ${need}`);
  }
  const lowLevels = (actual.deploy_access_levels ?? []).filter((level) => level.access_level < MAINTAINER);
  if (lowLevels.length > 0) {
    problems.push(`deploy_access_levels allows access level below Maintainer (${lowLevels.map((l) => l.access_level).join(', ')})`);
  }
  const selfApproval = project.allow_pipeline_trigger_approve_deployment === true;
  if (selfApproval) {
    problems.push('allow_pipeline_trigger_approve_deployment is true: the person who triggers a deploy could approve it');
  }
  const envDrift = problems.some((p) => !p.startsWith('allow_pipeline_trigger'));
  return { action: envDrift ? 'update' : 'none', projectFix: selfApproval, problems };
}

const body = (desired) => ({ deploy_access_levels: desired.deploy_access_levels, approval_rules: desired.approval_rules });

async function main(mode) {
  const here = dirname(fileURLToPath(import.meta.url));
  const desired = JSON.parse(readFileSync(resolve(here, '../..', DESIRED_PATH), 'utf8'));
  const api = process.env.CI_API_V4_URL;
  const projectId = process.env.CI_PROJECT_ID;
  const token = process.env.GITLAB_BRIEF_LOCK_APPROVAL_TOKEN;
  if (!api || !projectId || !token) {
    console.error('brief-lock-approval: CI_API_V4_URL, CI_PROJECT_ID and GITLAB_BRIEF_LOCK_APPROVAL_TOKEN must be set; refusing to continue.');
    process.exit(1);
  }
  const call = async (method, path, payload) => {
    const response = await fetch(`${api}${path}`, {
      method,
      headers: { 'PRIVATE-TOKEN': token, 'Content-Type': 'application/json' },
      body: payload === undefined ? undefined : JSON.stringify(payload),
    });
    if (!response.ok) throw new Error(`${method} ${path} failed with HTTP ${response.status}`);
    return response.status === 204 ? null : response.json();
  };
  const project = await call('GET', `/projects/${projectId}`);
  const readState = async () => {
    const list = await call('GET', `/projects/${projectId}/protected_environments`);
    const actual = list.find((env) => env.name === desired.name) ?? null;
    return compareProtectedEnvironment({ desired, actual, project });
  };
  const encoded = encodeURIComponent(desired.name);
  let result = await readState();
  if (mode === '--apply' && result.action !== 'none') {
    if (result.action === 'create') {
      await call('POST', `/projects/${projectId}/protected_environments`, { name: desired.name, ...body(desired) });
    } else {
      await call('PUT', `/projects/${projectId}/protected_environments/${encoded}`, body(desired));
    }
  }
  if (mode === '--apply' && result.projectFix) {
    await call('PUT', `/projects/${projectId}`, { allow_pipeline_trigger_approve_deployment: false });
  }
  if (mode === '--apply') result = await readState();
  if (result.problems.length > 0) {
    for (const problem of result.problems) console.error(`drift: ${problem}`);
    process.exit(1);
  }
  console.log(`brief-lock/production approval matches the declared state (${mode.slice(2)}).`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const mode = process.argv[2];
  if (mode !== '--check' && mode !== '--apply') {
    console.error('usage: brief-lock-approval.mjs --check|--apply');
    process.exit(2);
  }
  main(mode).catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}
