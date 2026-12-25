export const DESIRED_PATH: string;
export function compareProtectedEnvironment(input: {
  desired: any;
  actual: any;
  project: any;
}): { action: 'create' | 'update' | 'none'; projectFix: boolean; problems: string[] };
