-- Linhas importadas do extrato do banco. Não entram no saldo da conta.
-- Aplicar só no banco isolado de desenvolvimento, nunca em fazenda_digital nem fazenda_digital_prod.
CREATE TABLE financeiro_extrato_banco (
  id INT NOT NULL AUTO_INCREMENT,
  user_id INT NOT NULL,
  conta_id INT NOT NULL,
  data_movimento DATE NOT NULL,
  direcao VARCHAR(10) NOT NULL,
  valor DECIMAL(12, 2) NOT NULL,
  descricao VARCHAR(255) NOT NULL,
  chave VARCHAR(16) NOT NULL,
  created_at TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY financeiro_extrato_banco_chave_uq (user_id, conta_id, chave),
  KEY financeiro_extrato_banco_conta_idx (conta_id, data_movimento, id)
);
