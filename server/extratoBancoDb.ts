import type { ResultSetHeader, RowDataPacket } from "mysql2/promise";
import {
  MSG_EXTRATO_BANCO_CONTA,
  MSG_EXTRATO_BANCO_JA_LIGADO,
  MSG_EXTRATO_BANCO_NAO_LANCAR,
  MSG_EXTRATO_BANCO_VOLTAR,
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
  ignorada: boolean;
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

export async function contaTemLinhasExtratoBanco(userId: number, contaId: number): Promise<boolean> {
  const pool = createMysqlPool(1);
  try {
    const [linhas] = await pool.query<RowDataPacket[]>(
      `SELECT id FROM financeiro_extrato_banco
        WHERE user_id = ? AND conta_id = ?
        LIMIT 1`,
      [userId, contaId],
    );
    return linhas.length > 0;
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
      `SELECT id, DATE_FORMAT(data_movimento, '%Y-%m-%d') AS dataMovimento, direcao, valor, descricao, movimento_id AS movimentoId, ignorada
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
      ignorada: Number(linha.ignorada) === 1,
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
        WHERE user_id = ? AND conta_id = ? AND movimento_id IS NOT NULL
       UNION
       SELECT movimento_id AS movimentoId
         FROM financeiro_extrato_banco_movimentos
        WHERE user_id = ? AND conta_id = ?`,
      [userId, contaId, userId, contaId],
    );
    return linhas.map(linha => Number(linha.movimentoId));
  } finally {
    await pool.end();
  }
}

export async function lerLinhaExtratoBanco(
  userId: number,
  contaId: number,
  linhaBancoId: number,
): Promise<LinhaExtratoBancoGuardada | null> {
  const pool = createMysqlPool(1);
  try {
    const [linhas] = await pool.query<RowDataPacket[]>(
      `SELECT id, DATE_FORMAT(data_movimento, '%Y-%m-%d') AS dataMovimento, direcao, valor, descricao, movimento_id AS movimentoId, ignorada
         FROM financeiro_extrato_banco
        WHERE id = ? AND user_id = ? AND conta_id = ?`,
      [linhaBancoId, userId, contaId],
    );
    const linha = linhas[0];
    if (!linha) return null;
    return {
      id: Number(linha.id),
      dataMovimento: String(linha.dataMovimento).slice(0, 10),
      direcao: linha.direcao === "entrada" ? "entrada" : "saida",
      valor: String(linha.valor),
      descricao: String(linha.descricao),
      movimentoId: linha.movimentoId == null ? null : Number(linha.movimentoId),
      ignorada: Number(linha.ignorada) === 1,
    };
  } finally {
    await pool.end();
  }
}

export async function movimentoDaLiquidacaoNaConta(
  userId: number,
  contaId: number,
  liquidacaoId: number,
): Promise<{ id: number; valor: string; direcao: string } | null> {
  const pool = createMysqlPool(1);
  try {
    const [linhas] = await pool.query<RowDataPacket[]>(
      `SELECT id, valor, direcao
         FROM financeiro_movimentos
        WHERE user_id = ? AND conta_id = ? AND liquidacao_id = ?
        LIMIT 1`,
      [userId, contaId, liquidacaoId],
    );
    const linha = linhas[0];
    if (!linha) return null;
    return { id: Number(linha.id), valor: String(linha.valor), direcao: String(linha.direcao) };
  } finally {
    await pool.end();
  }
}

async function movimentoJaLigado(
  pool: ReturnType<typeof createMysqlPool>,
  userId: number,
  movimentoId: number,
): Promise<boolean> {
  const [direto] = await pool.query<RowDataPacket[]>(
    "SELECT id FROM financeiro_extrato_banco WHERE user_id = ? AND movimento_id = ? LIMIT 1",
    [userId, movimentoId],
  );
  if (direto.length > 0) return true;
  const [grupo] = await pool.query<RowDataPacket[]>(
    "SELECT movimento_id FROM financeiro_extrato_banco_movimentos WHERE user_id = ? AND movimento_id = ? LIMIT 1",
    [userId, movimentoId],
  );
  return grupo.length > 0;
}

