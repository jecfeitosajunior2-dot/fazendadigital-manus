import type { Pool, RowDataPacket } from "mysql2/promise";
import { createMysqlPool } from "./_core/mysqlPool";
import { uploadToStorage } from "./_core/storage";
import {
  caminhoAnexoReceita,
  erroAnexoReceita,
  extensaoAnexoReceita,
  mimeAnexoReceita,
  formaReceitaValida,
  nomeAnexoReceita,
  tipoAnexoReceitaValido,
  type FormaReceitaId,
  type TipoAnexoReceitaId,
} from "../shared/receitaComplemento";

export type AnexoReceitaGuardado = {
  id: number;
  nomeOriginal: string;
  storagePath: string;
  tipo: TipoAnexoReceitaId | null;
  parcelaId: number | null;
};

export type ComplementoReceita = {
  formaPagamento: FormaReceitaId | null;
  contaRecebimentoId: number | null;
  anexos: AnexoReceitaGuardado[];
  anexosParcela: AnexoReceitaGuardado[];
  anexosDasParcelas: AnexoReceitaGuardado[];
};

export type AnexoReceitaPedido = {
  nome: string;
  storagePath: string;
  tipo?: string | null;
};

export type AnexosDaParcelaPedido = {
  numero: number;
  anexos: readonly AnexoReceitaPedido[];
};

async function comPool<T>(fn: (pool: Pool) => Promise<T>): Promise<T> {
  const pool = createMysqlPool(1);
  try {
    return await fn(pool);
  } finally {
    await pool.end();
  }
}

async function colunaExiste(pool: Pool, tabela: string, coluna: string): Promise<boolean> {
  const [linhas] = await pool.query<RowDataPacket[]>(`SHOW COLUMNS FROM \`${tabela}\` LIKE ?`, [coluna]);
  return linhas.length > 0;
}

async function tabelaExiste(pool: Pool, tabela: string): Promise<boolean> {
  const [linhas] = await pool.query<RowDataPacket[]>("SHOW TABLES LIKE ?", [tabela]);
  return linhas.length > 0;
}

export async function guardarAnexoReceita(mime: string, dadosBase64: string, nome = ""): Promise<string> {
  const reconhecido = mimeAnexoReceita(mime, nome);
  const bruto = dadosBase64.replace(/\s/g, "");
  const bytes = Buffer.from(bruto, "base64");
  const erro = erroAnexoReceita(reconhecido, bytes.length);
  if (erro) throw new Error(erro);
  const ext = extensaoAnexoReceita(reconhecido);
  if (!ext) throw new Error(erroAnexoReceita(reconhecido, bytes.length) ?? "anexo");
  const caminho = await uploadToStorage(bytes, reconhecido, ext, "receita_anexo");
  if (!caminhoAnexoReceita(caminho)) throw new Error("Não foi possível guardar o anexo.");
  return caminho;
}

async function garantirParcelaIdAnexo(pool: Pool): Promise<boolean> {
  if (!await tabelaExiste(pool, "financeiro_titulo_anexos")) return false;
  if (await colunaExiste(pool, "financeiro_titulo_anexos", "parcela_id")) return true;
  await pool.query("ALTER TABLE financeiro_titulo_anexos ADD COLUMN parcela_id INT NULL");
  return true;
}

function caminhosAnexo(anexos: readonly AnexoReceitaPedido[] | undefined) {
  return (anexos ?? []).filter(item => caminhoAnexoReceita(item.storagePath)).slice(0, 5);
}

