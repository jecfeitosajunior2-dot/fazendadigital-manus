-- Liga a linha do extrato do banco a um movimento do sistema. Nulo = ainda não conciliada.
-- Aplicar só no banco isolado de desenvolvimento, nunca em fazenda_digital nem fazenda_digital_prod.
ALTER TABLE financeiro_extrato_banco
  ADD COLUMN movimento_id INT NULL,
  ADD UNIQUE INDEX financeiro_extrato_banco_mov_uq (movimento_id);
