/**
 * Fazenda inativa fica fora do lançamento novo.
 * Consulta, relatório e a saída do que já está nela continuam.
 * Sem a coluna de situação, nada muda.
 */
import { TRPCError } from "@trpc/server";
import { sql } from "drizzle-orm";

export const MSG_FAZENDA_INATIVA =
  "A fazenda está inativa. O histórico continua nas consultas e nos relatórios. Reative a fazenda para lançar de novo.";

type Executor = {
  execute: (query: ReturnType<typeof sql>) => Promise<unknown>;
};

const colunaPorBanco = new Map<string, boolean>();

function linhas(resultado: unknown): Array<Record<string, unknown>> {
  const pacote = resultado as [Array<Record<string, unknown>>, unknown] | undefined;
  if (Array.isArray(pacote?.[0])) return pacote[0];
  if (Array.isArray(resultado)) return resultado as Array<Record<string, unknown>>;
  return [];
}

export function deveRecusarLancamento(situacao: unknown): boolean {
  return situacao === "inativo";
}

/** Entrada e ajuste são lançamento novo. Saída tira o que já está no estoque. */
export function movimentoEstoqueExigeFazendaAtiva(tipo: string | null | undefined, quantidade: number): boolean {
  const nome = (tipo ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  if (nome.includes("ajuste")) return true;
  return quantidade > 0;
}

async function colunaSituacao(tx: Executor): Promise<boolean> {
  const nome = String(linhas(await tx.execute(sql`SELECT DATABASE() AS nome`))[0]?.nome ?? "");
  const guardada = colunaPorBanco.get(nome);
  if (guardada != null) return guardada;
  const n = Number(linhas(await tx.execute(sql`
    SELECT COUNT(*) AS n
    FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'fazendas' AND COLUMN_NAME = 'situacao'
  `))[0]?.n ?? 0);
  const existe = n > 0;
  colunaPorBanco.set(nome, existe);
  return existe;
}

export async function exigirFazendaAtiva(tx: Executor, fazendaId: number | null | undefined): Promise<void> {
  const id = Number(fazendaId);
  if (!Number.isFinite(id) || id <= 0) return;
  if (!(await colunaSituacao(tx))) return;
  const situacao = linhas(await tx.execute(sql`SELECT situacao FROM fazendas WHERE id = ${id} LIMIT 1`))[0]?.situacao;
  if (deveRecusarLancamento(situacao)) {
    throw new TRPCError({ code: "PRECONDITION_FAILED", message: MSG_FAZENDA_INATIVA });
  }
}

/** Destino informado vale para a transferência. Sem destino, o animal continua na fazenda atual. */
export async function exigirFazendaDosAnimais(
  tx: Executor,
  animalIds: number[],
  fazendaDestino?: number | null,
): Promise<void> {
  const destino = Number(fazendaDestino);
  if (Number.isFinite(destino) && destino > 0) {
    await exigirFazendaAtiva(tx, destino);
    return;
  }
  const ids = animalIds.filter((id) => Number.isFinite(id) && id > 0);
  if (ids.length === 0 || !(await colunaSituacao(tx))) return;
  const lista = sql.join(ids.map((id) => sql`${id}`), sql`, `);
  const fazendas = linhas(await tx.execute(sql`
    SELECT DISTINCT fazendaId AS id FROM animais WHERE id IN (${lista}) AND fazendaId IS NOT NULL
  `));
  for (const linha of fazendas) {
    await exigirFazendaAtiva(tx, Number(linha.id));
  }
}
