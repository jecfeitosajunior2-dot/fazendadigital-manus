import type { ResultSetHeader, RowDataPacket } from "mysql2/promise";
import {
  MSG_EXTRATO_BANCO_CONTA,
  MSG_EXTRATO_BANCO_JA_LIGADO,
  MSG_EXTRATO_BANCO_PAR,
  MSG_EXTRATO_BANCO_SEM_LINHA,
  ehExtratoBancoLido,
  lerExtratoBanco,
  parExtratoConfere,
  resumirExtratoBanco,
  type ExtratoBancoLinha,
  type ResumoExtratoBanco,
} from "../shared/extratoBanco";
import { createMysqlPool } from "./_core/mysqlPool";

export class ExtratoBancoErro extends Error {}

export type LinhaExtratoBancoGuardada = {
  id: number;
  dataMovimento: string;
  direcao: "entrada" | "saida";
  valor: string;
  descricao: string;
  movimentoId: number | null;
};

function dataValida(valor: string | undefined): string | null {
  if (!valor) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(valor)) throw new ExtratoBancoErro("Informe o período com datas válidas.");
  return valor;
}

async function chavesExistentes(userId: number, contaId: number, chaves: string[]): Promise<Set<string>> {
  if (chaves.length === 0) return new Set();
  const pool = createMysqlPool(1);
  try {
    const [linhas] = await pool.query<RowDataPacket[]>(
      "SELECT chave FROM financeiro_extrato_banco WHERE user_id = ? AND conta_id = ? AND chave IN (?)",
      [userId, contaId, chaves],
    );
    return new Set(linhas.map(linha => String(linha.chave)));
  } finally {
    await pool.end();
  }
}

function lidoOuErro(texto: string, nomeArquivo: string) {
  const lido = lerExtratoBanco(texto, nomeArquivo);
  if (!ehExtratoBancoLido(lido)) throw new ExtratoBancoErro(lido.erro);
  if (lido.linhas.length === 0) throw new ExtratoBancoErro(MSG_EXTRATO_BANCO_SEM_LINHA);
  return lido;
}

export async function previaExtratoBanco(
  userId: number,
  contaId: number,
  numeroConta: string | null,
  texto: string,
  nomeArquivo: string,
): Promise<ResumoExtratoBanco> {
  const lido = lidoOuErro(texto, nomeArquivo);
  const existentes = await chavesExistentes(userId, contaId, lido.linhas.map(linha => linha.chave));
  return resumirExtratoBanco(lido, numeroConta, existentes);
}

export async function importarExtratoBanco(
  userId: number,
  contaId: number,
  numeroConta: string | null,
  texto: string,
  nomeArquivo: string,
): Promise<{ gravadas: number; repetidas: number }> {
  const lido = lidoOuErro(texto, nomeArquivo);
  const resumo = resumirExtratoBanco(lido, numeroConta, new Set());
  if (resumo.contaSituacao === "diverge") throw new ExtratoBancoErro(MSG_EXTRATO_BANCO_CONTA);
  const pool = createMysqlPool(1);
  try {
    let gravadas = 0;
    for (const linha of lido.linhas) {
      const [resultado] = await pool.query<ResultSetHeader>(
        `INSERT INTO financeiro_extrato_banco
          (user_id, conta_id, data_movimento, direcao, valor, descricao, chave)
         VALUES (?, ?, ?, ?, ?, ?, ?) AS novo
         ON DUPLICATE KEY UPDATE
          descricao = IF(
            LOCATE(?, financeiro_extrato_banco.descricao) > 0 AND LOCATE(?, novo.descricao) = 0,
            novo.descricao,
            financeiro_extrato_banco.descricao
          )`,
        [userId, contaId, linha.dataMovimento, linha.direcao, linha.valor, linha.descricao, linha.chave, "\uFFFD", "\uFFFD"],
      );
      if (resultado.affectedRows === 1) gravadas += 1;
    }
    return { gravadas, repetidas: lido.linhas.length - gravadas };
  } finally {
    await pool.end();
  }
}

export async function listarExtratoBanco(
  userId: number,
  contaId: number,
  de?: string,
  ate?: string,
): Promise<LinhaExtratoBancoGuardada[]> {
  const inicio = dataValida(de);
  const fim = dataValida(ate);
  const pool = createMysqlPool(1);
  try {
    const [linhas] = await pool.query<RowDataPacket[]>(
      `SELECT id, DATE_FORMAT(data_movimento, '%Y-%m-%d') AS dataMovimento, direcao, valor, descricao, movimento_id AS movimentoId
         FROM financeiro_extrato_banco
        WHERE user_id = ? AND conta_id = ?
          AND (? IS NULL OR data_movimento >= ?)
          AND (? IS NULL OR data_movimento <= ?)
        ORDER BY data_movimento, id`,
      [userId, contaId, inicio, inicio, fim, fim],
    );
    return linhas.map(linha => ({
      id: Number(linha.id),
      dataMovimento: String(linha.dataMovimento).slice(0, 10),
      direcao: linha.direcao === "entrada" ? "entrada" : "saida",
      valor: String(linha.valor),
      descricao: String(linha.descricao),
      movimentoId: linha.movimentoId == null ? null : Number(linha.movimentoId),
    }));
  } finally {
    await pool.end();
  }
}

export async function vinculosExtratoBanco(userId: number, contaId: number): Promise<number[]> {
  const pool = createMysqlPool(1);
  try {
    const [linhas] = await pool.query<RowDataPacket[]>(
      `SELECT movimento_id AS movimentoId
         FROM financeiro_extrato_banco
        WHERE user_id = ? AND conta_id = ? AND movimento_id IS NOT NULL`,
      [userId, contaId],
    );
    return linhas.map(linha => Number(linha.movimentoId));
  } finally {
    await pool.end();
  }
}

