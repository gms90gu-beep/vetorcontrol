# Architecture rules

- Property RLS derives linked ownership from the bulletin and checks owner/block coherence on writes; unlinked properties use can_supervise_user, because a forged property user_id must not bypass bulletin scope.

- Bulletin archive failures are wrapped with operation and safe error codes, never raw backend payloads, because database errors may be plain objects containing sensitive details.

- Daily production records use `profiles.id` in `agent_id`, the matching `agents.id` in `legacy_agent_id`, and `(agent_id, work_date)` as the canonical conflict key, because reports and RLS are profile-scoped.
- Operational maps must use the shared resilient tile provider layer, because a single external tile provider may fail independently of backend data.
- Pendency reads share the cycle/week/agent scope helper for remote and cached rows, because offline fallback must not mix production periods.
- Recovery attempts use the offline repository and the sync engine restores cached parent sessions/visits before dependent writes, because connectivity loss must not discard recovery work.
- Team scope is projected through shared role/profile helpers for both remote and cached reads, while server functions validate the database role and team before privileged access, because UI filters alone are not authorization.
- Bulk operational reads use sequential pagination, because Data API row limits must not silently truncate production metrics.
- System settings default to administrative scope and use database role policies; only master administrators may classify them as operational, because managers must not gain access by changing the classification.
- Privileged cycle mutations load the server client only inside authenticated handlers after database role validation; existing user-management functions remain server-authorized, because route gates are not security boundaries.
- Settings indicators derive from profile-scoped official daily records, and audit query failures throw instead of returning zero, because fabricated or partial totals conceal production errors.
- Offline queue coalescing is transactional, preserves operation barriers, and uses cross-tab locks for claim recovery, because syncing payloads must remain immutable.
- Map visit period filtering includes unlinked dated visits while retaining team authorization; historical cycle assignment is display-only, because missing links must not erase real focus history.
- Reconstruction failures are audited in SQL and authenticated server handlers without rolling back session closure, because daily bulletin failures must remain observable without losing field work.
- Closed-cycle laboratory updates use a narrowly constrained security-definer transaction marker and immutable production-field comparison; collected-deposit identification has separate scoped audit history, because laboratory corrections must not reopen field production or guess legacy collections.