async function inserirAnexosTitulo(
  pool: Pool,
  userId: number,
  tituloId: number,
  caminhos: readonly AnexoReceitaPedido[],
  parcelaId: number | null,
): Promise<number> {
  const temTipo = await colunaExiste(pool, "financeiro_titulo_anexos", "tipo");
  const temParcela = await colunaExiste(pool, "financeiro_titulo_anexos", "parcela_id");
  let salvos = 0;
  for (const anexo of caminhos) {
    const tipo = tipoAnexoReceitaValido(anexo.tipo);
    const nome = nomeAnexoReceita(anexo.nome);
    if (temParcela && temTipo) {
      await pool.query(
        "INSERT INTO financeiro_titulo_anexos (user_id, titulo_id, parcela_id, nome_original, storage_path, tipo) VALUES (?, ?, ?, ?, ?, ?)",
        [userId, tituloId, parcelaId, nome, anexo.storagePath, tipo],
      );
    } else if (temParcela) {
      await pool.query(
        "INSERT INTO financeiro_titulo_anexos (user_id, titulo_id, parcela_id, nome_original, storage_path) VALUES (?, ?, ?, ?, ?)",
        [userId, tituloId, parcelaId, nome, anexo.storagePath],
      );
    } else if (temTipo) {
      await pool.query(
        "INSERT INTO financeiro_titulo_anexos (user_id, titulo_id, nome_original, storage_path, tipo) VALUES (?, ?, ?, ?, ?)",
        [userId, tituloId, nome, anexo.storagePath, tipo],
      );
    } else {
      await pool.query(
        "INSERT INTO financeiro_titulo_anexos (user_id, titulo_id, nome_original, storage_path) VALUES (?, ?, ?, ?)",
        [userId, tituloId, nome, anexo.storagePath],
      );
    }
    salvos += 1;
  }
  return salvos;
}

export async function lembrarComplementoReceita(
  userId: number,
  tituloId: number,
  forma: string | null | undefined,
  contaRecebimentoId: number | null | undefined,
  anexos: readonly AnexoReceitaPedido[] | undefined,
  anexosParcelas?: readonly AnexosDaParcelaPedido[],
): Promise<{ formaSalva: boolean; contaSalva: boolean; anexosSalvos: number }> {
  const formaId = formaReceitaValida(forma);
  const contaId = contaRecebimentoId && contaRecebimentoId > 0 ? contaRecebimentoId : null;
  const caminhos = caminhosAnexo(anexos);
  return comPool(async pool => {
    const [titulo] = await pool.query<RowDataPacket[]>(
      "SELECT id, tipo FROM financeiro_titulos WHERE id = ? AND user_id = ? AND tipo IN ('receber', 'pagar') LIMIT 1",
      [tituloId, userId],
    );
    if (!titulo.length) return { formaSalva: !formaId, contaSalva: !contaId, anexosSalvos: 0 };
    let formaSalva = !formaId;
    if (formaId && await colunaExiste(pool, "financeiro_titulos", "forma_pagamento")) {
      await pool.query(
        "UPDATE financeiro_titulos SET forma_pagamento = ? WHERE id = ? AND user_id = ?",
        [formaId, tituloId, userId],
      );
      formaSalva = true;
    }
    let contaSalva = !contaId;
    if (contaId && await colunaExiste(pool, "financeiro_titulos", "conta_recebimento_id")) {
      const [contas] = await pool.query<RowDataPacket[]>(
        "SELECT id FROM financeiro_contas WHERE id = ? AND user_id = ? AND ativa = 1 LIMIT 1",
        [contaId, userId],
      );
      if (contas.length) {
        await pool.query(
          "UPDATE financeiro_titulos SET conta_recebimento_id = ? WHERE id = ? AND user_id = ?",
          [contaId, tituloId, userId],
        );
        contaSalva = true;
      }
    }
    let anexosSalvos = 0;
    if (await tabelaExiste(pool, "financeiro_titulo_anexos")) {
      await garantirParcelaIdAnexo(pool);
      if (caminhos.length > 0) {
        anexosSalvos += await inserirAnexosTitulo(pool, userId, tituloId, caminhos, null);
      }
      const pedidosParcela = (anexosParcelas ?? []).filter(item => item.numero > 0);
      if (pedidosParcela.length > 0) {
        const [parcelas] = await pool.query<RowDataPacket[]>(
          "SELECT id, numero FROM financeiro_parcelas WHERE user_id = ? AND titulo_id = ?",
          [userId, tituloId],
        );
        const idPorNumero = new Map(parcelas.map(linha => [Number(linha.numero), Number(linha.id)]));
        for (const pedido of pedidosParcela) {
          const parcelaId = idPorNumero.get(pedido.numero);
          if (!parcelaId) continue;
          anexosSalvos += await inserirAnexosTitulo(pool, userId, tituloId, caminhosAnexo(pedido.anexos), parcelaId);
        }
      }
    }
    return { formaSalva, contaSalva, anexosSalvos };
  });
}

