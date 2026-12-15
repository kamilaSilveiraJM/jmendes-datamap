-- Dado: indica se há fórmula/cálculo/ajuste e descreve qual (tela de detalhes do dado, 15/12/2026).
-- Nulos = não informado. Só metadados: nunca o conteúdo do dado.
ALTER TABLE dado ADD COLUMN possui_formula INTEGER CHECK (possui_formula IN (0,1));
ALTER TABLE dado ADD COLUMN formula_calculo TEXT;
