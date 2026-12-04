-- Lectura automática de etiquetas en el servidor
ALTER TABLE fotos ADD COLUMN ocr_error TEXT;
ALTER TABLE fotos ADD COLUMN ocr_intentos INTEGER NOT NULL DEFAULT 0;
