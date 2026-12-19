import { useEffect, useState, type ReactNode } from "react";
import { useLocation, useParams } from "wouter";
import { toast } from "sonner";
import AppLayout from "@/components/AppLayout";
import { FD_PRIMARY, FormDatePicker, FormInput, FormLabel, FormSelect } from "@/components/FormFields";
import { SelectItem } from "@/components/ui/select";
import { formatDateInputLocal } from "@/lib/date-utils";
import { fazendasParaLancamento } from "@/lib/fazendasListagem";
import { trpc } from "@/lib/trpc";
import {
  FINANCEIRO_CONTAS_V2_PATH,
  MSG_CONTAS_V2_CARREGANDO,
  MSG_CONTAS_V2_ERRO,
  OPCOES_TIPO_CONTA_V2,
  ROTULO_CONTA_DA_EMPRESA,
  opcoesBancoContaV2,
  validarCadastroContaV2,
  type ContaFinanceiraV2Oficial,
  type ErrosCadastroContaV2,
} from "@/lib/contasFinanceirasV2";
import { validarEdicaoContaV2 } from "@/lib/caixaBancosV2";
import { CampoValor } from "@/pages/ContasAReceberNovaPage";

const SEM_BANCO = "__sem_banco__";
const SEM_FAZENDA = "__sem_fazenda__";

const formVazio = () => ({
  nome: "",
  tipo: "",
  saldoAbertura: "0,00",
  dataSaldoAbertura: formatDateInputLocal(),
  banco: "",
  agencia: "",
  numeroConta: "",
  fazendaId: "",
});

