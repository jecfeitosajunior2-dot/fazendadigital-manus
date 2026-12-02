import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useLocation, useSearch } from "wouter";
import { ChevronDown } from "lucide-react";
import { toast } from "sonner";
import AppLayout from "@/components/AppLayout";
import { FD_PRIMARY, FormDatePicker, FormInput, FormSelect, formControlFlatCls } from "@/components/FormFields";
import { SelectItem } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { formatDateInputLocal } from "@/lib/date-utils";
import { trpc } from "@/lib/trpc";
import { fazendasParaLancamento } from "@/lib/fazendasListagem";
import { contasAReceberDetalhePath, filtrosContasAReceberTodasDatas } from "@/lib/contasAReceberListagem";
import {
  MSG_RECEITA_CADASTRADA,
  MSG_RECEITA_OCUPADA,
  aplicarModalidadeReceita,
  aplicarQuantidadeReceita,
  caminhoListaApartirDaReceita,
  caminhoNovaFazendaReceita,
  caminhoNovaPessoaReceita,
  caminhoNovaReceita,
  completarReceitaComRetorno,
  guardarRascunhoReceita,
  lerRascunhoReceita,
  limparRascunhoReceita,
  mensagemErroReceitaManual,
  novaChaveIdempotenciaTituloManual,
  pagadoresAtivosReceita,
  rascunhoReceitaVazio,
  redistribuirParcelasReceita,
  validarReceitaManual,
  type ErrosReceitaManual,
  type ModalidadeReceitaManual,
  type RascunhoReceitaManual,
} from "@/lib/contasAReceberReceita";

function pessoaDaQuery(search: string): string {
  const bruto = search.startsWith("?") ? search.slice(1) : search;
  return new URLSearchParams(bruto).get("pessoaId")?.trim() ?? "";
}

function pesquisaDaQuery(search: string): string {
  const bruto = search.startsWith("?") ? search.slice(1) : search;
  return new URLSearchParams(bruto).get("q")?.trim() ?? "";
}

function fazendaDaQuery(search: string): string {
  const bruto = search.startsWith("?") ? search.slice(1) : search;
  return new URLSearchParams(bruto).get("fazendaId")?.trim() ?? "";
}

function textoParecido(valor: string): string {
  return valor.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("pt-BR").trim();
}

