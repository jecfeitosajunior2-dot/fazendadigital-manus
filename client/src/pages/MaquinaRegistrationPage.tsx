import React, { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useLocation } from "wouter";
import AppLayout from "@/components/AppLayout";
import { fazendasParaLancamento } from "@/lib/fazendasListagem";
import { trpc } from "@/lib/trpc";
import { toast } from "sonner";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { cn, formatCurrencyBrl, parseCurrencyBrl } from "@/lib/utils";
import {
  FD_PRIMARY,
  FormLabel,
  FormInput,
  FormNativeSelect,
  FormTextarea,
  FormYearPicker,
  FormDatePicker,
  FieldBox,
} from "@/components/FormFields";
import {
  TIPOS_MAQUINA,
  getMarcasPorTipo,
  TIPOS_MEDIDOR,
  TIPOS_MEDIDOR_LABEL,
  sugerirTipoMedidor,
  labelIdentificadorMaquina,
  camposCadastroIncompletosMaquina,
  normalizarTipoMaquina,
  type TipoMedidor,
} from "@/lib/maquina-types";

/** Card de formulário — padrão Nova Venda / Novo Lote */
function FormCard({
  title,
  variant = "section",
  children,
  footer,
  subtitle,
}: {
  title: string;
  variant?: "page" | "section";
  children?: ReactNode;
  footer?: ReactNode;
  subtitle?: ReactNode;
}) {
  const hasBody = Boolean(children) || Boolean(footer);
  return (
    <div className="bg-white border border-gray-200 rounded shadow-sm overflow-hidden">
      <div className={cn("px-5 py-4", hasBody && "border-b border-gray-100")}>
        {variant === "page" ? (
          <>
            <h1
              className="text-[20px] font-semibold text-gray-900"
              style={{ fontFamily: "Fraunces, serif" }}
            >
              {title}
            </h1>
            {subtitle ? <p className="mt-1 text-[11px] text-gray-500">{subtitle}</p> : null}
          </>
        ) : (
          <h2 className="text-[13px] font-semibold text-[#4ECDC4]">{title}</h2>
        )}
      </div>
      {hasBody ? (
        <div className="p-5 space-y-4">
          {children}
          {footer ? (
            <div className="pt-4 border-t border-gray-100 flex flex-col-reverse sm:flex-row justify-end gap-3">
              {footer}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function maquinasListUrl(fazendaId?: string) {
  return fazendaId
    ? `/maquinas/visao-geral?fazendaId=${encodeURIComponent(fazendaId)}`
    : "/maquinas/visao-geral";
}

function parseFazendaIdParam(raw: string | null | undefined): string {
  const value = String(raw ?? "").trim();
  if (!/^\d+$/.test(value)) return "";
  return Number(value) > 0 ? value : "";
}

type ImageSlot =
  | { kind: "empty" }
  | { kind: "preview"; url: string; existingPath?: string }
  | { kind: "file"; file: File; previewUrl: string };

type FormState = {
  tipo: string;
  fazendaId: string;
  nome: string;
  valor: string;
  marca: string;
  modelo: string;
  placa: string;
  anoFabricacao: string;
  dataAquisicao: string;
  vidaUtil: string;
  estado: "novo" | "usado";
  tipoMedidor: TipoMedidor | "";
  leituraInicial: string;
  observacoes: string;
};

const emptyForm = (): FormState => ({
  tipo: "",
  fazendaId: "",
  nome: "",
  valor: "",
  marca: "",
  modelo: "",
  placa: "",
  anoFabricacao: "",
  dataAquisicao: "",
  vidaUtil: "",
  estado: "novo",
  tipoMedidor: "",
  leituraInicial: "",
  observacoes: "",
});

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result as string;
      resolve(result.split(",")[1] ?? "");
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function toDateInput(value: unknown): string {
  if (!value) return "";
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}/.test(value)) {
    return value.slice(0, 10);
  }
  const d = value instanceof Date ? value : new Date(String(value));
  if (Number.isNaN(d.getTime())) return "";
  return d.toISOString().slice(0, 10);
}

function FormRadioGroup({
  value,
  onChange,
  options,
}: {
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
}) {
  return (
    <FieldBox variant="light">
      <RadioGroup
        value={value}
        onValueChange={onChange}
        className="flex flex-wrap gap-4 px-3 py-2.5 min-h-[42px] items-center"
      >
        {options.map(opt => (
          <label
            key={opt.value}
            className="flex items-center gap-2 text-[12px] text-gray-700 cursor-pointer"
          >
            <RadioGroupItem value={opt.value} className="border-gray-400 text-[#4ECDC4]" />
            {opt.label}
          </label>
        ))}
      </RadioGroup>
    </FieldBox>
  );
}

function ImageUploadSlot({
  slot,
  onSelect,
  onRemove,
}: {
  slot: ImageSlot;
  onSelect: (file: File) => void;
  onRemove: () => void;
}) {
  const hasImage = slot.kind !== "empty";

  return (
    <div className="relative flex-1 min-w-0">
      <label
        className={cn(
          "flex flex-col items-center justify-center h-[120px] border border-dashed rounded cursor-pointer transition-colors",
          hasImage
            ? "border-gray-300 bg-gray-50"
            : "border-gray-300 hover:border-[#4ECDC4] hover:bg-gray-50/50",
        )}
      >
        {hasImage ? (
          <>
            <img
              src={slot.kind === "file" ? slot.previewUrl : slot.url}
              alt=""
              className="absolute inset-0 w-full h-full object-cover rounded"
            />
            <div className="absolute inset-0 bg-black/0 hover:bg-black/30 rounded transition-colors flex items-center justify-center opacity-0 hover:opacity-100">
              <span className="text-white text-[10px] font-medium bg-black/50 px-2 py-1 rounded">
                Alterar
              </span>
            </div>
          </>
        ) : (
          <>
            <span className="material-icons text-[28px] text-gray-400 mb-1">file_upload</span>
            <span className="text-[10px] text-gray-500 text-center px-2">Selecione uma imagem</span>
          </>
        )}
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp,image/gif"
          className="sr-only"
          onChange={e => {
            const file = e.target.files?.[0];
            if (file) {
              if (!file.type.startsWith("image/")) {
                toast.error("Selecione um arquivo de imagem válido.");
                return;
              }
              if (file.size > 5 * 1024 * 1024) {
                toast.error("Imagem deve ter no máximo 5 MB");
                return;
              }
              onSelect(file);
            }
            e.target.value = "";
          }}
        />
      </label>
      {hasImage && (
        <button
          type="button"
          onClick={onRemove}
          className="absolute -top-2 -right-2 w-5 h-5 rounded-full bg-red-500 text-white flex items-center justify-center shadow-sm hover:bg-red-600 z-10"
          aria-label="Remover foto"
        >
          <span className="material-icons text-[12px]">close</span>
        </button>
      )}
    </div>
  );
}

export default function MaquinaRegistrationPage() {
  const [, setLocation] = useLocation();
  const utils = trpc.useUtils();
  const searchParams = new URLSearchParams(window.location.search);
  const maquinaId = searchParams.get("id") ? parseInt(searchParams.get("id")!) : null;
  const isEdit = maquinaId != null && !isNaN(maquinaId);
  const fazendaIdFromUrl = parseFazendaIdParam(searchParams.get("fazendaId"));
  const fazendaLocked = !isEdit && Boolean(fazendaIdFromUrl);
  const fazendaReadonly = isEdit || fazendaLocked;

  const { data: fazendasConta = [], isLoading: loadingFazendas } = trpc.fazendas.list.useQuery();
  const fazendas = fazendasParaLancamento(fazendasConta);
  const { data: maquina, isLoading: loadingMaquina } = trpc.maquinas.get.useQuery(
    { id: maquinaId! },
    { enabled: isEdit, staleTime: 0, refetchOnMount: "always" },
  );

  const [form, setForm] = useState<FormState>(() =>
    !isEdit && fazendaIdFromUrl
      ? { ...emptyForm(), fazendaId: fazendaIdFromUrl }
      : emptyForm(),
  );
  const [imageSlots, setImageSlots] = useState<ImageSlot[]>([
    { kind: "empty" },
    { kind: "empty" },
    { kind: "empty" },
  ]);
  const initializedStamp = useRef<string | null>(null);
  const [formHydrated, setFormHydrated] = useState(!isEdit);
  const hojeISO = new Date().toISOString().slice(0, 10);
  const anoAtual = new Date().getFullYear();

  // Garante Fazenda da lista no formulário (ID real) após carregar opções.
  useEffect(() => {
    if (isEdit || !fazendaIdFromUrl || fazendas.length === 0) return;
    const existe = fazendas.some(f => String(f.id) === fazendaIdFromUrl);
    if (!existe) return;
    setForm(f => (f.fazendaId === fazendaIdFromUrl ? f : { ...f, fazendaId: fazendaIdFromUrl }));
  }, [isEdit, fazendaIdFromUrl, fazendas]);
  useEffect(() => {
    if (!isEdit || !maquina) return;
    // Espera fazendas carregarem para o select de Fazenda ter a opção correta.
    if (maquina.fazendaId != null && loadingFazendas) return;

    const stamp = [
      maquina.id,
      String(maquina.updatedAt ?? ""),
      String(maquina.tipo ?? ""),
      String(maquina.marca ?? ""),
      String(maquina.fazendaId ?? ""),
      String(maquina.tipoMedidor ?? ""),
      String(maquina.nome ?? ""),
    ].join("|");
    if (initializedStamp.current === stamp) return;

    const valorCents = maquina.valor
      ? Math.round(parseFloat(parseFloat(String(maquina.valor)).toFixed(2)) * 100)
      : 0;

    const tipoMedidorRaw = String(maquina.tipoMedidor || "");
    const tipoMedidor: TipoMedidor | "" = TIPOS_MEDIDOR.includes(tipoMedidorRaw as TipoMedidor)
      ? (tipoMedidorRaw as TipoMedidor)
      : "";

    let dataAquisicao = toDateInput(maquina.dataAquisicao);
    if (!dataAquisicao && maquina.anoAquisicao) {
      dataAquisicao = `${maquina.anoAquisicao}-01-01`;
    }

    const tipoNorm = normalizarTipoMaquina(maquina.tipo);
    // Se o tipo legado não mapeou, mantém o valor bruto para não "sumir" no formulário.
    const tipoFinal = tipoNorm || String(maquina.tipo || "").trim();

    setForm({
      tipo: tipoFinal,
      fazendaId: maquina.fazendaId != null ? String(maquina.fazendaId) : "",
      nome: maquina.nome || "",
      valor: valorCents > 0 ? formatCurrencyBrl(String(valorCents)) : "",
      marca: maquina.marca || "",
      modelo: maquina.modelo || "",
      placa: maquina.placa || "",
      anoFabricacao: maquina.ano ? String(maquina.ano) : "",
      dataAquisicao,
      vidaUtil: maquina.vidaUtil ? String(maquina.vidaUtil).replace(/[^\d]/g, "") : "",
      estado: maquina.estado === "usado" ? "usado" : "novo",
      tipoMedidor,
      leituraInicial: maquina.horimetro ? String(maquina.horimetro) : "",
      observacoes: maquina.observacoes || "",
    });
    setImageSlots(
      [maquina.imagem1, maquina.imagem2, maquina.imagem3].map(path =>
        path
          ? { kind: "preview" as const, url: path, existingPath: path }
          : { kind: "empty" as const },
      ),
    );
    initializedStamp.current = stamp;
    setFormHydrated(true);
  }, [isEdit, maquina, loadingFazendas]);

  const createMutation = trpc.maquinas.create.useMutation({
    onSuccess: () => {
      utils.maquinas.list.invalidate();
      toast.success("Máquina cadastrada com sucesso.");
      setLocation(maquinasListUrl(form.fazendaId || fazendaIdFromUrl || undefined));
    },
    onError: e => toast.error(e.message),
  });

  const updateMutation = trpc.maquinas.update.useMutation({
    onSuccess: async (data, variables) => {
      if (data?.maquina) {
        utils.maquinas.get.setData({ id: variables.id }, data.maquina as typeof maquina);
      }
      await utils.maquinas.get.invalidate({ id: variables.id });
      await utils.maquinas.list.invalidate();
      toast.success("Máquina atualizada com sucesso.");
      setLocation(maquinasListUrl(form.fazendaId || undefined));
    },
    onError: e => toast.error(e.message),
  });

  const isBusy = createMutation.isPending || updateMutation.isPending;

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm(f => ({ ...f, [key]: value }));

  const marcasDoTipo = form.tipo ? getMarcasPorTipo(form.tipo) : [];
  const marcasOptions = useMemo(() => {
    const base = form.tipo ? [...marcasDoTipo] : [];
    if (form.tipo && !base.includes("Outra marca") && !base.includes("Outra")) {
      base.push("Outra marca");
    }
    if (form.marca && !base.includes(form.marca)) {
      base.unshift(form.marca);
    }
    return base;
  }, [marcasDoTipo, form.marca, form.tipo]);

  const tiposOptions = useMemo(() => {
    const base = TIPOS_MAQUINA.map(t => ({ value: t, label: t }));
    if (form.tipo && !TIPOS_MAQUINA.includes(form.tipo as (typeof TIPOS_MAQUINA)[number])) {
      return [{ value: form.tipo, label: form.tipo }, ...base];
    }
    return base;
  }, [form.tipo]);

  const handleTipoChange = (novoTipo: string) => {
    const sugerido = sugerirTipoMedidor(novoTipo);
    setForm(f => ({
      ...f,
      tipo: novoTipo,
      marca: "",
      tipoMedidor: sugerido,
      leituraInicial: sugerido === "sem_medidor" ? "" : f.leituraInicial,
    }));
  };

  const handleMedidorChange = (v: string) => {
    const medidor = v as TipoMedidor;
    setForm(f => ({
      ...f,
      tipoMedidor: medidor,
      leituraInicial: "",
    }));
  };

  const setImageAt = (index: number, file: File) => {
    const previewUrl = URL.createObjectURL(file);
    setImageSlots(slots => {
      const next = [...slots];
      const prev = next[index];
      if (prev.kind === "file") URL.revokeObjectURL(prev.previewUrl);
      next[index] = { kind: "file", file, previewUrl };
      return next;
    });
  };

  const removeImageAt = (index: number) => {
    setImageSlots(slots => {
      const next = [...slots];
      const prev = next[index];
      if (prev.kind === "file") URL.revokeObjectURL(prev.previewUrl);
      next[index] = { kind: "empty" };
      return next;
    });
  };

  const buildImageSlotsPayload = async () => {
    const payload: (
      | { type: "empty" }
      | { type: "keep"; path: string }
      | { type: "new"; data: string; mimeType: string }
    )[] = [];

    for (const slot of imageSlots) {
      if (slot.kind === "empty") payload.push({ type: "empty" });
      else if (slot.kind === "preview" && slot.existingPath)
        payload.push({ type: "keep", path: slot.existingPath });
      else if (slot.kind === "file") {
        payload.push({
          type: "new",
          data: await readFileAsBase64(slot.file),
          mimeType: slot.file.type,
        });
      } else payload.push({ type: "empty" });
    }

    return payload as [
      { type: "empty" } | { type: "keep"; path: string } | { type: "new"; data: string; mimeType: string },
      { type: "empty" } | { type: "keep"; path: string } | { type: "new"; data: string; mimeType: string },
      { type: "empty" } | { type: "keep"; path: string } | { type: "new"; data: string; mimeType: string },
    ];
  };

  const precisaLeitura =
    form.tipoMedidor === "horimetro" || form.tipoMedidor === "quilometragem";

  const leituraNum = form.leituraInicial.trim()
    ? parseFloat(form.leituraInicial.replace(",", "."))
    : null;
  const leituraInvalida =
    precisaLeitura &&
    (form.leituraInicial.trim() === "" ||
      leituraNum == null ||
      Number.isNaN(leituraNum) ||
      leituraNum < 0);

  const valorNum = form.valor.trim() ? parseCurrencyBrl(form.valor) : null;
  const valorInvalido = form.valor.trim() !== "" && (valorNum == null || valorNum < 0);

  const vidaNum = form.vidaUtil.trim() ? parseInt(form.vidaUtil.replace(/[^\d]/g, ""), 10) : null;
  const vidaInvalida =
    form.vidaUtil.trim() !== "" && (vidaNum == null || Number.isNaN(vidaNum) || vidaNum <= 0);

  const anoFab = form.anoFabricacao.trim() ? parseInt(form.anoFabricacao, 10) : null;
  const anoFabInvalido =
    form.anoFabricacao.trim() !== "" &&
    (anoFab == null || Number.isNaN(anoFab) || anoFab > anoAtual || anoFab < 1900);

  const dataAqFutura = !!form.dataAquisicao && form.dataAquisicao > hojeISO;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isBusy) return;

    const fazendaIdNum = parseInt(form.fazendaId, 10);
    if (!form.nome.trim()) {
      toast.error("Informe o nome de identificação");
      return;
    }
    if (!form.tipo.trim()) {
      toast.error("Selecione o tipo de máquina");
      return;
    }
    if (!form.fazendaId || isNaN(fazendaIdNum)) {
      toast.error("Selecione uma fazenda");
      return;
    }
    if (!form.marca.trim()) {
      toast.error("Selecione a marca");
      return;
    }
    if (!form.tipoMedidor) {
      toast.error("Selecione o tipo de medidor");
      return;
    }
    if (leituraInvalida) {
      toast.error(
        form.tipoMedidor === "quilometragem"
          ? "Informe a quilometragem inicial"
          : "Informe o horímetro inicial",
      );
      return;
    }
    if (valorInvalido) {
      toast.error("Valor de aquisição não pode ser negativo");
      return;
    }
    if (vidaInvalida) {
      toast.error("Vida útil estimada deve ser um número positivo");
      return;
    }
    if (anoFabInvalido) {
      toast.error("Ano de fabricação inválido");
      return;
    }
    if (dataAqFutura) {
      toast.error("Data de aquisição não pode ser futura");
      return;
    }

    if (form.dataAquisicao && anoFab && parseInt(form.dataAquisicao.slice(0, 4), 10) < anoFab) {
      toast.warning("A data de aquisição é anterior ao ano de fabricação. Confira se está correto.");
    }

    const placaNorm = form.placa.trim().replace(/\s+/g, "").toUpperCase();

    const basePayload = {
      nome: form.nome.trim(),
      modelo: form.modelo.trim() || undefined,
      placa: placaNorm || undefined,
      ano: form.anoFabricacao.trim() ? parseInt(form.anoFabricacao, 10) : undefined,
      dataAquisicao: form.dataAquisicao || undefined,
      valor: valorNum != null && valorNum >= 0 ? String(valorNum) : undefined,
      vidaUtil: form.vidaUtil.trim() || undefined,
      estado: form.estado,
      tipoMedidor: form.tipoMedidor as TipoMedidor,
      horimetro:
        form.tipoMedidor === "sem_medidor"
          ? undefined
          : form.leituraInicial.trim().replace(",", ".") || undefined,
      observacoes: form.observacoes.trim() || undefined,
      imageSlots: await buildImageSlotsPayload(),
      tipo: form.tipo.trim(),
      marca: form.marca.trim(),
      fazendaId: fazendaIdNum,
    };

    if (isEdit && maquinaId) {
      updateMutation.mutate({ id: maquinaId, ...basePayload });
    } else {
      createMutation.mutate(basePayload);
    }
  };

  const camposVazios =
    isEdit && maquina && formHydrated
      ? camposCadastroIncompletosMaquina({
          tipo: form.tipo,
          fazendaId: form.fazendaId,
          marca: form.marca,
          nome: form.nome,
          tipoMedidor: form.tipoMedidor,
        })
      : [];

  const labelIdent = labelIdentificadorMaquina(form.tipo);
  const medidorComLeitura = precisaLeitura;

  if (isEdit && (loadingMaquina || !formHydrated)) {
    return (
      <AppLayout>
        <div className="flex items-center justify-center py-20 text-gray-400 text-sm">
          Carregando...
        </div>
      </AppLayout>
    );
  }

  const pageTitle = isEdit ? "Editar Máquina" : "Cadastrar Máquina";
  const pageSubtitle = fazendaReadonly
    ? undefined
    : "Selecione a fazenda e informe os dados da máquina.";
  const voltarUrl = maquinasListUrl(form.fazendaId || fazendaIdFromUrl || undefined);

  const botoesFormulario = (
    <>
      <button
        type="button"
        onClick={() => setLocation(voltarUrl)}
        disabled={isBusy}
        className="w-full sm:w-auto px-6 py-2.5 rounded-full text-[11px] font-semibold uppercase tracking-wide bg-[#EEEEEE] text-gray-700 hover:bg-gray-200 disabled:opacity-50 transition-colors"
      >
        Cancelar
      </button>
      <button
        type="submit"
        disabled={isBusy}
        className="w-full sm:w-auto px-8 py-2.5 rounded-full text-[11px] font-semibold uppercase tracking-wide text-gray-900 disabled:opacity-50 transition-opacity hover:opacity-90"
        style={{ backgroundColor: FD_PRIMARY }}
      >
        {isBusy ? "Salvando..." : "Salvar"}
      </button>
    </>
  );

  return (
    <AppLayout>
      <button
        type="button"
        onClick={() => setLocation(voltarUrl)}
        className="mb-4 flex items-center gap-1.5 text-gray-500 hover:text-gray-800 transition-colors group"
        aria-label="Voltar"
      >
        <span className="material-icons text-[18px] group-hover:-translate-x-0.5 transition-transform">
          arrow_back
        </span>
        <span className="text-[13px]">Voltar</span>
      </button>

      <form onSubmit={handleSubmit} className="space-y-5">
        <FormCard variant="page" title={pageTitle} subtitle={pageSubtitle}>
          <div>
            <p className="text-[11px] font-medium text-gray-600 mb-3">
              Selecione até três fotos para sua máquina
            </p>
            <div className="flex flex-col sm:flex-row gap-3">
              {imageSlots.map((slot, i) => (
                <ImageUploadSlot
                  key={i}
                  slot={slot}
                  onSelect={file => setImageAt(i, file)}
                  onRemove={() => removeImageAt(i)}
                />
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <FormLabel required>Nome de identificação</FormLabel>
              <FormInput
                variant="light"
                value={form.nome}
                onChange={v => set("nome", v)}
                placeholder="Ex.: Trator 01, S10 Fazenda, Gerador Galpão"
                required
                invalid={camposVazios.includes("Nome de identificação")}
              />
            </div>
            <div>
              <FormLabel required>Tipo</FormLabel>
              <FormNativeSelect
                variant="light"
                value={form.tipo}
                onChange={handleTipoChange}
                placeholder="Selecione um tipo de máquina"
                required
                invalid={camposVazios.includes("Tipo")}
                options={tiposOptions}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {!fazendaReadonly ? (
              <div>
                <FormLabel required>Fazenda</FormLabel>
                <FormNativeSelect
                  variant="light"
                  value={form.fazendaId}
                  onChange={v => set("fazendaId", v)}
                  placeholder="Selecione uma fazenda"
                  required
                  invalid={camposVazios.includes("Fazenda")}
                  options={fazendas.map(f => ({ value: String(f.id), label: f.nome }))}
                />
              </div>
            ) : null}
            <div className={cn(!fazendaReadonly ? "" : "sm:col-span-2")}>
              <FormLabel required>Marca</FormLabel>
              <FormNativeSelect
                variant="light"
                value={form.marca}
                onChange={v => set("marca", v)}
                placeholder={form.tipo ? "Selecione a marca" : "Selecione primeiro o tipo"}
                required
                disabled={!form.tipo}
                invalid={camposVazios.includes("Marca")}
                options={marcasOptions.map(m => ({ value: m, label: m }))}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <FormLabel>Modelo</FormLabel>
              <FormInput
                variant="light"
                value={form.modelo}
                onChange={v => set("modelo", v)}
                placeholder="Digite o modelo da máquina"
              />
            </div>
            <div>
              <FormLabel>{labelIdent}</FormLabel>
              <FormInput
                variant="light"
                value={form.placa}
                onChange={v => set("placa", v)}
                placeholder={labelIdent}
              />
            </div>
          </div>
        </FormCard>

        <FormCard title="Aquisição e Patrimônio">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <FormLabel>Ano de fabricação</FormLabel>
              <FormYearPicker
                variant="light"
                value={form.anoFabricacao}
                onChange={v => set("anoFabricacao", v)}
                placeholder="Selecione o ano de fabricação"
              />
            </div>
            <div>
              <FormLabel>Data de aquisição</FormLabel>
              <FormDatePicker
                variant="light"
                value={form.dataAquisicao}
                onChange={v => set("dataAquisicao", v)}
                placeholder="dd/mm/aaaa"
                max={hojeISO}
                minHeight={34}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <FormLabel>Condição de aquisição</FormLabel>
              <FormRadioGroup
                value={form.estado}
                onChange={v => set("estado", v as "novo" | "usado")}
                options={[
                  { value: "novo", label: "Nova" },
                  { value: "usado", label: "Usada" },
                ]}
              />
            </div>
            <div>
              <FormLabel>Valor de aquisição (R$)</FormLabel>
              <FormInput
                variant="light"
                value={form.valor}
                onChange={v => set("valor", formatCurrencyBrl(v))}
                placeholder="R$ 150.000,00"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <FormLabel>Vida útil estimada (anos)</FormLabel>
              <FormInput
                variant="light"
                value={form.vidaUtil}
                onChange={v => set("vidaUtil", v.replace(/[^\d]/g, "").slice(0, 3))}
                placeholder="Ex.: 10"
                inputMode="numeric"
              />
            </div>
            {!isEdit ? (
              <div className="flex items-end pb-1">
                <div>
                  <span className="block text-[11px] font-semibold text-gray-700 mb-1.5">Status</span>
                  <span className="inline-flex items-center rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700">
                    Ativa
                  </span>
                </div>
              </div>
            ) : null}
          </div>
        </FormCard>

        <FormCard title="Medidor e Operação" footer={botoesFormulario}>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <FormLabel required>Tipo de medidor</FormLabel>
              <FormNativeSelect
                variant="light"
                value={form.tipoMedidor}
                onChange={handleMedidorChange}
                placeholder="Selecione o tipo de medidor"
                required
                invalid={camposVazios.includes("Tipo de medidor")}
                options={TIPOS_MEDIDOR.map(t => ({
                  value: t,
                  label: TIPOS_MEDIDOR_LABEL[t],
                }))}
              />
            </div>
            {medidorComLeitura ? (
              <div>
                <FormLabel required>
                  {form.tipoMedidor === "quilometragem"
                    ? "Quilometragem inicial"
                    : "Horímetro inicial"}
                </FormLabel>
                <div className="relative">
                  <FormInput
                    variant="light"
                    value={form.leituraInicial}
                    onChange={v => set("leituraInicial", v.replace(/[^\d.,]/g, ""))}
                    placeholder={
                      form.tipoMedidor === "quilometragem" ? "Ex.: 82.450" : "Ex.: 1.250,5"
                    }
                    className="pr-10"
                    required
                  />
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[12px] text-gray-500 pointer-events-none">
                    {form.tipoMedidor === "quilometragem" ? "km" : "h"}
                  </span>
                </div>
              </div>
            ) : null}
          </div>

          <div>
            <FormLabel>Observações</FormLabel>
            <FormTextarea
              variant="light"
              value={form.observacoes}
              onChange={v => set("observacoes", v)}
              placeholder="Informações adicionais sobre esta máquina"
              rows={3}
            />
          </div>
        </FormCard>
      </form>
    </AppLayout>
  );
}

export { MaquinaRegistrationPage };
