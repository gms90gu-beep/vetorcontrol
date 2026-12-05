import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { linkedOptions } from "@/lib/field-checks";
import { toast } from "sonner";
import { db } from "@/lib/offline/db";
type Row = {
  id: string;
  block_id?: string | null;
  agent_id: string;
  block_number: string | null;
  locality: string | null;
  created_at: string;
};
export function RGReview({
  user,
  records,
  refresh,
  batch,
  busy,
}: {
  user: string;
  records: Row[];
  refresh: () => void;
  batch: (ids: string[]) => Promise<void>;
  busy: boolean;
}) {
  const [mode, setMode] = useState(""),
    [rows, setRows] = useState<any[]>([]),
    [loading, setLoading] = useState(false),
    [ids, setIds] = useState<string[]>([]),
    [error, setError] = useState("");
  const [choices, setChoices] = useState<Record<string, string>>({});
  async function review() {
    setMode("review");
    setLoading(true);
    setError("");
    setRows([]);
    try {
      const all: any[] = [];
      for (let from = 0; ; from += 500) {
        const { data, error } = await supabase
          .from("properties")
          .select("id,block_id,block_number,street_name,number,complement,user_id")
          .eq("user_id", user)
          .is("boletim_id", null)
          .order("id")
          .range(from, from + 499);
        if (error) throw error;
        all.push(...data);
        if (data.length < 500) break;
      }
      setRows(all);
    } catch {
      setError("Não foi possível consultar o servidor. Confira a conexão e tente novamente.");
    } finally {
      setLoading(false);
    }
  }
  async function link(p: any, b: Row) {
    if (
      !confirm(
        `Vincular ${p.street_name || "Imóvel"} nº ${p.number} ao boletim ${b.block_number} de ${b.locality} criado em ${new Date(b.created_at).toLocaleString("pt-BR")}? Confira se o imóvel já existe nesse boletim.`,
      )
    )
      return;
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from("properties")
        .update({ boletim_id: b.id })
        .eq("id", p.id)
        .eq("user_id", user)
        .eq("block_id", b.block_id!)
        .is("boletim_id", null)
        .select("*")
        .single();
      if (error || !data) throw error;
      if (db.owner === user) await db.properties.put({ id: data.id, data }).catch(() => {});
      setRows((prev) => prev.filter((x) => x.id !== p.id));
      refresh();
      toast.success("Imóvel vinculado ao boletim.");
    } catch {
      toast.error("Vínculo não confirmado. Consulte os dados novamente.");
    } finally {
      setLoading(false);
    }
  }
  const own = records.filter((r) => r.agent_id === user);
  return (
    <section className="my-3 space-y-2 text-sm">
      <div className="flex flex-wrap gap-2">
        <button
          className="rounded-lg border bg-white px-3 py-2 font-semibold"
          disabled={loading || busy}
          onClick={() => (mode === "review" ? setMode("") : void review())}
        >
          Conferir imóveis sem boletim
        </button>
        <button
          className="rounded-lg border bg-white px-3 py-2 font-semibold"
          disabled={loading || busy}
          onClick={() => {
            setIds([]);
            setMode(mode === "pdf" ? "" : "pdf");
          }}
        >
          PDF de vários boletins
        </button>
      </div>
      {mode && (
        <div className="rounded-xl border bg-white p-3 space-y-2">
          {mode === "review" ? (
            <>
              <strong>
                {loading
                  ? "Consultando…"
                  : error || `${rows.length} imóveis sem boletim nesta conta`}
              </strong>
              <div className="max-h-80 overflow-auto divide-y">
                {rows.map((p) => {
                  const options = linkedOptions(own, user, p.block_id);
                  const chosen = options.find((b) => b.id === choices[p.id]);
                  return (
                    <div key={p.id} className="py-3 space-y-1">
                      <p>
                        Q. {p.block_number} · {p.street_name} nº {p.number} {p.complement}
                      </p>
                      {!options.length ? (
                        <p className="text-amber-800">
                          Nenhum boletim compatível. Confira o quarteirão com a supervisão.
                        </p>
                      ) : (
                        <>
                          <select
                            aria-label="Boletim de destino"
                            className="w-full border rounded p-2"
                            value={chosen?.id || ""}
                            onChange={(e) => setChoices({ ...choices, [p.id]: e.target.value })}
                          >
                            <option value="">Escolha entre {options.length} boletim(ns)</option>
                            {options.map((b) => (
                              <option key={b.id} value={b.id}>
                                {b.locality} · {new Date(b.created_at).toLocaleString("pt-BR")} ·{" "}
                                {b.id.slice(0, 6)}
                              </option>
                            ))}
                          </select>
                          <button
                            className="text-blue-800 font-bold disabled:opacity-40"
                            disabled={!chosen || loading}
                            onClick={() => chosen && link(p, chosen)}
                          >
                            Vincular imóvel
                          </button>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            </>
          ) : (
            <>
              <strong>Selecione os boletins para um único arquivo</strong>
              <div className="max-h-72 overflow-auto">
                {own.map((b) => (
                  <label className="flex items-center gap-2 py-2" key={b.id}>
                    <input
                      type="checkbox"
                      checked={ids.includes(b.id)}
                      disabled={busy}
                      onChange={(e) =>
                        setIds(e.target.checked ? [...ids, b.id] : ids.filter((id) => id !== b.id))
                      }
                    />
                    Q. {b.block_number} · {b.locality} ·{" "}
                    {new Date(b.created_at).toLocaleString("pt-BR")}
                  </label>
                ))}
              </div>
              <button
                className="bg-emerald-700 text-white rounded-lg p-2 disabled:opacity-50"
                disabled={busy || ids.length < 2}
                onClick={() => void batch(ids)}
              >
                {busy ? "Gerando…" : `Baixar PDF (${ids.length})`}
              </button>
            </>
          )}
          <button className="ml-2 p-2" disabled={busy || loading} onClick={() => setMode("")}>
            Fechar
          </button>
        </div>
      )}
    </section>
  );
}