export default function ContasAReceberNovaPage() {
  const [, setLocation] = useLocation();
  const search = useSearch();
  const utils = trpc.useUtils();
  const hojeISO = formatDateInputLocal();
  const [receita, setReceita] = useState<RascunhoReceitaManual>(() => lerRascunhoReceita() ?? rascunhoReceitaVazio(hojeISO));
  const retornoAplicado = useRef(false);
  const [errosReceita, setErrosReceita] = useState<ErrosReceitaManual>({});
  const chaveReceitaRef = useRef(novaChaveIdempotenciaTituloManual());
  const fazendasQuery = trpc.fazendas.list.useQuery();
  const fazendas = fazendasQuery.data ?? [];
  const pessoasQuery = trpc.pessoas.list.useQuery();
  const pagadores = pagadoresAtivosReceita(pessoasQuery.data ?? []);
  const filtros = useMemo(
    () => ({ ...filtrosContasAReceberTodasDatas(hojeISO), pesquisa: pesquisaDaQuery(search) }),
    [hojeISO, search],
  );
  const criarReceita = trpc.financeiroV2.titulosCreateManual.useMutation({
    onSuccess: async resultado => {
      toast.success(MSG_RECEITA_CADASTRADA);
      chaveReceitaRef.current = novaChaveIdempotenciaTituloManual();
      await utils.financeiroV2.titulosList.invalidate();
      limparRascunhoReceita();
      if (resultado.id) setLocation(contasAReceberDetalhePath(resultado.id, filtros));
      else setLocation(caminhoListaApartirDaReceita(search));
    },
    onError: erro => toast.error(mensagemErroReceitaManual(erro.data?.code, erro.message)),
  });

  useEffect(() => {
    limparRascunhoReceita();
  }, []);

  const fazendasAtivas = useMemo(() => fazendasParaLancamento(fazendas), [fazendas]);
  useEffect(() => {
    if (retornoAplicado.current) return;
    const pessoaId = pessoaDaQuery(search);
    const fazendaId = fazendaDaQuery(search);
    if (pessoaId && pessoasQuery.isLoading) return;
    if (fazendaId && fazendasQuery.isLoading) return;
    retornoAplicado.current = true;
    setReceita(atual => completarReceitaComRetorno(atual, {
      pessoaId: pessoaId && pagadores.some(pessoa => String(pessoa.id) === pessoaId) ? pessoaId : undefined,
      fazendaId: fazendaId && fazendasAtivas.some(fazenda => String(fazenda.id) === fazendaId) ? fazendaId : undefined,
    }));
  }, [fazendasAtivas, fazendasQuery.isLoading, pagadores, pessoasQuery.isLoading, search]);

  const sairParaCadastro = (caminho: string) => {
    guardarRascunhoReceita(receita);
    setLocation(caminho);
  };

  const voltar = () => {
    limparRascunhoReceita();
    setLocation(caminhoListaApartirDaReceita(search));
  };

  const enviarReceita = () => {
    if (criarReceita.isPending) {
      toast.error(MSG_RECEITA_OCUPADA);
      return;
    }
    const validado = validarReceitaManual({ rascunho: receita, pagadores, fazendas });
    if (!validado.ok) {
      setErrosReceita(validado.erros);
      return;
    }
    setErrosReceita({});
    criarReceita.mutate({ ...validado.payload, idempotencyKey: chaveReceitaRef.current });
  };

  return (
    <AppLayout>
      <div className="receita-formulario">
        <button
          type="button"
          onClick={voltar}
          className="mb-4 flex items-center gap-1.5 text-gray-500 hover:text-gray-800 transition-colors group"
        >
          <span className="material-icons text-[18px] group-hover:-translate-x-0.5 transition-transform">arrow_back</span>
          <span className="text-[13px]">Voltar</span>
        </button>
        <form
          onSubmit={evento => {
            evento.preventDefault();
            enviarReceita();
          }}
        >
          <div className="bg-white border border-gray-200 rounded shadow-sm mb-5 px-5 py-4">
            <h1 className="text-gray-900" style={{ fontFamily: "Inter, sans-serif", fontSize: "24px", fontWeight: 600 }}>
              Cadastrar Receita
            </h1>
          </div>
          <div className="bg-white border border-gray-200 rounded shadow-sm px-5 py-5 space-y-4 mb-5">
            <h2 className="text-[#4ECDC4]" style={{ fontFamily: "Inter, sans-serif", fontSize: "16px", fontWeight: 600 }}>
              Informações do lançamento
            </h2>
            <div className="grid grid-cols-1 items-start gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_180px]">
              <Campo label="Cliente" erro={errosReceita.pessoaId}>
                <CampoBusca
                  required
                  value={receita.pessoaId}
                  invalid={Boolean(errosReceita.pessoaId)}
                  placeholder="Digite o nome"
                  opcoes={pagadores.map(pessoa => ({ id: String(pessoa.id), nome: pessoa.nome }))}
                  cadastrarRotulo="Cadastrar parceiro"
                  onChange={pessoaId => setReceita(atual => ({ ...atual, pessoaId }))}
                  onCadastrar={() => sairParaCadastro(caminhoNovaPessoaReceita(caminhoNovaReceita(search)))}
                />
              </Campo>
              <Campo label="Fazenda" erro={errosReceita.fazendaOrigemId}>
                <CampoBusca
                  required
                  value={receita.fazendaOrigemId}
                  invalid={Boolean(errosReceita.fazendaOrigemId)}
                  placeholder="Digite a fazenda"
                  opcoes={fazendasAtivas.map(fazenda => ({ id: String(fazenda.id), nome: fazenda.nome }))}
                  cadastrarRotulo="Cadastrar fazenda"
                  onChange={fazendaOrigemId => setReceita(atual => ({ ...atual, fazendaOrigemId }))}
                  onCadastrar={() => sairParaCadastro(caminhoNovaFazendaReceita(caminhoNovaReceita(search)))}
                />
              </Campo>
              <Campo label="Data de emissão" erro={errosReceita.dataCompetencia}>
                <FormDatePicker
                  variant="light"
                  required
                  value={receita.dataCompetencia}
                  invalid={Boolean(errosReceita.dataCompetencia)}
                  onChange={dataCompetencia => setReceita(atual => ({ ...atual, dataCompetencia }))}
                />
              </Campo>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Campo label="Descrição" erro={errosReceita.descricao}>
                <FormInput
                  variant="light"
                  required
                  value={receita.descricao}
                  invalid={Boolean(errosReceita.descricao)}
                  onChange={descricao => setReceita(atual => ({ ...atual, descricao }))}
                />
              </Campo>
              <Campo label="Valor total" erro={errosReceita.valorOriginal}>
                <FormInput
                  variant="light"
                  required
                  inputMode="decimal"
                  value={receita.valorOriginal}
                  invalid={Boolean(errosReceita.valorOriginal)}
                  onChange={valorOriginal => setReceita(atual => redistribuirParcelasReceita({ ...atual, valorOriginal }))}
                />
              </Campo>
            </div>
          </div>
          <div className="bg-white border border-gray-200 rounded shadow-sm px-5 py-5 space-y-4">
            <h2 className="text-[#4ECDC4]" style={{ fontFamily: "Inter, sans-serif", fontSize: "16px", fontWeight: 600 }}>
              Condição de pagamento
            </h2>
            <Campo label="Condição de recebimento">
              <FormSelect
                variant="light"
                value={receita.modalidade}
                onChange={modalidade => setReceita(atual => aplicarModalidadeReceita(atual, modalidade as ModalidadeReceitaManual))}
              >
                <SelectItem value="unico">Recebimento único</SelectItem>
                <SelectItem value="parcelado">Parcelado</SelectItem>
                <SelectItem value="a_definir">Definir vencimentos depois</SelectItem>
              </FormSelect>
            </Campo>
            {receita.modalidade === "parcelado" ? (
              <Campo label="Quantidade de parcelas" erro={errosReceita.quantidade}>
                <FormInput
                  variant="light"
                  inputMode="numeric"
                  value={String(receita.quantidade || "")}
                  invalid={Boolean(errosReceita.quantidade)}
                  onChange={quantidade => setReceita(atual => aplicarQuantidadeReceita(atual, Number(quantidade) || 2))}
                />
              </Campo>
            ) : null}
            {receita.modalidade !== "a_definir" ? receita.linhas.map(linha => (
              <div key={linha.numero} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Campo
                  label={receita.modalidade === "unico" ? "Vencimento" : `Parcela ${linha.numero} — valor`}
                  erro={receita.modalidade === "unico"
                    ? errosReceita.linhas?.[linha.numero]?.vencimento
                    : errosReceita.linhas?.[linha.numero]?.valor}
                >
                  {receita.modalidade === "unico" ? (
                    <FormDatePicker
                      variant="light"
                      required
                      value={linha.vencimento}
                      invalid={Boolean(errosReceita.linhas?.[linha.numero]?.vencimento)}
                      onChange={vencimento => setReceita(atual => ({
                        ...atual,
                        linhas: atual.linhas.map(item => item.numero === linha.numero ? { ...item, vencimento } : item),
                      }))}
                    />
                  ) : (
                    <FormInput
                      variant="light"
                      inputMode="decimal"
                      value={linha.valor}
                      invalid={Boolean(errosReceita.linhas?.[linha.numero]?.valor)}
                      onChange={valor => setReceita(atual => ({
                        ...atual,
                        linhas: atual.linhas.map(item => item.numero === linha.numero ? { ...item, valor } : item),
                      }))}
                    />
                  )}
                </Campo>
                {receita.modalidade === "unico" ? (
                  <Campo label="Valor da parcela" erro={errosReceita.linhas?.[linha.numero]?.valor}>
                    <FormInput variant="light" readOnly value={linha.valor} />
                  </Campo>
                ) : (
                  <Campo label={`Vencimento ${linha.numero}`} erro={errosReceita.linhas?.[linha.numero]?.vencimento}>
                    <FormDatePicker
                      variant="light"
                      required
                      value={linha.vencimento}
                      invalid={Boolean(errosReceita.linhas?.[linha.numero]?.vencimento)}
                      onChange={vencimento => setReceita(atual => ({
                        ...atual,
                        linhas: atual.linhas.map(item => item.numero === linha.numero ? { ...item, vencimento } : item),
                      }))}
                    />
                  </Campo>
                )}
              </div>
            )) : (
              <p className="text-[13px] text-gray-500">O vencimento pode ser definido depois, no detalhe. Enquanto isso, a receita não aceita recebimento.</p>
            )}
            <Campo label="Observações (opcional)">
              <FormInput
                variant="light"
                value={receita.observacoes}
                onChange={observacoes => setReceita(atual => ({ ...atual, observacoes }))}
              />
            </Campo>
            {errosReceita.geral ? <p className="text-[12px] text-red-600">{errosReceita.geral}</p> : null}
          </div>
          <div className="pt-4 flex justify-end gap-3">
            <button
              type="button"
              onClick={voltar}
              disabled={criarReceita.isPending}
              className="px-6 py-2 rounded-full uppercase tracking-wide bg-white border border-gray-300 text-gray-800 hover:bg-gray-50 disabled:opacity-50"
              style={{ fontFamily: "Inter, sans-serif", fontSize: "14px", fontWeight: 600 }}
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={criarReceita.isPending}
              className="px-6 py-2 rounded-full uppercase tracking-wide text-gray-800 hover:opacity-90 disabled:opacity-50"
              style={{ backgroundColor: FD_PRIMARY, fontFamily: "Inter, sans-serif", fontSize: "14px", fontWeight: 600 }}
            >
              {criarReceita.isPending ? "Salvando..." : "Cadastrar receita"}
            </button>
          </div>
        </form>
      </div>
    </AppLayout>
  );
}

