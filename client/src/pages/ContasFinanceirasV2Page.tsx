import { useState, type ReactNode } from "react";
import { useLocation } from "wouter";
import { toast } from "sonner";
import AppLayout from "@/components/AppLayout";
import MobileCard from "@/components/MobileCard";
import { useConfirm } from "@/components/ConfirmDialog";
import { FD_PRIMARY, FormInput, FormSelect } from "@/components/FormFields";
import { SelectItem } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { CorrigirSaldoInicialDialog } from "@/components/CorrigirSaldoInicialDialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useAuth } from "@/_core/hooks/useAuth";
import { formatDateBR, formatDateInputLocal } from "@/lib/date-utils";
import { fazendasParaLancamento } from "@/lib/fazendasListagem";
import { cn, formatCurrencyBrl } from "@/lib/utils";
import { trpc } from "@/lib/trpc";
import {
  FINANCEIRO_CONTAS_V2_NOVA_PATH,
  FINANCEIRO_CONTAS_V2_PATH,
  MSG_CONTAS_V2_CARREGANDO,
  MSG_CONTAS_V2_ERRO,
  MSG_INATIVAR_CONTA_V2,
  MSG_NENHUMA_CONTA_V2,
  caminhoEditarContaV2,
  caminhoExtratoContaV2,
  rotuloSituacaoContaV2,
  rotuloTipoContaV2,
  type ContaFinanceiraV2Oficial,
} from "@/lib/contasFinanceirasV2";
import {
  MSG_TRANSFERENCIA_OCUPADA,
  MSG_TRANSFERENCIA_RESULTADO_DESCONHECIDO,
  contaVisivelNaFazenda,
  contasParaListagemCaixa,
  exibirSelectFazendaCaixa,
  novaChaveIdempotenciaTransferencia,
  resumoTransferenciaCaixa,
  validarTransferenciaCaixaV2,
  type TransferenciaCaixaValida,
} from "@/lib/caixaBancosV2";

function formatarValorOficial(valor: string | number | null | undefined): string {
  if (valor == null || valor === "") return "—";
  const n = Number(valor);
  if (!Number.isFinite(n)) return "—";
  return formatCurrencyBrl(String(Math.round(n * 100)));
}

type FiltroSituacaoConta = "ativas" | "inativas" | "todas";

const FONTE_LISTA = "'Inter', sans-serif";
const estiloCabecalho = { fontFamily: FONTE_LISTA, fontSize: "12px", fontWeight: 500 };
const estiloInfo = { fontFamily: FONTE_LISTA, fontSize: "14px", fontWeight: 400 };
const ROTULOS_SITUACAO_CONTA: Record<FiltroSituacaoConta, string> = {
  ativas: "Ativas",
  inativas: "Inativas",
  todas: "Todas",
};
const COLUNAS_CAIXA = [
  { key: "conta", label: "Conta", align: "left" as const },
  { key: "tipo", label: "Tipo", align: "center" as const },
  { key: "banco", label: "Banco", align: "left" as const },
  { key: "saldo", label: "Saldo atual", align: "right" as const },
  { key: "situacao", label: "Situação", align: "center" as const },
  { key: "acoes", label: "Ações", align: "center" as const },
];

function corSituacaoConta(ativa: boolean): string {
  return ativa ? "#16A34A" : "#6B7280";
}

function textoAgenciaConta(conta: ContaFinanceiraV2Oficial): string {
  const partes: string[] = [];
  const agencia = conta.agencia?.trim();
  const numero = conta.numeroConta?.trim();
  if (agencia) partes.push(`Ag. ${agencia}`);
  if (numero) partes.push(`Conta ${numero}`);
  return partes.join(" · ");
}

function contaCombinaPesquisa(conta: ContaFinanceiraV2Oficial, pesquisa: string): boolean {
  const termo = pesquisa.trim().toLocaleLowerCase("pt-BR");
  if (!termo) return true;
  const texto = [conta.nome, conta.banco, conta.agencia, conta.numeroConta]
    .filter(Boolean)
    .join(" ")
    .toLocaleLowerCase("pt-BR");
  return texto.includes(termo);
}

function somarSaldos(contas: readonly ContaFinanceiraV2Oficial[]): number {
  const centavos = contas.reduce((soma, conta) => {
    const n = Number(conta.saldoAtual);
    if (!Number.isFinite(n)) return soma;
    return soma + Math.round(n * 100);
  }, 0);
  return centavos / 100;
}