export default function ContasFinanceirasV2CadastroPage() {
  const params = useParams<{ id?: string }>();
  const contaId = Number(params.id);
  const edicao = Number.isInteger(contaId) && contaId > 0;
  const [, setLocation] = useLocation();
  const utils = trpc.useUtils();
  const [form, setForm] = useState(formVazio);
  const [erros, setErros] = useState<ErrosCadastroContaV2>({});
  const voltar = () => setLocation(FINANCEIRO_CONTAS_V2_PATH);

  const fazendasQuery = trpc.fazendas.list.useQuery();
  const fazendas = fazendasParaLancamento(fazendasQuery.data ?? []);
  const detalhe = trpc.financeiroV2.contasGet.useQuery(
    { id: contaId },
    { enabled: edicao },
  );
  const conta = detalhe.data as ContaFinanceiraV2Oficial | undefined;

  useEffect(() => {
    if (!conta) return;
    setForm({
      nome: conta.nome,
      tipo: conta.tipo,
      saldoAbertura: String(conta.saldoAbertura),
      dataSaldoAbertura: conta.dataSaldoAbertura,
      banco: conta.banco ?? "",
      agencia: conta.agencia ?? "",
      numeroConta: conta.numeroConta ?? "",
      fazendaId: conta.fazendaId ? String(conta.fazendaId) : "",
    });
    setErros({});
  }, [conta]);

  const criar = trpc.financeiroV2.contasCreate.useMutation({
    onSuccess: async () => {
      toast.success("Conta financeira cadastrada.");
      await utils.financeiroV2.contasList.invalidate();
      voltar();
    },
    onError: erro => toast.error(erro.message || "Não foi possível cadastrar a conta."),
  });
  const editar = trpc.financeiroV2.contasUpdate.useMutation({
    onSuccess: async () => {
      toast.success("Conta atualizada.");
      await utils.financeiroV2.contasList.invalidate();
      voltar();
    },
    onError: erro => toast.error(erro.message || "Não foi possível editar a conta."),
  });

  const enviar = () => {
    if (edicao) {
      const validado = validarEdicaoContaV2(form);
      if (!validado.ok) {
        setErros(validado.erros);
        return;
      }
      setErros({});
      editar.mutate({ id: contaId, ...validado.payload });
      return;
    }
    const validado = validarCadastroContaV2(form);
    if (!validado.ok) {
      setErros(validado.erros);
      return;
    }
    setErros({});
    criar.mutate(validado.payload);
  };

  const ocupado = criar.isPending || editar.isPending;
  const titulo = edicao ? "Editar conta" : "Cadastrar conta";

  return (
    <AppLayout>
      <div className="conta-formulario">
        <style>{`
          .conta-formulario input,
          .conta-formulario [data-slot="select-trigger"],
          .conta-formulario [data-slot="select-trigger"] span {
            font-size: 14px;
            font-weight: 400;
          }
          .conta-formulario .conta-acao { font-size: 14px; font-weight: 600; }
        `}</style>
        <button
          type="button"
          onClick={voltar}
          className="mb-4 flex items-center gap-1.5 text-gray-500 hover:text-gray-800 transition-colors group"
        >
          <span className="material-icons text-[18px] group-hover:-translate-x-0.5 transition-transform">arrow_back</span>
          <span className="text-[13px]">Voltar</span>
        </button>
        <form
          autoComplete="off"
          onSubmit={evento => {
            evento.preventDefault();
            enviar();
          }}
        >
          <div className="bg-white border border-gray-200 rounded shadow-sm mb-5 px-5 py-4">
            <h1 className="text-gray-900" style={{ fontFamily: "Inter, sans-serif", fontSize: "24px", fontWeight: 600 }}>
              {titulo}
            </h1>
          </div>
          {edicao && detalhe.isLoading ? (
            <p className="text-[14px] text-gray-400">{MSG_CONTAS_V2_CARREGANDO}</p>
          ) : edicao && detalhe.error ? (
            <p className="text-[14px] text-gray-600">{detalhe.error.message || MSG_CONTAS_V2_ERRO}</p>
          ) : edicao && !conta ? (
            <p className="text-[14px] text-gray-600">Conta não encontrada.</p>
          ) : (
            <>
              <section className="bg-white border border-gray-200 rounded shadow-sm overflow-hidden">
                <div className="px-5 py-4 border-b border-gray-100">
                  <h2 className="text-[#4ECDC4]" style={{ fontFamily: "Inter, sans-serif", fontSize: "16px", fontWeight: 600 }}>
                    Dados da conta
                  </h2>
                </div>
                <div className="p-5">
                  <CamposConta form={form} setForm={setForm} erros={erros} incluirAbertura={!edicao} fazendas={fazendas} />
                </div>
              </section>
              <div className="pt-5 flex justify-end gap-3">
                <button
                  type="button"
                  onClick={voltar}
                  className="conta-acao px-6 py-2 rounded-full uppercase tracking-wide bg-white border border-gray-300 text-gray-800 hover:bg-gray-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={ocupado}
                  className="conta-acao px-6 py-2 rounded-full uppercase tracking-wide text-gray-800 hover:opacity-90 disabled:opacity-50"
                  style={{ backgroundColor: FD_PRIMARY }}
                >
                  {ocupado ? "Salvando..." : edicao ? "Salvar" : "Cadastrar"}
                </button>
              </div>
            </>
          )}
        </form>
      </div>
    </AppLayout>
  );
}

