import { TRPCError } from "@trpc/server";
import { centavosConciliacao } from "../shared/conciliacaoLupaTitulos";
import type { AcessoFinanceiro, SessaoFinanceiro } from "./consultaFinanceiroAutorizada";
import {
  ExtratoBancoErro,
  conciliarExtratoBancoMovimentos,
  lerLinhaExtratoBanco,
  movimentoDaLiquidacaoNaConta,
} from "./extratoBancoDb";
import { financeiroNucleoService } from "./financeiroNucleo";

export async function conciliarTitulosDaLinhaBanco(input: {
  userId: number;
  contaId: number;
  linhaBancoId: number;
  parcelas: readonly { tituloId: number; parcelaId: number }[];
  acesso: AcessoFinanceiro;
  sessao: SessaoFinanceiro;
}): Promise<{ ok: true }> {
  const linha = await lerLinhaExtratoBanco(input.userId, input.contaId, input.linhaBancoId);
  if (!linha) throw new ExtratoBancoErro("Essa linha do banco não foi encontrada.");
  if (linha.movimentoId != null) throw new ExtratoBancoErro("Esse lançamento já está conciliado.");
  if (linha.ignorada) throw new ExtratoBancoErro("Essa linha foi marcada para não lançar.");
  if (input.parcelas.length === 0) throw new ExtratoBancoErro("Marque o lançamento que fecha o valor do banco.");
  const vistos = new Set<number>();
  for (const item of input.parcelas) {
    if (vistos.has(item.parcelaId)) throw new ExtratoBancoErro("A mesma parcela não pode entrar duas vezes.");
    vistos.add(item.parcelaId);
  }

  const tipoTitulo = linha.direcao === "entrada" ? "receber" : "pagar";
  const tipoLiquidacao = linha.direcao === "entrada" ? "recebimento" : "pagamento";
  const movimentos = new Map<number, number>();
  const abertas: { parcelaId: number; saldo: number }[] = [];

  for (const item of input.parcelas) {
    const detalhe = await financeiroNucleoService.detalheTitulo(input.userId, item.tituloId, input.acesso);
    if (detalhe.tipo !== tipoTitulo) {
      throw new ExtratoBancoErro(linha.direcao === "entrada"
        ? "A entrada do banco só concilia com contas a receber."
        : "A saída do banco só concilia com contas a pagar.");
    }
    const parcela = detalhe.parcelas.find(atual => atual.id === item.parcelaId);
    if (!parcela) throw new ExtratoBancoErro("Essa parcela não foi encontrada.");
    const saldo = centavosConciliacao(parcela.saldoPrincipal);
    const original = centavosConciliacao(parcela.valorOriginal);
    if (saldo > 0 && saldo !== original) {
      throw new ExtratoBancoErro("Este lançamento já foi baixado em parte.");
    }
    if (saldo > 0) {
      abertas.push({ parcelaId: item.parcelaId, saldo: saldo / 100 });
      continue;
    }
    const historico = await financeiroNucleoService.historicoPagamentosTitulo(input.userId, item.tituloId, input.acesso);
    const vigentes = historico.eventos.filter(evento => (
      evento.tipo === tipoLiquidacao
      && evento.liquidacaoOriginalId == null
      && evento.estornadaPorLiquidacaoId == null
      && evento.contaId === input.contaId
      && evento.alocacoesDesteTitulo.some(alocacao => alocacao.parcelaId === item.parcelaId)
    ));
    if (vigentes.length !== 1) {
      throw new ExtratoBancoErro("Este lançamento não tem um movimento livre nesta conta.");
    }
    const movimento = await movimentoDaLiquidacaoNaConta(input.userId, input.contaId, vigentes[0]!.liquidacaoId);
    if (!movimento || movimento.direcao !== linha.direcao) {
      throw new ExtratoBancoErro("Este lançamento não tem um movimento livre nesta conta.");
    }
    movimentos.set(movimento.id, centavosConciliacao(movimento.valor));
  }

  for (const aberta of abertas) {
    const liquidacao = {
      contaId: input.contaId,
      dataLiquidacao: linha.dataMovimento,
      valorMovimentado: aberta.saldo,
      idempotencyKey: `lupa-${input.linhaBancoId}-${aberta.parcelaId}`.slice(0, 80),
      alocacoes: [{ parcelaId: aberta.parcelaId, principalLiquidado: aberta.saldo }],
    };
    const criada = tipoLiquidacao === "recebimento"
      ? await financeiroNucleoService.criarRecebimento(input.userId, liquidacao, input.sessao)
      : await financeiroNucleoService.criarPagamento(input.userId, liquidacao, input.sessao);
    movimentos.set(criada.movimentoId, centavosConciliacao(aberta.saldo));
  }

  const soma = [...movimentos.values()].reduce((total, valor) => total + valor, 0);
  if (soma !== centavosConciliacao(linha.valor)) {
    throw new ExtratoBancoErro("A soma dos lançamentos precisa fechar o valor do banco.");
  }
  try {
    return await conciliarExtratoBancoMovimentos(input.userId, input.contaId, input.linhaBancoId, [...movimentos.keys()]);
  } catch (error) {
    if (error instanceof ExtratoBancoErro) throw error;
    throw new TRPCError({ code: "BAD_REQUEST", message: "Os lançamentos entraram, mas a conciliação não fechou." });
  }
}
