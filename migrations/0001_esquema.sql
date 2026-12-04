-- Esquema del DevFest Cochabamba 2026

CREATE TABLE participantes (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  codigo        TEXT    NOT NULL UNIQUE,      -- DEV-XXXX, se le muestra a la persona
  token         TEXT    NOT NULL UNIQUE,      -- sesión (cookie), nunca se muestra
  nombre        TEXT    NOT NULL,
  celular       TEXT    NOT NULL UNIQUE,
  instagram     TEXT    NOT NULL,
  creado_en     INTEGER NOT NULL,             -- milisegundos (hora del servidor)
  p404_en       INTEGER,                      -- encontró el Aula 404
  dev_en        INTEGER,                      -- activó el modo desarrollador
  completado_en INTEGER                       -- envió el reto (decide el orden)
);

CREATE TABLE fotos (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  participante_id INTEGER NOT NULL REFERENCES participantes(id) ON DELETE CASCADE,
  slot            TEXT    NOT NULL,           -- expert1 | expert2 | expert3 | selfie
  r2_key          TEXT    NOT NULL,
  tipo            TEXT    NOT NULL,
  bytes           INTEGER NOT NULL,
  subido_en       INTEGER NOT NULL,
  ocr_texto       TEXT,                       -- texto leído por el OCR
  ocr_en          INTEGER,
  etiquetas       TEXT,                       -- JSON: @ encontrados en el texto
  revision        TEXT    NOT NULL DEFAULT 'auto',  -- auto | ok | rechazada
  UNIQUE (participante_id, slot)
);

CREATE TABLE eventos (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  tipo            TEXT    NOT NULL,
  participante_id INTEGER,
  creado_en       INTEGER NOT NULL
);
CREATE INDEX eventos_tipo ON eventos (tipo);

CREATE TABLE sesiones (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  sala      TEXT    NOT NULL,                 -- aud1 | aud2 | lab1 | lab2 | lab3 | general
  ini       TEXT    NOT NULL,                 -- HH:MM hora de Bolivia
  fin       TEXT    NOT NULL,
  tipo      TEXT    NOT NULL,                 -- Charla | Taller | General | Cierre
  etiqueta  TEXT,                             -- Charla 1, Taller A…
  titulo    TEXT,
  ponente   TEXT,
  gde       INTEGER NOT NULL DEFAULT 0,
  nota      TEXT
);

CREATE TABLE ajustes (
  clave TEXT PRIMARY KEY,
  valor TEXT NOT NULL                         -- JSON
);