export default function ContasFinanceirasV2Page() {
  const [, setLocation] = useLocation();
  const { user } = useAuth();
  const confirm = useConfirm();
  const utils = trpc.useUtils();
  const [pesquisa, setPesquisa] = useState("");
  const [filtroSituacao, setFiltroSituacao] = useState<FiltroSituacaoConta>("ativas");
  const [filtroFazenda, setFiltroFazenda] = useState("todas");
  const [contaSaldoInicial, setContaSaldoInicial] = useState<ContaFinanceiraV2Oficial | null>(null);
  const [transferAberto, setTransferAberto] = useState(false);
  const [transferForm, setTransferForm] = useState({
    contaOrigemId: "",
    contaDestinoId: "",
    valor: "",
    dataTransferencia: formatDateInputLocal(),
    descricao: "",
  });
  const [errosTransfer, setErrosTransfer] = useState<Record<string, string>>({});
  const [transferPendencia, setTransferPendencia] = useState<{
    payload: TransferenciaCaixaValida;
    chave: string;
  } | null>(null);

  const consulta = trpc.financeiroV2.contasList.useQuery();
  const fazendasQuery = trpc.fazendas.list.useQuery();
  const fazendas = fazendasParaLancamento(fazendasQuery.data ?? []);
  const mostrarFazenda = exibirSelectFazendaCaixa(fazendas.length);
  const inativar = trpc.financeiroV2.contasInativar.useMutation({
    onSuccess: async () => {
      toast.success("Conta inativada.");
      await utils.financeiroV2.contasList.invalidate();
    },
    onError: erro => toast.error(erro.message || "Não foi possível inativar a conta."),
  });
  const reativar = trpc.financeiroV2.contasReativar.useMutation({
    onSuccess: async () => {
      toast.success("Conta reativada.");
      await utils.financeiroV2.contasList.invalidate();
    },
    onError: erro => toast.error(erro.message || "Não foi possível reativar a conta."),
  });
  const transferir = trpc.financeiroV2.transferenciaCreate.useMutation({
    onSuccess: async resultado => {
      toast.success(resultado.idempotente ? "Transferência já estava registrada." : "Transferência concluída.");
      setTransferPendencia(null);
      setTransferAberto(false);
      setTransferForm({
        contaOrigemId: "",
        contaDestinoId: "",
        valor: "",
        dataTransferencia: formatDateInputLocal(),
        descricao: "",
      });
      await utils.financeiroV2.contasList.invalidate();
    },
    onError: erro => {
      toast.error(erro.message || MSG_TRANSFERENCIA_RESULTADO_DESCONHECIDO);
    },
  });

  const todasContas = contasParaListagemCaixa(
    (consulta.data ?? []) as ContaFinanceiraV2Oficial[],
    user?.id,
    false,
  );
  const contas = todasContas.filter(conta => {
    if (filtroSituacao === "ativas" && !conta.ativa) return false;
    if (filtroSituacao === "inativas" && conta.ativa) return false;
    if (mostrarFazenda && !contaVisivelNaFazenda(conta, filtroFazenda)) return false;
    return contaCombinaPesquisa(conta, pesquisa);
  });
  const textoSaldoContas = consulta.isLoading || consulta.error ? "—" : formatarValorOficial(somarSaldos(contas));
  const textoVazio = todasContas.length === 0 ? MSG_NENHUMA_CONTA_V2 : "Nenhuma conta encontrada.";

  const abrirCadastro = () => setLocation(FINANCEIRO_CONTAS_V2_NOVA_PATH);
  const abrirEdicao = (conta: Pick<ContaFinanceiraV2Oficial, "id">) => setLocation(caminhoEditarContaV2(conta.id));
  const abrirCorrecaoSaldo = (conta: ContaFinanceiraV2Oficial) => {
    if (conta.saldoAbertura == null || conta.saldoAtual == null) {
      toast.error("Não foi possível abrir o saldo inicial desta conta.");
      return;
    }
    setContaSaldoInicial(conta);
  };

  const pedirInativacao = async (conta: Pick<ContaFinanceiraV2Oficial, "id" | "nome" | "ativa">) => {
    if (!conta.ativa) return;
    await confirm({
      title: "Inativar conta?",
      description: (
        <span>
          A conta <strong>{conta.nome}</strong> deixará de aparecer para novos pagamentos.
          {" "}{MSG_INATIVAR_CONTA_V2}
        </span>
      ),
      confirmText: "Inativar",
      cancelText: "Manter ativa",
      variant: "warning",
      onConfirm: () => inativar.mutateAsync({ id: conta.id }),
    });
  };

  const pedirReativacao = async (conta: Pick<ContaFinanceiraV2Oficial, "id" | "nome" | "ativa">) => {
    if (conta.ativa) return;
    await confirm({
      title: "Reativar conta?",
      description: (
        <span>
          A conta <strong>{conta.nome}</strong> voltará a aceitar pagamentos e transferências. O saldo e o histórico permanecem iguais.
        </span>
      ),
      confirmText: "Reativar",
      cancelText: "Manter inativa",
      onConfirm: () => reativar.mutateAsync({ id: conta.id }),
    });
  };

  const abrirExtrato = (contaId: number) => setLocation(caminhoExtratoContaV2(contaId));

  const prepararTransferencia = () => {
    const validado = validarTransferenciaCaixaV2(transferForm, todasContas, user?.id);
    if (!validado.ok) {
      setErrosTransfer(validado.erros);
      return;
    }
    setErrosTransfer({});
    setTransferPendencia({
      payload: validado.payload,
      chave: transferPendencia?.chave ?? novaChaveIdempotenciaTransferencia(),
    });
  };

  const confirmarTransferencia = () => {
    if (!transferPendencia) return;
    if (transferir.isPending) {
      toast.error(MSG_TRANSFERENCIA_OCUPADA);
      return;
    }
    transferir.mutate({
      ...transferPendencia.payload,
      idempotencyKey: transferPendencia.chave,
    });
  };

  return (
    <AppLayout>
      <div className="overflow-y-auto" style={{ maxHeight: "calc(100vh - 200px)" }}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h1 style={{ fontFamily: FONTE_LISTA, fontSize: "24px", fontWeight: 600, color: "#172033" }}>
            Caixa e Bancos
          </h1>
          <div className="flex items-center gap-3 flex-wrap">
            <label className="relative block">
              <span className="material-icons pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[18px] text-gray-400">search</span>
              <input
                value={pesquisa}
                onChange={evento => setPesquisa(evento.target.value)}
                placeholder="Pesquisar conta"
                aria-label="Pesquisar conta"
                className="min-h-[44px] w-56 rounded border border-gray-200 bg-white pl-10 pr-3 text-gray-700 outline-none focus:border-[#4ECDC4]"
                style={estiloInfo}
              />
            </label>
            <button
              type="button"
              onClick={() => setTransferAberto(true)}
              className="inline-flex min-h-[44px] items-center gap-1 rounded border border-gray-200 bg-white px-3 text-gray-700"
              style={{ fontFamily: FONTE_LISTA, fontSize: "14px", fontWeight: 600 }}
            >
              <span className="material-icons text-[16px]">swap_horiz</span>
              Transferir
            </button>
            <button
              type="button"
              onClick={abrirCadastro}
              className="flex items-center justify-center gap-1 px-3 py-1.5 min-h-[44px] rounded text-white uppercase"
              style={{ backgroundColor: "#4ECDC4", fontFamily: FONTE_LISTA, fontSize: "14px", fontWeight: 600 }}
            >
              <span className="material-icons text-[14px]">add</span>
              Nova conta
            </button>
          </div>
        </div>

        <div className="mb-3 flex w-full flex-wrap items-center gap-3">
          {mostrarFazenda ? (
            <div className="w-[240px] min-w-[180px]">
              <FormSelect
                variant="light"
                value={filtroFazenda || "todas"}
                onChange={setFiltroFazenda}
                placeholder="Todas as fazendas"
                triggerClassName="h-11 min-h-[44px] text-[14px]"
              >
                <SelectItem value="todas">Todas as fazendas</SelectItem>
                {fazendas.map(fazenda => (
                  <SelectItem key={fazenda.id} value={String(fazenda.id)}>{fazenda.nome}</SelectItem>
                ))}
              </FormSelect>
            </div>
          ) : null}
          <div className="w-[160px] min-w-[140px]">
            <FormSelect
              variant="light"
              value={filtroSituacao}
              onChange={valor => {
                if (valor === "ativas" || valor === "inativas" || valor === "todas") setFiltroSituacao(valor);
              }}
              placeholder="Situação"
              triggerClassName="h-11 min-h-[44px] text-[14px]"
            >
              {(["ativas", "inativas", "todas"] as const).map(opcao => (
                <SelectItem key={opcao} value={opcao}>{ROTULOS_SITUACAO_CONTA[opcao]}</SelectItem>
              ))}
            </FormSelect>
          </div>
          <p className="ml-auto flex items-baseline gap-2" aria-label="Saldo das contas">
            <span className="uppercase text-gray-500" style={estiloCabecalho}>Saldo das contas</span>
            <span className="tabular-nums text-gray-800" style={{ fontFamily: FONTE_LISTA, fontSize: "16px", fontWeight: 600 }}>
              {textoSaldoContas}
            </span>
          </p>
        </div>

        <div className="bg-white rounded shadow-sm border border-gray-100" data-path={FINANCEIRO_CONTAS_V2_PATH}>
          {consulta.error ? (
            <div className="px-4 py-16 text-center">
              <p className="text-gray-600" style={estiloInfo}>{consulta.error.message || MSG_CONTAS_V2_ERRO}</p>
            </div>
          ) : (
            <>
              <div className="lg:hidden space-y-3 p-3">
                {consulta.isLoading ? (
                  <p className="px-1 py-6 text-center text-gray-400" style={estiloInfo}>{MSG_CONTAS_V2_CARREGANDO}</p>
                ) : contas.length === 0 ? (
                  <p className="px-1 py-10 text-center text-gray-400" style={estiloInfo}>{textoVazio}</p>
                ) : contas.map(conta => (
                  <MobileCard
                    key={conta.id}
                    title={conta.nome}
                    subtitle={rotuloTipoContaV2(conta.tipo)}
                    onClick={() => abrirExtrato(conta.id)}
                    badge={
                      <span className="text-[12px] font-medium" style={{ color: corSituacaoConta(conta.ativa) }}>
                        {rotuloSituacaoContaV2(conta.ativa)}
                      </span>
                    }
                    fields={[
                      { label: "Banco", value: conta.banco?.trim() || "—" },
                      { label: "Saldo atual", value: formatarValorOficial(conta.saldoAtual), emphasis: true },
                    ]}
                    actions={[
                      { icon: "receipt_long", label: "Extrato", onClick: () => abrirExtrato(conta.id) },
                      { icon: "edit", label: "Editar", onClick: () => abrirEdicao(conta) },
                      { icon: "account_balance", label: "Corrigir saldo inicial", onClick: () => abrirCorrecaoSaldo(conta) },
                      ...(conta.ativa
                        ? [{ icon: "block", label: "Inativar", variant: "danger" as const, onClick: () => void pedirInativacao(conta) }]
                        : [{ icon: "restart_alt", label: "Reativar", onClick: () => void pedirReativacao(conta) }]),
                    ]}
                  />
                ))}
              </div>
              <div className="hidden lg:block overflow-x-auto">
                <table className="w-full min-w-[860px] table-fixed border-collapse">
                  <colgroup>
                    <col style={{ width: "24%" }} />
                    <col style={{ width: "16%" }} />
                    <col style={{ width: "22%" }} />
                    <col style={{ width: "16%" }} />
                    <col style={{ width: "12%" }} />
                    <col style={{ width: "10%" }} />
                  </colgroup>
                  <thead className="bg-gray-50 border-b border-gray-200">
                    <tr>
                      {COLUNAS_CAIXA.map(col => (
                        <th
                          key={col.key}
                          className={cn(
                            "px-3 py-2 uppercase text-gray-500",
                            col.align === "right" ? "text-right" : col.align === "center" ? "text-center" : "text-left",
                          )}
                          style={estiloCabecalho}
                        >
                          {col.label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {consulta.isLoading ? (
                      <tr>
                        <td colSpan={COLUNAS_CAIXA.length} className="px-4 py-10 text-center text-gray-400" style={estiloInfo}>
                          {MSG_CONTAS_V2_CARREGANDO}
                        </td>
                      </tr>
                    ) : contas.length === 0 ? (
                      <tr>
                        <td colSpan={COLUNAS_CAIXA.length} className="px-4 py-10 text-center text-gray-400" style={estiloInfo}>
                          {textoVazio}
                        </td>
                      </tr>
                    ) : contas.map(conta => {
                      const complemento = textoAgenciaConta(conta);
                      return (
                        <tr key={conta.id} className="border-t border-gray-50 hover:bg-gray-50/50">
                          <td className="px-3 py-2.5 text-left">
                            <button
                              type="button"
                              className="text-left hover:underline"
                              style={{ ...estiloInfo, color: "#0E7490" }}
                              onClick={() => abrirExtrato(conta.id)}
                            >
                              {conta.nome}
                            </button>
                          </td>
                          <td className="px-3 py-2.5 text-center text-gray-700" style={estiloInfo}>
                            {rotuloTipoContaV2(conta.tipo)}
                          </td>
                          <td className="px-3 py-2.5 text-left">
                            <div className="text-gray-800" style={estiloInfo}>{conta.banco?.trim() || "—"}</div>
                            {complemento ? <div className="truncate text-[12px] text-gray-500">{complemento}</div> : null}
                          </td>
                          <td className="px-3 py-2.5 text-right tabular-nums text-gray-800" style={estiloInfo}>
                            {formatarValorOficial(conta.saldoAtual)}
                          </td>
                          <td className="px-3 py-2.5 text-center">
                            <span className="font-medium" style={{ ...estiloInfo, color: corSituacaoConta(conta.ativa) }}>
                              {rotuloSituacaoContaV2(conta.ativa)}
                            </span>
                          </td>
                          <td className="px-3 py-2.5 text-center">
                            <AcoesConta
                              nome={conta.nome}
                              onExtrato={() => abrirExtrato(conta.id)}
                              onEditar={() => abrirEdicao(conta)}
                              onCorrigirSaldo={() => abrirCorrecaoSaldo(conta)}
                              onSituacao={() => void (conta.ativa ? pedirInativacao(conta) : pedirReativacao(conta))}
                              rotuloSituacao={conta.ativa ? "Inativar" : "Reativar"}
                              perigo={conta.ativa}
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      </div>

      <Dialog open={transferAberto} onOpenChange={aberto => {
        if (!aberto && !transferir.isPending) {
          setTransferAberto(false);
          setTransferPendencia(null);
        }
      }}>
        <DialogContent className="max-w-lg bg-white p-0 gap-0">
          <div className="px-4 py-3 border-b border-gray-100">
            <DialogTitle className="text-[16px] font-semibold text-gray-900">
              {transferPendencia ? "Confirmar transferência" : "Transferir entre contas"}
            </DialogTitle>
            <DialogDescription className="text-[12px] text-gray-500 mt-1">
              A operação usa o núcleo V2. Uma saída e uma entrada na mesma transação.
            </DialogDescription>
          </div>
          {transferPendencia ? (
            <div className="px-4 py-4 space-y-3">
              {(() => {
                const resumo = resumoTransferenciaCaixa(transferPendencia.payload, todasContas);
                return (
                  <div className="text-[13px] text-gray-700 space-y-1">
                    <p>Origem: <strong>{resumo.origem}</strong></p>
                    <p>Destino: <strong>{resumo.destino}</strong></p>
                    <p>Valor: <strong>{formatarValorOficial(resumo.valor)}</strong></p>
                    <p>Data: <strong>{formatDateBR(resumo.data)}</strong></p>
                  </div>
                );
              })()}
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" disabled={transferir.isPending} className="h-9 px-3 rounded-lg border border-gray-200 text-[12px] font-medium text-gray-700" onClick={() => setTransferPendencia(null)}>Voltar</button>
                <button type="button" disabled={transferir.isPending} className="h-9 px-3 rounded-lg text-[12px] font-semibold text-white disabled:opacity-50" style={{ backgroundColor: FD_PRIMARY }} onClick={confirmarTransferencia}>
                  {transferir.isPending ? "Transferindo..." : "Confirmar transferência"}
                </button>
              </div>
            </div>
          ) : (
            <form
              className="px-4 py-4 space-y-3"
              onSubmit={evento => {
                evento.preventDefault();
                prepararTransferencia();
              }}
            >
              <Campo label="Conta de origem" erro={errosTransfer.contaOrigemId}>
                <FormSelect variant="light" modal={false} value={transferForm.contaOrigemId} invalid={Boolean(errosTransfer.contaOrigemId)} placeholder="Selecione" onChange={contaOrigemId => setTransferForm(atual => ({ ...atual, contaOrigemId }))}>
                  {todasContas.filter(c => c.ativa).map(conta => (
                    <SelectItem key={conta.id} value={String(conta.id)}>{conta.nome}</SelectItem>
                  ))}
                </FormSelect>
              </Campo>
              <Campo label="Conta de destino" erro={errosTransfer.contaDestinoId}>
                <FormSelect variant="light" modal={false} value={transferForm.contaDestinoId} invalid={Boolean(errosTransfer.contaDestinoId)} placeholder="Selecione" onChange={contaDestinoId => setTransferForm(atual => ({ ...atual, contaDestinoId }))}>
                  {todasContas.filter(c => c.ativa).map(conta => (
                    <SelectItem key={conta.id} value={String(conta.id)}>{conta.nome}</SelectItem>
                  ))}
                </FormSelect>
              </Campo>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Campo label="Valor" erro={errosTransfer.valor}>
                  <FormInput variant="light" inputMode="decimal" value={transferForm.valor} invalid={Boolean(errosTransfer.valor)} onChange={valor => setTransferForm(atual => ({ ...atual, valor }))} />
                </Campo>
                <Campo label="Data" erro={errosTransfer.dataTransferencia}>
                  <FormInput variant="light" type="date" value={transferForm.dataTransferencia} invalid={Boolean(errosTransfer.dataTransferencia)} onChange={dataTransferencia => setTransferForm(atual => ({ ...atual, dataTransferencia }))} />
                </Campo>
              </div>
              <Campo label="Descrição (opcional)">
                <FormInput variant="light" value={transferForm.descricao} onChange={descricao => setTransferForm(atual => ({ ...atual, descricao }))} />
              </Campo>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" className="h-9 px-3 rounded-lg border border-gray-200 text-[12px] font-medium text-gray-700" onClick={() => setTransferAberto(false)}>Cancelar</button>
                <button type="submit" className="h-9 px-3 rounded-lg text-[12px] font-semibold text-white" style={{ backgroundColor: FD_PRIMARY }}>Revisar</button>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>
      <CorrigirSaldoInicialDialog
        conta={contaSaldoInicial}
        aberto={contaSaldoInicial != null}
        onFechar={() => setContaSaldoInicial(null)}
      />
    </AppLayout>
  );
}

function AcoesConta({
  nome,
  onExtrato,
  onEditar,
  onCorrigirSaldo,
  onSituacao,
  rotuloSituacao,
  perigo,
}: {
  nome: string;
  onExtrato: () => void;
  onEditar: () => void;
  onCorrigirSaldo: () => void;
  onSituacao: () => void;
  rotuloSituacao: string;
  perigo: boolean;
}) {
  const item = "text-[12px] cursor-pointer text-[#586168] focus:text-white data-[highlighted]:text-white";
  const parar = (evento: { stopPropagation: () => void }, acao: () => void) => {
    evento.stopPropagation();
    acao();
  };
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="inline-flex h-10 w-10 items-center justify-center rounded text-gray-600 hover:bg-gray-100 hover:text-gray-800"
          aria-label={`Ações de ${nome}`}
          onClick={evento => evento.stopPropagation()}
        >
          <span className="material-icons text-[20px]">more_vert</span>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" side="bottom" collisionPadding={8} className="min-w-[160px] z-[100]">
        <DropdownMenuItem className={item} onClick={evento => parar(evento, onExtrato)}>Extrato</DropdownMenuItem>
        <DropdownMenuItem className={item} onClick={evento => parar(evento, onEditar)}>Editar</DropdownMenuItem>
        <DropdownMenuItem className={item} onClick={evento => parar(evento, onCorrigirSaldo)}>Corrigir saldo inicial</DropdownMenuItem>
        <DropdownMenuItem
          className={perigo ? "text-[12px] cursor-pointer text-[#DC2626] focus:text-white data-[highlighted]:text-white" : item}
          onClick={evento => parar(evento, onSituacao)}
        >
          {rotuloSituacao}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function Campo({ label, erro, children }: { label: string; erro?: string; children: ReactNode }) {
  return (
    <label className="block min-w-0">
      <span className="block text-[10px] uppercase tracking-wide text-gray-500 mb-1">{label}</span>
      {children}
      {erro ? <span className="block text-[11px] text-red-600 mt-1">{erro}</span> : null}
    </label>
  );
}
