-- Linha do banco que não vira lançamento. O saldo da conta não muda.
-- Aplicar só no banco isolado de desenvolvimento, nunca em fazenda_digital nem fazenda_digital_prod.
ALTER TABLE financeiro_extrato_banco
  ADD COLUMN ignorada TINYINT(1) NOT NULL DEFAULT 0;
