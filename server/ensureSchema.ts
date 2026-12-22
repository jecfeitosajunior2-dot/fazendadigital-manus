/**
 * Manutenção estrutural e correções históricas.
 * NÃO chamar no boot. Uso explícito: `pnpm db:ensure-schema`.
 */
import mysql from "mysql2/promise";
import { createMysqlPool } from "./_core/mysqlPool";
import { ensureFinanceiroNucleoSchema } from "./ensureFinanceiroNucleoSchema";
import { ensureEstoqueOperacoesSchema } from "./ensureEstoqueOperacoesSchema";
import { ensureEstoqueCapitalSchema } from "./ensureEstoqueCapitalSchema";
import { ensureSaudeEstoqueSchema } from "./ensureSaudeEstoqueSchema";
import { ensureManutencaoEstoqueSchema } from "./ensureManutencaoEstoqueSchema";

async function ensureColumn(
  pool: mysql.Pool,
  table: string,
  column: string,
  definition: string
) {
  const [rows] = await pool.query(`SHOW COLUMNS FROM \`${table}\` LIKE ?`, [column]);
  if ((rows as unknown[]).length === 0) {
    await pool.query(`ALTER TABLE \`${table}\` ADD COLUMN \`${column}\` ${definition}`);
    console.log(`[schema] Coluna adicionada: ${table}.${column}`);
  }
}

async function indexExists(pool: mysql.Pool, table: string, keyName: string): Promise<boolean> {
  const [rows] = await pool.query(`SHOW INDEX FROM \`${table}\` WHERE Key_name = ?`, [keyName]);
  return (rows as unknown[]).length > 0;
}

async function columnHasIndex(pool: mysql.Pool, table: string, column: string): Promise<boolean> {
  const [rows] = await pool.query(`SHOW INDEX FROM \`${table}\` WHERE Column_name = ?`, [column]);
  return (rows as unknown[]).length > 0;
}

async function foreignKeyExists(pool: mysql.Pool, table: string, constraintName: string): Promise<boolean> {
  const [rows] = await pool.query(
    `SELECT CONSTRAINT_NAME FROM information_schema.TABLE_CONSTRAINTS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND CONSTRAINT_NAME = ? AND CONSTRAINT_TYPE = 'FOREIGN KEY'`,
    [table, constraintName],
  );
  return (rows as unknown[]).length > 0;
}

/**
 * Rastreio de cancelamento de venda: vendaId + status da baixa,
 * no máximo uma baixa ATIVA por animal (índice funcional MySQL 8.4).
 * Idempotente. Não apaga baixa. Só vincula ids 3 e 4 à Venda #1 quando inequívoco.
 */
async function ensureAnimalBaixasVendaRastreio(pool: mysql.Pool) {
  if (!(await tableExists(pool, "animal_baixas"))) return;

  await ensureColumn(pool, "animal_baixas", "vendaId", "int");
  await ensureColumn(
    pool,
    "animal_baixas",
    "status",
    "enum('ativa','estornada') NOT NULL DEFAULT 'ativa'",
  );

  if (!(await indexExists(pool, "animal_baixas", "animal_baixas_venda_idx"))) {
    await pool.query("CREATE INDEX `animal_baixas_venda_idx` ON `animal_baixas` (`vendaId`)");
    console.log("[schema] Índice adicionado: animal_baixas.animal_baixas_venda_idx");
  }
  if (!(await indexExists(pool, "animal_baixas", "animal_baixas_animal_status_idx"))) {
    await pool.query(
      "CREATE INDEX `animal_baixas_animal_status_idx` ON `animal_baixas` (`animalId`, `status`)",
    );
    console.log("[schema] Índice adicionado: animal_baixas.animal_baixas_animal_status_idx");
  }

  if (await tableExists(pool, "venda_itens")) {
    const [result] = await pool.query(`
      UPDATE \`animal_baixas\` b
      INNER JOIN \`venda_itens\` i
        ON i.animal_id = b.animalId
       AND i.venda_id = 1
      SET b.vendaId = 1
      WHERE b.id IN (3, 4)
        AND b.tipo = 'venda'
        AND TRIM(b.motivo) = 'Venda #1'
        AND b.animalId IN (25, 26)
        AND b.vendaId IS NULL
    `);
    const filled = updateAffectedRows(result);
    if (filled > 0) {
      console.log(`[schema] animal_baixas.vendaId preenchido para ${filled} baixa(s) da Venda #1`);
    }
  }

  if (await indexExists(pool, "animal_baixas", "animal_baixas_animal_uq")) {
    await pool.query("ALTER TABLE `animal_baixas` DROP INDEX `animal_baixas_animal_uq`");
    console.log("[schema] Índice removido: animal_baixas.animal_baixas_animal_uq");
  }

  if (!(await indexExists(pool, "animal_baixas", "animal_baixas_animal_ativa_uq"))) {
    await pool.query(`
      CREATE UNIQUE INDEX \`animal_baixas_animal_ativa_uq\`
        ON \`animal_baixas\` ((CASE WHEN \`status\` = 'ativa' THEN \`animalId\` END))
    `);
    console.log("[schema] Índice único funcional adicionado: animal_baixas.animal_baixas_animal_ativa_uq");
  }
}

async function tableExists(pool: mysql.Pool, table: string): Promise<boolean> {
  const [rows] = await pool.query(`SHOW TABLES LIKE ?`, [table]);
  return (rows as unknown[]).length > 0;
}

async function getColumnNullability(
  pool: mysql.Pool,
  table: string,
  column: string,
): Promise<{ exists: boolean; nullable: boolean }> {
  const [rows] = await pool.query(`SHOW COLUMNS FROM \`${table}\` LIKE ?`, [column]);
  const col = (rows as { Null?: string }[])[0];
  if (!col) return { exists: false, nullable: true };
  return { exists: true, nullable: String(col.Null).toUpperCase() === "YES" };
}

async function tableHasColumn(
  pool: mysql.Pool,
  table: string,
  column: string,
): Promise<boolean> {
  if (!(await tableExists(pool, table))) return false;
  return (await getColumnNullability(pool, table, column)).exists;
}

function updateAffectedRows(result: unknown): number {
  const n = (result as mysql.ResultSetHeader | undefined)?.affectedRows;
  return typeof n === "number" ? n : 0;
}

async function countLotesSemUserId(pool: mysql.Pool): Promise<number> {
  const [rows] = await pool.query(
    "SELECT COUNT(*) AS total FROM `lotes` WHERE `userId` IS NULL",
  );
  return Number((rows as { total: number }[])[0]?.total ?? 0);
}

async function backfillLotesUserIdFromFazendas(pool: mysql.Pool): Promise<number> {
  const ready =
    (await tableHasColumn(pool, "lotes", "fazendaId")) &&
    (await tableHasColumn(pool, "fazendas", "userId"));
  if (!ready) return 0;

  const [result] = await pool.query(`
    UPDATE \`lotes\` l
    INNER JOIN \`fazendas\` f ON f.id = l.fazendaId
    SET l.userId = f.userId
    WHERE l.userId IS NULL
      AND l.fazendaId IS NOT NULL
      AND f.userId IS NOT NULL
  `);
  return updateAffectedRows(result);
}

async function backfillLotesUserIdFromPastos(pool: mysql.Pool): Promise<number> {
  const ready =
    (await tableHasColumn(pool, "lotes", "pastoAtualId")) &&
    (await tableHasColumn(pool, "pastos", "userId"));
  if (!ready) return 0;

  const [result] = await pool.query(`
    UPDATE \`lotes\` l
    INNER JOIN \`pastos\` p ON p.id = l.pastoAtualId
    SET l.userId = p.userId
    WHERE l.userId IS NULL
      AND l.pastoAtualId IS NOT NULL
      AND p.userId IS NOT NULL
  `);
  return updateAffectedRows(result);
}

async function backfillLotesUserIdFromAnimais(pool: mysql.Pool): Promise<number> {
  const ready =
    (await tableHasColumn(pool, "animais", "loteId")) &&
    (await tableHasColumn(pool, "animais", "userId"));
  if (!ready) return 0;

  const [ambiguous] = await pool.query(`
    SELECT COUNT(*) AS total
    FROM \`lotes\` l
    INNER JOIN (
      SELECT \`loteId\`
      FROM \`animais\`
      WHERE \`loteId\` IS NOT NULL AND \`userId\` IS NOT NULL
      GROUP BY \`loteId\`
      HAVING COUNT(DISTINCT \`userId\`) > 1
    ) amb ON amb.loteId = l.id
    WHERE l.userId IS NULL
  `);
  const ambiguousCount = Number((ambiguous as { total: number }[])[0]?.total ?? 0);
  if (ambiguousCount > 0) {
    console.warn(
      `[schema] WARNING: ${ambiguousCount} lotes sem proprietário por animais com mais de um userId`,
    );
  }

  const [result] = await pool.query(`
    UPDATE \`lotes\` l
    INNER JOIN (
      SELECT \`loteId\`, \`userId\`
      FROM \`animais\`
      WHERE \`loteId\` IS NOT NULL AND \`userId\` IS NOT NULL
      GROUP BY \`loteId\`, \`userId\`
    ) src ON src.loteId = l.id
    INNER JOIN (
      SELECT \`loteId\`
      FROM \`animais\`
      WHERE \`loteId\` IS NOT NULL AND \`userId\` IS NOT NULL
      GROUP BY \`loteId\`
      HAVING COUNT(DISTINCT \`userId\`) = 1
    ) unico ON unico.loteId = l.id
    SET l.userId = src.userId
    WHERE l.userId IS NULL
  `);
  return updateAffectedRows(result);
}

