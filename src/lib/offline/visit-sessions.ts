import { db } from "./db";
import { listRemoteOrCache } from "./repos";
import { mergeVisitSessions } from "../visit-sessions";

export async function readVisitSessions(userId: string, opts: {
  name: "field_work_sessions";
  remote: () => Promise<{ data: any[] | null; error: any }>;
  filter: (row: any) => boolean;
}) {
  const queue = await db.mutations.where("table").equals(opts.name).toArray().catch(() => []);
  const rows = await listRemoteOrCache<any>({ ...opts, filter: r => r.user_id === userId });
  return mergeVisitSessions(rows ?? [], queue, userId).filter(opts.filter);
}
