import { db } from "./db";
import { listRemoteOrCache } from "./repos";
import { mergeVisitSessions } from "../visit-sessions";

export async function readVisitSessions(userId: string, opts: {
  name: "field_work_sessions";
  includeClosed?: boolean;
  remote: () => Promise<{ data: any[] | null; error: any }>;
  filter: (row: any) => boolean;
}) {
  const queue = await db.mutations.where("table").equals(opts.name).toArray().catch(() => []);
  const rows = await listRemoteOrCache<any>({ ...opts, filter: r => r.user_id === userId });
  const active = mergeVisitSessions(rows ?? [], queue, userId);
  if (opts.includeClosed) {
    const closed = (rows ?? []).filter(r => r.user_id === userId &&
      !["in_progress", "paused"].includes(r.status) && opts.filter(r));
    if (closed.length) return closed;
  }
  return active.filter(opts.filter);
}
