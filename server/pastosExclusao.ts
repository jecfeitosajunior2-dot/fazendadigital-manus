/**
 * Subdivisão (pasto) só é apagada quando não há lote, animal,
 * troca de pastagem, compra ou cocho ligados a ela.
 * A conferência que falha não apaga nada.
 */
import { TRPCError } from "@trpc/server";
import { and, eq, sql } from "drizzle-orm";
import { pastos } from "../drizzle/schema";
import { loginPermitido, type IdentidadeUsuario } from "./_core/identidadeSessao";
import { avaliarAcessoFazenda, montarAcesso } from "./acessoFazendas";
import { autorizarOperacaoPersistida } from "./cadastroAnimalAutorizado";
import { consultaEstoqueNaTransacao } from "./consultaEstoqueDb";
import { db as dbPadrao } from "./db";
import { recusarSeDeadlockEstoque } from "./estoqueConcorrencia";

export const MSG_PASTO_SEM_MYSQL =
  "O banco de dados está indisponível. Nenhuma subdivisão foi consultada ou alterada.";
export const MSG_PASTO_SEM_PERMISSAO = "Sem permissão para excluir esta subdivisão.";
export const MSG_PASTO_NAO_ENCONTRADA = "Subdivisão não encontrada.";
export const MSG_PASTO_VINCULO =
  "A subdivisão não pode ser excluída. Ela já tem lote, animal ou troca de pastagem.";
export const MSG_PASTO_CONFERENCIA =
  "A conferência dos vínculos não pôde ser concluída. Nada foi excluído.";

export type SessaoPasto = {
  executorId: number;
  sessionVersionDaSessao: number | null;
};

type Banco = typeof dbPadrao;
type Tx = Parameters<Parameters<Banco["transaction"]>[0]>[0];
let bancoPastos: Banco = dbPadrao;

export function definirBancoPastos(banco: Banco | null) {
  bancoPastos = banco ?? dbPadrao;
}

export function classificarVinculos(contagens: Array<number | null>): "livre" | "vinculo" | "inconclusa" {
  if (contagens.some((n) => n == null || !Number.isFinite(n))) return "inconclusa";
  if (contagens.some((n) => n > 0)) return "vinculo";
  return "livre";
}

function textoErro(erro: unknown) {
  return erro instanceof Error
    ? `${erro.message} ${String((erro as { code?: string }).code ?? "")}`
    : String(erro);
}

function recusar(motivo: string): never {
  switch (motivo) {
    case "sem_identidade":
      throw new TRPCError({ code: "UNAUTHORIZED", message: "Sessão inválida." });
    case "sem_permissao":
    case "reservado_ao_principal":
    case "permissao_invalida":
      throw new TRPCError({ code: "FORBIDDEN", message: MSG_PASTO_SEM_PERMISSAO });
    case "sem_fazenda":
      throw new TRPCError({ code: "FORBIDDEN", message: "Você não tem acesso a esta Fazenda." });
    default:
      throw new TRPCError({ code: "NOT_FOUND", message: MSG_PASTO_NAO_ENCONTRADA });
  }
}

function semMysql(): never {
  throw new TRPCError({ code: "PRECONDITION_FAILED", message: MSG_PASTO_SEM_MYSQL });
}

async function correr<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  try {
    return await bancoPastos.transaction(fn, { isolationLevel: "read committed" });
  } catch (erro) {
    if (erro instanceof TRPCError) throw erro;
    recusarSeDeadlockEstoque(erro);
    if (/ECONNREFUSED|PROTOCOL_CONNECTION_LOST|ETIMEDOUT|ENOTFOUND|ECONNRESET|EHOSTUNREACH|Pool is closed|Access denied|Unable to acquire a connection|cannot enqueue|Connection lost/.test(textoErro(erro))) {
      semMysql();
    }
    throw erro;
  }
}