export async function substituirComplementoReceita(
  userId: number,
  tituloId: number,
  forma: string | null | undefined,
  contaRecebimentoId: number | null | undefined,
  anexos: readonly AnexoReceitaPedido[] | undefined,
  parcelaId?: number | null,
): Promise<{ formaSalva: boolean; contaSalva: boolean; anexosSalvos: number }> {
  const formaId = formaReceitaValida(forma);
  const contaId = contaRecebimentoId && contaRecebimentoId > 0 ? contaRecebimentoId : null;
  const caminhos = caminhosAnexo(anexos);
  return comPool(async pool => {
    const [titulo] = await pool.query<RowDataPacket[]>(
      "SELECT id FROM financeiro_titulos WHERE id = ? AND user_id = ? AND tipo IN ('receber', 'pagar') LIMIT 1",
      [tituloId, userId],
    );
    if (!titulo.length) return { formaSalva: !formaId, contaSalva: !contaId, anexosSalvos: 0 };
    let formaSalva = !formaId;
    if (await colunaExiste(pool, "financeiro_titulos", "forma_pagamento")) {
      await pool.query(
        "UPDATE financeiro_titulos SET forma_pagamento = ? WHERE id = ? AND user_id = ?",
        [formaId, tituloId, userId],
      );
      formaSalva = true;
    }
    let contaSalva = !contaId;
    if (await colunaExiste(pool, "financeiro_titulos", "conta_recebimento_id")) {
      if (!contaId) {
        await pool.query(
          "UPDATE financeiro_titulos SET conta_recebimento_id = NULL WHERE id = ? AND user_id = ?",
          [tituloId, userId],
        );
        contaSalva = true;
      } else {
        const [contas] = await pool.query<RowDataPacket[]>(
          "SELECT id FROM financeiro_contas WHERE id = ? AND user_id = ? AND ativa = 1 LIMIT 1",
          [contaId, userId],
        );
        if (contas.length) {
          await pool.query(
            "UPDATE financeiro_titulos SET conta_recebimento_id = ? WHERE id = ? AND user_id = ?",
            [contaId, tituloId, userId],
          );
          contaSalva = true;
        }
      }
    }
    let anexosSalvos = 0;
    if (anexos !== undefined && await tabelaExiste(pool, "financeiro_titulo_anexos")) {
      const temParcela = await garantirParcelaIdAnexo(pool);
      if (parcelaId != null && parcelaId > 0 && temParcela) {
        const [parcela] = await pool.query<RowDataPacket[]>(
          "SELECT id FROM financeiro_parcelas WHERE id = ? AND titulo_id = ? AND user_id = ? LIMIT 1",
          [parcelaId, tituloId, userId],
        );
        if (!parcela.length) return { formaSalva, contaSalva, anexosSalvos: 0 };
        await pool.query(
          "DELETE FROM financeiro_titulo_anexos WHERE user_id = ? AND titulo_id = ? AND parcela_id = ?",
          [userId, tituloId, parcelaId],
        );
        anexosSalvos = await inserirAnexosTitulo(pool, userId, tituloId, caminhos, parcelaId);
      } else {
        await pool.query(
          temParcela
            ? "DELETE FROM financeiro_titulo_anexos WHERE user_id = ? AND titulo_id = ? AND parcela_id IS NULL"
            : "DELETE FROM financeiro_titulo_anexos WHERE user_id = ? AND titulo_id = ?",
          [userId, tituloId],
        );
        anexosSalvos = await inserirAnexosTitulo(pool, userId, tituloId, caminhos, null);
      }
    }
    return { formaSalva, contaSalva, anexosSalvos };
  });
}

