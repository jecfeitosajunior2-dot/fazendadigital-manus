-- Vínculo opcional da conta com a fazenda. Nulo significa conta da empresa.
-- Aplicar só no banco isolado de desenvolvimento, nunca em fazenda_digital nem fazenda_digital_prod.
ALTER TABLE financeiro_contas
  ADD COLUMN fazenda_id INT NULL,
  ADD INDEX financeiro_contas_fazenda_idx (fazenda_id);