function CamposConta({
  form,
  setForm,
  erros,
  incluirAbertura,
  fazendas,
}: {
  form: ReturnType<typeof formVazio>;
  setForm: (fn: (atual: ReturnType<typeof formVazio>) => ReturnType<typeof formVazio>) => void;
  erros: ErrosCadastroContaV2;
  incluirAbertura: boolean;
  fazendas: Array<{ id: number; nome: string }>;
}) {
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
      <div className={incluirAbertura ? "grid grid-cols-1 items-end gap-4 lg:col-span-12 lg:grid-cols-[minmax(0,1fr)_180px_180px]" : "contents"}>
        <Campo className={incluirAbertura ? undefined : "lg:col-span-12"} label="Nome da conta" erro={erros.nome} required>
          <FormInput variant="light" required autoComplete="off" name="nome-da-conta" value={form.nome} invalid={Boolean(erros.nome)} onChange={nome => setForm(atual => ({ ...atual, nome }))} />
        </Campo>
        {incluirAbertura ? (
          <>
            <Campo label="Saldo de abertura" erro={erros.saldoAbertura} required>
              <CampoValor
                required
                autoComplete="off"
                value={form.saldoAbertura}
                invalid={Boolean(erros.saldoAbertura)}
                onChange={saldoAbertura => setForm(atual => ({ ...atual, saldoAbertura }))}
              />
            </Campo>
            <Campo label="Data do saldo de abertura" erro={erros.dataSaldoAbertura} required>
              <FormDatePicker variant="light" required value={form.dataSaldoAbertura} invalid={Boolean(erros.dataSaldoAbertura)} onChange={dataSaldoAbertura => setForm(atual => ({ ...atual, dataSaldoAbertura }))} />
            </Campo>
          </>
        ) : null}
      </div>
      <div className="grid grid-cols-1 gap-4 lg:col-span-12 lg:grid-cols-2">
        <Campo label="Tipo" erro={erros.tipo} required>
          <FormSelect variant="light" required value={form.tipo} invalid={Boolean(erros.tipo)} placeholder="Selecione o tipo" onChange={tipo => setForm(atual => ({ ...atual, tipo }))}>
            {OPCOES_TIPO_CONTA_V2.map(opcao => (
              <SelectItem key={opcao.value} value={opcao.value}>{opcao.label}</SelectItem>
            ))}
          </FormSelect>
        </Campo>
        <Campo label="Fazenda" erro={erros.fazendaId}>
          <FormSelect variant="light" value={form.fazendaId} invalid={Boolean(erros.fazendaId)} placeholder={ROTULO_CONTA_DA_EMPRESA} onChange={fazendaId => setForm(atual => ({ ...atual, fazendaId: fazendaId === SEM_FAZENDA ? "" : fazendaId }))}>
            <SelectItem value={SEM_FAZENDA}>{ROTULO_CONTA_DA_EMPRESA}</SelectItem>
            {fazendas.map(fazenda => (
              <SelectItem key={fazenda.id} value={String(fazenda.id)}>{fazenda.nome}</SelectItem>
            ))}
          </FormSelect>
        </Campo>
      </div>
      <Campo className="lg:col-span-6" label="Banco" erro={erros.banco}>
        <FormSelect variant="light" value={form.banco} invalid={Boolean(erros.banco)} placeholder="Selecione o banco" side="top" onChange={banco => setForm(atual => ({ ...atual, banco: banco === SEM_BANCO ? "" : banco }))}>
          <SelectItem value={SEM_BANCO}>Não informar</SelectItem>
          {opcoesBancoContaV2(form.banco).map(banco => (
            <SelectItem key={banco} value={banco}>{banco}</SelectItem>
          ))}
        </FormSelect>
      </Campo>
      <Campo className="lg:col-span-3" label="Agência" erro={erros.agencia}>
        <FormInput variant="light" autoComplete="off" name="agencia-bancaria" value={form.agencia} invalid={Boolean(erros.agencia)} onChange={agencia => setForm(atual => ({ ...atual, agencia }))} />
      </Campo>
      <Campo className="lg:col-span-3" label="Número da conta" erro={erros.numeroConta}>
        <FormInput variant="light" autoComplete="off" name="numero-conta-bancaria" inputMode="text" value={form.numeroConta} invalid={Boolean(erros.numeroConta)} onChange={numeroConta => setForm(atual => ({ ...atual, numeroConta }))} />
      </Campo>
    </div>
  );
}

function Campo({
  className,
  label,
  erro,
  required,
  children,
}: {
  className?: string;
  label: string;
  erro?: string;
  required?: boolean;
  children: ReactNode;
}) {
  return (
    <div className={className ? `min-w-0 ${className}` : "min-w-0"}>
      <FormLabel required={required}>{label}</FormLabel>
      {children}
      {erro ? <span className="block text-[12px] text-red-600 mt-1">{erro}</span> : null}
    </div>
  );
}
