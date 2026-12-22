-- Preço negociado de cada grupo da compra. Compras antigas ficam com o preço só no cabeçalho.
-- Aplicar só no banco isolado de desenvolvimento, nunca em fazenda_digital nem fazenda_digital_prod.
ALTER TABLE `compra_grupos`
  ADD COLUMN `preco_unitario` DECIMAL(12,2) NULL;
