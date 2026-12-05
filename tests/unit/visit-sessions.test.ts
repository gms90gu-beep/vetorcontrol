import { expect, it } from "vitest";
import { mergeVisitSessions } from "../../src/lib/visit-sessions";
import type { Mutation } from "../../src/lib/offline/db";

const row = { id: "j1", user_id: "a", block_id: "b", status: "in_progress", session_date: "2026-12-03" };
const insert: Mutation = { table: "field_work_sessions", op: "insert", status: "pending", payload: row, createdAt: 1, tries: 0 };
const update = (status: string): Mutation => ({ ...insert, op: "update", pk: row.id, payload: { status } });

it("mantém a jornada local durante a sincronização, inclusive com resposta vazia", () => {
  expect(mergeVisitSessions([], [insert], "a")).toEqual([row]);
  expect(mergeVisitSessions([], [{ ...insert, status: "syncing" }], "a")).toEqual([row]);
});
it("não duplica a jornada nem substitui a versão do servidor", () => {
  const server = { ...row, street_name: "Rua A" };
  expect(mergeVisitSessions([server], [insert], "a")).toEqual([server]);
});
it("não mistura agentes ou tabelas", () => {
  expect(mergeVisitSessions([row], [insert], "outro")).toEqual([]);
  expect(mergeVisitSessions([], [{ ...insert, table: "visits" }], "a")).toEqual([]);
});
it("respeita encerramento e exclusão locais", () => {
  expect(mergeVisitSessions([], [insert, update("closed")], "a")).toEqual([]);
  expect(mergeVisitSessions([row], [{ ...update("closed"), op: "delete" }], "a")).toEqual([]);
});
it("não reabre uma jornada encerrada pelo servidor", () => {
  expect(mergeVisitSessions([{ ...row, status: "closed" }], [insert, update("in_progress")], "a")).toEqual([]);
});
it("preserva a data da jornada retomada", () => {
  expect(mergeVisitSessions([{ ...row, status: "paused" }], [update("in_progress")], "a")).toEqual([row]);
});
it("não usa inserções rejeitadas ou atualização sem jornada", () => {
  expect(mergeVisitSessions([row], [{ ...insert, status: "error" }], "a")).toEqual([]);
  expect(mergeVisitSessions([], [update("in_progress")], "a")).toEqual([]);
});
