-- Uma linha do banco pode ficar ligada a mais de um movimento, quando a soma fecha o valor.
-- Aplicar só no banco isolado de desenvolvimento, nunca em fazenda_digital nem fazenda_digital_prod.
CREATE TABLE IF NOT EXISTS financeiro_extrato_banco_movimentos (
  linha_banco_id INT NOT NULL,
  movimento_id INT NOT NULL,
  user_id INT NOT NULL,
  conta_id INT NOT NULL,
  PRIMARY KEY (linha_banco_id, movimento_id),
  UNIQUE KEY financeiro_extrato_banco_movimentos_mov_uq (movimento_id),
  KEY financeiro_extrato_banco_movimentos_conta_idx (user_id, conta_id)
);
