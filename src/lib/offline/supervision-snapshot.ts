// Snapshot SOMENTE LEITURA da supervisão para consulta offline.
//
// Ao carregar a equipe online, o SupervisionDashboard grava aqui o resultado
// já escopado (usuário + papel) no Dexie da conta (a base já é por usuário:
// `vetorcontrol-offline:<owner>`). Offline, a tela exibe esse snapshot com
// banner "dados de HH:MM, somente leitura" e ações de escrita desabilitadas.
//
// Isto NÃO é operação offline: nenhuma escrita é enfileirada a partir do
// snapshot. Lançar resultado/criar agente sem conexão continua exigindo rede
// (decisão pendente do Gustavo).
import { db } from "./db";

export interface SupervisionSnapshot {
  userId: string;
  role: string;
  savedAt: string; // ISO
  scopeLabel: string;
  profile: any | null;
  agents: any[];
}

const keyFor = (userId: string, role: string) =>
  `supervision-snapshot:${userId}:${role}`;

export async function saveSupervisionSnapshot(
  snapshot: Omit<SupervisionSnapshot, "savedAt">,
): Promise<void> {
  // Nunca gravar o snapshot de uma conta na base de outra.
  if (db.owner !== snapshot.userId) return;
  try {
    await db.meta.put({
      key: keyFor(snapshot.userId, snapshot.role),
      value: { ...snapshot, savedAt: new Date().toISOString() } satisfies SupervisionSnapshot,
    });
  } catch (e) {
    console.warn("[OFFLINE] snapshot de supervisão não gravado", e);
  }
}

export async function readSupervisionSnapshot(
  userId: string,
  role: string,
): Promise<SupervisionSnapshot | null> {
  if (db.owner !== userId) return null;
  try {
    const row = await db.meta.get(keyFor(userId, role));
    const value = row?.value as SupervisionSnapshot | undefined;
    if (!value || value.userId !== userId || value.role !== role) return null;
    return value;
  } catch (e) {
    console.warn("[OFFLINE] snapshot de supervisão não lido", e);
    return null;
  }
}

export function snapshotTimeLabel(savedAt: string): string {
  const date = new Date(savedAt);
  if (Number.isNaN(date.getTime())) return "horário desconhecido";
  const time = date.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  const today = new Date().toDateString() === date.toDateString();
  return today ? time : `${date.toLocaleDateString("pt-BR")} ${time}`;
}