async function backfillLotesUserIdFromHistoricoPasto(pool: mysql.Pool): Promise<number> {
  const ready =
    (await tableHasColumn(pool, "lote_pasto_movimentacoes", "loteId")) &&
    (await tableHasColumn(pool, "lote_pasto_movimentacoes", "userId"));
  if (!ready) return 0;

  const [ambiguous] = await pool.query(`
    SELECT COUNT(*) AS total
    FROM \`lotes\` l
    INNER JOIN (
      SELECT \`loteId\`
      FROM \`lote_pasto_movimentacoes\`
      WHERE \`loteId\` IS NOT NULL AND \`userId\` IS NOT NULL
      GROUP BY \`loteId\`
      HAVING COUNT(DISTINCT \`userId\`) > 1
    ) amb ON amb.loteId = l.id
    WHERE l.userId IS NULL
  `);
  const ambiguousCount = Number((ambiguous as { total: number }[])[0]?.total ?? 0);
  if (ambiguousCount > 0) {
    console.warn(
      `[schema] WARNING: ${ambiguousCount} lotes sem proprietário por histórico de pasto com mais de um userId`,
    );
  }

  const [result] = await pool.query(`
    UPDATE \`lotes\` l
    INNER JOIN (
      SELECT \`loteId\`, \`userId\`
      FROM \`lote_pasto_movimentacoes\`
      WHERE \`loteId\` IS NOT NULL AND \`userId\` IS NOT NULL
      GROUP BY \`loteId\`, \`userId\`
    ) src ON src.loteId = l.id
    INNER JOIN (
      SELECT \`loteId\`
      FROM \`lote_pasto_movimentacoes\`
      WHERE \`loteId\` IS NOT NULL AND \`userId\` IS NOT NULL
      GROUP BY \`loteId\`
      HAVING COUNT(DISTINCT \`userId\`) = 1
    ) unico ON unico.loteId = l.id
    SET l.userId = src.userId
    WHERE l.userId IS NULL
  `);
  return updateAffectedRows(result);
}

async function logLotesUserIdInconsistencias(pool: mysql.Pool) {
  try {
    if (
      (await tableHasColumn(pool, "lotes", "fazendaId")) &&
      (await tableHasColumn(pool, "fazendas", "userId")) &&
      (await tableHasColumn(pool, "lotes", "pastoAtualId")) &&
      (await tableHasColumn(pool, "pastos", "userId"))
    ) {
      const [rows] = await pool.query(`
        SELECT COUNT(*) AS total
        FROM \`lotes\` l
        INNER JOIN \`fazendas\` f ON f.id = l.fazendaId
        INNER JOIN \`pastos\` p ON p.id = l.pastoAtualId
        WHERE l.userId IS NOT NULL
          AND f.userId IS NOT NULL
          AND p.userId IS NOT NULL
          AND f.userId <> p.userId
      `);
      const total = Number((rows as { total: number }[])[0]?.total ?? 0);
      if (total > 0) {
        console.warn(
          `[schema] WARNING: ${total} lotes com fazenda e pasto atual de usuários diferentes; userId existente preservado`,
        );
      }
    }
  } catch {
    /* tabelas/colunas auxiliares ausentes */
  }
}

/**
 * Compatibilidade de banco legado: `lotes.userId` existe no schema.ts,
 * mas migrations antigas e o ensureSchema anterior não criavam a coluna.
 * Idempotente. Nunca recria lote, nunca inventa userId e nunca sobrescreve dono já preenchido.
 */
async function ensureLotesUserId(pool: mysql.Pool) {
  const current = await getColumnNullability(pool, "lotes", "userId");

  if (current.exists && !current.nullable) {
    return;
  }

  if (!current.exists) {
    await pool.query("ALTER TABLE `lotes` ADD COLUMN `userId` int NULL");
    console.log("[schema] lotes.userId adicionada para compatibilidade com banco legado");
  }

  let filled = 0;
  const sources: Array<[string, (pool: mysql.Pool) => Promise<number>]> = [
    ["fazenda", backfillLotesUserIdFromFazendas],
    ["pasto", backfillLotesUserIdFromPastos],
    ["animais", backfillLotesUserIdFromAnimais],
    ["historico", backfillLotesUserIdFromHistoricoPasto],
  ];
  for (const [label, run] of sources) {
    try {
      filled += await run(pool);
    } catch {
      console.warn(`[schema] lotes.userId: fonte ${label} indisponível, ignorada`);
    }
  }

  if (filled > 0) {
    console.log(`[schema] lotes.userId preenchida para ${filled} lotes`);
  }

  await logLotesUserIdInconsistencias(pool);

  const remaining = await countLotesSemUserId(pool);
  if (remaining === 0) {
    await pool.query("ALTER TABLE `lotes` MODIFY COLUMN `userId` int NOT NULL");
    console.log("[schema] lotes.userId definida como NOT NULL");
    return;
  }

  console.warn(
    `[schema] WARNING: ${remaining} lotes permanecem sem proprietário identificável`,
  );
}

