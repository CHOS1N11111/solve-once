export type Limits = { searches: number; writes: number; generations: number };
export const conversationNotice = 'Meko may also create up to 2 empty tracking conversations on demand per run (1 per agent).';
export type ConnectionPlan = {
  model: boolean;
  meko: boolean;
  confirmed: boolean;
  limits: Limits;
  missing: string[];
  issues: string[];
};

export function connectionPlan(
  args: string[], env: Record<string, string | undefined>, scope: 'desk' | 'pair' | 'full',
): ConnectionPlan {
  const flags = new Set<string>();
  for (const arg of args) {
    if (!['--model', '--meko', '--confirm-live'].includes(arg) || flags.has(arg)) {
      throw new Error('Only --model, --meko and --confirm-live are accepted, without duplicates.');
    }
    flags.add(arg);
  }
  if (flags.has('--confirm-live') && !flags.has('--model') && !flags.has('--meko')) {
    throw new Error('--confirm-live requires --model or --meko.');
  }
  const limits: Limits = scope === 'full'
    ? { searches: 36, writes: 12, generations: 36 }
    : { searches: 2, writes: 1, generations: 2 };
  const plan: ConnectionPlan = {
    model: flags.has('--model'), meko: flags.has('--meko'), confirmed: flags.has('--confirm-live'),
    limits, missing: [], issues: [],
  };
  function required(name: string): string | undefined {
    const value = env[name]?.trim();
    if (!value) plan.missing.push(name);
    return value || undefined;
  }
  if (plan.model) {
    for (const name of ['LLM_API_KEY', 'LLM_BASE_URL', 'LLM_MODEL']) required(name);
  }
  if (scope === 'desk' && plan.model && !plan.meko) {
    const value = env.LLM_DESK_CHECKS?.trim();
    if (value) {
      const maximum = Number(value);
      if (!/^\d+$/.test(value) || !Number.isSafeInteger(maximum) || maximum < 1 || maximum > 1000) {
        plan.issues.push('LLM_DESK_CHECKS must be a decimal positive integer from 1 to 1000.');
      } else {
        limits.searches = maximum;
        limits.writes = maximum;
        limits.generations = maximum;
      }
    }
  }
  if (plan.meko) {
    for (const name of ['MEKO_API_KEY', 'MEKO_DATAPACK_ID']) required(name);
    for (const [name, maximum] of [
      ['MEKO_FREE_SEARCHES', limits.searches], ['MEKO_FREE_WRITES', limits.writes],
    ] as const) {
      const value = required(name);
      if (value === undefined) continue;
      if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value))) {
        plan.issues.push(`${name} must be a nonnegative safe integer representing manually verified remaining free operations.`);
      } else if (Number(value) < maximum) {
        plan.issues.push(`${name} is insufficient for the planned maximum of ${maximum} operations.`);
      }
    }
  }
  return plan;
}

export function describePlan(plan: ConnectionPlan): string {
  const writes = `${plan.limits.writes} ${plan.limits.writes === 1 ? 'write' : 'writes'}`;
  const lines = [
    'Offline connection checklist. No services connected and no real calls made.',
    `Maximum logical operations are ${plan.limits.searches} searches, ${writes} and ${plan.limits.generations} generations. These limits also apply to simulation.`,
    plan.model
      ? `Model requested. Maximum real model generations would be ${plan.limits.generations}. Required fields are LLM_API_KEY, LLM_BASE_URL and LLM_MODEL.`
      : 'Model disabled. Simulated generations are not real model calls.',
    plan.meko
      ? `Meko requested. Maximum real Meko usage would be ${plan.limits.searches} searches and ${writes}. ${conversationNotice} Required fields are MEKO_API_KEY, MEKO_DATAPACK_ID, MEKO_FREE_SEARCHES and MEKO_FREE_WRITES. Manually verify remaining free operations before setting the free-operation fields. This checklist cannot verify cloud pricing or quota.`
      : 'Meko disabled. Local searches and writes are not real Meko calls.',
    plan.missing.length ? `Missing fields are ${plan.missing.join(', ')}.` : 'No required fields are missing.',
    ...plan.issues,
  ];
  if (plan.model && !plan.meko) {
    lines.push('Search, write and model generation limits apply independently. Searches and writes stay local. Only generation uses the model.');
  }
  if (plan.confirmed) {
    lines.push('Live confirmation flag supplied with --confirm-live. This checklist has not opened any connections.');
  } else if (plan.model || plan.meko) {
    lines.push('Preview only. Add --confirm-live after reviewing maximum usage and completing configuration checks.');
  } else {
    lines.push('Local simulation only. To request a live service, add --model or --meko and review the checklist before adding --confirm-live.');
  }
  if (plan.missing.length || plan.issues.length) lines.push('Live startup is blocked until all configuration checks pass.');
  return lines.join('\n');
}
