import { useState } from "react";
import { toast } from "sonner";
import { FormDatePicker, FormSelect } from "@/components/FormFields";
import { SelectItem } from "@/components/ui/select";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover";
import { formatDateBR, formatDateInputLocal } from "@/lib/date-utils";
import {
  intervaloFiltroVencimento,
  type FiltroVencimentoReceber,
} from "@/lib/contasAReceberListagem";
import {
  periodoMesAnterior,
  periodoMesSeguinte,
  rotuloMesAno,
} from "@/lib/contasAPagarListagem";

const FONTE = "'Inter', sans-serif";

function mesDeHoje(hojeISO: string): FiltroVencimentoReceber {
  return { modo: "mes", anoMes: hojeISO.slice(0, 7) };
}

function anoDeHoje(hojeISO: string): FiltroVencimentoReceber {
  return { modo: "ano", ano: hojeISO.slice(0, 4) };
}

function deslocarFiltro(filtro: FiltroVencimentoReceber, hojeISO: string, sentido: -1 | 1): FiltroVencimentoReceber {
  if (filtro.modo === "mes") {
    const base = { tipo: "mes" as const, anoMes: filtro.anoMes };
    const proximo = sentido < 0 ? periodoMesAnterior(base, hojeISO) : periodoMesSeguinte(base, hojeISO);
    return { modo: "mes", anoMes: proximo.anoMes };
  }
  if (filtro.modo === "ano") return { modo: "ano", ano: String(Number(filtro.ano) + sentido) };
  return filtro;
}

function rotuloIntervalo(filtro: FiltroVencimentoReceber): string {
  const intervalo = intervaloFiltroVencimento(filtro);
  if (!intervalo?.de || !intervalo.ate) return "Período personalizado";
  if (intervalo.de === intervalo.ate) return formatDateBR(intervalo.de);
  return `${formatDateBR(intervalo.de)} – ${formatDateBR(intervalo.ate)}`;
}

export function rotuloPeriodoListaCv(filtro: FiltroVencimentoReceber): string {
  if (filtro.modo === "todas") return "Todo o período";
  if (filtro.modo === "hoje") return "Hoje";
  if (filtro.modo === "mes") return rotuloMesAno(filtro.anoMes);
  if (filtro.modo === "ano") return filtro.ano;
  return rotuloIntervalo(filtro);
}