async function conta(tx: Tx, sessao: SessaoPasto) {
  const consulta = consultaEstoqueNaTransacao(tx);
  const usuario = await consulta.usuario(sessao.executorId);
  if (!usuario || !loginPermitido(usuario.situacao) || usuario.titularUserId == null) recusar("sem_identidade");
  if (sessao.sessionVersionDaSessao != null && sessao.sessionVersionDaSessao !== usuario.sessionVersion) {
    recusar("sem_identidade");
  }
  const identidade: IdentidadeUsuario = {
    id: usuario.id,
    openId: usuario.openId,
    name: usuario.name,
    email: usuario.email,
    role: usuario.role,
    papel: usuario.papel,
    titularUserId: Number(usuario.titularUserId),
    situacao: usuario.situacao,
    sessionVersion: usuario.sessionVersion,
  };
  const permissoes = await consulta.permissoes(identidade.id, identidade.titularUserId);
  const principal = identidade.papel === "principal" && identidade.id === identidade.titularUserId;
  if (!principal && !permissoes.includes("pastos.inativar")) recusar("sem_permissao");
  const fazendasDoTitular = await consulta.fazendasDoTitular(identidade.titularUserId);
  const vinculos = await consulta.vinculos(identidade.id, identidade.titularUserId);
  const acesso = montarAcesso({ identidade, fazendasDoTitular, vinculos });
  if (!acesso) recusar("sem_identidade");
  const liberadas = fazendasDoTitular.filter((fazenda) => avaliarAcessoFazenda(acesso, fazenda) === "permitido");
  return { titular: identidade.titularUserId, liberadas };
}

async function contar(tx: Tx, consulta: ReturnType<typeof sql>) {
  try {
    const resultado = await tx.execute(consulta);
    const pacote = resultado as unknown as [{ n?: number }[], unknown];
    const linhas = Array.isArray(pacote?.[0]) ? pacote[0] : [];
    return Number(linhas[0]?.n ?? 0);
  } catch (erro) {
    if (/doesn't exist|does not exist|ER_NO_SUCH_TABLE|1146/i.test(textoErro(erro))) return null;
    throw erro;
  }
}

function consultas(titular: number, id: number) {
  return [
    sql`SELECT COUNT(*) AS n FROM animais WHERE userId = ${titular} AND pastoId = ${id}`,
    sql`SELECT COUNT(*) AS n FROM lotes WHERE userId = ${titular} AND pastoAtualId = ${id}`,
    sql`SELECT COUNT(*) AS n FROM lote_pasto_movimentacoes WHERE userId = ${titular} AND (pastoOrigemId = ${id} OR pastoDestinoId = ${id})`,
    sql`SELECT COUNT(*) AS n FROM animal_lote_movimentacoes WHERE userId = ${titular} AND (pastoOrigemId = ${id} OR pastoDestinoId = ${id})`,
    sql`SELECT COUNT(*) AS n FROM compras WHERE user_id = ${titular} AND pasto_destino_id = ${id}`,
    sql`SELECT COUNT(*) AS n FROM compra_recebimentos WHERE user_id = ${titular} AND pasto_destino_id = ${id}`,
    sql`SELECT COUNT(*) AS n FROM nutricao_cochos WHERE userId = ${titular} AND pastoId = ${id}`,
  ];
}

async function ler(tx: Tx, sessao: SessaoPasto, id: number) {
  const atual = await conta(tx, sessao);
  const [pasto] = await tx.select({
    id: pastos.id,
    nome: pastos.nome,
    fazendaId: pastos.fazendaId,
  }).from(pastos).where(and(eq(pastos.id, id), eq(pastos.userId, atual.titular))).limit(1);
  if (!pasto) recusar("nao_encontrado");
  if (!atual.liberadas.some((fazenda) => fazenda.id === pasto.fazendaId)) recusar("sem_fazenda");
  const deciso = await autorizarOperacaoPersistida(consultaEstoqueNaTransacao(tx), {
    executorId: sessao.executorId,
    sessionVersionDaSessao: sessao.sessionVersionDaSessao,
    permissaoId: "pastos.inativar",
    fazendaId: pasto.fazendaId,
  });
  if (!deciso.ok) recusar(deciso.motivo);
  const contagens = await Promise.all(consultas(atual.titular, id).map((consulta) => contar(tx, consulta)));
  return { titular: atual.titular, nome: pasto.nome, situacao: classificarVinculos(contagens) };
}

export const pastosExclusao = {
  async conferir(sessao: SessaoPasto, id: number) {
    return correr(async (tx) => {
      const lido = await ler(tx, sessao, id);
      return { canDelete: lido.situacao === "livre", nome: lido.nome };
    });
  },

  async excluir(sessao: SessaoPasto, id: number) {
    return correr(async (tx) => {
      const lido = await ler(tx, sessao, id);
      if (lido.situacao === "inconclusa") {
        throw new TRPCError({ code: "PRECONDITION_FAILED", message: MSG_PASTO_CONFERENCIA });
      }
      if (lido.situacao === "vinculo") {
        throw new TRPCError({ code: "PRECONDITION_FAILED", message: MSG_PASTO_VINCULO });
      }
      await tx.delete(pastos).where(and(eq(pastos.id, id), eq(pastos.userId, lido.titular)));
      return { success: true as const, titular: lido.titular };
    });
  },
};
