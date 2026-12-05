export function linkedOptions<T extends { agent_id: string; block_id?: string | null }>(
  rows: T[],
  user: string,
  block: string | null,
) {
  return rows.filter((r) => !!block && r.agent_id === user && r.block_id === block);
}
export function otherJourney(rows: any[], user: string, date: string, block: string) {
  return rows.find(
    (r) =>
      r.user_id === user &&
      r.session_date === date &&
      r.status === "in_progress" &&
      r.block_id !== block,
  );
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