export async function apagarAnexosDoTitulo(userId: number, tituloId: number): Promise<void> {
  await comPool(async pool => {
    if (!await tabelaExiste(pool, "financeiro_titulo_anexos")) return;
    await pool.query(
      "DELETE FROM financeiro_titulo_anexos WHERE user_id = ? AND titulo_id = ?",
      [userId, tituloId],
    );
  });
}

export async function lerComplementoReceita(
  userId: number,
  tituloId: number,
  parcelaId?: number | null,
): Promise<ComplementoReceita> {
  return comPool(async pool => {
    let formaPagamento: FormaReceitaId | null = null;
    let contaRecebimentoId: number | null = null;
    const temForma = await colunaExiste(pool, "financeiro_titulos", "forma_pagamento");
    const temConta = await colunaExiste(pool, "financeiro_titulos", "conta_recebimento_id");
    if (temForma || temConta) {
      const campos = [
        temForma ? "forma_pagamento AS formaPagamento" : "NULL AS formaPagamento",
        temConta ? "conta_recebimento_id AS contaRecebimentoId" : "NULL AS contaRecebimentoId",
      ].join(", ");
      const [linhas] = await pool.query<RowDataPacket[]>(
        `SELECT ${campos} FROM financeiro_titulos WHERE id = ? AND user_id = ? AND tipo IN ('receber', 'pagar') LIMIT 1`,
        [tituloId, userId],
      );
      formaPagamento = formaReceitaValida(linhas[0]?.formaPagamento == null ? null : String(linhas[0].formaPagamento));
      const conta = Number(linhas[0]?.contaRecebimentoId);
      contaRecebimentoId = Number.isInteger(conta) && conta > 0 ? conta : null;
    }
    const anexos: AnexoReceitaGuardado[] = [];
    const anexosParcela: AnexoReceitaGuardado[] = [];
    const anexosDasParcelas: AnexoReceitaGuardado[] = [];
    if (await tabelaExiste(pool, "financeiro_titulo_anexos")) {
      const temTipo = await colunaExiste(pool, "financeiro_titulo_anexos", "tipo");
      const temParcela = await garantirParcelaIdAnexo(pool);
      const [linhas] = await pool.query<RowDataPacket[]>(
        `SELECT id, nome_original AS nomeOriginal, storage_path AS storagePath${temTipo ? ", tipo" : ""}${temParcela ? ", parcela_id AS parcelaId" : ""}
         FROM financeiro_titulo_anexos
         WHERE user_id = ? AND titulo_id = ?
         ORDER BY id`,
        [userId, tituloId],
      );
      for (const linha of linhas) {
        const storagePath = String(linha.storagePath ?? "");
        if (!caminhoAnexoReceita(storagePath)) continue;
        const item: AnexoReceitaGuardado = {
          id: Number(linha.id),
          nomeOriginal: nomeAnexoReceita(String(linha.nomeOriginal ?? "")),
          storagePath,
          tipo: tipoAnexoReceitaValido(linha.tipo == null ? null : String(linha.tipo)),
          parcelaId: temParcela && linha.parcelaId != null ? Number(linha.parcelaId) : null,
        };
        if (item.parcelaId == null) anexos.push(item);
        else {
          anexosDasParcelas.push(item);
          if (parcelaId != null && item.parcelaId === parcelaId) anexosParcela.push(item);
        }
      }
    }
    return { formaPagamento, contaRecebimentoId, anexos, anexosParcela, anexosDasParcelas };
  });
}