export function FaixaFiltrosListaCv({
  filtroPeriodo,
  onPeriodo,
  fazendaId,
  fazendas,
  onFazenda,
  status,
  opcoesStatus,
  onStatus,
  totalTexto,
}: {
  filtroPeriodo: FiltroVencimentoReceber;
  onPeriodo: (filtro: FiltroVencimentoReceber) => void;
  fazendaId: string;
  fazendas: ReadonlyArray<{ id: number; nome: string }>;
  onFazenda: (id: string) => void;
  status: string;
  opcoesStatus: ReadonlyArray<{ value: string; label: string }>;
  onStatus: (status: string) => void;
  totalTexto: string;
}) {
  const hojeISO = formatDateInputLocal();
  const [painelAberto, setPainelAberto] = useState(false);
  const inicioMes = `${hojeISO.slice(0, 7)}-01`;
  const [rascunhoDe, setRascunhoDe] = useState(inicioMes);
  const [rascunhoAte, setRascunhoAte] = useState(hojeISO);

  const abrirPainel = () => {
    if (filtroPeriodo.modo === "personalizado" && (filtroPeriodo.de || filtroPeriodo.ate)) {
      setRascunhoDe(filtroPeriodo.de || inicioMes);
      setRascunhoAte(filtroPeriodo.ate || hojeISO);
    } else {
      setRascunhoDe(inicioMes);
      setRascunhoAte(hojeISO);
    }
    setPainelAberto(true);
  };

  const aplicarPeriodo = () => {
    if (!rascunhoDe || !rascunhoAte) return;
    if (rascunhoDe > rascunhoAte) {
      toast.error("Data inicial não pode ser maior que a data final.");
      return;
    }
    onPeriodo({ modo: "personalizado", de: rascunhoDe, ate: rascunhoAte });
    setPainelAberto(false);
  };

  return (
    <div className="mb-3 flex w-full flex-wrap items-center gap-3">
      <div className="inline-flex items-center min-h-[44px] rounded border border-gray-200 bg-white">
        <button
          type="button"
          onClick={() => onPeriodo(deslocarFiltro(filtroPeriodo, hojeISO, -1))}
          disabled={filtroPeriodo.modo !== "mes" && filtroPeriodo.modo !== "ano"}
          className="h-11 w-9 inline-flex items-center justify-center text-gray-600 hover:bg-gray-50 rounded-l disabled:opacity-40"
          aria-label="Mês anterior"
        >
          <span className="material-icons text-[18px]">chevron_left</span>
        </button>
        <Popover open={painelAberto} onOpenChange={setPainelAberto}>
          <PopoverAnchor asChild>
            <div className="inline-flex items-center">
              {filtroPeriodo.modo === "personalizado" ? (
                <button
                  type="button"
                  onClick={abrirPainel}
                  className="inline-flex h-11 min-w-[168px] items-center justify-center px-3 text-gray-800"
                  style={{ fontFamily: FONTE, fontSize: "14px", fontWeight: 600 }}
                  aria-label="Ajustar período"
                >
                  {rotuloPeriodoListaCv(filtroPeriodo)}
                </button>
              ) : null}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    className={`inline-flex h-11 items-center justify-center gap-1 text-gray-800 ${filtroPeriodo.modo === "personalizado" ? "w-9" : "min-w-[200px] px-3"}`}
                    style={{ fontFamily: FONTE, fontSize: "14px", fontWeight: 600 }}
                    aria-label="Opções de período"
                  >
                    {filtroPeriodo.modo === "personalizado" ? null : rotuloPeriodoListaCv(filtroPeriodo)}
                    <span className="material-icons text-[18px] text-gray-500">expand_more</span>
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="min-w-[220px] z-[100]">
                  {([
                    ["todas", "Todo o período"],
                    ["hoje", "Hoje"],
                    ["mes", "Este mês"],
                    ["ano", "Este ano"],
                    ["personalizado", "Período personalizado"],
                  ] as const).map(([modo, rotulo]) => (
                    <DropdownMenuItem
                      key={modo}
                      className="text-[13px] cursor-pointer"
                      onClick={() => {
                        if (modo === "hoje") onPeriodo({ modo: "hoje" });
                        else if (modo === "mes") onPeriodo(filtroPeriodo.modo === "mes" ? filtroPeriodo : mesDeHoje(hojeISO));
                        else if (modo === "ano") onPeriodo(filtroPeriodo.modo === "ano" ? filtroPeriodo : anoDeHoje(hojeISO));
                        else if (modo === "personalizado") window.setTimeout(abrirPainel, 0);
                        else onPeriodo({ modo: "todas" });
                      }}
                    >
                      {rotulo}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </PopoverAnchor>
          <PopoverContent
            align="start"
            className="z-[100] w-auto p-4"
            onInteractOutside={evento => evento.preventDefault()}
            onFocusOutside={evento => evento.preventDefault()}
          >
            <div className="flex items-end gap-2">
              <label className="flex w-[158px] flex-col gap-1 text-[12px] text-gray-500" style={{ fontFamily: FONTE }}>
                Data inicial
                <FormDatePicker variant="light" minHeight={42} value={rascunhoDe} onChange={setRascunhoDe} aria-label="Data inicial" />
              </label>
              <span className="pb-2 text-[13px] text-gray-500">até</span>
              <label className="flex w-[158px] flex-col gap-1 text-[12px] text-gray-500" style={{ fontFamily: FONTE }}>
                Data final
                <FormDatePicker variant="light" minHeight={42} value={rascunhoAte} onChange={setRascunhoAte} aria-label="Data final" />
              </label>
            </div>
            <div className="mt-4 flex items-center justify-end gap-2">
              <button type="button" onClick={() => setPainelAberto(false)} className="min-h-[36px] rounded border border-gray-200 bg-white px-3 text-[13px] text-gray-700">
                Cancelar
              </button>
              <button
                type="button"
                onClick={aplicarPeriodo}
                disabled={!rascunhoDe || !rascunhoAte}
                className="min-h-[36px] rounded px-3 text-[13px] font-semibold text-white disabled:opacity-40"
                style={{ backgroundColor: "#4ECDC4" }}
              >
                Aplicar filtro
              </button>
            </div>
          </PopoverContent>
        </Popover>
        <button
          type="button"
          onClick={() => onPeriodo(deslocarFiltro(filtroPeriodo, hojeISO, 1))}
          disabled={filtroPeriodo.modo !== "mes" && filtroPeriodo.modo !== "ano"}
          className="h-11 w-9 inline-flex items-center justify-center text-gray-600 hover:bg-gray-50 rounded-r disabled:opacity-40"
          aria-label="Próximo mês"
        >
          <span className="material-icons text-[18px]">chevron_right</span>
        </button>
      </div>
      <div className="w-[240px] min-w-[180px]">
        <FormSelect
          variant="light"
          value={fazendaId || "todas"}
          onChange={valor => onFazenda(valor === "todas" ? "" : valor)}
          placeholder="Todas as fazendas"
          triggerClassName="h-11 min-h-[44px] text-[14px]"
        >
          <SelectItem value="todas">Todas as fazendas</SelectItem>
          {fazendas.map(fazenda => (
            <SelectItem key={fazenda.id} value={String(fazenda.id)}>
              {fazenda.nome}
            </SelectItem>
          ))}
        </FormSelect>
      </div>
      <div className="w-[200px] min-w-[160px]">
        <FormSelect
          variant="light"
          value={status || "todos"}
          onChange={onStatus}
          placeholder="Situação"
          triggerClassName="h-11 min-h-[44px] text-[14px]"
        >
          {opcoesStatus.map(opcao => (
            <SelectItem key={opcao.value} value={opcao.value}>
              {opcao.label}
            </SelectItem>
          ))}
        </FormSelect>
      </div>
      <p className="ml-auto flex items-baseline gap-2" aria-label="Total do período">
        <span className="uppercase text-gray-500" style={{ fontFamily: FONTE, fontSize: "12px", fontWeight: 500 }}>Total do período</span>
        <span className="tabular-nums text-gray-800" style={{ fontFamily: FONTE, fontSize: "16px", fontWeight: 600 }}>
          {totalTexto}
        </span>
      </p>
    </div>
  );
}
