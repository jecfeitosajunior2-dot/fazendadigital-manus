import { mysqlTable, int, varchar, text, decimal, date, timestamp, boolean, mysqlEnum, uniqueIndex, index, primaryKey } from "drizzle-orm/mysql-core";

// Users table
export const users = mysqlTable("users", {
  id: int("id").primaryKey().autoincrement(),
  openId: varchar("openId", { length: 255 }).notNull().unique(),
  name: varchar("name", { length: 255 }).notNull(),
  email: varchar("email", { length: 255 }),
  loginMethod: varchar("loginMethod", { length: 50 }).default("local"),
  passwordHash: varchar("passwordHash", { length: 255 }),
  role: mysqlEnum("role", ["admin", "user"]).default("user"),
  papel: mysqlEnum("papel", ["principal", "secundario", "comum"]).notNull().default("comum"),
  titularUserId: int("titularUserId"),
  situacao: mysqlEnum("situacao", ["convidado", "ativo", "inativo"]).notNull().default("ativo"),
  sessionVersion: int("sessionVersion").notNull().default(0),
  inativadoEm: timestamp("inativadoEm"),
  inativadoPorUserId: int("inativadoPorUserId"),
  createdAt: timestamp("createdAt").defaultNow(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow(),
  lastSignedIn: timestamp("lastSignedIn"),
}, (table) => ({
  emailUq: uniqueIndex("users_email_uq").on(table.email),
  /** Par usado pela permissão efetiva. Não muda papel nem titular. */
  idTitularUq: uniqueIndex("users_id_titular_uq").on(table.id, table.titularUserId),
}));

/** Autorização explícita de fazenda. O principal não depende desta tabela. */
export const usuarioFazendas = mysqlTable("usuario_fazendas", {
  id: int("id").primaryKey().autoincrement(),
  userId: int("userId").notNull(),
  fazendaId: int("fazendaId").notNull(),
  concedidoPorUserId: int("concedidoPorUserId").notNull(),
  concedidoEm: timestamp("concedidoEm").defaultNow().notNull(),
}, (table) => ({
  usuarioFazendaUq: uniqueIndex("usuario_fazendas_usuario_fazenda_uq").on(table.userId, table.fazendaId),
  userIdx: index("usuario_fazendas_user_idx").on(table.userId),
  fazendaIdx: index("usuario_fazendas_fazenda_idx").on(table.fazendaId),
}));

/** Histórico de atividades. Somente inclusão. Não apaga o rastro quando o usuário é inativado. */
export const auditoriaEventos = mysqlTable("auditoria_eventos", {
  id: int("id").primaryKey().autoincrement(),
  executorUserId: int("executorUserId").notNull(),
  executorNome: varchar("executorNome", { length: 255 }).notNull(),
  titularUserId: int("titularUserId").notNull(),
  fazendaId: int("fazendaId"),
  modulo: varchar("modulo", { length: 80 }).notNull(),
  operacao: varchar("operacao", { length: 80 }).notNull(),
  registroTipo: varchar("registroTipo", { length: 80 }),
  registroId: int("registroId"),
  dadosAnteriores: text("dadosAnteriores"),
  dadosPosteriores: text("dadosPosteriores"),
  criadoEm: timestamp("criadoEm").defaultNow().notNull(),
}, (table) => ({
  titularCriadoIdx: index("auditoria_eventos_titular_criado_idx").on(table.titularUserId, table.criadoEm),
  fazendaCriadoIdx: index("auditoria_eventos_fazenda_criado_idx").on(table.fazendaId, table.criadoEm),
  executorIdx: index("auditoria_eventos_executor_idx").on(table.executorUserId),
  moduloCriadoIdx: index("auditoria_eventos_modulo_criado_idx").on(table.modulo, table.criadoEm),
}));

/**
 * Modelo de permissões de uma conta. Não autoriza sozinho.
 * A permissão efetiva fica em usuario_permissoes.
 */
export const perfisAcesso = mysqlTable("perfis_acesso", {
  id: int("id").primaryKey().autoincrement(),
  titularUserId: int("titularUserId").notNull(),
  nome: varchar("nome", { length: 80 }).notNull(),
  descricao: varchar("descricao", { length: 255 }),
  situacao: mysqlEnum("situacao", ["ativo", "inativo"]).notNull().default("ativo"),
  criadoPorUserId: int("criadoPorUserId").notNull(),
  criadoEm: timestamp("criadoEm").defaultNow().notNull(),
  atualizadoEm: timestamp("atualizadoEm").defaultNow().notNull().onUpdateNow(),
}, (table) => ({
  titularNomeUq: uniqueIndex("perfis_acesso_titular_nome_uq").on(table.titularUserId, table.nome),
  idTitularUq: uniqueIndex("perfis_acesso_id_titular_uq").on(table.id, table.titularUserId),
  criadoPorIdx: index("perfis_acesso_criado_por_idx").on(table.criadoPorUserId),
}));

/** Operações do modelo. O identificador vem do catálogo, não do nome da tela. */
export const perfilPermissoes = mysqlTable("perfil_permissoes", {
  id: int("id").primaryKey().autoincrement(),
  perfilId: int("perfilId").notNull(),
  permissao: varchar("permissao", { length: 80 }).notNull(),
  criadoEm: timestamp("criadoEm").defaultNow().notNull(),
}, (table) => ({
  perfilPermissaoUq: uniqueIndex("perfil_permissoes_perfil_permissao_uq").on(table.perfilId, table.permissao),
}));

/**
 * Permissão efetiva do usuário. origemPerfilId é só a lembrança de onde veio a cópia.
 * Editar o perfil depois não muda esta linha.
 */
export const usuarioPermissoes = mysqlTable("usuario_permissoes", {
  id: int("id").primaryKey().autoincrement(),
  userId: int("userId").notNull(),
  titularUserId: int("titularUserId").notNull(),
  permissao: varchar("permissao", { length: 80 }).notNull(),
  concedidoPorUserId: int("concedidoPorUserId").notNull(),
  origemPerfilId: int("origemPerfilId"),
  concedidoEm: timestamp("concedidoEm").defaultNow().notNull(),
}, (table) => ({
  usuarioPermissaoUq: uniqueIndex("usuario_permissoes_usuario_permissao_uq").on(table.userId, table.permissao),
  usuarioTitularIdx: index("usuario_permissoes_usuario_titular_idx").on(table.userId, table.titularUserId),
  origemTitularIdx: index("usuario_permissoes_origem_titular_idx").on(table.origemPerfilId, table.titularUserId),
  concedidoIdx: index("usuario_permissoes_concedido_idx").on(table.concedidoPorUserId),
  titularIdx: index("usuario_permissoes_titular_idx").on(table.titularUserId),
}));

// Fazendas table
export const fazendas = mysqlTable("fazendas", {
  id: int("id").primaryKey().autoincrement(),
  userId: int("userId").notNull(),
  nome: varchar("nome", { length: 200 }).notNull(),
  sigla: varchar("sigla", { length: 20 }),
  cidade: varchar("cidade", { length: 100 }),
  estado: varchar("estado", { length: 2 }),
  pais: varchar("pais", { length: 50 }).default("Brasil"),
  unidadeArea: varchar("unidadeArea", { length: 30 }).default("Hectare"),
  area: decimal("area", { precision: 10, scale: 2 }),
  areaReserva: decimal("areaReserva", { precision: 10, scale: 2 }),
  areaLiquida: decimal("areaLiquida", { precision: 10, scale: 2 }),
  endereco: varchar("endereco", { length: 300 }),
  cep: varchar("cep", { length: 10 }),
  telefone: varchar("telefone", { length: 20 }),
  responsavel: varchar("responsavel", { length: 200 }),
  atividadePrincipal: varchar("atividadePrincipal", { length: 50 }),
  atividadeCria: boolean("atividadeCria").default(false),
  atividadeRecria: boolean("atividadeRecria").default(false),
  atividadeEngorda: boolean("atividadeEngorda").default(false),
  atividadeConfinamento: boolean("atividadeConfinamento").default(false),
  atividadeLeite: boolean("atividadeLeite").default(false),
  atividadeAgricultura: boolean("atividadeAgricultura").default(false),
  atividadeOutros: boolean("atividadeOutros").default(false),
  quantidadeAnimais: int("quantidadeAnimais"),
  cpfCnpj: varchar("cpfCnpj", { length: 20 }),
  inscricaoEstadual: varchar("inscricaoEstadual", { length: 50 }),
  registroIncra: varchar("registroIncra", { length: 50 }),
  nirf: varchar("nirf", { length: 50 }),
  numeroCar: varchar("numeroCar", { length: 80 }),
  matriculaImovel: varchar("matriculaImovel", { length: 80 }),
  matriculasImovel: text("matriculasImovel"),
  tipoPosse: varchar("tipoPosse", { length: 50 }),
  possuiSisbov: boolean("possuiSisbov"),
  razaoSocial: varchar("razaoSocial", { length: 200 }),
  latitude: varchar("latitude", { length: 30 }),
  longitude: varchar("longitude", { length: 30 }),
  distanciaMunicipio: decimal("distanciaMunicipio", { precision: 10, scale: 2 }),
  valorHectare: decimal("valorHectare", { precision: 12, scale: 2 }),
  fonteEnergia: varchar("fonteEnergia", { length: 80 }),
  fonteAgua: varchar("fonteAgua", { length: 80 }),
  responsavelOperacionalNome: varchar("responsavelOperacionalNome", { length: 200 }),
  responsavelOperacionalTelefone: varchar("responsavelOperacionalTelefone", { length: 40 }),
  responsavelOperacionalFuncao: varchar("responsavelOperacionalFuncao", { length: 80 }),
  melhoramentoGenetico: text("melhoramentoGenetico"),
  /** JSON — prazos DG e parâmetros do pipeline reprodutivo por fazenda. */
  configReproPipeline: text("configReproPipeline"),
  observacoes: text("observacoes"),
  createdAt: timestamp("createdAt").defaultNow(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow(),
});

// Animais table
export const animais = mysqlTable("animais", {
  id: int("id").primaryKey().autoincrement(),
  userId: int("userId").notNull(),
  brinco: varchar("brinco", { length: 50 }),
  brincoEletronico: varchar("brincoEletronico", { length: 80 }),
  nome: varchar("nome", { length: 100 }),
  raca: varchar("raca", { length: 100 }),
  sexo: mysqlEnum("sexo", ["macho", "femea"]).notNull(),
  dataNascimento: date("dataNascimento", { mode: "string" }),
  pesoAtual: decimal("pesoAtual", { precision: 8, scale: 2 }),
  status: mysqlEnum("status", ["ativo", "vendido", "morto", "transferido"]).default("ativo"),
  loteId: int("loteId"),
  fazendaId: int("fazendaId"),
  pastoId: int("pastoId"),
  categoria: varchar("categoria", { length: 50 }),
  // Dados zootécnicos
  pelagem: varchar("pelagem", { length: 80 }),
  marca: varchar("marca", { length: 80 }),
  dataDesmama: date("dataDesmama", { mode: "string" }),
  /** true = castrado; false = não castrado (explícito); null = não informado. Sem default. */
  castrado: boolean("castrado"),
  // Entrada / aquisição
  dataEntrada: date("dataEntrada", { mode: "string" }),
  pesoEntrada: decimal("pesoEntrada", { precision: 8, scale: 2 }),
  produtorOrigem: varchar("produtorOrigem", { length: 200 }),
  precoKg: decimal("precoKg", { precision: 10, scale: 2 }),
  frete: decimal("frete", { precision: 10, scale: 2 }),
  /** Origem comercial. Null = animal legado / nascido na fazenda. Sem backfill. */
  compraId: int("compraId"),
  compraGrupoId: int("compraGrupoId"),
  // Rastreabilidade e registros oficiais
  sisbov: varchar("sisbov", { length: 50 }),
  dataRnd: date("dataRnd", { mode: "string" }),
  rgn: varchar("rgn", { length: 50 }),
  rgd: varchar("rgd", { length: 50 }),
  rastreadoNascimento: boolean("rastreadoNascimento").default(false),
  // Genealogia
  /** Referência estruturada à mãe (fonte principal para novos nascimentos). */
  maeId: int("maeId"),
  /** Referência estruturada ao pai interno, quando conhecido. */
  paiId: int("paiId"),
  /** Legado — texto livre; não usar como fonte principal em novos cadastros. */
  pai: varchar("pai", { length: 200 }),
  /** Legado — texto livre; não usar como fonte principal em novos cadastros. */
  mae: varchar("mae", { length: 200 }),
  observacoes: text("observacoes"),
  fotoUrl: text("fotoUrl"),
  createdAt: timestamp("createdAt").defaultNow(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow(),
});

// Evento operacional de saída definitiva do rebanho gerenciado.
export const animalBaixas = mysqlTable("animal_baixas", {
  id: int("id").primaryKey().autoincrement(),
  userId: int("userId").notNull(),
  animalId: int("animalId").notNull(),
  fazendaId: int("fazendaId").notNull(),
  tipo: mysqlEnum("tipo", ["venda", "morte", "transferencia"]).notNull(),
  dataBaixa: date("dataBaixa", { mode: "string" }).notNull(),
  /** Venda: comprador/destino. Transferência: destino externo. */
  destino: varchar("destino", { length: 255 }),
  /** Morte: causa estruturada (doenca, outro:texto, …) ou texto legado. */
  motivo: varchar("motivo", { length: 255 }),
  observacoes: text("observacoes"),
  usuarioNome: varchar("usuarioNome", { length: 200 }),
  createdAt: timestamp("createdAt").defaultNow(),
  /** Vínculo estrutural com a venda comercial. Null em morte/transferência. */
  vendaId: int("vendaId"),
  /** ativa | estornada — uma baixa ativa por animal (índice funcional no MySQL). */
  status: mysqlEnum("status", ["ativa", "estornada"]).default("ativa").notNull(),
}, table => ({
  vendaIdx: index("animal_baixas_venda_idx").on(table.vendaId),
  animalStatusIdx: index("animal_baixas_animal_status_idx").on(table.animalId, table.status),
}));

// Pastos (subdivisões/piquetes por fazenda)
export const pastos = mysqlTable("pastos", {
  id: int("id").primaryKey().autoincrement(),
  userId: int("userId").notNull(),
  fazendaId: int("fazendaId").notNull(),
  nome: varchar("nome", { length: 100 }).notNull(),
  sigla: varchar("sigla", { length: 20 }),
  tipo: varchar("tipo", { length: 80 }).default("Pasto"),
  tipoPastagem: varchar("tipoPastagem", { length: 80 }),
  area: decimal("area", { precision: 10, scale: 2 }),
  incluirArea: boolean("incluirArea").default(true),
  capacidade: int("capacidade"),
  status: mysqlEnum("status", ["ativo", "descanso", "vazio", "reforma", "interditado", "reserva", "sem_uso"]).default("ativo"),
  coordenadas: text("coordenadas"),
  observacoes: text("observacoes"),
  createdAt: timestamp("createdAt").defaultNow(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow(),
});

// Lotes table
export const lotes = mysqlTable("lotes", {
  id: int("id").primaryKey().autoincrement(),
  userId: int("userId").notNull(),
  nome: varchar("nome", { length: 100 }).notNull(),
  sigla: varchar("sigla", { length: 20 }),
  dataCriacao: date("dataCriacao", { mode: "string" }),
  descricao: text("descricao"),
  localizacao: varchar("localizacao", { length: 200 }),
  capacidade: int("capacidade"),
  fazendaId: int("fazendaId"),
  pastoAtualId: int("pastoAtualId"),
  dataEntradaPasto: date("dataEntradaPasto", { mode: "string" }),
  ativo: boolean("ativo").default(true),
  createdAt: timestamp("createdAt").defaultNow(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow(),
});

// Histórico de movimentação animal entre lotes
export const animalLoteMovimentacoes = mysqlTable("animal_lote_movimentacoes", {
  id: int("id").primaryKey().autoincrement(),
  userId: int("userId").notNull(),
  animalId: int("animalId").notNull(),
  /** Null quando o animal não tinha lote (origem = Sem lote). */
  loteOrigemId: int("loteOrigemId"),
  loteDestinoId: int("loteDestinoId").notNull(),
  pastoOrigemId: int("pastoOrigemId"),
  pastoDestinoId: int("pastoDestinoId"),
  /** Fazenda de destino da movimentação. */
  fazendaId: int("fazendaId"),
  /** Fazenda de origem — preenchida na transferência interna entre Fazendas. */
  fazendaOrigemId: int("fazendaOrigemId"),
  dataMovimentacao: date("dataMovimentacao", { mode: "string" }).notNull(),
  usuarioNome: varchar("usuarioNome", { length: 200 }),
  observacoes: text("observacoes"),
  createdAt: timestamp("createdAt").defaultNow(),
  /** Vínculo estrutural com o recebimento da Compra. Null = movimentação posterior ou legado. */
  compraRecebimentoId: int("compraRecebimentoId"),
}, table => ({
  compraRecebimentoIdx: index("animal_lote_mov_compra_recebimento_idx").on(table.compraRecebimentoId),
}));

// Histórico de movimentação lote ↔ pasto
export const lotePastoMovimentacoes = mysqlTable("lote_pasto_movimentacoes", {
  id: int("id").primaryKey().autoincrement(),
  userId: int("userId").notNull(),
  loteId: int("loteId").notNull(),
  pastoOrigemId: int("pastoOrigemId"),
  pastoDestinoId: int("pastoDestinoId"),
  dataEntrada: date("dataEntrada", { mode: "string" }).notNull(),
  dataSaida: date("dataSaida", { mode: "string" }),
  diasNoPasto: int("diasNoPasto"),
  qtdAnimais: int("qtdAnimais"),
  observacoes: text("observacoes"),
  createdAt: timestamp("createdAt").defaultNow(),
});

// Saude registros table
export const saudeRegistros = mysqlTable("saude_registros", {
  id: int("id").primaryKey().autoincrement(),
  userId: int("userId").notNull(),
  animalId: int("animalId").notNull(),
  tipo: varchar("tipo", { length: 50 }).notNull(),
  descricao: text("descricao"),
  medicamento: varchar("medicamento", { length: 200 }),
  dosagem: varchar("dosagem", { length: 100 }),
  viaAplicacao: varchar("viaAplicacao", { length: 80 }),
  /** Vínculo com estoque (Insumos) — padrão Manutenção. */
  estoqueId: int("estoqueId"),
  /** Quantidade baixada na unidade base do estoque. */
  quantidadeConsumo: decimal("quantidadeConsumo", { precision: 12, scale: 4 }),
  /** Custo médio unitário congelado no momento do manejo. */
  valorUnitario: decimal("valorUnitario", { precision: 10, scale: 2 }),
  veterinario: varchar("veterinario", { length: 200 }),
  /** Custo total congelado (quantidadeConsumo × valorUnitario). */
  custo: decimal("custo", { precision: 10, scale: 2 }),
  dataRegistro: date("dataRegistro", { mode: "string" }).notNull(),
  proximaData: date("proximaData", { mode: "string" }),
  observacoes: text("observacoes"),
  /** Movimentação oficial de estoque. NULL nos registros históricos. */
  estoqueMovimentacaoId: int("estoqueMovimentacaoId"),
  /** ativo | estornado */
  status: varchar("status", { length: 20 }).default("ativo"),
  estornadoEm: timestamp("estornadoEm"),
  motivoEstorno: text("motivoEstorno"),
  createdAt: timestamp("createdAt").defaultNow(),
});

// Reproducao registros table
export const reproducaoRegistros = mysqlTable("reproducao_registros", {
  id: int("id").primaryKey().autoincrement(),
  userId: int("userId").notNull(),
  femeaId: int("femeaId").notNull(),
  machoId: int("machoId"),
  tipo: varchar("tipo", { length: 50 }).notNull(),
  dataCobertura: date("dataCobertura").notNull(),
  dataPrevistoParto: date("dataPrevistoParto"),
  dataPartoReal: date("dataPartoReal"),
  resultado: varchar("resultado", { length: 50 }),
  filhotes: int("filhotes"),
  observacoes: text("observacoes"),
  createdAt: timestamp("createdAt").defaultNow(),
});

/**
 * Uma operação lógica de estação ou cobertura coletiva.
 * A chave pertence ao titular. O registro principal entra na mesma transação.
 * Sem chave estrangeira: o vínculo é preenchido depois do insert do touro
 * e não aponta para cópia. Lançamentos antigos não têm linha aqui.
 */
export const reproducaoOperacoes = mysqlTable("reproducao_operacoes", {
  id: int("id").primaryKey().autoincrement(),
  userId: int("userId").notNull(),
  chave: varchar("chave", { length: 64 }).notNull(),
  fazendaId: int("fazendaId").notNull(),
  executorUserId: int("executorUserId").notNull(),
  conteudoHash: varchar("conteudoHash", { length: 64 }).notNull(),
  registroPrincipalId: int("registroPrincipalId"),
  espelhosMatriz: int("espelhosMatriz").notNull().default(0),
  matrizesIgnoradas: int("matrizesIgnoradas").notNull().default(0),
  criadoEm: timestamp("criadoEm").defaultNow().notNull(),
}, (table) => ({
  titularChaveUq: uniqueIndex("reproducao_operacoes_titular_chave_uq").on(table.userId, table.chave),
}));

/** Vínculo relacional entre evento Parto e cada cria gerada (tabela de relação). */
export const partoCrias = mysqlTable("parto_crias", {
  id: int("id").primaryKey().autoincrement(),
  userId: int("userId").notNull(),
  partoRegistroId: int("partoRegistroId").notNull(),
  criaAnimalId: int("criaAnimalId").notNull(),
  ordem: int("ordem").notNull().default(1),
  createdAt: timestamp("createdAt").defaultNow(),
});

// Maquinas table
export const maquinas = mysqlTable("maquinas", {
  id: int("id").primaryKey().autoincrement(),
  userId: int("userId").notNull(),
  fazendaId: int("fazendaId"),
  nome: varchar("nome", { length: 100 }).notNull(),
  tipo: varchar("tipo", { length: 50 }),
  marca: varchar("marca", { length: 100 }),
  modelo: varchar("modelo", { length: 100 }),
  ano: int("ano"),
  anoAquisicao: int("anoAquisicao"),
  /** Data completa de aquisição (preferencial em relação a anoAquisicao). */
  dataAquisicao: date("dataAquisicao", { mode: "string" }),
  placa: varchar("placa", { length: 50 }),
  /** Leitura inicial (horímetro ou km), conforme tipoMedidor. */
  horimetro: varchar("horimetro", { length: 50 }),
  /** horimetro | quilometragem | sem_medidor */
  tipoMedidor: varchar("tipoMedidor", { length: 30 }),
  valor: decimal("valor", { precision: 12, scale: 2 }),
  vidaUtil: varchar("vidaUtil", { length: 50 }),
  dataDesativacao: date("dataDesativacao"),
  /** Condição de aquisição: novo | usado */
  estado: varchar("estado", { length: 20 }),
  status: mysqlEnum("status", ["ativo", "manutencao", "inativo"]).default("ativo"),
  imagem1: text("imagem1"),
  imagem2: text("imagem2"),
  imagem3: text("imagem3"),
  observacoes: text("observacoes"),
  createdAt: timestamp("createdAt").defaultNow(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow(),
});

// Abastecimentos table
export const abastecimentos = mysqlTable("abastecimentos", {
  id: int("id").primaryKey().autoincrement(),
  userId: int("userId").notNull(),
  maquinaId: int("maquinaId").notNull(),
  data: date("data", { mode: "string" }).notNull(),
  combustivel: mysqlEnum("combustivel", ["diesel", "gasolina", "etanol", "arla"]).notNull(),
  litros: decimal("litros", { precision: 8, scale: 2 }).notNull(),
  valorLitro: decimal("valorLitro", { precision: 8, scale: 3 }),
  valorTotal: decimal("valorTotal", { precision: 10, scale: 2 }),
  horimetro: varchar("horimetro", { length: 50 }),
  responsavel: varchar("responsavel", { length: 200 }),
  abastecidoNaFazenda: boolean("abastecidoNaFazenda").default(false),
  fazendaId: int("fazendaId"),
  /** Movimentação de saída gerada automaticamente (quando origem = estoque). */
  movimentacaoEstoqueId: int("movimentacaoEstoqueId"),
  /** registrado | estornado — estorno preserva o histórico e recompoe o estoque. */
  status: varchar("status", { length: 20 }).default("registrado"),
  /** Posto/distribuidora — compra externa (nome do cadastro em Pessoas). */
  fornecedor: varchar("fornecedor", { length: 200 }),
  observacoes: text("observacoes"),
  createdAt: timestamp("createdAt").defaultNow(),
});

// Manutencoes table
export const manutencoes = mysqlTable("manutencoes", {
  id: int("id").primaryKey().autoincrement(),
  userId: int("userId").notNull(),
  maquinaId: int("maquinaId").notNull(),
  tipo: varchar("tipo", { length: 50 }).notNull(),
  descricao: text("descricao"),
  data: date("data", { mode: "string" }).notNull(),
  custo: decimal("custo", { precision: 10, scale: 2 }),
  oficina: varchar("oficina", { length: 200 }),
  horimetro: varchar("horimetro", { length: 50 }),
  proximaManutencao: date("proximaManutencao", { mode: "string" }),
  status: varchar("status", { length: 50 }).default("agendada"),
  // Prestador de serviço (mão de obra externa)
  prestadorNome: varchar("prestadorNome", { length: 200 }),
  prestadorContato: varchar("prestadorContato", { length: 100 }),
  /** Pessoas.id do fornecedor. NULL = OS antiga ou interna (não inferir pelo nome). */
  prestadorPessoaId: int("prestadorPessoaId"),
  /** interna | externa. NULL = registro anterior à Fase 2 (não inferir). */
  tipoExecucao: varchar("tipoExecucao", { length: 20 }),
  valorMaoObra: decimal("valorMaoObra", { precision: 10, scale: 2 }).default("0"),
  // Totais consolidados
  valorPecas: decimal("valorPecas", { precision: 10, scale: 2 }).default("0"),
  /** Peças fornecidas pela oficina. NULL = registro anterior à Fase 2. */
  valorPecasOficina: decimal("valorPecasOficina", { precision: 10, scale: 2 }),
  /** Peças da oficina + mão de obra. NULL = registro anterior à Fase 2. */
  valorCobradoOficina: decimal("valorCobradoOficina", { precision: 10, scale: 2 }),
  valorTotal: decimal("valorTotal", { precision: 10, scale: 2 }).default("0"),
  /**
   * Chave da operação completa (OS + financeiro). NULL = OS antiga.
   * Unique por usuário; vários NULL convivem.
   */
  chaveOperacao: varchar("chaveOperacao", { length: 80 }),
  observacoes: text("observacoes"),
  estornadoEm: timestamp("estornadoEm"),
  motivoEstorno: text("motivoEstorno"),
  createdAt: timestamp("createdAt").defaultNow(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow(),
}, (table) => ({
  chaveOperacaoUq: uniqueIndex("manutencoes_chave_operacao_uq").on(table.userId, table.chaveOperacao),
}));

// Manutencao pecas table (itens de peças de uma manutenção)
export const manutencaoPecas = mysqlTable("manutencao_pecas", {
  id: int("id").primaryKey().autoincrement(),
  manutencaoId: int("manutencaoId").notNull(),
  estoqueId: int("estoqueId"),
  nome: varchar("nome", { length: 200 }).notNull(),
  quantidade: decimal("quantidade", { precision: 10, scale: 2 }).notNull().default("1"),
  valorUnitario: decimal("valorUnitario", { precision: 10, scale: 2 }).notNull().default("0"),
  valorTotal: decimal("valorTotal", { precision: 10, scale: 2 }).notNull().default("0"),
  estoqueMovimentacaoId: int("estoqueMovimentacaoId"),
  /** estoque | oficina. NULL = registro anterior à Fase 2 (não inferir oficina). */
  origem: varchar("origem", { length: 20 }),
  createdAt: timestamp("createdAt").defaultNow(),
});

// Histórico de brincos
export const historicoBrincos = mysqlTable("historico_brincos", {
  id: int("id").primaryKey().autoincrement(),
  userId: int("userId").notNull(),
  animalId: int("animalId").notNull(),
  brincoAnterior: varchar("brincoAnterior", { length: 50 }),
  brincoNovo: varchar("brincoNovo", { length: 50 }).notNull(),
  motivo: mysqlEnum("motivo", ["perda", "danificado", "reidentificacao", "erro_cadastro", "outro"]).notNull().default("perda"),
  observacoes: text("observacoes"),
  dataAlteracao: date("dataAlteracao", { mode: "string" }).notNull(),
  usuarioNome: varchar("usuarioNome", { length: 200 }),
  createdAt: timestamp("createdAt").defaultNow(),
});

// Pesagens table
export const pesagens = mysqlTable("pesagens", {
  id: int("id").primaryKey().autoincrement(),
  userId: int("userId").notNull(),
  animalId: int("animalId").notNull(),
  peso: decimal("peso", { precision: 8, scale: 2 }).notNull(),
  data: date("data", { mode: "string" }).notNull(),
  observacoes: text("observacoes"),
  createdAt: timestamp("createdAt").defaultNow(),
  /** Vínculo estrutural com o recebimento da Compra. Null = pesagem normal ou legado. */
  compraRecebimentoId: int("compraRecebimentoId"),
}, table => ({
  compraRecebimentoIdx: index("pesagens_compra_recebimento_idx").on(table.compraRecebimentoId),
}));

// Batidas table (nutrition records)
export const batidas = mysqlTable("batidas", {
  id: int("id").primaryKey().autoincrement(),
  userId: int("userId").notNull(),
  cochoId: int("cochoId"),
  dietaId: int("dietaId"),
  data: date("data").notNull(),
  quantidade: decimal("quantidade", { precision: 8, scale: 2 }),
  responsavel: varchar("responsavel", { length: 200 }),
  observacoes: text("observacoes"),
  createdAt: timestamp("createdAt").defaultNow(),
});

// Benfeitorias table
export const benfeitorias = mysqlTable("benfeitorias", {
  id: int("id").primaryKey().autoincrement(),
  userId: int("userId").notNull(),
  fazendaId: int("fazendaId"),
  nome: varchar("nome", { length: 100 }).notNull(),
  tipo: varchar("tipo", { length: 50 }),
  anoConstrucao: int("anoConstrucao"),
  vidaUtil: varchar("vidaUtil", { length: 50 }),
  percentualAtividade: decimal("percentualAtividade", { precision: 5, scale: 2 }),
  localizacao: varchar("localizacao", { length: 200 }),
  estado: varchar("estado", { length: 50 }),
  status: mysqlEnum("status", ["ativo", "manutencao", "inativo"]).default("ativo"),
  dataInstalacao: date("dataInstalacao"),
  valorEstimado: decimal("valorEstimado", { precision: 12, scale: 2 }),
  imagem1: text("imagem1"),
  imagem2: text("imagem2"),
  imagem3: text("imagem3"),
  observacoes: text("observacoes"),
  createdAt: timestamp("createdAt").defaultNow(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow(),
});

// Catálogo de produtos (ficha mestra, sem saldo por fazenda)
export const produtosCatalogo = mysqlTable("produtos_catalogo", {
  id: int("id").primaryKey().autoincrement(),
  nome: varchar("nome", { length: 100 }).notNull(),
  categoria: varchar("categoria", { length: 50 }),
  subcategoria: varchar("subcategoria", { length: 80 }),
  unidade: varchar("unidade", { length: 20 }),
  fabricante: varchar("fabricante", { length: 100 }),
  identificadorUnico: varchar("identificador_unico", { length: 100 }),
  produzidoNaFazenda: boolean("produzido_na_fazenda").default(false),
  /** Quando false, compras registram histórico/custo sem acumular saldo. */
  controlarSaldo: boolean("controlar_saldo").default(true),
  monitorarEstoque: boolean("monitorar_estoque").default(false),
  situacao: varchar("situacao", { length: 20 }).default("ativo"),
  embalagens: text("embalagens"),
  possuiCarencia: boolean("possui_carencia").default(false),
  carenciaAbateDias: int("carencia_abate_dias"),
  carenciaAbateUnidade: varchar("carencia_abate_unidade", { length: 8 }).default("d"),
  carenciaLeiteDias: int("carencia_leite_dias"),
  observacoesCarencia: text("observacoes_carencia"),
  observacoes: text("observacoes"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow(),
});

// Estoque table (uses snake_case) — saldo por fazenda vinculado ao catálogo
export const estoque = mysqlTable("estoque", {
  id: int("id").primaryKey().autoincrement(),
  produtoId: int("produto_id"),
  fazendaId: int("fazenda_id"),
  nome: varchar("nome", { length: 100 }).notNull(),
  categoria: varchar("categoria", { length: 50 }),
  subcategoria: varchar("subcategoria", { length: 80 }),
  unidade: varchar("unidade", { length: 20 }),
  quantidade: decimal("quantidade", { precision: 10, scale: 2 }).default("0"),
  quantidadeMinima: decimal("quantidade_minima", { precision: 10, scale: 2 }).default("0"),
  quantidadeMaxima: decimal("quantidade_maxima", { precision: 10, scale: 2 }),
  fabricante: varchar("fabricante", { length: 100 }),
  identificadorUnico: varchar("identificador_unico", { length: 100 }),
  produzidoNaFazenda: boolean("produzido_na_fazenda").default(false),
  /** Quando false, compras registram histórico/custo sem acumular saldo. */
  controlarSaldo: boolean("controlar_saldo").default(true),
  monitorarEstoque: boolean("monitorar_estoque").default(false),
  situacao: varchar("situacao", { length: 20 }).default("ativo"),
  embalagens: text("embalagens"),
  possuiCarencia: boolean("possui_carencia").default(false),
  carenciaAbateDias: int("carencia_abate_dias"),
  carenciaAbateUnidade: varchar("carencia_abate_unidade", { length: 8 }).default("d"),
  carenciaLeiteDias: int("carencia_leite_dias"),
  observacoesCarencia: text("observacoes_carencia"),
  /** Cache técnico. Nunca reconstruir capital por quantidade × este campo. */
  valorUnitario: decimal("valor_unitario", { precision: 18, scale: 6 }),
  /** Capital oficial. NULL = ainda não inicializado no novo modelo. */
  valorTotalEstoque: decimal("valor_total_estoque", { precision: 14, scale: 2 }),
  /** Distingue capital 0,00 de capital a definir. */
  capitalInicializadoEm: timestamp("capital_inicializado_em"),
  localizacao: varchar("localizacao", { length: 200 }),
  observacoes: text("observacoes"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow(),
});

export const estoqueOperacoes = mysqlTable("estoque_operacoes", {
  id: int("id").primaryKey().autoincrement(),
  userId: int("user_id").notNull(),
  fazendaId: int("fazenda_id").notNull(),
  /** Só preenchido em Transferência. Compra permanece NULL. */
  fazendaDestinoId: int("fazenda_destino_id"),
  tipo: varchar("tipo", { length: 40 }).notNull(),
  motivo: varchar("motivo", { length: 40 }).notNull(),
  dataOperacao: date("data_operacao", { mode: "string" }).notNull(),
  fornecedorId: int("fornecedor_id"),
  fornecedorNomeSnapshot: varchar("fornecedor_nome_snapshot", { length: 255 }),
  numeroNf: varchar("numero_nf", { length: 60 }),
  referencia: varchar("referencia", { length: 120 }),
  valorMercadorias: decimal("valor_mercadorias", { precision: 12, scale: 2 }).notNull(),
  valorFrete: decimal("valor_frete", { precision: 12, scale: 2 }).notNull().default("0.00"),
  valorTotal: decimal("valor_total", { precision: 12, scale: 2 }).notNull(),
  freteCredorId: int("frete_credor_id"),
  freteCredorNomeSnapshot: varchar("frete_credor_nome_snapshot", { length: 255 }),
  status: varchar("status", { length: 20 }).notNull().default("confirmada"),
  estornadaEm: timestamp("estornada_em"),
  motivoEstorno: varchar("motivo_estorno", { length: 255 }),
  idempotencyKey: varchar("idempotency_key", { length: 80 }).notNull(),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow(),
}, table => ({
  userIdx: index("estoque_operacoes_user_idx").on(table.userId),
  fazendaIdx: index("estoque_operacoes_fazenda_idx").on(table.fazendaId),
  fornecedorIdx: index("estoque_operacoes_fornecedor_idx").on(table.fornecedorId),
  idemUq: uniqueIndex("estoque_operacoes_idem_uq").on(table.userId, table.idempotencyKey),
}));

export const estoqueMovimentacoes = mysqlTable("estoque_movimentacoes", {
  id: int("id").primaryKey().autoincrement(),
  /** Agrupa vários itens (produtos) da mesma movimentação administrativa. */
  grupoId: varchar("grupo_id", { length: 40 }),
  /** Identidade comercial da operação nova (NULL no histórico). */
  operacaoId: int("operacao_id"),
  estoqueId: int("estoque_id").notNull(),
  /** Abastecimento que gerou esta saída (quando aplicável). */
  abastecimentoId: int("abastecimento_id"),
  /** Fornecimento nutricional que gerou esta saída/estorno (quando aplicável). */
  nutricaoFornecimentoId: int("nutricao_fornecimento_id"),
  /** Batida nutricional que gerou esta saída/estorno de ingredientes (quando aplicável). */
  nutricaoBatidaId: int("nutricao_batida_id"),
  fazendaId: int("fazenda_id"),
  /** Usuário que criou (createdByUserId). */
  userId: int("user_id"),
  registradoPor: varchar("registrado_por", { length: 150 }),
  tipo: varchar("tipo", { length: 40 }),
  dataMovimentacao: date("data_movimentacao", { mode: "string" }).notNull(),
  quantidade: decimal("quantidade", { precision: 12, scale: 2 }).notNull(),
  dataValidade: date("data_validade", { mode: "string" }),
  destino: varchar("destino", { length: 150 }),
  manejo: varchar("manejo", { length: 150 }),
  notaFiscal: varchar("nota_fiscal", { length: 60 }),
  frete: decimal("frete", { precision: 12, scale: 2 }),
  fornecedor: varchar("fornecedor", { length: 150 }),
  valor: decimal("valor", { precision: 12, scale: 2 }),
  /** Capital efetivamente adicionado/retirado. NULL no histórico. */
  valorEstoqueMovimentado: decimal("valor_estoque_movimentado", { precision: 14, scale: 2 }),
  observacoes: text("observacoes"),
  /** Unidade oficial do saldo no momento da movimentação (ex.: sc). */
  unidadeEstoqueSnapshot: varchar("unidade_estoque_snapshot", { length: 20 }),
  /** Conteúdo por unidade de estoque usado na conversão (ex.: 30). */
  conteudoPorUnidadeSnapshot: decimal("conteudo_por_unidade_snapshot", { precision: 12, scale: 4 }),
  /** Unidade do conteúdo (ex.: kg). */
  unidadeConteudoSnapshot: varchar("unidade_conteudo_snapshot", { length: 20 }),
  /** Quantidade física derivada, com o mesmo sinal do lançamento (ex.: -45). */
  quantidadeFisicaSnapshot: decimal("quantidade_fisica_snapshot", { precision: 12, scale: 3 }),
  /** Unidade física do snapshot (kg). */
  unidadeFisicaSnapshot: varchar("unidade_fisica_snapshot", { length: 20 }),
  /** ativa | estornada | estorno */
  status: varchar("status", { length: 20 }).default("ativa"),
  /** grupoId da movimentação original (quando status = estorno). */
  originalGrupoId: varchar("original_grupo_id", { length: 40 }),
  motivoEstorno: varchar("motivo_estorno", { length: 255 }),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at"),
  updatedByUserId: int("updated_by_user_id"),
  updatedByNome: varchar("updated_by_nome", { length: 150 }),
});

// Contas financeiras table (uses snake_case)
export const contasFinanceiras = mysqlTable("contas_financeiras", {
  id: int("id").primaryKey().autoincrement(),
  nome: varchar("nome", { length: 100 }).notNull(),
  tipo: varchar("tipo", { length: 50 }),
  banco: varchar("banco", { length: 100 }),
  saldoInicial: decimal("saldo_inicial", { precision: 12, scale: 2 }).default("0"),
  saldoAtual: decimal("saldo_atual", { precision: 12, scale: 2 }).default("0"),
  ativa: boolean("ativa").default(true),
  createdAt: timestamp("created_at").defaultNow(),
});

// Movimentacoes table (uses snake_case)
export const movimentacoes = mysqlTable("movimentacoes", {
  id: int("id").primaryKey().autoincrement(),
  contaId: int("conta_id"),
  categoriaId: int("categoria_id"),
  tipo: mysqlEnum("tipo", ["receita", "despesa"]).notNull(),
  descricao: varchar("descricao", { length: 200 }).notNull(),
  valor: decimal("valor", { precision: 12, scale: 2 }).notNull(),
  data: date("data").notNull(),
  status: mysqlEnum("status", ["pendente", "confirmado", "cancelado"]).default("confirmado"),
  observacoes: text("observacoes"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const compras = mysqlTable("compras", {
  id: int("id").primaryKey().autoincrement(),
  userId: int("user_id").notNull(),
  fornecedor: varchar("fornecedor", { length: 255 }),
  data: varchar("data", { length: 20 }).notNull(),
  quantidadeAnimais: int("quantidade_animais"),
  valorTotal: varchar("valor_total", { length: 50 }),
  observacoes: text("observacoes"),
  status: mysqlEnum("status", ["pendente", "concluido", "cancelado"]).default("pendente"),
  createdAt: timestamp("created_at").defaultNow(),
  /** Novos: nullable para preservar compras agregadas legadas. */
  fazendaId: int("fazenda_id"),
  fornecedorId: int("fornecedor_id"),
  referencia: varchar("referencia", { length: 120 }),
  formaPrecificacao: mysqlEnum("forma_precificacao", ["kg", "cabeca"]),
  precoUnitario: decimal("preco_unitario", { precision: 12, scale: 2 }),
  valorAnimais: decimal("valor_animais", { precision: 12, scale: 2 }),
  frete: decimal("frete", { precision: 12, scale: 2 }),
  outrosCustos: decimal("outros_custos", { precision: 12, scale: 2 }),
  custoTotal: decimal("custo_total", { precision: 12, scale: 2 }),
  pesoTotal: decimal("peso_total", { precision: 10, scale: 2 }),
  loteDestinoId: int("lote_destino_id"),
  pastoDestinoId: int("pasto_destino_id"),
  modoIdentificacao: mysqlEnum("modo_identificacao", ["nao_identificados", "individuais"]),
  updatedAt: timestamp("updated_at"),
  canceladoEm: timestamp("cancelado_em"),
  canceladoPorUserId: int("cancelado_por_user_id"),
  canceladoPorNome: varchar("cancelado_por_nome", { length: 200 }),
  motivoCancelamento: varchar("motivo_cancelamento", { length: 255 }),
}, table => ({
  userIdx: index("compras_user_idx").on(table.userId),
  fazendaIdx: index("compras_fazenda_idx").on(table.fazendaId),
  fornecedorIdx: index("compras_fornecedor_idx").on(table.fornecedorId),
}));

/** Um grupo comercial da aquisição (não é animal individual). */
export const compraGrupos = mysqlTable(
  "compra_grupos",
  {
    id: int("id").primaryKey().autoincrement(),
    userId: int("user_id").notNull(),
    compraId: int("compra_id").notNull(),
    categoria: varchar("categoria", { length: 50 }).notNull(),
    sexo: mysqlEnum("sexo", ["macho", "femea"]).notNull(),
    quantidade: int("quantidade").notNull(),
    pesoTotal: decimal("peso_total", { precision: 10, scale: 2 }),
    precoUnitario: decimal("preco_unitario", { precision: 12, scale: 2 }),
    createdAt: timestamp("created_at").defaultNow(),
  },
  table => ({
    compraIdx: index("compra_grupos_compra_idx").on(table.compraId),
    userIdx: index("compra_grupos_user_idx").on(table.userId),
  }),
);

/** Um recebimento individual confirmado. Snapshot sobrevive à futura remoção do animal. */
export const compraRecebimentos = mysqlTable(
  "compra_recebimentos",
  {
    id: int("id").primaryKey().autoincrement(),
    userId: int("user_id").notNull(),
    compraId: int("compra_id").notNull(),
    compraGrupoId: int("compra_grupo_id").notNull(),
    animalId: int("animal_id").notNull(),
    brincoVisual: varchar("brinco_visual", { length: 50 }).notNull(),
    rfid: varchar("rfid", { length: 80 }),
    sexo: mysqlEnum("sexo", ["macho", "femea"]).notNull(),
    categoria: varchar("categoria", { length: 50 }).notNull(),
    pesoRecebimento: decimal("peso_recebimento", { precision: 8, scale: 2 }),
    loteDestinoId: int("lote_destino_id"),
    pastoDestinoId: int("pasto_destino_id"),
    status: mysqlEnum("status", ["confirmado", "estornado"]).notNull().default("confirmado"),
    recebidoEm: timestamp("recebido_em").defaultNow().notNull(),
    recebidoPorUserId: int("recebido_por_user_id").notNull(),
    motivoEstorno: varchar("motivo_estorno", { length: 80 }),
    observacaoEstorno: text("observacao_estorno"),
    estornadoPorUserId: int("estornado_por_user_id"),
    estornadoEm: timestamp("estornado_em"),
    createdAt: timestamp("created_at").defaultNow(),
    updatedAt: timestamp("updated_at"),
  },
  table => ({
    userIdx: index("compra_recebimentos_user_idx").on(table.userId),
    compraIdx: index("compra_recebimentos_compra_idx").on(table.compraId),
    grupoIdx: index("compra_recebimentos_grupo_idx").on(table.compraGrupoId),
    animalUq: uniqueIndex("compra_recebimentos_animal_uq").on(table.animalId),
  }),
);

export const vendas = mysqlTable("vendas", {
  id: int("id").primaryKey().autoincrement(),
  userId: int("user_id").notNull(),
  comprador: varchar("comprador", { length: 255 }),
  data: varchar("data", { length: 20 }).notNull(),
  quantidadeAnimais: int("quantidade_animais"),
  valorTotal: varchar("valor_total", { length: 50 }),
  observacoes: text("observacoes"),
  status: mysqlEnum("status", ["pendente", "concluido", "cancelado"]).default("pendente"),
  createdAt: timestamp("created_at").defaultNow(),
  /** Novos: nullable para preservar vendas agregadas legadas. */
  fazendaId: int("fazenda_id"),
  compradorId: int("comprador_id"),
  formaPrecificacao: mysqlEnum("forma_precificacao", ["kg", "cabeca"]),
  precoPadrao: decimal("preco_padrao", { precision: 12, scale: 2 }),
  pesoTotal: decimal("peso_total", { precision: 10, scale: 2 }),
  rendimentoCarcaca: decimal("rendimento_carcaca", { precision: 5, scale: 2 }),
  canceladoEm: timestamp("cancelado_em"),
  canceladoPorUserId: int("cancelado_por_user_id"),
  canceladoPorNome: varchar("cancelado_por_nome", { length: 200 }),
  motivoCancelamento: varchar("motivo_cancelamento", { length: 255 }),
  /** Idempotência da confirmação comercial. NULL nas vendas antigas. */
  idempotencyKey: varchar("idempotency_key", { length: 80 }),
}, table => ({
  fazendaIdx: index("vendas_fazenda_idx").on(table.fazendaId),
  compradorIdx: index("vendas_comprador_idx").on(table.compradorId),
  idemUq: uniqueIndex("vendas_idem_uq").on(table.userId, table.idempotencyKey),
}));

/** Um animal por linha. Snapshot comercial da operação. */
export const vendaItens = mysqlTable(
  "venda_itens",
  {
    id: int("id").primaryKey().autoincrement(),
    userId: int("user_id").notNull(),
    vendaId: int("venda_id").notNull(),
    animalId: int("animal_id").notNull(),
    brincoSnapshot: varchar("brinco_snapshot", { length: 50 }),
    loteNomeSnapshot: varchar("lote_nome_snapshot", { length: 100 }),
    pesoVenda: decimal("peso_venda", { precision: 8, scale: 2 }),
    formaPrecificacao: mysqlEnum("forma_precificacao", ["kg", "cabeca"]).notNull(),
    precoUnitario: decimal("preco_unitario", { precision: 12, scale: 2 }).notNull(),
    valorItem: decimal("valor_item", { precision: 12, scale: 2 }).notNull(),
    createdAt: timestamp("created_at").defaultNow(),
  },
  table => ({
    vendaAnimalUq: uniqueIndex("venda_itens_venda_animal_uq").on(table.vendaId, table.animalId),
    vendaIdx: index("venda_itens_venda_idx").on(table.vendaId),
    animalIdx: index("venda_itens_animal_idx").on(table.animalId),
  }),
);

/** Anexos opcionais da venda (GTA / Nota Fiscal). Não entram na regra comercial. */
export const vendaDocumentos = mysqlTable(
  "venda_documentos",
  {
    id: int("id").primaryKey().autoincrement(),
    userId: int("user_id").notNull(),
    vendaId: int("venda_id").notNull(),
    tipo: mysqlEnum("tipo", ["gta", "nota_fiscal"]).notNull(),
    nomeOriginal: varchar("nome_original", { length: 255 }).notNull(),
    storagePath: varchar("storage_path", { length: 500 }).notNull(),
    uploadedAt: timestamp("uploaded_at").defaultNow(),
    uploadedByUserId: int("uploaded_by_user_id"),
    uploadedByNome: varchar("uploaded_by_nome", { length: 200 }),
  },
  table => ({
    vendaTipoUq: uniqueIndex("venda_documentos_venda_tipo_uq").on(table.vendaId, table.tipo),
    vendaIdx: index("venda_documentos_venda_idx").on(table.vendaId),
    userIdx: index("venda_documentos_user_idx").on(table.userId),
  }),
);

/** Anexos opcionais da compra (GTA / Nota Fiscal). Não entram na regra comercial. */
export const compraDocumentos = mysqlTable(
  "compra_documentos",
  {
    id: int("id").primaryKey().autoincrement(),
    userId: int("user_id").notNull(),
    compraId: int("compra_id").notNull(),
    tipo: mysqlEnum("tipo", ["gta", "nota_fiscal"]).notNull(),
    nomeOriginal: varchar("nome_original", { length: 255 }).notNull(),
    storagePath: varchar("storage_path", { length: 500 }).notNull(),
    uploadedAt: timestamp("uploaded_at").defaultNow(),
    uploadedByUserId: int("uploaded_by_user_id"),
    uploadedByNome: varchar("uploaded_by_nome", { length: 200 }),
  },
  table => ({
    compraTipoUq: uniqueIndex("compra_documentos_compra_tipo_uq").on(table.compraId, table.tipo),
    compraIdx: index("compra_documentos_compra_idx").on(table.compraId),
    userIdx: index("compra_documentos_user_idx").on(table.userId),
  }),
);

/** Estoque de sêmen — partidas por reprodutor + lote. */
export const semenPartidas = mysqlTable("semen_partidas", {
  id: int("id").primaryKey().autoincrement(),
  userId: int("user_id").notNull(),
  fazendaId: int("fazenda_id").notNull(),
  origemReprodutor: varchar("origem_reprodutor", { length: 20 }).notNull(),
  reprodutorKey: varchar("reprodutor_key", { length: 120 }).notNull(),
  machoId: int("macho_id"),
  reprodutorTexto: varchar("reprodutor_texto", { length: 500 }),
  partida: varchar("partida", { length: 120 }).notNull(),
  centralOrigem: varchar("central_origem", { length: 150 }),
  saldoDoses: int("saldo_doses").notNull().default(0),
  custoUnitario: decimal("custo_unitario", { precision: 12, scale: 2 }),
  status: varchar("status", { length: 20 }).notNull().default("disponivel"),
  observacoes: text("observacoes"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow(),
}, (table) => ({
  identidadeUq: uniqueIndex("semen_partidas_uq").on(table.userId, table.fazendaId, table.reprodutorKey, table.partida),
}));

/** Cadastro reutilizável de reprodutor/sêmen externo — identidade sem partida/estoque. */
export const semenReprodutoresExternos = mysqlTable("semen_reprodutores_externos", {
  id: int("id").primaryKey().autoincrement(),
  userId: int("user_id").notNull(),
  fazendaId: int("fazenda_id").notNull(),
  reprodutorKey: varchar("reprodutor_key", { length: 120 }).notNull(),
  reprodutorTexto: varchar("reprodutor_texto", { length: 500 }).notNull(),
  centralPadrao: varchar("central_padrao", { length: 150 }),
  observacoes: text("observacoes"),
  ativo: boolean("ativo").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow(),
});

/** Movimentações de sêmen (ENTRADA, SAIDA_IA, ESTORNO_ENTRADA, AJUSTE_ESTOQUE). */
export const semenMovimentacoes = mysqlTable("semen_movimentacoes", {
  id: int("id").primaryKey().autoincrement(),
  partidaId: int("partida_id").notNull(),
  userId: int("user_id").notNull(),
  fazendaId: int("fazenda_id").notNull(),
  tipo: varchar("tipo", { length: 20 }).notNull().default("ENTRADA"),
  dataEntrada: date("data_entrada", { mode: "string" }).notNull(),
  quantidadeDoses: int("quantidade_doses").notNull(),
  custoTotal: decimal("custo_total", { precision: 12, scale: 2 }).notNull(),
  custoUnitario: decimal("custo_unitario", { precision: 12, scale: 2 }).notNull(),
  observacoes: text("observacoes"),
  /** Vínculo auditável: estorno e nova entrada apontam para a ENTRADA original. */
  movimentacaoOrigemId: int("movimentacao_origem_id"),
  /** Agrupa original (via origem) + estorno + nova entrada da mesma correção. */
  grupoCorrecaoId: varchar("grupo_correcao_id", { length: 40 }),
  /** Motivo humano da correção (persistido no estorno). */
  motivoCorrecao: varchar("motivo_correcao", { length: 255 }),
  createdAt: timestamp("created_at").defaultNow(),
});

/** Entrada de sêmen já confirmada — a mesma chave do titular não soma doses de novo. */
export const semenEntradaOperacoes = mysqlTable("semen_entrada_operacoes", {
  id: int("id").primaryKey().autoincrement(),
  userId: int("userId").notNull(),
  chave: varchar("chave", { length: 64 }).notNull(),
  fazendaId: int("fazendaId").notNull(),
  executorUserId: int("executorUserId").notNull(),
  conteudoHash: varchar("conteudoHash", { length: 64 }).notNull(),
  partidaId: int("partidaId"),
  movimentacaoId: int("movimentacaoId"),
  saldoAtual: int("saldoAtual"),
  custoMedioAtual: varchar("custoMedioAtual", { length: 20 }),
  novaEntrada: boolean("novaEntrada").notNull().default(false),
  criadoEm: timestamp("criadoEm").defaultNow().notNull(),
}, (table) => ({
  titularChaveUq: uniqueIndex("semen_entrada_operacoes_titular_chave_uq").on(table.userId, table.chave),
}));

/** Cadastro central de parceiros — fornecedores, clientes e funcionários. */
export const pessoas = mysqlTable("pessoas", {
  id: int("id").primaryKey().autoincrement(),
  userId: int("user_id").notNull(),
  nome: varchar("nome", { length: 255 }).notNull(),
  tipo: mysqlEnum("tipo", ["fornecedor", "cliente", "funcionario"]).notNull(),
  funcao: varchar("funcao", { length: 150 }),
  documento: varchar("documento", { length: 20 }),
  endereco: varchar("endereco", { length: 255 }),
  telefone: varchar("telefone", { length: 30 }),
  email: varchar("email", { length: 150 }),
  observacoes: text("observacoes"),
  propriedadeEstabelecimento: varchar("propriedade_estabelecimento", { length: 255 }),
  nomeContato: varchar("nome_contato", { length: 255 }),
  cidade: varchar("cidade", { length: 100 }),
  uf: varchar("uf", { length: 2 }),
  ativo: boolean("ativo").default(true),
  createdAt: timestamp("created_at").defaultNow(),
});

/** Formulação nutricional reutilizável por fazenda. Não movimenta estoque. */
export const nutricaoDietas = mysqlTable("nutricao_dietas", {
  id: int("id").primaryKey().autoincrement(),
  userId: int("userId").notNull(),
  fazendaId: int("fazendaId").notNull(),
  nome: varchar("nome", { length: 100 }).notNull(),
  descricao: text("descricao"),
  tipo: varchar("tipo", { length: 40 }).notNull(),
  categoriaAnimal: varchar("categoriaAnimal", { length: 50 }),
  objetivo: varchar("objetivo", { length: 40 }),
  /** pronta_fornecer | preparo_opcional | preparo_obrigatorio. Null = cadastro anterior. */
  formaUso: varchar("formaUso", { length: 30 }),
  status: varchar("status", { length: 20 }).notNull().default("ativa"),
  dataInicio: date("dataInicio", { mode: "string" }),
  dataFim: date("dataFim", { mode: "string" }),
  /** Base da receita em kg. Percentuais são derivados. */
  baseQuantidade: decimal("baseQuantidade", { precision: 12, scale: 3 }).notNull(),
  baseUnidade: varchar("baseUnidade", { length: 8 }).notNull().default("kg"),
  createdAt: timestamp("createdAt").defaultNow(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow(),
}, table => ({
  userFazendaIdx: index("nutricao_dietas_user_fazenda_idx").on(table.userId, table.fazendaId),
  fazendaIdx: index("nutricao_dietas_fazenda_idx").on(table.fazendaId),
}));

/** Ingredientes da formulação — referenciam produtos_catalogo. Sem snapshot de custo. */
export const nutricaoDietaIngredientes = mysqlTable("nutricao_dieta_ingredientes", {
  id: int("id").primaryKey().autoincrement(),
  dietaId: int("dietaId").notNull(),
  produtoId: int("produtoId").notNull(),
  /** Quantidade na base da formulação (kg). */
  quantidade: decimal("quantidade", { precision: 12, scale: 3 }).notNull(),
  ordem: int("ordem").notNull().default(0),
  createdAt: timestamp("createdAt").defaultNow(),
}, table => ({
  dietaProdutoUnq: uniqueIndex("nutricao_dieta_ingredientes_dieta_produto_unq").on(table.dietaId, table.produtoId),
  dietaIdx: index("nutricao_dieta_ingredientes_dieta_idx").on(table.dietaId),
  produtoIdx: index("nutricao_dieta_ingredientes_produto_idx").on(table.produtoId),
}));

/** Prescrição nutricional temporal de um lote. Não movimenta estoque. */
export const nutricaoPlanejamentos = mysqlTable("nutricao_planejamentos", {
  id: int("id").primaryKey().autoincrement(),
  userId: int("userId").notNull(),
  fazendaId: int("fazendaId").notNull(),
  loteId: int("loteId").notNull(),
  tipoOrigem: varchar("tipoOrigem", { length: 20 }).notNull(),
  produtoId: int("produtoId"),
  dietaId: int("dietaId"),
  modalidadeMeta: varchar("modalidadeMeta", { length: 20 }).notNull(),
  valorMeta: decimal("valorMeta", { precision: 12, scale: 4 }),
  frequencia: varchar("frequencia", { length: 30 }).notNull(),
  tratosPorDia: int("tratosPorDia"),
  frequenciaIntervaloDias: int("frequenciaIntervaloDias"),
  frequenciaDiasSemana: varchar("frequenciaDiasSemana", { length: 20 }),
  nome: varchar("nome", { length: 100 }),
  observacoes: text("observacoes"),
  dataInicio: date("dataInicio", { mode: "string" }).notNull(),
  dataFim: date("dataFim", { mode: "string" }),
  /** ativo | encerrado | cancelado — situação temporal deriva das datas. */
  status: varchar("status", { length: 20 }).notNull().default("ativo"),
  createdAt: timestamp("createdAt").defaultNow(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow(),
}, table => ({
  userFazendaIdx: index("nutricao_planejamentos_user_fazenda_idx").on(table.userId, table.fazendaId),
  loteIdx: index("nutricao_planejamentos_lote_idx").on(table.loteId),
  produtoIdx: index("nutricao_planejamentos_produto_idx").on(table.produtoId),
  dietaIdx: index("nutricao_planejamentos_dieta_idx").on(table.dietaId),
}));

/** Fato operacional: quantidade efetivamente oferecida ao lote. */
export const nutricaoFornecimentos = mysqlTable("nutricao_fornecimentos", {
  id: int("id").primaryKey().autoincrement(),
  userId: int("userId").notNull(),
  fazendaId: int("fazendaId").notNull(),
  loteId: int("loteId").notNull(),
  planejamentoId: int("planejamentoId"),
  cochoId: int("cochoId"),
  cochoNomeSnapshot: varchar("cochoNomeSnapshot", { length: 160 }),
  tipoOrigem: varchar("tipoOrigem", { length: 20 }).notNull(),
  produtoId: int("produtoId"),
  dietaId: int("dietaId"),
  origemOperacional: varchar("origemOperacional", { length: 20 }).notNull().default("direta"),
  /** Batida de origem quando origemOperacional = batida. Null no fornecimento direto. */
  batidaId: int("batidaId"),
  data: date("data", { mode: "string" }).notNull(),
  hora: varchar("hora", { length: 5 }),
  quantidadeFornecidaKg: decimal("quantidadeFornecidaKg", { precision: 12, scale: 3 }).notNull(),
  populacaoSnapshot: int("populacaoSnapshot").notNull().default(0),
  origemNomeSnapshot: varchar("origemNomeSnapshot", { length: 120 }),
  custoUnitarioSnapshot: decimal("custoUnitarioSnapshot", { precision: 12, scale: 4 }),
  custoTotalSnapshot: decimal("custoTotalSnapshot", { precision: 12, scale: 2 }),
  custoPorKgSnapshot: decimal("custoPorKgSnapshot", { precision: 12, scale: 4 }),
  custoCompleto: boolean("custoCompleto").notNull().default(false),
  planejamentoMetaSnapshot: varchar("planejamentoMetaSnapshot", { length: 80 }),
  planejamentoModalidadeSnapshot: varchar("planejamentoModalidadeSnapshot", { length: 20 }),
  planejamentoNecessidadeKgSnapshot: decimal("planejamentoNecessidadeKgSnapshot", { precision: 12, scale: 3 }),
  observacoes: text("observacoes"),
  status: varchar("status", { length: 20 }).notNull().default("confirmado"),
  motivoEstorno: varchar("motivoEstorno", { length: 255 }),
  observacaoEstorno: text("observacaoEstorno"),
  estornadoPorUserId: int("estornadoPorUserId"),
  estornadoEm: timestamp("estornadoEm"),
  createdAt: timestamp("createdAt").defaultNow(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow(),
}, table => ({
  userFazendaIdx: index("nutricao_fornecimentos_user_fazenda_idx").on(table.userId, table.fazendaId),
  loteIdx: index("nutricao_fornecimentos_lote_idx").on(table.loteId),
  dataIdx: index("nutricao_fornecimentos_data_idx").on(table.data),
  planIdx: index("nutricao_fornecimentos_planejamento_idx").on(table.planejamentoId),
  cochoIdx: index("nutricao_fornecimentos_cocho_idx").on(table.cochoId),
  batidaIdx: index("nutricao_fornecimentos_batida_idx").on(table.batidaId),
}));

/** Infraestrutura física de oferta de alimento. Sem lote/dieta fixos. */
export const nutricaoCochos = mysqlTable("nutricao_cochos", {
  id: int("id").primaryKey().autoincrement(),
  userId: int("userId").notNull(),
  fazendaId: int("fazendaId").notNull(),
  nome: varchar("nome", { length: 100 }).notNull(),
  codigo: varchar("codigo", { length: 30 }),
  tipo: varchar("tipo", { length: 30 }).notNull(),
  pastoId: int("pastoId"),
  localizacaoDescricao: varchar("localizacaoDescricao", { length: 200 }),
  comprimentoMetros: decimal("comprimentoMetros", { precision: 10, scale: 2 }),
  larguraMetros: decimal("larguraMetros", { precision: 10, scale: 2 }),
  capacidadeKg: decimal("capacidadeKg", { precision: 12, scale: 3 }),
  ladosAcesso: int("ladosAcesso"),
  coberto: boolean("coberto").notNull().default(false),
  observacoes: text("observacoes"),
  status: varchar("status", { length: 20 }).notNull().default("ativo"),
  createdAt: timestamp("createdAt").defaultNow(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow(),
}, table => ({
  userFazendaIdx: index("nutricao_cochos_user_fazenda_idx").on(table.userId, table.fazendaId),
  pastoIdx: index("nutricao_cochos_pasto_idx").on(table.pastoId),
  codigoIdx: index("nutricao_cochos_codigo_idx").on(table.fazendaId, table.codigo),
}));

/** Composição/custo congelados no momento do fornecimento de dieta. */
export const nutricaoFornecimentoIngredientes = mysqlTable("nutricao_fornecimento_ingredientes", {
  id: int("id").primaryKey().autoincrement(),
  fornecimentoId: int("fornecimentoId").notNull(),
  produtoId: int("produtoId").notNull(),
  produtoNomeSnapshot: varchar("produtoNomeSnapshot", { length: 120 }),
  quantidadeKg: decimal("quantidadeKg", { precision: 12, scale: 3 }).notNull(),
  quantidadeUnidade: decimal("quantidadeUnidade", { precision: 12, scale: 3 }).notNull(),
  unidadeSnapshot: varchar("unidadeSnapshot", { length: 20 }),
  proporcaoSnapshot: decimal("proporcaoSnapshot", { precision: 8, scale: 4 }),
  custoUnitarioSnapshot: decimal("custoUnitarioSnapshot", { precision: 12, scale: 4 }),
  custoTotalSnapshot: decimal("custoTotalSnapshot", { precision: 12, scale: 2 }),
  custoConhecido: boolean("custoConhecido").notNull().default(false),
  ordem: int("ordem").notNull().default(0),
  createdAt: timestamp("createdAt").defaultNow(),
}, table => ({
  fornIdx: index("nutricao_fornecimento_ings_forn_idx").on(table.fornecimentoId),
  produtoIdx: index("nutricao_fornecimento_ings_produto_idx").on(table.produtoId),
}));

/**
 * Preparação física de uma Dieta (Etapa 5).
 * Não possui loteId/cochoId fixos — a distribuição é Fornecimento.
 * Coexiste com a tabela legacy `batidas` (não reutilizada).
 *
 * Custo incorrido = desta tabela. Custo alocado ao lote = Fornecimento da batida.
 */
export const nutricaoBatidas = mysqlTable("nutricao_batidas", {
  id: int("id").primaryKey().autoincrement(),
  userId: int("userId").notNull(),
  fazendaId: int("fazendaId").notNull(),
  dietaId: int("dietaId").notNull(),
  data: date("data", { mode: "string" }).notNull(),
  hora: varchar("hora", { length: 5 }),
  quantidadePreparadaKg: decimal("quantidadePreparadaKg", { precision: 12, scale: 3 }).notNull(),
  dietaNomeSnapshot: varchar("dietaNomeSnapshot", { length: 120 }),
  custoTotalSnapshot: decimal("custoTotalSnapshot", { precision: 12, scale: 2 }),
  custoKgSnapshot: decimal("custoKgSnapshot", { precision: 12, scale: 4 }),
  custoCompleto: boolean("custoCompleto").notNull().default(false),
  observacoes: text("observacoes"),
  status: varchar("status", { length: 20 }).notNull().default("confirmado"),
  motivoEstorno: varchar("motivoEstorno", { length: 255 }),
  observacaoEstorno: text("observacaoEstorno"),
  estornadoPorUserId: int("estornadoPorUserId"),
  estornadoEm: timestamp("estornadoEm"),
  createdAt: timestamp("createdAt").defaultNow(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow(),
}, table => ({
  userFazendaIdx: index("nutricao_batidas_user_fazenda_idx").on(table.userId, table.fazendaId),
  dietaIdx: index("nutricao_batidas_dieta_idx").on(table.dietaId),
  dataIdx: index("nutricao_batidas_data_idx").on(table.data),
}));

/** Composição/custo congelados no momento da confirmação da Batida. */
export const nutricaoBatidaIngredientes = mysqlTable("nutricao_batida_ingredientes", {
  id: int("id").primaryKey().autoincrement(),
  batidaId: int("batidaId").notNull(),
  produtoId: int("produtoId").notNull(),
  produtoNomeSnapshot: varchar("produtoNomeSnapshot", { length: 120 }),
  proporcaoSnapshot: decimal("proporcaoSnapshot", { precision: 8, scale: 4 }),
  quantidadeKg: decimal("quantidadeKg", { precision: 12, scale: 3 }).notNull(),
  quantidadeUnidade: decimal("quantidadeUnidade", { precision: 12, scale: 3 }).notNull(),
  unidadeSnapshot: varchar("unidadeSnapshot", { length: 20 }),
  custoUnitarioSnapshot: decimal("custoUnitarioSnapshot", { precision: 12, scale: 4 }),
  custoTotalSnapshot: decimal("custoTotalSnapshot", { precision: 12, scale: 2 }),
  custoConhecido: boolean("custoConhecido").notNull().default(false),
  ordem: int("ordem").notNull().default(0),
  createdAt: timestamp("createdAt").defaultNow(),
}, table => ({
  batidaIdx: index("nutricao_batida_ings_batida_idx").on(table.batidaId),
  produtoIdx: index("nutricao_batida_ings_produto_idx").on(table.produtoId),
}));

/**
 * Observação física de um Cocho (Etapa 6).
 * Pertence ao Cocho, não à Batida. fornecimentoId é opcional.
 * Consumo aparente é sempre derivado — não persistido.
 * escore é texto operacional: o projeto não possui escala oficial de cocho.
 */
export const nutricaoCochoLeituras = mysqlTable("nutricao_cocho_leituras", {
  id: int("id").primaryKey().autoincrement(),
  userId: int("userId").notNull(),
  fazendaId: int("fazendaId").notNull(),
  cochoId: int("cochoId").notNull(),
  loteId: int("loteId"),
  fornecimentoId: int("fornecimentoId"),
  data: date("data", { mode: "string" }).notNull(),
  hora: varchar("hora", { length: 5 }),
  sobraKg: decimal("sobraKg", { precision: 12, scale: 3 }),
  escore: varchar("escore", { length: 40 }),
  observacoes: text("observacoes"),
  cochoNomeSnapshot: varchar("cochoNomeSnapshot", { length: 160 }),
  loteNomeSnapshot: varchar("loteNomeSnapshot", { length: 120 }),
  alimentoNomeSnapshot: varchar("alimentoNomeSnapshot", { length: 120 }),
  status: varchar("status", { length: 20 }).notNull().default("ativa"),
  createdAt: timestamp("createdAt").defaultNow(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow(),
}, table => ({
  userFazendaIdx: index("nutricao_cocho_leituras_user_fazenda_idx").on(table.userId, table.fazendaId),
  cochoIdx: index("nutricao_cocho_leituras_cocho_idx").on(table.cochoId),
  loteIdx: index("nutricao_cocho_leituras_lote_idx").on(table.loteId),
  fornIdx: index("nutricao_cocho_leituras_forn_idx").on(table.fornecimentoId),
  dataIdx: index("nutricao_cocho_leituras_data_idx").on(table.data),
}));

/** Novo núcleo financeiro (Fase 1). Convivência com contas_financeiras/movimentacoes legadas. Sem saldo_atual. */
export const financeiroContas = mysqlTable("financeiro_contas", {
  id: int("id").primaryKey().autoincrement(),
  userId: int("user_id").notNull(),
  nome: varchar("nome", { length: 120 }).notNull(),
  tipo: varchar("tipo", { length: 30 }).notNull(),
  banco: varchar("banco", { length: 100 }),
  agencia: varchar("agencia", { length: 20 }),
  numeroConta: varchar("numero_conta", { length: 30 }),
  saldoAbertura: decimal("saldo_abertura", { precision: 12, scale: 2 }).notNull().default("0.00"),
  dataSaldoAbertura: date("data_saldo_abertura", { mode: "string" }).notNull(),
  fazendaId: int("fazenda_id"),
  ativa: boolean("ativa").notNull().default(true),
  inativadaEm: timestamp("inativada_em"),
  motivoInativacao: varchar("motivo_inativacao", { length: 255 }),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow(),
}, table => ({
  userIdx: index("financeiro_contas_user_idx").on(table.userId),
  userAtivaIdx: index("financeiro_contas_user_ativa_idx").on(table.userId, table.ativa),
  userTipoIdx: index("financeiro_contas_user_tipo_idx").on(table.userId, table.tipo),
  fazendaIdx: index("financeiro_contas_fazenda_idx").on(table.fazendaId),
}));

export const financeiroCategorias = mysqlTable("financeiro_categorias", {
  id: int("id").primaryKey().autoincrement(),
  userId: int("user_id").notNull(),
  nome: varchar("nome", { length: 120 }).notNull(),
  tipo: varchar("tipo", { length: 20 }).notNull(),
  categoriaPaiId: int("categoria_pai_id"),
  chaveSistema: varchar("chave_sistema", { length: 60 }),
  ativa: boolean("ativa").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow(),
}, table => ({
  userIdx: index("financeiro_categorias_user_idx").on(table.userId),
  chaveUq: uniqueIndex("financeiro_categorias_chave_uq").on(table.userId, table.chaveSistema),
}));

export const financeiroCentrosCusto = mysqlTable("financeiro_centros_custo", {
  id: int("id").primaryKey().autoincrement(),
  userId: int("user_id").notNull(),
  nome: varchar("nome", { length: 120 }).notNull(),
  fazendaId: int("fazenda_id"),
  ativo: boolean("ativo").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow(),
}, table => ({
  userIdx: index("financeiro_centros_custo_user_idx").on(table.userId),
  fazendaIdx: index("financeiro_centros_custo_fazenda_idx").on(table.fazendaId),
}));

export const financeiroTitulos = mysqlTable("financeiro_titulos", {
  id: int("id").primaryKey().autoincrement(),
  userId: int("user_id").notNull(),
  tipo: varchar("tipo", { length: 20 }).notNull(),
  estado: varchar("estado", { length: 20 }).notNull().default("ativo"),
  condicaoStatus: varchar("condicao_status", { length: 20 }).notNull().default("a_definir"),
  pessoaId: int("pessoa_id").notNull(),
  contraparteNomeSnapshot: varchar("contraparte_nome_snapshot", { length: 255 }).notNull(),
  fazendaOrigemId: int("fazenda_origem_id"),
  origemTipo: varchar("origem_tipo", { length: 40 }).notNull(),
  origemId: int("origem_id"),
  origemItemChave: varchar("origem_item_chave", { length: 80 }),
  descricao: varchar("descricao", { length: 255 }).notNull(),
  dataCompetencia: date("data_competencia", { mode: "string" }).notNull(),
  valorOriginal: decimal("valor_original", { precision: 12, scale: 2 }).notNull(),
  documentoReferencia: varchar("documento_referencia", { length: 80 }),
  observacoes: text("observacoes"),
  canceladoEm: timestamp("cancelado_em"),
  motivoCancelamento: varchar("motivo_cancelamento", { length: 255 }),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow(),
}, table => ({
  userIdx: index("financeiro_titulos_user_idx").on(table.userId),
  pessoaIdx: index("financeiro_titulos_pessoa_idx").on(table.pessoaId),
  origemUq: uniqueIndex("financeiro_titulos_origem_uq").on(
    table.userId,
    table.origemTipo,
    table.origemId,
    table.origemItemChave,
  ),
}));

export const financeiroParcelas = mysqlTable("financeiro_parcelas", {
  id: int("id").primaryKey().autoincrement(),
  userId: int("user_id").notNull(),
  tituloId: int("titulo_id").notNull(),
  numero: int("numero").notNull(),
  vencimento: date("vencimento", { mode: "string" }).notNull(),
  valorOriginal: decimal("valor_original", { precision: 12, scale: 2 }).notNull(),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow(),
}, table => ({
  tituloNumeroUq: uniqueIndex("financeiro_parcelas_titulo_numero_uq").on(table.tituloId, table.numero),
  userIdx: index("financeiro_parcelas_user_idx").on(table.userId),
  tituloIdx: index("financeiro_parcelas_titulo_idx").on(table.tituloId),
}));

export const financeiroLiquidacoes = mysqlTable("financeiro_liquidacoes", {
  id: int("id").primaryKey().autoincrement(),
  userId: int("user_id").notNull(),
  tipo: varchar("tipo", { length: 30 }).notNull(),
  contaId: int("conta_id").notNull(),
  dataLiquidacao: date("data_liquidacao", { mode: "string" }).notNull(),
  valorMovimentado: decimal("valor_movimentado", { precision: 12, scale: 2 }).notNull(),
  formaPagamento: varchar("forma_pagamento", { length: 40 }),
  referencia: varchar("referencia", { length: 80 }),
  observacoes: text("observacoes"),
  liquidacaoOriginalId: int("liquidacao_original_id"),
  idempotencyKey: varchar("idempotency_key", { length: 80 }).notNull(),
  createdAt: timestamp("created_at").defaultNow(),
}, table => ({
  userIdx: index("financeiro_liquidacoes_user_idx").on(table.userId),
  contaIdx: index("financeiro_liquidacoes_conta_idx").on(table.contaId),
  idemUq: uniqueIndex("financeiro_liquidacoes_idem_uq").on(table.userId, table.idempotencyKey),
  originalUq: uniqueIndex("financeiro_liquidacoes_original_uq").on(table.liquidacaoOriginalId),
}));

export const financeiroLiquidacaoAlocacoes = mysqlTable("financeiro_liquidacao_alocacoes", {
  id: int("id").primaryKey().autoincrement(),
  userId: int("user_id").notNull(),
  liquidacaoId: int("liquidacao_id").notNull(),
  parcelaId: int("parcela_id").notNull(),
  principalLiquidado: decimal("principal_liquidado", { precision: 12, scale: 2 }).notNull(),
  desconto: decimal("desconto", { precision: 12, scale: 2 }).notNull().default("0.00"),
  juros: decimal("juros", { precision: 12, scale: 2 }).notNull().default("0.00"),
  multa: decimal("multa", { precision: 12, scale: 2 }).notNull().default("0.00"),
  createdAt: timestamp("created_at").defaultNow(),
}, table => ({
  userIdx: index("financeiro_alocacoes_user_idx").on(table.userId),
  liquidacaoIdx: index("financeiro_alocacoes_liquidacao_idx").on(table.liquidacaoId),
  parcelaIdx: index("financeiro_alocacoes_parcela_idx").on(table.parcelaId),
}));

export const financeiroTransferencias = mysqlTable("financeiro_transferencias", {
  id: int("id").primaryKey().autoincrement(),
  userId: int("user_id").notNull(),
  contaOrigemId: int("conta_origem_id").notNull(),
  contaDestinoId: int("conta_destino_id").notNull(),
  dataTransferencia: date("data_transferencia", { mode: "string" }).notNull(),
  valor: decimal("valor", { precision: 12, scale: 2 }).notNull(),
  descricao: varchar("descricao", { length: 255 }),
  referencia: varchar("referencia", { length: 80 }),
  observacoes: text("observacoes"),
  estado: varchar("estado", { length: 20 }).notNull().default("confirmada"),
  transferenciaOriginalId: int("transferencia_original_id"),
  idempotencyKey: varchar("idempotency_key", { length: 80 }).notNull(),
  createdAt: timestamp("created_at").defaultNow(),
}, table => ({
  userIdx: index("financeiro_transferencias_user_idx").on(table.userId),
  idemUq: uniqueIndex("financeiro_transferencias_idem_uq").on(table.userId, table.idempotencyKey),
  originalUq: uniqueIndex("financeiro_transferencias_original_uq").on(table.transferenciaOriginalId),
}));

export const financeiroMovimentos = mysqlTable("financeiro_movimentos", {
  id: int("id").primaryKey().autoincrement(),
  userId: int("user_id").notNull(),
  contaId: int("conta_id").notNull(),
  dataMovimento: date("data_movimento", { mode: "string" }).notNull(),
  direcao: varchar("direcao", { length: 10 }).notNull(),
  natureza: varchar("natureza", { length: 40 }).notNull(),
  valor: decimal("valor", { precision: 12, scale: 2 }).notNull(),
  liquidacaoId: int("liquidacao_id"),
  transferenciaId: int("transferencia_id"),
  contrapartePessoaId: int("contraparte_pessoa_id"),
  descricao: varchar("descricao", { length: 255 }).notNull(),
  referencia: varchar("referencia", { length: 80 }),
  movimentoOriginalId: int("movimento_original_id"),
  createdAt: timestamp("created_at").defaultNow(),
}, table => ({
  extratoIdx: index("financeiro_movimentos_extrato_idx").on(table.contaId, table.dataMovimento, table.id),
  userDataIdx: index("financeiro_movimentos_user_data_idx").on(table.userId, table.dataMovimento),
  liquidacaoUq: uniqueIndex("financeiro_movimentos_liquidacao_uq").on(table.liquidacaoId),
  transferenciaIdx: index("financeiro_movimentos_transf_idx").on(table.transferenciaId),
  transfDirUq: uniqueIndex("financeiro_movimentos_transf_dir_uq").on(table.transferenciaId, table.direcao),
  pessoaIdx: index("financeiro_movimentos_pessoa_idx").on(table.contrapartePessoaId),
}));

export const financeiroExtratoBanco = mysqlTable("financeiro_extrato_banco", {
  id: int("id").primaryKey().autoincrement(),
  userId: int("user_id").notNull(),
  contaId: int("conta_id").notNull(),
  dataMovimento: date("data_movimento", { mode: "string" }).notNull(),
  direcao: varchar("direcao", { length: 10 }).notNull(),
  valor: decimal("valor", { precision: 12, scale: 2 }).notNull(),
  descricao: varchar("descricao", { length: 255 }).notNull(),
  chave: varchar("chave", { length: 16 }).notNull(),
  movimentoId: int("movimento_id"),
  ignorada: boolean("ignorada").notNull().default(false),
  createdAt: timestamp("created_at").defaultNow(),
}, table => ({
  chaveUq: uniqueIndex("financeiro_extrato_banco_chave_uq").on(table.userId, table.contaId, table.chave),
  contaIdx: index("financeiro_extrato_banco_conta_idx").on(table.contaId, table.dataMovimento, table.id),
  movimentoUq: uniqueIndex("financeiro_extrato_banco_mov_uq").on(table.movimentoId),
}));

export const financeiroExtratoBancoMovimentos = mysqlTable("financeiro_extrato_banco_movimentos", {
  linhaBancoId: int("linha_banco_id").notNull(),
  movimentoId: int("movimento_id").notNull(),
  userId: int("user_id").notNull(),
  contaId: int("conta_id").notNull(),
}, table => ({
  pk: primaryKey({ columns: [table.linhaBancoId, table.movimentoId] }),
  movimentoUq: uniqueIndex("financeiro_extrato_banco_movimentos_mov_uq").on(table.movimentoId),
  contaIdx: index("financeiro_extrato_banco_movimentos_conta_idx").on(table.userId, table.contaId),
}));

export const financeiroApropriacoes = mysqlTable("financeiro_apropriacoes", {
  id: int("id").primaryKey().autoincrement(),
  userId: int("user_id").notNull(),
  tituloId: int("titulo_id").notNull(),
  fazendaId: int("fazenda_id"),
  categoriaId: int("categoria_id"),
  centroCustoId: int("centro_custo_id"),
  valor: decimal("valor", { precision: 12, scale: 2 }).notNull(),
  origemDetalheTipo: varchar("origem_detalhe_tipo", { length: 40 }),
  origemDetalheId: int("origem_detalhe_id"),
  observacoes: text("observacoes"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow(),
}, table => ({
  userIdx: index("financeiro_apropriacoes_user_idx").on(table.userId),
  tituloIdx: index("financeiro_apropriacoes_titulo_idx").on(table.tituloId),
}));
