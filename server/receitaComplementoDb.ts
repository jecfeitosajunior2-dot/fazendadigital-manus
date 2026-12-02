import type { Pool, RowDataPacket } from "mysql2/promise";
import { createMysqlPool } from "./_core/mysqlPool";
import { uploadToStorage } from "./_core/storage";
import {
  caminhoAnexoReceita,
  erroAnexoReceita,
  extensaoAnexoReceita,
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
};

export type ComplementoReceita = {
  formaPagamento: FormaReceitaId | null;
  contaRecebimentoId: number | null;
  anexos: AnexoReceitaGuardado[];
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

export async function guardarAnexoReceita(mime: string, dadosBase64: string): Promise<string> {
  const bruto = dadosBase64.replace(/\s/g, "");
  const bytes = Buffer.from(bruto, "base64");
  const erro = erroAnexoReceita(mime, bytes.length);
  if (erro) throw new Error(erro);
  const ext = extensaoAnexoReceita(mime);
  if (!ext) throw new Error(erroAnexoReceita(mime, bytes.length) ?? "anexo");
  const caminho = await uploadToStorage(bytes, mime, ext, "receita_anexo");
  if (!caminhoAnexoReceita(caminho)) throw new Error("Não foi possível guardar o anexo.");
  return caminho;
}

export async function lembrarComplementoReceita(
  userId: number,
  tituloId: number,
  forma: string | null | undefined,
  contaRecebimentoId: number | null | undefined,
  anexos: readonly { nome: string; storagePath: string; tipo?: string | null }[] | undefined,
): Promise<{ formaSalva: boolean; contaSalva: boolean; anexosSalvos: number }> {
  const formaId = formaReceitaValida(forma);
  const contaId = contaRecebimentoId && contaRecebimentoId > 0 ? contaRecebimentoId : null;
  const caminhos = (anexos ?? []).filter(item => caminhoAnexoReceita(item.storagePath)).slice(0, 5);
  return comPool(async pool => {
    const [titulo] = await pool.query<RowDataPacket[]>(
      "SELECT id FROM financeiro_titulos WHERE id = ? AND user_id = ? AND tipo = 'receber' LIMIT 1",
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
    if (caminhos.length > 0 && await tabelaExiste(pool, "financeiro_titulo_anexos")) {
      const temTipo = await colunaExiste(pool, "financeiro_titulo_anexos", "tipo");
      for (const anexo of caminhos) {
        const tipo = tipoAnexoReceitaValido(anexo.tipo);
        if (temTipo) {
          await pool.query(
            "INSERT INTO financeiro_titulo_anexos (user_id, titulo_id, nome_original, storage_path, tipo) VALUES (?, ?, ?, ?, ?)",
            [userId, tituloId, nomeAnexoReceita(anexo.nome), anexo.storagePath, tipo],
          );
        } else {
          await pool.query(
            "INSERT INTO financeiro_titulo_anexos (user_id, titulo_id, nome_original, storage_path) VALUES (?, ?, ?, ?)",
            [userId, tituloId, nomeAnexoReceita(anexo.nome), anexo.storagePath],
          );
        }
        anexosSalvos += 1;
      }
    }
    return { formaSalva, contaSalva, anexosSalvos };
  });
}

export async function lerComplementoReceita(userId: number, tituloId: number): Promise<ComplementoReceita> {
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
        `SELECT ${campos} FROM financeiro_titulos WHERE id = ? AND user_id = ? AND tipo = 'receber' LIMIT 1`,
        [tituloId, userId],
      );
      formaPagamento = formaReceitaValida(linhas[0]?.formaPagamento == null ? null : String(linhas[0].formaPagamento));
      const conta = Number(linhas[0]?.contaRecebimentoId);
      contaRecebimentoId = Number.isInteger(conta) && conta > 0 ? conta : null;
    }
    const anexos: AnexoReceitaGuardado[] = [];
    if (await tabelaExiste(pool, "financeiro_titulo_anexos")) {
      const temTipo = await colunaExiste(pool, "financeiro_titulo_anexos", "tipo");
      const [linhas] = await pool.query<RowDataPacket[]>(
        `SELECT id, nome_original AS nomeOriginal, storage_path AS storagePath${temTipo ? ", tipo" : ""}
         FROM financeiro_titulo_anexos
         WHERE user_id = ? AND titulo_id = ?
         ORDER BY id`,
        [userId, tituloId],
      );
      for (const linha of linhas) {
        const storagePath = String(linha.storagePath ?? "");
        if (!caminhoAnexoReceita(storagePath)) continue;
        anexos.push({
          id: Number(linha.id),
          nomeOriginal: nomeAnexoReceita(String(linha.nomeOriginal ?? "")),
          storagePath,
          tipo: tipoAnexoReceitaValido(linha.tipo == null ? null : String(linha.tipo)),
        });
      }
    }
    return { formaPagamento, contaRecebimentoId, anexos };
  });
}