export async function ensureSchema() {
  const pool = createMysqlPool(1);
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS \`pastos\` (
        \`id\` int AUTO_INCREMENT NOT NULL,
        \`userId\` int NOT NULL,
        \`fazendaId\` int NOT NULL,
        \`nome\` varchar(100) NOT NULL,
        \`sigla\` varchar(20),
        \`tipo\` varchar(80) DEFAULT 'Pasto',
        \`tipoPastagem\` varchar(80),
        \`area\` decimal(10,2),
        \`incluirArea\` boolean DEFAULT true,
        \`capacidade\` int,
        \`status\` enum('ativo','descanso','vazio','reforma','interditado','reserva','sem_uso') DEFAULT 'ativo',
        \`coordenadas\` text,
        \`observacoes\` text,
        \`createdAt\` timestamp DEFAULT CURRENT_TIMESTAMP,
        \`updatedAt\` timestamp DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY(\`id\`)
      )
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS \`lote_pasto_movimentacoes\` (
        \`id\` int AUTO_INCREMENT NOT NULL,
        \`userId\` int NOT NULL,
        \`loteId\` int NOT NULL,
        \`pastoOrigemId\` int,
        \`pastoDestinoId\` int,
        \`dataEntrada\` date NOT NULL,
        \`dataSaida\` date,
        \`diasNoPasto\` int,
        \`qtdAnimais\` int,
        \`observacoes\` text,
        \`createdAt\` timestamp DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY(\`id\`)
      )
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS \`animal_lote_movimentacoes\` (
        \`id\` int AUTO_INCREMENT NOT NULL,
        \`userId\` int NOT NULL,
        \`animalId\` int NOT NULL,
        \`loteOrigemId\` int,
        \`loteDestinoId\` int NOT NULL,
        \`pastoOrigemId\` int,
        \`pastoDestinoId\` int,
        \`fazendaId\` int,
        \`fazendaOrigemId\` int,
        \`dataMovimentacao\` date NOT NULL,
        \`usuarioNome\` varchar(200),
        \`observacoes\` text,
        \`createdAt\` timestamp DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY(\`id\`)
      )
    `);

    const [animalLoteMovTable] = await pool.query(`SHOW TABLES LIKE 'animal_lote_movimentacoes'`);
    if ((animalLoteMovTable as unknown[]).length > 0) {
      await ensureColumn(pool, "animal_lote_movimentacoes", "pastoOrigemId", "int");
      await ensureColumn(pool, "animal_lote_movimentacoes", "pastoDestinoId", "int");
      await ensureColumn(pool, "animal_lote_movimentacoes", "fazendaId", "int");
      await ensureColumn(pool, "animal_lote_movimentacoes", "fazendaOrigemId", "int");
      await ensureColumn(pool, "animal_lote_movimentacoes", "observacoes", "text");
      const [origemCols] = await pool.query(
        "SHOW COLUMNS FROM `animal_lote_movimentacoes` LIKE 'loteOrigemId'",
      );
      const origemCol = (origemCols as { Null?: string }[])[0];
      if (origemCol && String(origemCol.Null).toUpperCase() === "NO") {
        await pool.query(
          "ALTER TABLE `animal_lote_movimentacoes` MODIFY COLUMN `loteOrigemId` int NULL",
        );
        console.log("[schema] Coluna ajustada: animal_lote_movimentacoes.loteOrigemId (nullable)");
      }
    }

    const [fazendasTable] = await pool.query(`SHOW TABLES LIKE 'fazendas'`);
    if ((fazendasTable as unknown[]).length > 0) {
      await ensureColumn(pool, "fazendas", "atividadePrincipal", "varchar(50)");
      await ensureColumn(pool, "fazendas", "atividadeLeite", "boolean DEFAULT false");
      await ensureColumn(pool, "fazendas", "atividadeAgricultura", "boolean DEFAULT false");
      await ensureColumn(pool, "fazendas", "atividadeOutros", "boolean DEFAULT false");
      await ensureColumn(pool, "fazendas", "quantidadeAnimais", "int");
      await ensureColumn(pool, "fazendas", "numeroCar", "varchar(80)");
      await ensureColumn(pool, "fazendas", "matriculaImovel", "varchar(80)");
      await ensureColumn(pool, "fazendas", "matriculasImovel", "text");
      await ensureColumn(pool, "fazendas", "tipoPosse", "varchar(50)");
      await ensureColumn(pool, "fazendas", "fonteEnergia", "varchar(80)");
      await ensureColumn(pool, "fazendas", "fonteAgua", "varchar(80)");
      await ensureColumn(pool, "fazendas", "responsavelOperacionalNome", "varchar(200)");
      await ensureColumn(pool, "fazendas", "responsavelOperacionalTelefone", "varchar(40)");
      await ensureColumn(pool, "fazendas", "responsavelOperacionalFuncao", "varchar(80)");
    }

    const [lotesTable] = await pool.query(`SHOW TABLES LIKE 'lotes'`);
    if ((lotesTable as unknown[]).length > 0) {
      await ensureColumn(pool, "lotes", "fazendaId", "int");
      await ensureColumn(pool, "lotes", "pastoAtualId", "int");
      await ensureColumn(pool, "lotes", "dataEntradaPasto", "date");
      await ensureColumn(pool, "lotes", "sigla", "varchar(20)");
      await ensureColumn(pool, "lotes", "dataCriacao", "date");
      await ensureLotesUserId(pool);
    }

    const [pastosTable] = await pool.query(`SHOW TABLES LIKE 'pastos'`);
    if ((pastosTable as unknown[]).length > 0) {
      await ensureColumn(pool, "pastos", "sigla", "varchar(20)");
      await ensureColumn(pool, "pastos", "tipoPastagem", "varchar(80)");
      await ensureColumn(pool, "pastos", "incluirArea", "boolean DEFAULT true");
      await ensureColumn(pool, "pastos", "coordenadas", "text");
      await pool.query(
        "ALTER TABLE `pastos` MODIFY COLUMN `status` enum('ativo','descanso','vazio','reforma','interditado','reserva','sem_uso') DEFAULT 'ativo'"
      );
    }
    console.log("[schema] Tabelas de pastos verificadas");

    const [benfTable] = await pool.query(`SHOW TABLES LIKE 'benfeitorias'`);
    if ((benfTable as unknown[]).length > 0) {
      await ensureColumn(pool, "benfeitorias", "userId", "int");
      await ensureColumn(pool, "benfeitorias", "anoConstrucao", "int");
      await ensureColumn(pool, "benfeitorias", "vidaUtil", "varchar(50)");
      await ensureColumn(pool, "benfeitorias", "fazendaId", "int");
      await ensureColumn(pool, "benfeitorias", "estado", "varchar(50)");
      await ensureColumn(pool, "benfeitorias", "percentualAtividade", "decimal(5,2)");
      await ensureColumn(pool, "benfeitorias", "valorEstimado", "decimal(12,2)");
      await ensureColumn(pool, "benfeitorias", "dataInstalacao", "date");
      await ensureColumn(pool, "benfeitorias", "imagem1", "longtext");
      await ensureColumn(pool, "benfeitorias", "imagem2", "longtext");
      await ensureColumn(pool, "benfeitorias", "imagem3", "longtext");
      try {
        await pool.query("ALTER TABLE `benfeitorias` MODIFY COLUMN `imagem1` longtext");
        await pool.query("ALTER TABLE `benfeitorias` MODIFY COLUMN `imagem2` longtext");
        await pool.query("ALTER TABLE `benfeitorias` MODIFY COLUMN `imagem3` longtext");
      } catch { /* colunas ausentes */ }
      await ensureColumn(pool, "benfeitorias", "createdAt", "timestamp DEFAULT CURRENT_TIMESTAMP");
      await ensureColumn(pool, "benfeitorias", "updatedAt", "timestamp DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP");
      // Migra dados de colunas legadas (snake_case) se existirem
      try {
        await pool.query(
          "UPDATE `benfeitorias` SET `valorEstimado` = `valor_estimado` WHERE `valorEstimado` IS NULL AND `valor_estimado` IS NOT NULL"
        );
      } catch { /* coluna legada ausente */ }
      try {
        await pool.query(
          "UPDATE `benfeitorias` SET `createdAt` = `created_at` WHERE `createdAt` IS NULL AND `created_at` IS NOT NULL"
        );
      } catch { /* coluna legada ausente */ }
    }

    const [estoqueTable] = await pool.query(`SHOW TABLES LIKE 'estoque'`);
    if ((estoqueTable as unknown[]).length > 0) {
      await ensureColumn(pool, "estoque", "subcategoria", "varchar(80)");
      await ensureColumn(pool, "estoque", "quantidade_maxima", "decimal(10,2)");
      await ensureColumn(pool, "estoque", "fabricante", "varchar(100)");
      await ensureColumn(pool, "estoque", "identificador_unico", "varchar(100)");
      await ensureColumn(pool, "estoque", "produzido_na_fazenda", "boolean DEFAULT false");
      await ensureColumn(pool, "estoque", "monitorar_estoque", "boolean DEFAULT false");
      await ensureColumn(pool, "estoque", "controlar_saldo", "boolean DEFAULT true");
      await ensureColumn(pool, "estoque", "situacao", "varchar(20) DEFAULT 'ativo'");
      await ensureColumn(pool, "estoque", "embalagens", "text");
      await ensureColumn(pool, "estoque", "possui_carencia", "boolean DEFAULT false");
      await ensureColumn(pool, "estoque", "carencia_abate_dias", "int");
      await ensureColumn(pool, "estoque", "carencia_abate_unidade", "varchar(8) DEFAULT 'd'");
      await ensureColumn(pool, "estoque", "carencia_leite_dias", "int");
      await ensureColumn(pool, "estoque", "observacoes_carencia", "text");
      await ensureColumn(pool, "estoque", "fazenda_id", "int");
      await ensureColumn(pool, "estoque", "produto_id", "int");
      await ensureColumn(pool, "estoque", "valor_unitario", "decimal(18,6)");
      await ensureColumn(pool, "estoque", "localizacao", "varchar(200)");
      await ensureEstoqueCapitalSchema(pool);
      await ensureColumn(pool, "estoque", "observacoes", "text");
    }

    await pool.query(`
      CREATE TABLE IF NOT EXISTS \`produtos_catalogo\` (
        \`id\` int AUTO_INCREMENT NOT NULL,
        \`nome\` varchar(100) NOT NULL,
        \`categoria\` varchar(50),
        \`subcategoria\` varchar(80),
        \`unidade\` varchar(20),
        \`fabricante\` varchar(100),
        \`identificador_unico\` varchar(100),
        \`produzido_na_fazenda\` boolean DEFAULT false,
        \`monitorar_estoque\` boolean DEFAULT false,
        \`controlar_saldo\` boolean DEFAULT true,
        \`situacao\` varchar(20) DEFAULT 'ativo',
        \`embalagens\` text,
        \`possui_carencia\` boolean DEFAULT false,
        \`carencia_abate_dias\` int,
        \`carencia_abate_unidade\` varchar(8) DEFAULT 'd',
        \`carencia_leite_dias\` int,
        \`observacoes_carencia\` text,
        \`observacoes\` text,
        \`created_at\` timestamp DEFAULT CURRENT_TIMESTAMP,
        \`updated_at\` timestamp DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY(\`id\`)
      )
    `);

    const [catalogoTable] = await pool.query(`SHOW TABLES LIKE 'produtos_catalogo'`);
    if ((catalogoTable as unknown[]).length > 0) {
      await ensureColumn(pool, "produtos_catalogo", "controlar_saldo", "boolean DEFAULT true");
    }

    // Backfill: estoque sem produto_id → cria/reusa catálogo
    try {
      const [orphans] = await pool.query(
        `SELECT id, nome, categoria, subcategoria, unidade, fabricante, identificador_unico,
                produzido_na_fazenda, monitorar_estoque, situacao, embalagens,
                possui_carencia, carencia_abate_dias, carencia_abate_unidade,
                carencia_leite_dias, observacoes_carencia, observacoes
         FROM estoque
         WHERE produto_id IS NULL
         ORDER BY id ASC`
      );
      const rows = orphans as Array<Record<string, unknown>>;
      const chaveToProdutoId = new Map<string, number>();
      for (const row of rows) {
        const chave = [
          String(row.nome ?? "").trim().toLowerCase(),
          String(row.unidade ?? "").trim().toLowerCase(),
          String(row.categoria ?? "").trim().toLowerCase(),
        ].join("|");
        let produtoId = chaveToProdutoId.get(chave);
        if (!produtoId) {
          const [ins] = await pool.query(
            `INSERT INTO produtos_catalogo
              (nome, categoria, subcategoria, unidade, fabricante, identificador_unico,
               produzido_na_fazenda, monitorar_estoque, situacao, embalagens,
               possui_carencia, carencia_abate_dias, carencia_abate_unidade,
               carencia_leite_dias, observacoes_carencia, observacoes)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              row.nome,
              row.categoria ?? null,
              row.subcategoria ?? null,
              row.unidade ?? null,
              row.fabricante ?? null,
              row.identificador_unico ?? null,
              row.produzido_na_fazenda ?? false,
              row.monitorar_estoque ?? false,
              row.situacao ?? "ativo",
              row.embalagens ?? null,
              row.possui_carencia ?? false,
              row.carencia_abate_dias ?? null,
              row.carencia_abate_unidade ?? "d",
              row.carencia_leite_dias ?? null,
              row.observacoes_carencia ?? null,
              row.observacoes ?? null,
            ]
          );
          produtoId = Number((ins as { insertId?: number }).insertId);
          if (produtoId) chaveToProdutoId.set(chave, produtoId);
        }
        if (produtoId) {
          await pool.query(`UPDATE estoque SET produto_id = ? WHERE id = ?`, [produtoId, row.id]);
        }
      }
    } catch {
      /* tabela/coluna ainda indisponível */
    }

    await pool.query(`
      CREATE TABLE IF NOT EXISTS \`estoque_movimentacoes\` (
        \`id\` int AUTO_INCREMENT NOT NULL,
        \`estoque_id\` int NOT NULL,
        \`data_movimentacao\` date NOT NULL,
        \`quantidade\` decimal(12,2) NOT NULL,
        \`data_validade\` date,
        \`observacoes\` text,
        \`created_at\` timestamp DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY(\`id\`)
      )
    `);

    await ensureColumn(pool, "estoque_movimentacoes", "fazenda_id", "int");
    await ensureColumn(pool, "estoque_movimentacoes", "grupo_id", "varchar(40)");
    await ensureColumn(pool, "estoque_movimentacoes", "abastecimento_id", "int");
    await ensureColumn(pool, "estoque_movimentacoes", "user_id", "int");
    await ensureColumn(pool, "estoque_movimentacoes", "registrado_por", "varchar(150)");
    await ensureColumn(pool, "estoque_movimentacoes", "tipo", "varchar(40)");
    await ensureColumn(pool, "estoque_movimentacoes", "destino", "varchar(150)");
    await ensureColumn(pool, "estoque_movimentacoes", "manejo", "varchar(150)");
    await ensureColumn(pool, "estoque_movimentacoes", "nota_fiscal", "varchar(60)");
    await ensureColumn(pool, "estoque_movimentacoes", "frete", "decimal(12,2)");
    await ensureColumn(pool, "estoque_movimentacoes", "fornecedor", "varchar(150)");
    await ensureColumn(pool, "estoque_movimentacoes", "valor", "decimal(12,2)");
    await ensureColumn(pool, "estoque_movimentacoes", "status", "varchar(20) DEFAULT 'ativa'");
    await ensureColumn(pool, "estoque_movimentacoes", "original_grupo_id", "varchar(40)");
    await ensureColumn(pool, "estoque_movimentacoes", "motivo_estorno", "varchar(255)");
    await ensureColumn(pool, "estoque_movimentacoes", "updated_at", "timestamp NULL");
    await ensureColumn(pool, "estoque_movimentacoes", "updated_by_user_id", "int");
    await ensureColumn(pool, "estoque_movimentacoes", "updated_by_nome", "varchar(150)");
    await ensureColumn(pool, "estoque_movimentacoes", "unidade_estoque_snapshot", "varchar(20) NULL");
    await ensureColumn(pool, "estoque_movimentacoes", "conteudo_por_unidade_snapshot", "decimal(12,4) NULL");
    await ensureColumn(pool, "estoque_movimentacoes", "unidade_conteudo_snapshot", "varchar(20) NULL");
    await ensureColumn(pool, "estoque_movimentacoes", "quantidade_fisica_snapshot", "decimal(12,3) NULL");
    await ensureColumn(pool, "estoque_movimentacoes", "unidade_fisica_snapshot", "varchar(20) NULL");
    await ensureEstoqueOperacoesSchema(pool);
    await ensureEstoqueCapitalSchema(pool);

    const [abastecimentosTable] = await pool.query(`SHOW TABLES LIKE 'abastecimentos'`);
    if ((abastecimentosTable as unknown[]).length > 0) {
      await ensureColumn(pool, "abastecimentos", "movimentacaoEstoqueId", "int");
      await ensureColumn(pool, "abastecimentos", "status", "varchar(20) DEFAULT 'registrado'");
      await ensureColumn(pool, "abastecimentos", "fornecedor", "varchar(200)");
    }

    const [maquinasTable] = await pool.query(`SHOW TABLES LIKE 'maquinas'`);
    if ((maquinasTable as unknown[]).length > 0) {
      await ensureColumn(pool, "maquinas", "userId", "int");
      await ensureColumn(pool, "maquinas", "createdAt", "timestamp DEFAULT CURRENT_TIMESTAMP");
      await ensureColumn(pool, "maquinas", "updatedAt", "timestamp DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP");
      await ensureColumn(pool, "maquinas", "fazendaId", "int");
      await ensureColumn(pool, "maquinas", "valor", "decimal(12,2)");
      await ensureColumn(pool, "maquinas", "anoAquisicao", "int");
      await ensureColumn(pool, "maquinas", "dataAquisicao", "date");
      await ensureColumn(pool, "maquinas", "vidaUtil", "varchar(50)");
      await ensureColumn(pool, "maquinas", "dataDesativacao", "date");
      await ensureColumn(pool, "maquinas", "estado", "varchar(20)");
      await ensureColumn(pool, "maquinas", "tipoMedidor", "varchar(30)");
      await ensureColumn(pool, "maquinas", "imagem1", "text");
      await ensureColumn(pool, "maquinas", "imagem2", "text");
      await ensureColumn(pool, "maquinas", "imagem3", "text");
      try {
        await pool.query(
          "ALTER TABLE `maquinas` MODIFY COLUMN `status` enum('ativo','manutencao','inativo','operacional') DEFAULT 'ativo'"
        );
      } catch {
        /* coluna já compatível */
      }
    }

    // ── Manutencoes: novas colunas (prestador, valores) ──────────────────────
    const [manutencoesTable] = await pool.query(`SHOW TABLES LIKE 'manutencoes'`);
    if ((manutencoesTable as unknown[]).length > 0) {
      await ensureColumn(pool, "manutencoes", "prestadorNome", "varchar(200)");
      await ensureColumn(pool, "manutencoes", "prestadorContato", "varchar(100)");
      await ensureColumn(pool, "manutencoes", "valorMaoObra", "decimal(10,2) DEFAULT 0");
      await ensureColumn(pool, "manutencoes", "valorPecas", "decimal(10,2) DEFAULT 0");
      await ensureColumn(pool, "manutencoes", "valorTotal", "decimal(10,2) DEFAULT 0");
      await ensureColumn(pool, "manutencoes", "updatedAt", "timestamp DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP");
    }

    // ── Manutencao pecas: tabela de itens de peças ───────────────────────────
    await pool.query(`
      CREATE TABLE IF NOT EXISTS \`manutencao_pecas\` (
        \`id\` int AUTO_INCREMENT NOT NULL,
        \`manutencaoId\` int NOT NULL,
        \`nome\` varchar(200) NOT NULL,
        \`quantidade\` decimal(10,2) NOT NULL DEFAULT 1,
        \`valorUnitario\` decimal(10,2) NOT NULL DEFAULT 0,
        \`valorTotal\` decimal(10,2) NOT NULL DEFAULT 0,
        \`createdAt\` timestamp DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY(\`id\`)
      )
    `);

    // Histórico de troca de brincos (funcionalidade lançada no commit a25457d5)
    await pool.query(`
      CREATE TABLE IF NOT EXISTS \`historico_brincos\` (
        \`id\` int AUTO_INCREMENT NOT NULL,
        \`userId\` int NOT NULL,
        \`animalId\` int NOT NULL,
        \`brincoAnterior\` varchar(50),
        \`brincoNovo\` varchar(50) NOT NULL,
        \`motivo\` enum('perda','danificado','reidentificacao','erro_cadastro','outro') NOT NULL DEFAULT 'perda',
        \`observacoes\` text,
        \`dataAlteracao\` date NOT NULL,
        \`usuarioNome\` varchar(200),
        \`createdAt\` timestamp DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY(\`id\`),
        INDEX \`historico_brincos_animal_user_idx\` (\`animalId\`, \`userId\`)
      )
    `);

    // Baixa operacional de animais (venda, morte ou transferência externa).
    await pool.query(`
      CREATE TABLE IF NOT EXISTS \`animal_baixas\` (
        \`id\` int AUTO_INCREMENT NOT NULL,
        \`userId\` int NOT NULL,
        \`animalId\` int NOT NULL,
        \`fazendaId\` int NOT NULL,
        \`tipo\` enum('venda','morte','transferencia') NOT NULL,
        \`dataBaixa\` date NOT NULL,
        \`destino\` varchar(255),
        \`motivo\` varchar(255),
        \`observacoes\` text,
        \`usuarioNome\` varchar(200),
        \`createdAt\` timestamp DEFAULT CURRENT_TIMESTAMP,
        \`vendaId\` int,
        \`status\` enum('ativa','estornada') NOT NULL DEFAULT 'ativa',
        PRIMARY KEY(\`id\`),
        UNIQUE KEY \`animal_baixas_animal_ativa_uq\` ((CASE WHEN \`status\` = 'ativa' THEN \`animalId\` END)),
        INDEX \`animal_baixas_user_data_idx\` (\`userId\`, \`dataBaixa\`),
        INDEX \`animal_baixas_fazenda_data_idx\` (\`fazendaId\`, \`dataBaixa\`),
        INDEX \`animal_baixas_venda_idx\` (\`vendaId\`),
        INDEX \`animal_baixas_animal_status_idx\` (\`animalId\`, \`status\`)
      )
    `);
    await ensureAnimalBaixasVendaRastreio(pool);

    // ── Animais: novas colunas fazendaId e pastoId ──────────────────────────────────────
    const [animaisTable] = await pool.query(`SHOW TABLES LIKE 'animais'`);
    if ((animaisTable as unknown[]).length > 0) {
      await ensureColumn(pool, "animais", "fazendaId", "int");
      await ensureColumn(pool, "animais", "pastoId", "int");
      await ensureColumn(pool, "animais", "maeId", "int");
      await ensureColumn(pool, "animais", "paiId", "int");
    }

    await pool.query(`
      CREATE TABLE IF NOT EXISTS \`parto_crias\` (
        \`id\` int AUTO_INCREMENT NOT NULL,
        \`userId\` int NOT NULL,
        \`partoRegistroId\` int NOT NULL,
        \`criaAnimalId\` int NOT NULL,
        \`ordem\` int NOT NULL DEFAULT 1,
        \`createdAt\` timestamp DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY(\`id\`),
        UNIQUE KEY \`parto_crias_parto_cria_uq\` (\`partoRegistroId\`, \`criaAnimalId\`),
        UNIQUE KEY \`parto_crias_cria_uq\` (\`criaAnimalId\`),
        UNIQUE KEY \`parto_crias_parto_ordem_uq\` (\`partoRegistroId\`, \`ordem\`),
        INDEX \`parto_crias_user_id_idx\` (\`userId\`)
      )
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS \`pessoas\` (
        \`id\` int AUTO_INCREMENT NOT NULL,
        \`user_id\` int NOT NULL,
        \`nome\` varchar(255) NOT NULL,
        \`tipo\` enum('fornecedor','cliente','funcionario') NOT NULL,
        \`funcao\` varchar(150),
        \`documento\` varchar(20),
        \`endereco\` varchar(255),
        \`telefone\` varchar(30),
        \`email\` varchar(150),
        \`observacoes\` text,
        \`propriedade_estabelecimento\` varchar(255),
        \`nome_contato\` varchar(255),
        \`cidade\` varchar(100),
        \`uf\` varchar(2),
        \`ativo\` boolean DEFAULT true,
        \`created_at\` timestamp DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY(\`id\`)
      )
    `);

    await ensureColumn(pool, "pessoas", "documento", "varchar(20)");
    await ensureColumn(pool, "pessoas", "endereco", "varchar(255)");
    await ensureColumn(pool, "pessoas", "propriedade_estabelecimento", "varchar(255)");
    await ensureColumn(pool, "pessoas", "nome_contato", "varchar(255)");
    await ensureColumn(pool, "pessoas", "cidade", "varchar(100)");
    await ensureColumn(pool, "pessoas", "uf", "varchar(2)");

    await pool.query(`
      CREATE TABLE IF NOT EXISTS \`semen_partidas\` (
        \`id\` int AUTO_INCREMENT NOT NULL,
        \`user_id\` int NOT NULL,
        \`fazenda_id\` int NOT NULL,
        \`origem_reprodutor\` varchar(20) NOT NULL,
        \`reprodutor_key\` varchar(120) NOT NULL,
        \`macho_id\` int,
        \`reprodutor_texto\` varchar(500),
        \`partida\` varchar(120) NOT NULL,
        \`central_origem\` varchar(150),
        \`saldo_doses\` int NOT NULL DEFAULT 0,
        \`custo_unitario\` decimal(12,2),
        \`status\` varchar(20) NOT NULL DEFAULT 'disponivel',
        \`observacoes\` text,
        \`created_at\` timestamp DEFAULT CURRENT_TIMESTAMP,
        \`updated_at\` timestamp DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY(\`id\`),
        UNIQUE KEY \`semen_partidas_uq\` (\`user_id\`, \`fazenda_id\`, \`reprodutor_key\`, \`partida\`),
        INDEX \`semen_partidas_user_id_idx\` (\`user_id\`),
        INDEX \`semen_partidas_fazenda_id_idx\` (\`fazenda_id\`),
        INDEX \`semen_partidas_macho_id_idx\` (\`macho_id\`),
        INDEX \`semen_partidas_status_idx\` (\`status\`)
      )
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS \`semen_reprodutores_externos\` (
        \`id\` int AUTO_INCREMENT NOT NULL,
        \`user_id\` int NOT NULL,
        \`fazenda_id\` int NOT NULL,
        \`reprodutor_key\` varchar(120) NOT NULL,
        \`reprodutor_texto\` varchar(500) NOT NULL,
        \`central_padrao\` varchar(150),
        \`observacoes\` text,
        \`ativo\` boolean NOT NULL DEFAULT true,
        \`created_at\` timestamp DEFAULT CURRENT_TIMESTAMP,
        \`updated_at\` timestamp DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY(\`id\`),
        UNIQUE KEY \`semen_reprod_ext_uq\` (\`user_id\`, \`fazenda_id\`, \`reprodutor_key\`),
        INDEX \`semen_reprod_ext_user_id_idx\` (\`user_id\`),
        INDEX \`semen_reprod_ext_fazenda_id_idx\` (\`fazenda_id\`)
      )
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS \`semen_movimentacoes\` (
        \`id\` int AUTO_INCREMENT NOT NULL,
        \`partida_id\` int NOT NULL,
        \`user_id\` int NOT NULL,
        \`fazenda_id\` int NOT NULL,
        \`tipo\` varchar(20) NOT NULL DEFAULT 'ENTRADA',
        \`data_entrada\` date NOT NULL,
        \`quantidade_doses\` int NOT NULL,
        \`custo_total\` decimal(12,2) NOT NULL,
        \`custo_unitario\` decimal(12,2) NOT NULL,
        \`observacoes\` text,
        \`movimentacao_origem_id\` int,
        \`grupo_correcao_id\` varchar(40),
        \`motivo_correcao\` varchar(255),
        \`created_at\` timestamp DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY(\`id\`),
        INDEX \`semen_mov_partida_id_idx\` (\`partida_id\`),
        INDEX \`semen_mov_user_id_idx\` (\`user_id\`),
        INDEX \`semen_mov_fazenda_id_idx\` (\`fazenda_id\`)
      )
    `);

    const [semenMovTable] = await pool.query(`SHOW TABLES LIKE 'semen_movimentacoes'`);
    if ((semenMovTable as unknown[]).length > 0) {
      await ensureColumn(pool, "semen_movimentacoes", "movimentacao_origem_id", "int");
      await ensureColumn(pool, "semen_movimentacoes", "grupo_correcao_id", "varchar(40)");
      await ensureColumn(pool, "semen_movimentacoes", "motivo_correcao", "varchar(255)");
    }

    // Sanitário: via de aplicação + vínculo com estoque/custo (padrão Manutenção)
    const [saudeTable] = await pool.query(`SHOW TABLES LIKE 'saude_registros'`);
    if ((saudeTable as unknown[]).length > 0) {
      await ensureColumn(pool, "saude_registros", "viaAplicacao", "varchar(80)");
      await ensureColumn(pool, "saude_registros", "estoqueId", "int");
      await ensureColumn(
        pool,
        "saude_registros",
        "quantidadeConsumo",
        "decimal(12,4)",
      );
      await ensureColumn(
        pool,
        "saude_registros",
        "valorUnitario",
        "decimal(10,2)",
      );
      await ensureSaudeEstoqueSchema(pool);
    }

    const [manutencoesEstoqueTable] = await pool.query(`SHOW TABLES LIKE 'manutencoes'`);
    if ((manutencoesEstoqueTable as unknown[]).length > 0) {
      await ensureManutencaoEstoqueSchema(pool);
    }

    const [vendasTable] = await pool.query(`SHOW TABLES LIKE 'vendas'`);
    if ((vendasTable as unknown[]).length > 0) {
      await ensureColumn(pool, "vendas", "fazenda_id", "int");
      await ensureColumn(pool, "vendas", "comprador_id", "int");
      await ensureColumn(pool, "vendas", "forma_precificacao", "enum('kg','cabeca')");
      await ensureColumn(pool, "vendas", "preco_padrao", "decimal(12,2)");
      await ensureColumn(pool, "vendas", "peso_total", "decimal(10,2)");
      await ensureColumn(pool, "vendas", "rendimento_carcaca", "decimal(5,2)");
      await ensureColumn(pool, "vendas", "cancelado_em", "timestamp NULL");
      await ensureColumn(pool, "vendas", "cancelado_por_user_id", "int");
      await ensureColumn(pool, "vendas", "cancelado_por_nome", "varchar(200)");
      await ensureColumn(pool, "vendas", "motivo_cancelamento", "varchar(255)");
    }

    await pool.query(`
      CREATE TABLE IF NOT EXISTS \`venda_itens\` (
        \`id\` int AUTO_INCREMENT NOT NULL,
        \`user_id\` int NOT NULL,
        \`venda_id\` int NOT NULL,
        \`animal_id\` int NOT NULL,
        \`brinco_snapshot\` varchar(50),
        \`lote_nome_snapshot\` varchar(100),
        \`peso_venda\` decimal(8,2),
        \`forma_precificacao\` enum('kg','cabeca') NOT NULL,
        \`preco_unitario\` decimal(12,2) NOT NULL,
        \`valor_item\` decimal(12,2) NOT NULL,
        \`created_at\` timestamp DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY(\`id\`),
        UNIQUE KEY \`venda_itens_venda_animal_uq\` (\`venda_id\`, \`animal_id\`),
        INDEX \`venda_itens_venda_idx\` (\`venda_id\`),
        INDEX \`venda_itens_animal_idx\` (\`animal_id\`)
      )
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS \`venda_documentos\` (
        \`id\` int AUTO_INCREMENT NOT NULL,
        \`user_id\` int NOT NULL,
        \`venda_id\` int NOT NULL,
        \`tipo\` enum('gta','nota_fiscal') NOT NULL,
        \`nome_original\` varchar(255) NOT NULL,
        \`storage_path\` varchar(500) NOT NULL,
        \`uploaded_at\` timestamp DEFAULT CURRENT_TIMESTAMP,
        \`uploaded_by_user_id\` int,
        \`uploaded_by_nome\` varchar(200),
        PRIMARY KEY(\`id\`),
        UNIQUE KEY \`venda_documentos_venda_tipo_uq\` (\`venda_id\`, \`tipo\`),
        INDEX \`venda_documentos_venda_idx\` (\`venda_id\`),
        INDEX \`venda_documentos_user_idx\` (\`user_id\`)
      )
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS \`compra_documentos\` (
        \`id\` int AUTO_INCREMENT NOT NULL,
        \`user_id\` int NOT NULL,
        \`compra_id\` int NOT NULL,
        \`tipo\` enum('gta','nota_fiscal') NOT NULL,
        \`nome_original\` varchar(255) NOT NULL,
        \`storage_path\` varchar(500) NOT NULL,
        \`uploaded_at\` timestamp DEFAULT CURRENT_TIMESTAMP,
        \`uploaded_by_user_id\` int,
        \`uploaded_by_nome\` varchar(200),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`compra_documentos_compra_tipo_uq\` (\`compra_id\`, \`tipo\`),
        INDEX \`compra_documentos_compra_idx\` (\`compra_id\`),
        INDEX \`compra_documentos_user_idx\` (\`user_id\`)
      )
    `);

    if (await tableExists(pool, "compras")) {
      await ensureColumn(pool, "compras", "fazenda_id", "int");
      await ensureColumn(pool, "compras", "fornecedor_id", "int");
      await ensureColumn(pool, "compras", "referencia", "varchar(120)");
      await ensureColumn(pool, "compras", "forma_precificacao", "enum('kg','cabeca')");
      await ensureColumn(pool, "compras", "preco_unitario", "decimal(12,2)");
      await ensureColumn(pool, "compras", "valor_animais", "decimal(12,2)");
      await ensureColumn(pool, "compras", "frete", "decimal(12,2)");
      await ensureColumn(pool, "compras", "outros_custos", "decimal(12,2)");
      await ensureColumn(pool, "compras", "custo_total", "decimal(12,2)");
      await ensureColumn(pool, "compras", "peso_total", "decimal(10,2)");
      await ensureColumn(pool, "compras", "lote_destino_id", "int");
      await ensureColumn(pool, "compras", "pasto_destino_id", "int");
      await ensureColumn(
        pool,
        "compras",
        "modo_identificacao",
        "enum('nao_identificados','individuais')",
      );
      await ensureColumn(pool, "compras", "updated_at", "timestamp NULL");
      await ensureColumn(pool, "compras", "cancelado_em", "timestamp NULL");
      await ensureColumn(pool, "compras", "cancelado_por_user_id", "int");
      await ensureColumn(pool, "compras", "cancelado_por_nome", "varchar(200)");
      await ensureColumn(pool, "compras", "motivo_cancelamento", "varchar(255)");

      if (!(await columnHasIndex(pool, "compras", "user_id"))) {
        await pool.query("CREATE INDEX `compras_user_idx` ON `compras` (`user_id`)");
        console.log("[schema] Índice adicionado: compras.compras_user_idx");
      }
      if (!(await indexExists(pool, "compras", "compras_fazenda_idx"))) {
        await pool.query("CREATE INDEX `compras_fazenda_idx` ON `compras` (`fazenda_id`)");
        console.log("[schema] Índice adicionado: compras.compras_fazenda_idx");
      }
      if (!(await indexExists(pool, "compras", "compras_fornecedor_idx"))) {
        await pool.query("CREATE INDEX `compras_fornecedor_idx` ON `compras` (`fornecedor_id`)");
        console.log("[schema] Índice adicionado: compras.compras_fornecedor_idx");
      }
    }

    await pool.query(`
      CREATE TABLE IF NOT EXISTS \`compra_grupos\` (
        \`id\` int AUTO_INCREMENT NOT NULL,
        \`user_id\` int NOT NULL,
        \`compra_id\` int NOT NULL,
        \`categoria\` varchar(50) NOT NULL,
        \`sexo\` enum('macho','femea') NOT NULL,
        \`quantidade\` int NOT NULL,
        \`peso_total\` decimal(10,2),
        \`preco_unitario\` decimal(12,2),
        \`created_at\` timestamp DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY(\`id\`),
        INDEX \`compra_grupos_compra_idx\` (\`compra_id\`),
        INDEX \`compra_grupos_user_idx\` (\`user_id\`)
      )
    `);
    if (await tableExists(pool, "compra_grupos")) {
      await ensureColumn(pool, "compra_grupos", "preco_unitario", "decimal(12,2) NULL");
    }
    if (
      (await tableExists(pool, "compra_grupos")) &&
      (await tableExists(pool, "compras")) &&
      !(await foreignKeyExists(pool, "compra_grupos", "compra_grupos_compra_fk"))
    ) {
      await pool.query(`
        ALTER TABLE \`compra_grupos\`
          ADD CONSTRAINT \`compra_grupos_compra_fk\`
          FOREIGN KEY (\`compra_id\`) REFERENCES \`compras\` (\`id\`)
          ON DELETE RESTRICT
          ON UPDATE RESTRICT
      `);
      console.log("[schema] FK adicionada: compra_grupos.compra_grupos_compra_fk");
    }

    if (await tableExists(pool, "animais")) {
      await ensureColumn(pool, "animais", "compraId", "int");
      await ensureColumn(pool, "animais", "compraGrupoId", "int");
      if (!(await indexExists(pool, "animais", "animais_compra_idx"))) {
        await pool.query("CREATE INDEX `animais_compra_idx` ON `animais` (`compraId`)");
        console.log("[schema] Índice adicionado: animais.animais_compra_idx");
      }
      if (!(await indexExists(pool, "animais", "animais_compra_grupo_idx"))) {
        await pool.query("CREATE INDEX `animais_compra_grupo_idx` ON `animais` (`compraGrupoId`)");
        console.log("[schema] Índice adicionado: animais.animais_compra_grupo_idx");
      }
    }

    await pool.query(`
      CREATE TABLE IF NOT EXISTS \`compra_recebimentos\` (
        \`id\` int AUTO_INCREMENT NOT NULL,
        \`user_id\` int NOT NULL,
        \`compra_id\` int NOT NULL,
        \`compra_grupo_id\` int NOT NULL,
        \`animal_id\` int NOT NULL,
        \`brinco_visual\` varchar(50) NOT NULL,
        \`rfid\` varchar(80) NULL,
        \`sexo\` enum('macho','femea') NOT NULL,
        \`categoria\` varchar(50) NOT NULL,
        \`peso_recebimento\` decimal(8,2) NULL,
        \`lote_destino_id\` int NULL,
        \`pasto_destino_id\` int NULL,
        \`status\` enum('confirmado','estornado') NOT NULL DEFAULT 'confirmado',
        \`recebido_em\` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
        \`recebido_por_user_id\` int NOT NULL,
        \`motivo_estorno\` varchar(80) NULL,
        \`observacao_estorno\` text NULL,
        \`estornado_por_user_id\` int NULL,
        \`estornado_em\` timestamp NULL,
        \`created_at\` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
        \`updated_at\` timestamp NULL DEFAULT NULL,
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`compra_recebimentos_animal_uq\` (\`animal_id\`),
        INDEX \`compra_recebimentos_user_idx\` (\`user_id\`),
        INDEX \`compra_recebimentos_compra_idx\` (\`compra_id\`),
        INDEX \`compra_recebimentos_grupo_idx\` (\`compra_grupo_id\`)
      )
    `);
    if (
      (await tableExists(pool, "compra_recebimentos")) &&
      (await tableExists(pool, "compras")) &&
      !(await foreignKeyExists(pool, "compra_recebimentos", "compra_recebimentos_compra_fk"))
    ) {
      await pool.query(`
        ALTER TABLE \`compra_recebimentos\`
          ADD CONSTRAINT \`compra_recebimentos_compra_fk\`
          FOREIGN KEY (\`compra_id\`) REFERENCES \`compras\` (\`id\`)
          ON DELETE RESTRICT
          ON UPDATE RESTRICT
      `);
      console.log("[schema] FK adicionada: compra_recebimentos.compra_recebimentos_compra_fk");
    }
    if (
      (await tableExists(pool, "compra_recebimentos")) &&
      (await tableExists(pool, "compra_grupos")) &&
      !(await foreignKeyExists(pool, "compra_recebimentos", "compra_recebimentos_grupo_fk"))
    ) {
      await pool.query(`
        ALTER TABLE \`compra_recebimentos\`
          ADD CONSTRAINT \`compra_recebimentos_grupo_fk\`
          FOREIGN KEY (\`compra_grupo_id\`) REFERENCES \`compra_grupos\` (\`id\`)
          ON DELETE RESTRICT
          ON UPDATE RESTRICT
      `);
      console.log("[schema] FK adicionada: compra_recebimentos.compra_recebimentos_grupo_fk");
    }

    if (await tableExists(pool, "pesagens")) {
      await ensureColumn(pool, "pesagens", "compraRecebimentoId", "int");
      if (!(await indexExists(pool, "pesagens", "pesagens_compra_recebimento_idx"))) {
        await pool.query(
          "CREATE INDEX `pesagens_compra_recebimento_idx` ON `pesagens` (`compraRecebimentoId`)",
        );
        console.log("[schema] Índice adicionado: pesagens.pesagens_compra_recebimento_idx");
      }
      if (
        (await tableExists(pool, "compra_recebimentos")) &&
        !(await foreignKeyExists(pool, "pesagens", "pesagens_compra_recebimento_fk"))
      ) {
        await pool.query(`
          ALTER TABLE \`pesagens\`
            ADD CONSTRAINT \`pesagens_compra_recebimento_fk\`
            FOREIGN KEY (\`compraRecebimentoId\`) REFERENCES \`compra_recebimentos\` (\`id\`)
            ON DELETE RESTRICT
            ON UPDATE RESTRICT
        `);
        console.log("[schema] FK adicionada: pesagens.pesagens_compra_recebimento_fk");
      }
    }

    if (await tableExists(pool, "animal_lote_movimentacoes")) {
      await ensureColumn(pool, "animal_lote_movimentacoes", "compraRecebimentoId", "int");
      if (!(await indexExists(pool, "animal_lote_movimentacoes", "animal_lote_mov_compra_recebimento_idx"))) {
        await pool.query(
          "CREATE INDEX `animal_lote_mov_compra_recebimento_idx` ON `animal_lote_movimentacoes` (`compraRecebimentoId`)",
        );
        console.log("[schema] Índice adicionado: animal_lote_movimentacoes.animal_lote_mov_compra_recebimento_idx");
      }
      if (
        (await tableExists(pool, "compra_recebimentos")) &&
        !(await foreignKeyExists(pool, "animal_lote_movimentacoes", "animal_lote_mov_compra_recebimento_fk"))
      ) {
        await pool.query(`
          ALTER TABLE \`animal_lote_movimentacoes\`
            ADD CONSTRAINT \`animal_lote_mov_compra_recebimento_fk\`
            FOREIGN KEY (\`compraRecebimentoId\`) REFERENCES \`compra_recebimentos\` (\`id\`)
            ON DELETE RESTRICT
            ON UPDATE RESTRICT
        `);
        console.log("[schema] FK adicionada: animal_lote_movimentacoes.animal_lote_mov_compra_recebimento_fk");
      }
    }

    if (await tableExists(pool, "compra_recebimentos")) {
      await ensureColumn(pool, "compra_recebimentos", "motivo_estorno", "varchar(80) NULL");
      await ensureColumn(pool, "compra_recebimentos", "observacao_estorno", "text NULL");
      await ensureColumn(pool, "compra_recebimentos", "estornado_por_user_id", "int NULL");
      await ensureColumn(pool, "compra_recebimentos", "estornado_em", "timestamp NULL");
    }

    await pool.query(`
      CREATE TABLE IF NOT EXISTS \`nutricao_dietas\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`userId\` int NOT NULL,
        \`fazendaId\` int NOT NULL,
        \`nome\` varchar(100) NOT NULL,
        \`descricao\` text,
        \`tipo\` varchar(40) NOT NULL,
        \`categoriaAnimal\` varchar(50),
        \`objetivo\` varchar(40),
        \`formaUso\` varchar(30),
        \`status\` varchar(20) NOT NULL DEFAULT 'ativa',
        \`dataInicio\` date,
        \`dataFim\` date,
        \`baseQuantidade\` decimal(12,3) NOT NULL,
        \`baseUnidade\` varchar(8) NOT NULL DEFAULT 'kg',
        \`createdAt\` timestamp DEFAULT CURRENT_TIMESTAMP,
        \`updatedAt\` timestamp DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`),
        KEY \`nutricao_dietas_user_fazenda_idx\` (\`userId\`, \`fazendaId\`),
        KEY \`nutricao_dietas_fazenda_idx\` (\`fazendaId\`)
      )
    `);
    if (await tableExists(pool, "nutricao_dietas")) {
      await ensureColumn(pool, "nutricao_dietas", "formaUso", "varchar(30) NULL");
    }

    await pool.query(`
      CREATE TABLE IF NOT EXISTS \`nutricao_dieta_ingredientes\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`dietaId\` int NOT NULL,
        \`produtoId\` int NOT NULL,
        \`quantidade\` decimal(12,3) NOT NULL,
        \`ordem\` int NOT NULL DEFAULT 0,
        \`createdAt\` timestamp DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`nutricao_dieta_ingredientes_dieta_produto_unq\` (\`dietaId\`, \`produtoId\`),
        KEY \`nutricao_dieta_ingredientes_dieta_idx\` (\`dietaId\`),
        KEY \`nutricao_dieta_ingredientes_produto_idx\` (\`produtoId\`)
      )
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS \`nutricao_planejamentos\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`userId\` int NOT NULL,
        \`fazendaId\` int NOT NULL,
        \`loteId\` int NOT NULL,
        \`tipoOrigem\` varchar(20) NOT NULL,
        \`produtoId\` int DEFAULT NULL,
        \`dietaId\` int DEFAULT NULL,
        \`modalidadeMeta\` varchar(20) NOT NULL,
        \`valorMeta\` decimal(12,4) DEFAULT NULL,
        \`frequencia\` varchar(30) NOT NULL,
        \`tratosPorDia\` int DEFAULT NULL,
        \`frequenciaIntervaloDias\` int DEFAULT NULL,
        \`frequenciaDiasSemana\` varchar(20) DEFAULT NULL,
        \`nome\` varchar(100) DEFAULT NULL,
        \`observacoes\` text,
        \`dataInicio\` date NOT NULL,
        \`dataFim\` date DEFAULT NULL,
        \`status\` varchar(20) NOT NULL DEFAULT 'ativo',
        \`createdAt\` timestamp DEFAULT CURRENT_TIMESTAMP,
        \`updatedAt\` timestamp DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`),
        KEY \`nutricao_planejamentos_user_fazenda_idx\` (\`userId\`, \`fazendaId\`),
        KEY \`nutricao_planejamentos_lote_idx\` (\`loteId\`),
        KEY \`nutricao_planejamentos_produto_idx\` (\`produtoId\`),
        KEY \`nutricao_planejamentos_dieta_idx\` (\`dietaId\`)
      )
    `);

    if (await tableExists(pool, "estoque_movimentacoes")) {
      await ensureColumn(pool, "estoque_movimentacoes", "nutricao_fornecimento_id", "int NULL");
    }

    await pool.query(`
      CREATE TABLE IF NOT EXISTS \`nutricao_fornecimentos\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`userId\` int NOT NULL,
        \`fazendaId\` int NOT NULL,
        \`loteId\` int NOT NULL,
        \`planejamentoId\` int DEFAULT NULL,
        \`tipoOrigem\` varchar(20) NOT NULL,
        \`produtoId\` int DEFAULT NULL,
        \`dietaId\` int DEFAULT NULL,
        \`origemOperacional\` varchar(20) NOT NULL DEFAULT 'direta',
        \`data\` date NOT NULL,
        \`hora\` varchar(5) DEFAULT NULL,
        \`quantidadeFornecidaKg\` decimal(12,3) NOT NULL,
        \`populacaoSnapshot\` int NOT NULL DEFAULT 0,
        \`origemNomeSnapshot\` varchar(120) DEFAULT NULL,
        \`custoUnitarioSnapshot\` decimal(12,4) DEFAULT NULL,
        \`custoTotalSnapshot\` decimal(12,2) DEFAULT NULL,
        \`custoPorKgSnapshot\` decimal(12,4) DEFAULT NULL,
        \`custoCompleto\` tinyint(1) NOT NULL DEFAULT 0,
        \`planejamentoMetaSnapshot\` varchar(80) DEFAULT NULL,
        \`planejamentoModalidadeSnapshot\` varchar(20) DEFAULT NULL,
        \`planejamentoNecessidadeKgSnapshot\` decimal(12,3) DEFAULT NULL,
        \`observacoes\` text,
        \`status\` varchar(20) NOT NULL DEFAULT 'confirmado',
        \`motivoEstorno\` varchar(255) DEFAULT NULL,
        \`observacaoEstorno\` text,
        \`estornadoPorUserId\` int DEFAULT NULL,
        \`estornadoEm\` timestamp NULL DEFAULT NULL,
        \`createdAt\` timestamp DEFAULT CURRENT_TIMESTAMP,
        \`updatedAt\` timestamp DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`),
        KEY \`nutricao_fornecimentos_user_fazenda_idx\` (\`userId\`, \`fazendaId\`),
        KEY \`nutricao_fornecimentos_lote_idx\` (\`loteId\`),
        KEY \`nutricao_fornecimentos_data_idx\` (\`data\`),
        KEY \`nutricao_fornecimentos_planejamento_idx\` (\`planejamentoId\`)
      )
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS \`nutricao_fornecimento_ingredientes\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`fornecimentoId\` int NOT NULL,
        \`produtoId\` int NOT NULL,
        \`produtoNomeSnapshot\` varchar(120) DEFAULT NULL,
        \`quantidadeKg\` decimal(12,3) NOT NULL,
        \`quantidadeUnidade\` decimal(12,3) NOT NULL,
        \`unidadeSnapshot\` varchar(20) DEFAULT NULL,
        \`proporcaoSnapshot\` decimal(8,4) DEFAULT NULL,
        \`custoUnitarioSnapshot\` decimal(12,4) DEFAULT NULL,
        \`custoTotalSnapshot\` decimal(12,2) DEFAULT NULL,
        \`custoConhecido\` tinyint(1) NOT NULL DEFAULT 0,
        \`ordem\` int NOT NULL DEFAULT 0,
        \`createdAt\` timestamp DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`),
        KEY \`nutricao_fornecimento_ings_forn_idx\` (\`fornecimentoId\`),
        KEY \`nutricao_fornecimento_ings_produto_idx\` (\`produtoId\`)
      )
    `);

    if (await tableExists(pool, "nutricao_fornecimentos")) {
      await ensureColumn(pool, "nutricao_fornecimentos", "cochoId", "int NULL");
      await ensureColumn(pool, "nutricao_fornecimentos", "cochoNomeSnapshot", "varchar(160) NULL");
    }

    await pool.query(`
      CREATE TABLE IF NOT EXISTS \`nutricao_cochos\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`userId\` int NOT NULL,
        \`fazendaId\` int NOT NULL,
        \`nome\` varchar(100) NOT NULL,
        \`codigo\` varchar(30) DEFAULT NULL,
        \`tipo\` varchar(30) NOT NULL,
        \`pastoId\` int DEFAULT NULL,
        \`localizacaoDescricao\` varchar(200) DEFAULT NULL,
        \`comprimentoMetros\` decimal(10,2) DEFAULT NULL,
        \`larguraMetros\` decimal(10,2) DEFAULT NULL,
        \`capacidadeKg\` decimal(12,3) DEFAULT NULL,
        \`ladosAcesso\` int DEFAULT NULL,
        \`coberto\` tinyint(1) NOT NULL DEFAULT 0,
        \`observacoes\` text,
        \`status\` varchar(20) NOT NULL DEFAULT 'ativo',
        \`createdAt\` timestamp DEFAULT CURRENT_TIMESTAMP,
        \`updatedAt\` timestamp DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`),
        KEY \`nutricao_cochos_user_fazenda_idx\` (\`userId\`, \`fazendaId\`),
        KEY \`nutricao_cochos_pasto_idx\` (\`pastoId\`),
        KEY \`nutricao_cochos_codigo_idx\` (\`fazendaId\`, \`codigo\`)
      )
    `);

    if (await tableExists(pool, "estoque_movimentacoes")) {
      await ensureColumn(pool, "estoque_movimentacoes", "nutricao_batida_id", "int NULL");
    }

    if (await tableExists(pool, "nutricao_fornecimentos")) {
      await ensureColumn(pool, "nutricao_fornecimentos", "batidaId", "int NULL");
    }

    await pool.query(`
      CREATE TABLE IF NOT EXISTS \`nutricao_batidas\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`userId\` int NOT NULL,
        \`fazendaId\` int NOT NULL,
        \`dietaId\` int NOT NULL,
        \`data\` date NOT NULL,
        \`hora\` varchar(5) DEFAULT NULL,
        \`quantidadePreparadaKg\` decimal(12,3) NOT NULL,
        \`dietaNomeSnapshot\` varchar(120) DEFAULT NULL,
        \`custoTotalSnapshot\` decimal(12,2) DEFAULT NULL,
        \`custoKgSnapshot\` decimal(12,4) DEFAULT NULL,
        \`custoCompleto\` tinyint(1) NOT NULL DEFAULT 0,
        \`observacoes\` text,
        \`status\` varchar(20) NOT NULL DEFAULT 'confirmado',
        \`motivoEstorno\` varchar(255) DEFAULT NULL,
        \`observacaoEstorno\` text,
        \`estornadoPorUserId\` int DEFAULT NULL,
        \`estornadoEm\` timestamp NULL DEFAULT NULL,
        \`createdAt\` timestamp DEFAULT CURRENT_TIMESTAMP,
        \`updatedAt\` timestamp DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`),
        KEY \`nutricao_batidas_user_fazenda_idx\` (\`userId\`, \`fazendaId\`),
        KEY \`nutricao_batidas_dieta_idx\` (\`dietaId\`),
        KEY \`nutricao_batidas_data_idx\` (\`data\`)
      )
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS \`nutricao_batida_ingredientes\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`batidaId\` int NOT NULL,
        \`produtoId\` int NOT NULL,
        \`produtoNomeSnapshot\` varchar(120) DEFAULT NULL,
        \`proporcaoSnapshot\` decimal(8,4) DEFAULT NULL,
        \`quantidadeKg\` decimal(12,3) NOT NULL,
        \`quantidadeUnidade\` decimal(12,3) NOT NULL,
        \`unidadeSnapshot\` varchar(20) DEFAULT NULL,
        \`custoUnitarioSnapshot\` decimal(12,4) DEFAULT NULL,
        \`custoTotalSnapshot\` decimal(12,2) DEFAULT NULL,
        \`custoConhecido\` tinyint(1) NOT NULL DEFAULT 0,
        \`ordem\` int NOT NULL DEFAULT 0,
        \`createdAt\` timestamp DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`),
        KEY \`nutricao_batida_ings_batida_idx\` (\`batidaId\`),
        KEY \`nutricao_batida_ings_produto_idx\` (\`produtoId\`)
      )
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS \`nutricao_cocho_leituras\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`userId\` int NOT NULL,
        \`fazendaId\` int NOT NULL,
        \`cochoId\` int NOT NULL,
        \`loteId\` int DEFAULT NULL,
        \`fornecimentoId\` int DEFAULT NULL,
        \`data\` date NOT NULL,
        \`hora\` varchar(5) DEFAULT NULL,
        \`sobraKg\` decimal(12,3) DEFAULT NULL,
        \`escore\` varchar(40) DEFAULT NULL,
        \`observacoes\` text,
        \`cochoNomeSnapshot\` varchar(160) DEFAULT NULL,
        \`loteNomeSnapshot\` varchar(120) DEFAULT NULL,
        \`alimentoNomeSnapshot\` varchar(120) DEFAULT NULL,
        \`status\` varchar(20) NOT NULL DEFAULT 'ativa',
        \`createdAt\` timestamp DEFAULT CURRENT_TIMESTAMP,
        \`updatedAt\` timestamp DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`),
        KEY \`nutricao_cocho_leituras_user_fazenda_idx\` (\`userId\`, \`fazendaId\`),
        KEY \`nutricao_cocho_leituras_cocho_idx\` (\`cochoId\`),
        KEY \`nutricao_cocho_leituras_lote_idx\` (\`loteId\`),
        KEY \`nutricao_cocho_leituras_forn_idx\` (\`fornecimentoId\`),
        KEY \`nutricao_cocho_leituras_data_idx\` (\`data\`)
      )
    `);

    await ensureFinanceiroNucleoSchema(pool);
  } catch (err) {
    console.error("[schema] Falha ao garantir schema:", err);
    throw err;
  } finally {
    await pool.end();
  }
}
