import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { FD_PRIMARY, FormInput, FormLabel, formControlFlatCls } from "@/components/FormFields";
import { formatDateBR } from "@/lib/date-utils";
import { textoDigitandoValor, textoFormatadoValor } from "@/lib/contasAReceberReceita";
import { trpc } from "@/lib/trpc";
import { cn } from "@/lib/utils";
import {
  parseSaldoInicialCorrecao,
  textoSaldoInicialCampo,
  type ContaFinanceiraV2Oficial,
} from "@/lib/contasFinanceirasV2";

const FONTE = "'Inter', sans-serif";

function partesSaldo(bruto: string): { negativo: boolean; corpo: string } {
  const limpo = bruto.replace(/R\$\s?/gi, "").trim();
  const negativo = limpo.startsWith("-") || limpo.startsWith("−");
  return { negativo, corpo: negativo ? limpo.slice(1) : limpo };
}

function CampoSaldo({
  value,
  onChange,
  invalid,
  readOnly,
}: {
  value: string;
  onChange?: (valor: string) => void;
  invalid?: boolean;
  readOnly?: boolean;
}) {
  const [focado, setFocado] = useState(false);
  const { negativo, corpo } = partesSaldo(value);
  const formatado = corpo.trim() ? textoFormatadoValor(corpo) : "";
  const digitado = corpo.trim() ? textoDigitandoValor(corpo) : "";
  const miolo = focado && !readOnly ? digitado : formatado;
  const exibido = miolo ? `${negativo ? "-" : ""}${miolo}` : (negativo ? "-" : "");

  return (
    <div className={cn(
      formControlFlatCls,
      "flex items-center gap-1",
      readOnly ? "bg-gray-50 cursor-not-allowed" : "bg-white",
      !readOnly && !invalid && "border-l-[3px] border-l-[#4ECDC4]",
      invalid && "border-red-500 border-l-[3px] border-l-red-500",
    )}>
      <span className="shrink-0 text-[13px] text-gray-500">R$</span>
      <input
        inputMode="decimal"
        autoComplete="off"
        readOnly={readOnly}
        disabled={readOnly}
        value={exibido}
        placeholder="0,00"
        aria-invalid={invalid || undefined}
        className={cn(
          "w-full min-w-0 flex-1 bg-transparent border-0 outline-none p-0 text-[13px] placeholder:text-gray-400",
          readOnly ? "text-gray-600 cursor-not-allowed" : "text-gray-800",
        )}
        onFocus={() => setFocado(true)}
        onChange={evento => {
          if (readOnly || !onChange) return;
          const partes = partesSaldo(evento.target.value);
          const proximo = textoDigitandoValor(partes.corpo);
          onChange(`${partes.negativo ? "-" : ""}${proximo}`);
        }}
        onBlur={evento => {
          setFocado(false);
          if (readOnly || !onChange) return;
          const partes = partesSaldo(evento.target.value);
          const formatadoBlur = textoFormatadoValor(partes.corpo);
          onChange(formatadoBlur ? `${partes.negativo ? "-" : ""}${formatadoBlur}` : "");
        }}
      />
    </div>
  );
}

function Campo({ label, erro, children }: { label: string; erro?: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <FormLabel>{label}</FormLabel>
      {children}
      {erro ? <span className="mt-1 block text-[12px] text-red-600">{erro}</span> : null}
    </div>
  );
}

export function CorrigirSaldoInicialDialog({
  conta,
  aberto,
  onFechar,
}: {
  conta: ContaFinanceiraV2Oficial | null;
  aberto: boolean;
  onFechar: () => void;
}) {
  const utils = trpc.useUtils();
  const [texto, setTexto] = useState("");
  const [erro, setErro] = useState("");
  const corrigir = trpc.financeiroV2.contasCorrigirSaldoInicial.useMutation();

  useEffect(() => {
    if (!aberto || !conta) return;
    setTexto(textoSaldoInicialCampo(conta.saldoAbertura));
    setErro("");
  }, [aberto, conta?.id]);

  const confirmar = async () => {
    if (!conta || corrigir.isPending) return;
    const lido = parseSaldoInicialCorrecao(texto);
    if (!lido.ok) {
      setErro("Informe o saldo inicial.");
      return;
    }
    if (Math.round(Number(conta.saldoAbertura) * 100) === Math.round(lido.valor * 100)) {
      setErro("Informe um saldo inicial diferente do atual.");
      return;
    }
    setErro("");
    try {
      await corrigir.mutateAsync({ id: conta.id, saldoAbertura: lido.valor });
      await Promise.all([
        utils.financeiroV2.contasList.invalidate(),
        utils.financeiroV2.contasGet.invalidate(),
        utils.financeiroV2.movimentosExtrato.invalidate(),
      ]);
      toast.success("Saldo inicial corrigido.");
      onFechar();
    } catch (falha) {
      const mensagem = falha instanceof Error ? falha.message : "Não foi possível corrigir o saldo inicial.";
      toast.error(mensagem);
    }
  };

  return (
    <Dialog open={aberto} onOpenChange={proximo => { if (!proximo && !corrigir.isPending) onFechar(); }}>
      <DialogContent className="max-w-lg bg-white p-0 gap-0">
        <div className="px-5 py-4 border-b border-gray-100">
          <DialogTitle className="text-[16px] font-semibold text-gray-900" style={{ fontFamily: FONTE }}>
            Corrigir saldo inicial
          </DialogTitle>
          <DialogDescription className="sr-only">
            Corrigir o saldo inicial desta conta. A data de início permanece a mesma.
          </DialogDescription>
        </div>
        {conta ? (
          <form
            className="px-5 py-4 space-y-4"
            style={{ fontFamily: FONTE }}
            onSubmit={evento => {
              evento.preventDefault();
              void confirmar();
            }}
          >
            <Campo label="Conta">
              <FormInput variant="light" readOnly autoComplete="off" className="bg-gray-50 cursor-not-allowed" value={conta.nome} onChange={() => undefined} />
            </Campo>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Campo label="Saldo inicial atual">
                <CampoSaldo readOnly value={textoSaldoInicialCampo(conta.saldoAbertura)} />
              </Campo>
              <Campo label="Data de início">
                <FormInput variant="light" readOnly autoComplete="off" className="bg-gray-50 cursor-not-allowed" value={formatDateBR(conta.dataSaldoAbertura)} onChange={() => undefined} />
              </Campo>
            </div>
            <Campo label="Saldo atual">
              <CampoSaldo readOnly value={textoSaldoInicialCampo(conta.saldoAtual)} />
            </Campo>
            <Campo label="Novo saldo inicial" erro={erro}>
              <CampoSaldo
                value={texto}
                invalid={Boolean(erro)}
                onChange={valor => { setTexto(valor); setErro(""); }}
              />
            </Campo>
            <div className="flex items-center justify-between gap-2 border-t border-gray-100 pt-4">
              <button
                type="button"
                disabled={corrigir.isPending}
                className="min-h-[40px] rounded border border-gray-300 bg-white px-4 text-[14px] text-gray-700 disabled:opacity-40"
                onClick={() => onFechar()}
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={corrigir.isPending}
                className="min-h-[40px] rounded px-4 text-[14px] font-semibold text-white disabled:opacity-40"
                style={{ backgroundColor: FD_PRIMARY }}
              >
                {corrigir.isPending ? "Salvando..." : "Confirmar"}
              </button>
            </div>
          </form>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
