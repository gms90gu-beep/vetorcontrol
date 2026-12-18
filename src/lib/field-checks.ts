export function linkedOptions<T extends { agent_id: string; block_id?: string | null }>(
  rows: T[],
  user: string,
  block: string | null,
) {
  return rows.filter((r) => !!block && r.agent_id === user && r.block_id === block);
}
export const OPEN_JOURNEY_STATUSES = ["in_progress", "paused"] as const;

export function isOpenJourney(row: any): boolean {
  return OPEN_JOURNEY_STATUSES.includes(row?.status);
}

/**
 * Trava de jornada única no cliente (regra de domínio: uma jornada aberta
 * por vez). Qualquer sessão aberta do agente — `in_progress` OU `paused`,
 * em qualquer Data da Produção/quarteirão — bloqueia abrir outra. A única
 * exceção é a própria sessão que está sendo retomada (`sessionId`) ou,
 * quando o chamador ainda não conhece o id, a sessão do mesmo
 * quarteirão+data que o fluxo de retomada já resolveu.
 */
export function otherJourney(
  rows: any[],
  user: string,
  date: string,
  block: string,
  sessionId?: string | null,
) {
  return rows.find((r) => {
    if (r.user_id !== user || !isOpenJourney(r)) return false;
    if (sessionId) return r.id !== sessionId;
    return !(r.session_date === date && r.block_id === block);
  });
}
export function syncAdvice(detail = "") {
  if (/jornada já ativa/i.test(detail))
    return "Retome a jornada em andamento e pause ou encerre antes de trocar de quarteirão.";
  if (/boletim já existente/i.test(detail))
    return "Abra o boletim existente no RG e confira os imóveis antes de reenviar.";
  if (/failed to fetch|network|timeout|tempo limite/i.test(detail))
    return "Confira a conexão e tente novamente quando o sinal estabilizar.";
  if (/23505|duplic|já existe/i.test(detail))
    return "Confira o registro já salvo no servidor antes de repetir o envio.";
  if (/vínculo|outro agente|permission|row-level|42501/i.test(detail))
    return "Confira a conta, a equipe e o boletim do quarteirão com a supervisão.";
  return "Mantenha os dados locais e informe o erro à supervisão se a nova tentativa falhar.";
}