async function soltarLinhaDoMovimento(
  pool: ReturnType<typeof createMysqlPool>,
  userId: number,
  movimentoId: number,
  contaId?: number,
): Promise<boolean> {
  const [direto] = await pool.query<RowDataPacket[]>(
    contaId == null
      ? "SELECT id FROM financeiro_extrato_banco WHERE user_id = ? AND movimento_id = ? LIMIT 1"
      : "SELECT id FROM financeiro_extrato_banco WHERE user_id = ? AND conta_id = ? AND movimento_id = ? LIMIT 1",
    contaId == null ? [userId, movimentoId] : [userId, contaId, movimentoId],
  );
  const [grupo] = await pool.query<RowDataPacket[]>(
    contaId == null
      ? "SELECT linha_banco_id AS linhaBancoId FROM financeiro_extrato_banco_movimentos WHERE user_id = ? AND movimento_id = ? LIMIT 1"
      : "SELECT linha_banco_id AS linhaBancoId FROM financeiro_extrato_banco_movimentos WHERE user_id = ? AND conta_id = ? AND movimento_id = ? LIMIT 1",
    contaId == null ? [userId, movimentoId] : [userId, contaId, movimentoId],
  );
  const linhaBancoId = direto[0]?.id ?? grupo[0]?.linhaBancoId;
  if (linhaBancoId == null) return false;
  await pool.query(
    "DELETE FROM financeiro_extrato_banco_movimentos WHERE user_id = ? AND linha_banco_id = ?",
    [userId, Number(linhaBancoId)],
  );
  const [resultado] = await pool.query<ResultSetHeader>(
    "UPDATE financeiro_extrato_banco SET movimento_id = NULL WHERE user_id = ? AND id = ?",
    [userId, Number(linhaBancoId)],
  );
  return resultado.affectedRows === 1;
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
      `SELECT id, DATE_FORMAT(data_movimento, '%Y-%m-%d') AS dataMovimento, direcao, valor, movimento_id AS movimentoId, ignorada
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
    if (Number(linhaBanco.ignorada) === 1) throw new ExtratoBancoErro(MSG_EXTRATO_BANCO_NAO_LANCAR);
    if (await movimentoJaLigado(pool, userId, movimentoId)) throw new ExtratoBancoErro(MSG_EXTRATO_BANCO_JA_LIGADO);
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
        WHERE id = ? AND user_id = ? AND conta_id = ? AND movimento_id IS NULL AND ignorada = 0`,
      [movimentoId, linhaBancoId, userId, contaId],
    );
    if (resultado.affectedRows !== 1) throw new ExtratoBancoErro(MSG_EXTRATO_BANCO_JA_LIGADO);
    await pool.query(
      `INSERT INTO financeiro_extrato_banco_movimentos (linha_banco_id, movimento_id, user_id, conta_id)
       VALUES (?, ?, ?, ?)`,
      [linhaBancoId, movimentoId, userId, contaId],
    );
    return { ok: true };
  } finally {
    await pool.end();
  }
}

