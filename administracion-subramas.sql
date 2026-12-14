-- Ejecutar una vez. No modifica usuarios ni actividades históricas.
CREATE TABLE IF NOT EXISTS administracion_usuario_subramas (
  usuario_id BIGINT UNSIGNED NOT NULL,
  subrama VARCHAR(60) NOT NULL,
  actividades_excluidas TEXT NULL,
  PRIMARY KEY (usuario_id, subrama)
);