export async function conciliarExtratoBanco(
  userId: number,
  contaId: number,
  linhaBancoId: number,
  movimentoId: number,
): Promise<{ ok: true }> {
  const pool = createMysqlPool(1);
  try {
    const [banco] = await pool.query<RowDataPacket[]>(
      `SELECT id, DATE_FORMAT(data_movimento, '%Y-%m-%d') AS dataMovimento, direcao, valor, movimento_id AS movimentoId
         FROM financeiro_extrato_banco
        WHERE id = ? AND user_id = ? AND conta_id = ?`,
      [linhaBancoId, userId, contaId],
    );
    const [sistema] = await pool.query<RowDataPacket[]>(
      `SELECT id, DATE_FORMAT(data_movimento, '%Y-%m-%d') AS dataMovimento, direcao, valor
         FROM financeiro_movimentos
        WHERE id = ? AND user_id = ? AND conta_id = ?`,
      [movimentoId, userId, contaId],
    );
    const linhaBanco = banco[0];
    const linhaSistema = sistema[0];
    if (!linhaBanco || !linhaSistema) throw new ExtratoBancoErro(MSG_EXTRATO_BANCO_PAR);
    if (linhaBanco.movimentoId != null) throw new ExtratoBancoErro(MSG_EXTRATO_BANCO_JA_LIGADO);
    const [ocupado] = await pool.query<RowDataPacket[]>(
      "SELECT id FROM financeiro_extrato_banco WHERE user_id = ? AND movimento_id = ? LIMIT 1",
      [userId, movimentoId],
    );
    if (ocupado.length > 0) throw new ExtratoBancoErro(MSG_EXTRATO_BANCO_JA_LIGADO);
    const confere = parExtratoConfere(
      {
        id: Number(linhaBanco.id),
        dataMovimento: String(linhaBanco.dataMovimento).slice(0, 10),
        direcao: String(linhaBanco.direcao),
        valor: String(linhaBanco.valor),
      },
      {
        id: Number(linhaSistema.id),
        dataMovimento: String(linhaSistema.dataMovimento).slice(0, 10),
        direcao: String(linhaSistema.direcao),
        valor: String(linhaSistema.valor),
      },
    );
    if (!confere) throw new ExtratoBancoErro(MSG_EXTRATO_BANCO_PAR);
    const [resultado] = await pool.query<ResultSetHeader>(
      `UPDATE financeiro_extrato_banco
          SET movimento_id = ?
        WHERE id = ? AND user_id = ? AND conta_id = ? AND movimento_id IS NULL`,
      [movimentoId, linhaBancoId, userId, contaId],
    );
    if (resultado.affectedRows !== 1) throw new ExtratoBancoErro(MSG_EXTRATO_BANCO_JA_LIGADO);
    return { ok: true };
  } finally {
    await pool.end();
  }
}

export async function desfazerConciliacaoExtratoBanco(
  userId: number,
  contaId: number,
  movimentoId: number,
): Promise<{ ok: true }> {
  const pool = createMysqlPool(1);
  try {
    const [resultado] = await pool.query<ResultSetHeader>(
      `UPDATE financeiro_extrato_banco
          SET movimento_id = NULL
        WHERE user_id = ? AND conta_id = ? AND movimento_id = ?`,
      [userId, contaId, movimentoId],
    );
    if (resultado.affectedRows !== 1) throw new ExtratoBancoErro(MSG_EXTRATO_BANCO_PAR);
    return { ok: true };
  } finally {
    await pool.end();
  }
}

/** O estorno desfaz o dinheiro. Se esse movimento estava ligado ao banco, a linha volta a ficar pendente. */
export async function soltarConciliacaoDaLiquidacao(
  userId: number,
  liquidacaoId: number,
): Promise<{ ok: true }> {
  const pool = createMysqlPool(1);
  try {
    const [movimentos] = await pool.query<RowDataPacket[]>(
      `SELECT id FROM financeiro_movimentos
        WHERE user_id = ? AND liquidacao_id = ?
        LIMIT 1`,
      [userId, liquidacaoId],
    );
    const movimentoId = movimentos[0]?.id;
    if (movimentoId == null) return { ok: true };
    await pool.query<ResultSetHeader>(
      `UPDATE financeiro_extrato_banco
          SET movimento_id = NULL
        WHERE user_id = ? AND movimento_id = ?`,
      [userId, Number(movimentoId)],
    );
    return { ok: true };
  } finally {
    await pool.end();
  }
}

/** O estorno da transferência desfaz as duas pernas. Cada linha do banco ligada a elas volta a ficar pendente. */
export async function soltarConciliacaoDaTransferencia(
  userId: number,
  transferenciaId: number,
): Promise<{ ok: true }> {
  const pool = createMysqlPool(1);
  try {
    const [movimentos] = await pool.query<RowDataPacket[]>(
      `SELECT id FROM financeiro_movimentos
        WHERE user_id = ? AND transferencia_id = ?`,
      [userId, transferenciaId],
    );
    const ids = movimentos.map(movimento => Number(movimento.id)).filter(id => Number.isInteger(id) && id > 0);
    if (ids.length === 0) return { ok: true };
    await pool.query<ResultSetHeader>(
      `UPDATE financeiro_extrato_banco
          SET movimento_id = NULL
        WHERE user_id = ? AND movimento_id IN (?)`,
      [userId, ids],
    );
    return { ok: true };
  } finally {
    await pool.end();
  }
}

export type { ExtratoBancoLinha };
