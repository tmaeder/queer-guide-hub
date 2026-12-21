interface Env {
  SUPABASE_URL: string;
  SUPABASE_SERVICE_ROLE_KEY: string;
  EVENT_LIFECYCLE_APPLY?: string;
}

type Report = { report_id: string; candidates_count: number };

async function rpc<T>(env: Env, name: string, args: object): Promise<T> {
  const response = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/${name}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "User-Agent": "QueerGuide-EventLifecycle/1.0 (https://queer.guide)",
      apikey: env.SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
    },
    body: JSON.stringify(args),
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(`${name} returned HTTP ${response.status}`);
  return await response.json() as T;
}

export async function runEventLifecycle(env: Env) {
  const [report] = await rpc<Report[]>(env, "preview_event_lifecycle", { p_limit: 100 });
  if (!report) return { candidates: 0, archived: 0 };

  const archived = env.EVENT_LIFECYCLE_APPLY === "true"
    ? await rpc<number>(env, "apply_event_lifecycle", { p_report_id: report.report_id, p_apply: true })
    : 0;

  return { candidates: report.candidates_count, archived };
}

export default {
  async scheduled(_event: unknown, env: Env) {
    console.info(JSON.stringify({ event: "event_lifecycle", ...await runEventLifecycle(env) }));
  },
};
