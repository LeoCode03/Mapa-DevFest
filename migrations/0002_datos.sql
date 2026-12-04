-- Cronograma general (Excel "DEVFEST COCHABAMBA 2026 — CRONOGRAMA GENERAL")
-- Edificio de Post Grado · Universidad Católica Boliviana "San Pablo" · sábado 5 de diciembre
INSERT INTO sesiones (sala, ini, fin, tipo, etiqueta, titulo, ponente, gde, nota) VALUES
  ('general', '09:00', '09:30', 'General', NULL,       'Registro y acreditación',       NULL,              0, NULL),
  ('aud1',    '09:40', '10:00', 'General', NULL,       'Bienvenida',                    NULL,              0, 'Arranque simultáneo en ambos auditorios'),
  ('aud2',    '09:40', '10:00', 'General', NULL,       'Bienvenida',                    NULL,              0, 'Arranque simultáneo en ambos auditorios'),
  ('aud1',    '10:00', '10:45', 'Charla',  'Charla 1', 'A2UI',                          'Nicolas Molina',  1, NULL),
  ('aud2',    '10:00', '10:45', 'Charla',  'Charla 1', 'GenUI - A2UI',                  'Jimy Dolores',    1, NULL),
  ('aud1',    '10:50', '11:35', 'Charla',  'Charla 2', NULL,                            'Irvin Cossio',    0, NULL),
  ('aud2',    '10:50', '11:35', 'Charla',  'Charla 2', NULL,                            'Luz Maria Maida', 1, NULL),
  ('aud1',    '11:40', '12:30', 'Charla',  'Charla 3', 'WebMCP',                        'Jimy Dolores',    1, NULL),
  ('aud2',    '11:40', '12:30', 'Charla',  'Charla 3', NULL,                            'Yury Camacho',    1, NULL),
  ('aud1',    '12:30', '12:45', 'General', NULL,       'Sorteo, anuncios, swag y foto', NULL,              0, NULL),
  ('general', '12:45', '13:45', 'General', NULL,       'Almuerzo y networking',         NULL,              0, 'Charla con sponsors y aliados'),
  ('lab1',    '13:55', '15:25', 'Taller',  'Taller A', NULL,                            'Carlos Collazos', 0, NULL),
  ('lab2',    '13:55', '15:25', 'Taller',  'Taller B', NULL,                            'Angel Flores',    0, NULL),
  ('lab3',    '13:55', '15:25', 'Taller',  'Taller C', NULL,                            'Esther Romero',   0, NULL),
  ('lab1',    '15:25', '15:45', 'Cierre',  NULL,       'Cierre del taller',             NULL,              0, NULL),
  ('lab2',    '15:25', '15:45', 'Cierre',  NULL,       'Cierre del taller',             NULL,              0, NULL),
  ('lab3',    '15:25', '15:45', 'Cierre',  NULL,       'Cierre del taller',             NULL,              0, NULL);

-- Ajustes del reto (los @ de los experts se cambian desde el panel)
INSERT INTO ajustes (clave, valor) VALUES
  ('experts', '[{"slot":"expert1","nombre":"Expert 1","ig":"expert_uno"},{"slot":"expert2","nombre":"Expert 2","ig":"expert_dos"},{"slot":"expert3","nombre":"Expert 3","ig":"expert_tres"}]'),
  ('gdg_ig', '"gdgcochabamba"'),
  ('anuncio', '"El ganador se anuncia al cierre del DevFest."'),
  ('reto_abierto', 'true'),
  ('registro_abierto', 'true'),
  ('ganador_id', 'null'),
  ('candidato_notificado', 'null');