function CampoBusca({
  opcoes,
  value,
  onChange,
  onCadastrar,
  cadastrarRotulo,
  placeholder,
  required,
  invalid,
}: {
  opcoes: { id: string; nome: string }[];
  value: string;
  onChange: (id: string) => void;
  onCadastrar: () => void;
  cadastrarRotulo: string;
  placeholder: string;
  required?: boolean;
  invalid?: boolean;
}) {
  const [aberto, setAberto] = useState(false);
  const [texto, setTexto] = useState("");
  const [editando, setEditando] = useState(false);
  const escolhida = opcoes.find(opcao => opcao.id === value);
  const consulta = editando ? texto.trim() : "";
  const consultaNormal = textoParecido(consulta);
  const filtradas = opcoes.filter(opcao => textoParecido(opcao.nome).includes(consultaNormal));
  const jaCadastrada = consultaNormal.length > 0 && opcoes.some(opcao => textoParecido(opcao.nome) === consultaNormal);
  const mostrarCadastro = !jaCadastrada;

  return (
    <div
      className="relative"
      onBlur={evento => {
        if (!evento.currentTarget.contains(evento.relatedTarget as Node | null)) {
          setAberto(false);
          setEditando(false);
        }
      }}
    >
      <div
        className={cn(
          formControlFlatCls,
          "flex items-center gap-2 bg-white",
          required && !invalid && "border-l-[3px] border-l-[#4ECDC4]",
          invalid && "border-red-500 border-l-[3px] border-l-red-500",
        )}
      >
        <input
          type="text"
          value={editando ? texto : (escolhida?.nome ?? "")}
          placeholder={placeholder}
          aria-invalid={invalid || undefined}
          aria-expanded={aberto}
          className="w-full min-w-0 flex-1 bg-transparent border-0 outline-none p-0 text-[13px] text-gray-800 placeholder:text-gray-400"
          onFocus={() => setAberto(true)}
          onChange={evento => {
            setTexto(evento.target.value);
            setEditando(true);
            setAberto(true);
            if (value) onChange("");
          }}
        />
        <button
          type="button"
          tabIndex={-1}
          aria-label="Abrir lista"
          className="shrink-0 text-gray-500"
          onMouseDown={evento => evento.preventDefault()}
          onClick={() => setAberto(atual => !atual)}
        >
          <ChevronDown className="h-4 w-4" />
        </button>
      </div>
      {aberto ? (
        <div className="absolute z-30 mt-1 w-full overflow-hidden rounded border border-gray-200 bg-white shadow-md">
          <ul className="max-h-48 overflow-auto py-1">
            {filtradas.map(opcao => (
              <li key={opcao.id}>
                <button
                  type="button"
                  className="w-full px-3 py-2 text-left text-[13px] text-gray-800 hover:bg-gray-50"
                  onMouseDown={evento => evento.preventDefault()}
                  onClick={() => {
                    onChange(opcao.id);
                    setEditando(false);
                    setAberto(false);
                  }}
                >
                  {opcao.nome}
                </button>
              </li>
            ))}
            {filtradas.length === 0 ? (
              <li className="px-3 py-2 text-[12px] text-gray-500">Nenhum cadastro com esse nome.</li>
            ) : null}
          </ul>
          {mostrarCadastro ? (
            <button
              type="button"
              className="w-full border-t border-gray-100 px-3 py-2 text-left text-[13px] font-semibold hover:bg-gray-50"
              style={{ color: FD_PRIMARY }}
              onMouseDown={evento => evento.preventDefault()}
              onClick={onCadastrar}
            >
              {cadastrarRotulo}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function Campo({ label, erro, children }: { label: string; erro?: string; children: ReactNode }) {
  return (
    <div className="block min-w-0">
      <span className="mb-1.5 block text-[13px] font-medium text-gray-700" style={{ fontFamily: "Inter, sans-serif" }}>{label}</span>
      {children}
      {erro ? <span className="mt-1 block text-[12px] text-red-600">{erro}</span> : null}
    </div>
  );
}