/** Liga a linha do banco a um ou mais movimentos quando a soma fecha o valor. */
export async function conciliarExtratoBancoMovimentos(
  userId: number,
  contaId: number,
  linhaBancoId: number,
  movimentoIds: readonly number[],
): Promise<{ ok: true }> {
  const ids = [...new Set(movimentoIds.filter(id => Number.isInteger(id) && id > 0))];
  if (ids.length === 0) throw new ExtratoBancoErro(MSG_EXTRATO_BANCO_PAR);
  const pool = createMysqlPool(1);
  try {
    const [banco] = await pool.query<RowDataPacket[]>(
      `SELECT id, direcao, valor, movimento_id AS movimentoId, ignorada
         FROM financeiro_extrato_banco
        WHERE id = ? AND user_id = ? AND conta_id = ?`,
      [linhaBancoId, userId, contaId],
    );
    const linhaBanco = banco[0];
    if (!linhaBanco) throw new ExtratoBancoErro(MSG_EXTRATO_BANCO_PAR);
    if (linhaBanco.movimentoId != null) throw new ExtratoBancoErro(MSG_EXTRATO_BANCO_JA_LIGADO);
    if (Number(linhaBanco.ignorada) === 1) throw new ExtratoBancoErro(MSG_EXTRATO_BANCO_NAO_LANCAR);
    const [sistema] = await pool.query<RowDataPacket[]>(
      `SELECT id, direcao, valor
         FROM financeiro_movimentos
        WHERE user_id = ? AND conta_id = ? AND id IN (?)`,
      [userId, contaId, ids],
    );
    if (sistema.length !== ids.length) throw new ExtratoBancoErro(MSG_EXTRATO_BANCO_PAR);
    let soma = 0;
    for (const movimento of sistema) {
      if (String(movimento.direcao) !== String(linhaBanco.direcao)) throw new ExtratoBancoErro(MSG_EXTRATO_BANCO_PAR);
      if (await movimentoJaLigado(pool, userId, Number(movimento.id))) throw new ExtratoBancoErro(MSG_EXTRATO_BANCO_JA_LIGADO);
      soma += Math.round(Number(movimento.valor) * 100);
    }
    if (soma !== Math.round(Number(linhaBanco.valor) * 100)) throw new ExtratoBancoErro(MSG_EXTRATO_BANCO_PAR);
    const [resultado] = await pool.query<ResultSetHeader>(
      `UPDATE financeiro_extrato_banco
          SET movimento_id = ?
        WHERE id = ? AND user_id = ? AND conta_id = ? AND movimento_id IS NULL AND ignorada = 0`,
      [ids[0], linhaBancoId, userId, contaId],
    );
    if (resultado.affectedRows !== 1) throw new ExtratoBancoErro(MSG_EXTRATO_BANCO_JA_LIGADO);
    for (const movimentoId of ids) {
      await pool.query(
        `INSERT INTO financeiro_extrato_banco_movimentos (linha_banco_id, movimento_id, user_id, conta_id)
         VALUES (?, ?, ?, ?)`,
        [linhaBancoId, movimentoId, userId, contaId],
      );
    }
    return { ok: true };
  } finally {
    await pool.end();
  }
}

export async function naoLancarLinhaExtratoBanco(
  userId: number,
  contaId: number,
  linhaBancoId: number,
): Promise<{ ok: true }> {
  const pool = createMysqlPool(1);
  try {
    const [resultado] = await pool.query<ResultSetHeader>(
      `UPDATE financeiro_extrato_banco
          SET ignorada = 1
        WHERE id = ? AND user_id = ? AND conta_id = ? AND movimento_id IS NULL AND ignorada = 0`,
      [linhaBancoId, userId, contaId],
    );
    if (resultado.affectedRows !== 1) throw new ExtratoBancoErro(MSG_EXTRATO_BANCO_NAO_LANCAR);
    return { ok: true };
  } finally {
    await pool.end();
  }
}

export async function voltarLinhaExtratoBanco(
  userId: number,
  contaId: number,
  linhaBancoId: number,
): Promise<{ ok: true }> {
  const pool = createMysqlPool(1);
  try {
    const [resultado] = await pool.query<ResultSetHeader>(
      `UPDATE financeiro_extrato_banco
          SET ignorada = 0
        WHERE id = ? AND user_id = ? AND conta_id = ? AND movimento_id IS NULL AND ignorada = 1`,
      [linhaBancoId, userId, contaId],
    );
    if (resultado.affectedRows !== 1) throw new ExtratoBancoErro(MSG_EXTRATO_BANCO_VOLTAR);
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
    const soltou = await soltarLinhaDoMovimento(pool, userId, movimentoId, contaId);
    if (!soltou) throw new ExtratoBancoErro(MSG_EXTRATO_BANCO_PAR);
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
    await soltarLinhaDoMovimento(pool, userId, Number(movimentoId));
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
    for (const movimentoId of ids) {
      await soltarLinhaDoMovimento(pool, userId, movimentoId);
    }
    return { ok: true };
  } finally {
    await pool.end();
  }
}

export type { ExtratoBancoLinha };
